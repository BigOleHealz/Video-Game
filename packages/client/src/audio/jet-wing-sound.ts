import { Chain, type Bus } from './chain';
import { dopplerFactor, placement, type Listener, type Profile } from './spatial';

/** A jet wing for the audio: where it is, how it moves, its throttle, and whether the listener is wearing it. */
export interface JetWingSound {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** 0..1 thrust; the turbines idle at 0. */
  throttle: number;
  /** The listener wears it: a steady, centred, quieter whine behind the head. */
  own?: boolean;
}

/** Loop length (s). Every whine partial is a whole number of cycles in it, and the roar is crossfaded, so it has no seam. */
const LOOP = 2;
/** The four turbines' whine (Hz), a little out of tune with each other: the beating is what makes four engines sound like four. */
const WHINE_HZ = [1480, 1486.5, 1474, 1491] as const;

/**
 * Fills one channel with four micro turbines: each a whine (a fundamental and a few harmonics, the compressor's blade
 * pass) over the rush of the exhaust (broadband noise, low-passed into a roar). Synthesised, so there's no recording
 * to license. Pure: tests check it loops cleanly and stays in range.
 */
export function turbineWhine(rate: number): Float32Array {
  const n = Math.round(rate * LOOP);
  const fade = Math.round(rate * 0.08);
  const out = new Float32Array(n);
  let seed = 424242;
  const rand = (): number => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff - 0.5;
  };
  // The roar: noise through two one-pole low-passes, made `fade` samples long past the loop so its tail can be crossfaded into its head.
  const roar = new Float32Array(n + fade);
  let a = 0;
  let b = 0;
  let hiss = 0;
  for (let i = 0; i < roar.length; i++) {
    const r = rand();
    a += (r - a) * 0.12;
    b += (a - b) * 0.2;
    hiss = hiss * 0.5 + r * 0.5;
    roar[i] = b * 2.4 + hiss * 0.18;
  }
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    roar[i] = roar[i]! * k + roar[n + i]! * (1 - k);
  }
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let s = 0;
    for (let m = 0; m < WHINE_HZ.length; m++) {
      const f = WHINE_HZ[m]!;
      s += Math.sin(2 * Math.PI * f * t + m) + 0.45 * Math.sin(2 * Math.PI * f * 2 * t + m * 2) + 0.2 * Math.sin(2 * Math.PI * f * 3 * t + m * 3);
      // A lower hum from the shaft, at a quarter of the blade pass.
      s += 0.35 * Math.sin(2 * Math.PI * (f / 4) * t + m);
    }
    out[i] = s * 0.06 + roar[i]!;
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]!));
  if (peak > 0) for (let i = 0; i < n; i++) out[i]! /= peak * 1.1;
  return out;
}

/** How a jet wing carries: four small but very loud turbines, heard a long way off. */
const PROFILE: Profile = { ref: 22, echo: 0.3, delay: true };
/** Heard no further than this (m), and at most this many at once. */
const RANGE = 260;
const MAX_VOICES = 3;
/** The wearer's own: a steady level behind the helmet. */
const OWN_LEVEL = 0.32;

/** Pitch rises with the turbines' speed: an idle at 0 throttle, full at 1. */
export function whineRate(throttle: number): number {
  const t = Math.min(1, Math.max(0, throttle));
  return 0.62 + 0.5 * t;
}

/** Loudness with throttle: idling turbines are quieter but never silent. */
export function whineLevel(throttle: number): number {
  const t = Math.min(1, Math.max(0, throttle));
  return 0.4 + 0.6 * t;
}

class Voice {
  private chain: Chain;
  private src: AudioBufferSourceNode;
  private gain: GainNode;

  constructor(private bus: Bus, buffer: AudioBuffer, id: number) {
    const ctx = bus.ctx;
    this.chain = new Chain(bus, PROFILE.echo);
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.src = ctx.createBufferSource();
    this.src.buffer = buffer;
    this.src.loop = true;
    this.src.playbackRate.value = whineRate(0);
    this.src.start(0, (id * 0.37) % LOOP);
    this.src.connect(this.gain).connect(this.chain.input);
  }

  update(w: JetWingSound, listener: Listener, gain: number): void {
    const t = this.bus.ctx.currentTime;
    if (w.own) {
      this.chain.place({ gain: 1, pan: 0, distance: 0, air: 12000, wet: 0, delay: 0 }, 1, 0.1);
      this.gain.gain.setTargetAtTime(OWN_LEVEL * whineLevel(w.throttle) * gain, t, 0.15);
      this.src.playbackRate.setTargetAtTime(whineRate(w.throttle), t, 0.35);
      return;
    }
    this.chain.place(placement(listener, w, PROFILE), 1, 0.08);
    const lx = listener.x - w.x;
    const ly = listener.y - w.y;
    const lz = listener.z - w.z;
    const dist = Math.hypot(lx, ly, lz);
    const closing = dist < 0.5 ? 0 : (w.vx * lx + w.vy * ly + w.vz * lz) / dist;
    this.gain.gain.setTargetAtTime(whineLevel(w.throttle) * gain, t, 0.15);
    this.src.playbackRate.setTargetAtTime(whineRate(w.throttle) * dopplerFactor(closing), t, 0.15);
  }

  release(): void {
    // Spooling down: the whine falls in pitch as it fades.
    const t = this.bus.ctx.currentTime;
    this.gain.gain.setTargetAtTime(0, t, 0.5);
    this.src.playbackRate.setTargetAtTime(0.35, t, 0.6);
    setTimeout(() => this.dispose(), 2500);
  }

  dispose(): void {
    try { this.src.stop(); } catch { /* already stopped */ }
    this.src.disconnect();
    this.gain.disconnect();
    this.chain.dispose();
  }
}

/** The nearest jet wings' turbines, positioned on each, and the wearer's own. */
export class JetWingSounds {
  private voices = new Map<number, Voice>();
  private buffer: AudioBuffer | null = null;

  constructor(private bus: Bus) {}

  private loop(): AudioBuffer {
    if (!this.buffer) {
      const ctx = this.bus.ctx;
      const b = ctx.createBuffer(1, Math.round(ctx.sampleRate * LOOP), ctx.sampleRate);
      b.copyToChannel(turbineWhine(ctx.sampleRate) as Float32Array<ArrayBuffer>, 0);
      this.buffer = b;
    }
    return this.buffer;
  }

  update(wings: readonly JetWingSound[], listener: Listener, gain = 1): void {
    const near = wings
      .map((w) => ({ w, r: w.own ? -1 : Math.hypot(w.x - listener.x, w.y - listener.y, w.z - listener.z) }))
      .filter((x) => x.r < RANGE)
      .sort((a, b) => a.r - b.r)
      .slice(0, MAX_VOICES);
    const keep = new Set(near.map((x) => x.w.id));
    for (const [id, v] of this.voices) {
      if (keep.has(id)) continue;
      v.release();
      this.voices.delete(id);
    }
    for (const { w } of near) {
      let v = this.voices.get(w.id);
      if (!v) {
        v = new Voice(this.bus, this.loop(), w.id);
        this.voices.set(w.id, v);
      }
      v.update(w, listener, gain);
    }
  }

  dispose(): void {
    for (const v of this.voices.values()) v.dispose();
    this.voices.clear();
  }
}
