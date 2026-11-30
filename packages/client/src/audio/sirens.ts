import { Chain, type Bus } from './chain';
import type { CarSound } from './engines';
import { closingSpeed, dopplerFactor, placement, type Listener, type Profile } from './spatial';

/** Sirens carry: a horn driver built to be heard blocks away. */
export const SIREN_PROFILE: Profile = { ref: 45, echo: 0.9, delay: false };
/** Sirens voiced at once (the nearest), and how far they reach. */
const MAX_SIRENS = 2;
const RANGE = 170;

/** The classic US electronic siren: a slow wail, and a fast yelp up close. Frequencies in Hz. */
const WAIL = { low: 650, high: 1450, period: 4.2 };
const YELP = { low: 700, high: 1500, period: 0.32 };
/** Switch to the yelp when this close (the way crews do at junctions and on a tail). */
const YELP_RANGE = 28;

/**
 * Siren pitch at time `t` seconds into a pattern: a rise-and-fall sweep (the rise slower than the
 * fall, as a motor-driven siren winds up). Pure, for tests.
 */
export function sirenPitch(t: number, yelp: boolean): number {
  const p = yelp ? YELP : WAIL;
  const phase = (((t / p.period) % 1) + 1) % 1;
  const rise = 0.62;
  const k = phase < rise ? phase / rise : 1 - (phase - rise) / (1 - rise);
  // Ease so it lingers near the top like a real wail.
  const s = Math.sin((k * Math.PI) / 2);
  return p.low + (p.high - p.low) * s;
}

class SirenVoice {
  private chain: Chain;
  private oscs: OscillatorNode[];
  private tone: BiquadFilterNode;
  private shaper: WaveShaperNode;
  private gain: GainNode;
  /** Each car's pattern starts at its own point, so two cruisers don't wail in lockstep. */
  private offset: number;

  constructor(private bus: Bus, readonly id: number) {
    const ctx = bus.ctx;
    this.chain = new Chain(bus, SIREN_PROFILE.echo);
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    // Two detuned square waves through a horn-like band-pass and a little drive.
    this.oscs = [0, 7].map((detune) => {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.detune.value = detune;
      return o;
    });
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'bandpass';
    this.tone.Q.value = 0.9;
    this.shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(((i / 127.5) - 1) * 2.2);
    this.shaper.curve = curve;
    for (const o of this.oscs) o.connect(this.tone);
    this.tone.connect(this.shaper).connect(this.gain).connect(this.chain.input);
    for (const o of this.oscs) o.start();
    this.offset = (id * 0.7381) % 5;
    this.gain.gain.setTargetAtTime(0.16, ctx.currentTime, 0.15);
  }

  update(car: CarSound, listener: Listener): void {
    const ctx = this.bus.ctx;
    const p = placement(listener, { x: car.x, y: 1.2, z: car.z }, SIREN_PROFILE);
    this.chain.place(p, 1, 0.05);
    const vx = -Math.sin(car.yaw) * car.speed;
    const vz = -Math.cos(car.yaw) * car.speed;
    const doppler = dopplerFactor(closingSpeed(listener, car, vx, vz));
    const f = sirenPitch(ctx.currentTime + this.offset, p.distance < YELP_RANGE) * doppler;
    for (const o of this.oscs) o.frequency.setTargetAtTime(f, ctx.currentTime, 0.015);
    this.tone.frequency.setTargetAtTime(f * 1.6, ctx.currentTime, 0.02);
  }

  dispose(): void {
    for (const o of this.oscs) {
      try { o.stop(); } catch { /* already stopped */ }
      o.disconnect();
    }
    this.tone.disconnect();
    this.shaper.disconnect();
    this.gain.disconnect();
    this.chain.dispose();
  }
}

/** Synthesised sirens for the nearest police cars with their lights on (no recordings needed). */
export class SirenSounds {
  private voices = new Map<number, SirenVoice>();

  constructor(private bus: Bus) {}

  get active(): number {
    return this.voices.size;
  }

  update(cars: readonly CarSound[], listener: Listener): void {
    const near = cars
      .filter((c) => c.siren && !c.wrecked)
      .map((c) => ({ c, d: Math.hypot(c.x - listener.x, c.z - listener.z) }))
      .filter((e) => e.d < RANGE)
      .sort((a, b) => a.d - b.d)
      .slice(0, MAX_SIRENS);
    const keep = new Set(near.map((e) => e.c.id));
    for (const [id, voice] of this.voices) {
      if (keep.has(id)) continue;
      voice.dispose();
      this.voices.delete(id);
    }
    for (const { c } of near) {
      let voice = this.voices.get(c.id);
      if (!voice) {
        voice = new SirenVoice(this.bus, c.id);
        this.voices.set(c.id, voice);
      }
      voice.update(c, listener);
    }
  }

  dispose(): void {
    for (const v of this.voices.values()) v.dispose();
    this.voices.clear();
  }
}
