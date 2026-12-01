import type { Bus } from './chain';

/**
 * The seeker's and the warning receiver's tones, synthesized here (no recording). Our own seeker (the F-35's, or a
 * Stinger aimed down): a growl while it acquires (short low beeps) and a steady high tone once it's locked. Someone
 * else's seeker on the vehicle we're in: a short low chirp once a second while they look, a fast urgent beeping once
 * they have us locked, and the two-tone warble of a missile tracking us. The warnings win over our own seeker. Not
 * positional: it's in the helmet.
 */

/**
 * The tone at time `t` (s) for our seeker's state and the warning we're under (0 none, 1 seeker on us, 2 locked, 3
 * missile): its pitch (Hz) and whether it sounds. Pure, for tests.
 */
export function lockToneAt(state: 0 | 1 | 2, warning: 0 | 1 | 2 | 3, t: number): { freq: number; on: boolean } {
  if (warning === 3) {
    // Two pitches, eight changes a second.
    const half = Math.floor(t * 8) % 2;
    return { freq: half ? 1250 : 950, on: true };
  }
  // Locked by someone: ten quick beeps a second.
  if (warning === 2) return { freq: 1080, on: t * 10 - Math.floor(t * 10) < 0.5 };
  // Looked at: one low chirp a second.
  if (warning === 1) return { freq: 640, on: t - Math.floor(t) < 0.14 };
  if (state === 2) return { freq: 1550, on: true };
  if (state === 1) return { freq: 820, on: t * 4 - Math.floor(t * 4) < 0.45 };
  return { freq: 820, on: false };
}

const LEVEL = 0.05;

export class LockTone {
  private osc: OscillatorNode;
  private gain: GainNode;
  private t = 0;

  constructor(private bus: Bus) {
    const ctx = bus.ctx;
    this.osc = ctx.createOscillator();
    this.osc.type = 'square';
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    // Through a low-pass so the square wave is a tone, not a buzz.
    const soft = ctx.createBiquadFilter();
    soft.type = 'lowpass';
    soft.frequency.value = 2600;
    this.osc.connect(soft).connect(this.gain).connect(bus.dry);
    this.soft = soft;
    this.osc.start();
  }

  private soft: BiquadFilterNode;

  update(state: 0 | 1 | 2, warning: 0 | 1 | 2 | 3, dt: number): void {
    this.t += dt;
    const tone = lockToneAt(state, warning, this.t);
    const now = this.bus.ctx.currentTime;
    this.osc.frequency.setTargetAtTime(tone.freq, now, 0.005);
    this.gain.gain.setTargetAtTime(tone.on ? LEVEL : 0, now, 0.008);
  }

  dispose(): void {
    try { this.osc.stop(); } catch { /* already stopped */ }
    this.osc.disconnect();
    this.soft.disconnect();
    this.gain.disconnect();
  }
}
