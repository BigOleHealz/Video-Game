import type { Bus } from './chain';

/**
 * The cockpit's tones: the seeker's growl while it acquires (short low beeps), a steady high tone once it's locked,
 * and the fast warble of a missile coming at us, which wins over both. Not positional: it's in the pilot's helmet.
 */

/** The tone at time `t` (s): its pitch (Hz) and whether it sounds. Pure, for tests. */
export function lockToneAt(state: 0 | 1 | 2, incoming: boolean, t: number): { freq: number; on: boolean } {
  if (incoming) {
    // Two pitches, eight changes a second.
    const half = Math.floor(t * 8) % 2;
    return { freq: half ? 1250 : 950, on: true };
  }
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

  update(state: 0 | 1 | 2, incoming: boolean, dt: number): void {
    this.t += dt;
    const tone = lockToneAt(state, incoming, this.t);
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
