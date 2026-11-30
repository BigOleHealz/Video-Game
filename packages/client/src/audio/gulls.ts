/**
 * When the gulls call. Client-only and not synced: each client hears its own chatter, so it needs no tick or seed
 * the server knows. A flock in earshot cries every few seconds from one of its birds (more often when the flock is
 * up in the air), and a flock that has just been scared shrieks its alarm from a few birds at once.
 */

/** How far a gull's call carries (m): flocks further off are silent. */
export const GULL_EARSHOT = 90;
/** The quiet between calls from one calm flock (s), shortest and longest. */
export const GULL_GAP: readonly [number, number] = [2.5, 7];
/** Alarm calls when a flock is scared. */
export const GULL_ALARMS = 3;

export interface GullCall {
  flock: number;
  /** Which of the flock's birds calls (an index into the flock). */
  bird: number;
  alarm: boolean;
}

export class GullCaller {
  private readonly wait: number[];
  private readonly scared: number[];
  private seed: number;

  constructor(flocks: number, seed = 1) {
    this.seed = seed >>> 0 || 1;
    this.wait = Array.from({ length: flocks }, () => this.gap());
    this.scared = Array.from({ length: flocks }, () => 0);
  }

  /**
   * Advances `dt` seconds. `distance(f)` is how far flock `f` is from the listener, `scare(f)` its live scare's tick
   * (0 for none) and `count(f)` its size. Returns the calls to play now.
   */
  step(dt: number, distance: (f: number) => number, scare: (f: number) => number, count: (f: number) => number): GullCall[] {
    const calls: GullCall[] = [];
    for (let f = 0; f < this.wait.length; f++) {
      const tick = scare(f);
      const fresh = tick !== 0 && tick !== this.scared[f];
      this.scared[f] = tick;
      const near = distance(f) <= GULL_EARSHOT;
      if (fresh && near) {
        for (let k = 0; k < GULL_ALARMS; k++) calls.push({ flock: f, bird: this.pick(count(f)), alarm: true });
        this.wait[f] = this.gap();
        continue;
      }
      // A scattering flock keeps crying, twice as often.
      this.wait[f]! -= dt * (tick ? 2 : 1);
      if (this.wait[f]! > 0) continue;
      this.wait[f] = this.gap();
      if (near) calls.push({ flock: f, bird: this.pick(count(f)), alarm: false });
    }
    return calls;
  }

  private gap(): number {
    return GULL_GAP[0] + this.r() * (GULL_GAP[1] - GULL_GAP[0]);
  }

  private pick(count: number): number {
    return Math.min(count - 1, Math.floor(this.r() * count));
  }

  /** xorshift32: deterministic per client, which keeps the test repeatable. */
  private r(): number {
    let x = this.seed;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x >>> 0;
    return this.seed / 0x100000000;
  }
}
