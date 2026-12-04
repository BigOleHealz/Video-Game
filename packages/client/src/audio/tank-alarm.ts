import type { Bus } from './chain';

/**
 * The dive computer's low-air alarm, synthesized here (no recording): under a fifth of a tank, a soft double beep every
 * two seconds; under a tenth, every second. Not positional: it's on the diver's wrist.
 */

/** Whether the alarm sounds at time `t` (s) with `left` of the tank (0..1) and `low` the share it starts under. Pure, for tests. */
export function tankAlarmAt(left: number, low: number, t: number): boolean {
  if (left >= low) return false;
  const period = left < low / 2 ? 1 : 2;
  const at = t - Math.floor(t / period) * period;
  return at < 0.09 || (at >= 0.16 && at < 0.25);
}

const LEVEL = 0.04;

export class TankAlarm {
  private osc: OscillatorNode;
  private gain: GainNode;
  private t = 0;

  constructor(private bus: Bus) {
    const ctx = bus.ctx;
    this.osc = ctx.createOscillator();
    this.osc.type = 'sine';
    this.osc.frequency.value = 1760;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.osc.connect(this.gain).connect(bus.dry);
    this.osc.start();
  }

  /** `left` is the tank's share while the diver is breathing from it under water, or undefined otherwise. */
  update(left: number | undefined, low: number, dt: number): void {
    this.t = left === undefined ? 0 : this.t + dt;
    const on = left !== undefined && tankAlarmAt(left, low, this.t);
    this.gain.gain.setTargetAtTime(on ? LEVEL : 0, this.bus.ctx.currentTime, 0.008);
  }

  dispose(): void {
    try { this.osc.stop(); } catch { /* already stopped */ }
    this.osc.disconnect();
    this.gain.disconnect();
  }
}
