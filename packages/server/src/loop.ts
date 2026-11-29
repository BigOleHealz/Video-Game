export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const systemClock: Clock = {
  now: () => performance.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms).unref(),
  clearTimeout: (handle) => clearTimeout(handle as NodeJS.Timeout),
};

export interface LoopStats {
  ticks: number;
  callbacks: number;
  /** Ticks dropped because the server fell more than `maxDebtTicks` behind. */
  droppedTicks: number;
  /** Rolling mean and max of tick() cost in ms over the last window. */
  meanTickMs: number;
  maxTickMs: number;
}

/**
 * Fixed-step loop on a deadline timer: it sleeps until the next tick is due
 * instead of polling every few ms (old game issue #474). After a stall it runs
 * up to `maxCatchUp` ticks per callback, and calls `afterTicks` once per callback
 * (not once per tick) so a catch-up doesn't send a burst of snapshots (#469).
 */
export class FixedLoop {
  private handle: unknown = null;
  private nextDue = 0;
  private window: number[] = [];
  readonly stats: LoopStats = { ticks: 0, callbacks: 0, droppedTicks: 0, meanTickMs: 0, maxTickMs: 0 };

  constructor(
    private readonly stepMs: number,
    private readonly tick: () => void,
    private readonly afterTicks: (ticksRun: number) => void,
    private readonly clock: Clock = systemClock,
    private readonly maxCatchUp = 4,
    private readonly maxDebtTicks = 30,
  ) {}

  get running(): boolean {
    return this.handle !== null;
  }

  start(): void {
    if (this.running) return;
    this.nextDue = this.clock.now() + this.stepMs;
    this.schedule();
  }

  stop(): void {
    if (this.handle !== null) this.clock.clearTimeout(this.handle);
    this.handle = null;
  }

  private schedule(): void {
    this.handle = this.clock.setTimeout(() => this.run(), Math.max(0, this.nextDue - this.clock.now()));
  }

  private run(): void {
    this.stats.callbacks++;
    const now = this.clock.now();
    // Too far behind to catch up without speeding the world up for seconds: forgive the debt.
    const behind = Math.floor((now - this.nextDue) / this.stepMs);
    if (behind > this.maxDebtTicks) {
      this.stats.droppedTicks += behind - this.maxDebtTicks;
      this.nextDue += (behind - this.maxDebtTicks) * this.stepMs;
    }
    let ran = 0;
    while (this.nextDue <= now && ran < this.maxCatchUp) {
      const started = this.clock.now();
      this.tick();
      this.record(this.clock.now() - started);
      this.nextDue += this.stepMs;
      ran++;
    }
    this.stats.ticks += ran;
    if (ran > 0) this.afterTicks(ran);
    if (this.handle !== null) this.schedule();
  }

  private record(ms: number): void {
    this.window.push(ms);
    if (this.window.length > 300) this.window.shift();
    let sum = 0;
    let max = 0;
    for (const v of this.window) {
      sum += v;
      if (v > max) max = v;
    }
    this.stats.meanTickMs = sum / this.window.length;
    this.stats.maxTickMs = max;
  }
}
