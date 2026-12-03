import { Chain, type Bus } from './chain';
import { dopplerFactor, placement, type Listener, type Profile } from './spatial';

/** A jetpack flyer for the audio: where they are, how they move, and the pack's thrust (shared JetThrust, 0 off). */
export interface JetpackSound {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  thrust: number;
}

/** Loop length (s). The tail is cross-faded into the head, so the loop has no seam. */
const LOOP = 2;
const FADE = 0.05;

/**
 * Fills one channel with a small rocket's roar: low-passed noise for the body of the burn, a brighter hiss over it, a
 * flutter of combustion near 60 Hz and an irregular crackle. Synthesised, so there's no recording to license. Seeded,
 * the same every load. Pure: tests check it loops cleanly and stays in range.
 */
export function jetpackRoar(rate: number): Float32Array {
  const n = Math.round(rate * LOOP);
  const fade = Math.round(rate * FADE);
  const raw = new Float32Array(n + fade);
  let seed = 7654321;
  const rand = (): number => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff - 0.5;
  };
  let low = 0;
  let mid = 0;
  let pop = 0;
  // One-pole filters at roughly 250 Hz (the rumble) and 2.5 kHz (the hiss), whatever the sample rate.
  const kLow = 1 - Math.exp((-2 * Math.PI * 250) / rate);
  const kMid = 1 - Math.exp((-2 * Math.PI * 2500) / rate);
  for (let i = 0; i < raw.length; i++) {
    const t = i / rate;
    const w = rand();
    low += (w - low) * kLow;
    mid += (w - mid) * kMid;
    // Crackle: a rare spike that rings off quickly.
    if (rand() > 0.4985) pop = rand() * 2.2;
    pop *= 0.93;
    const flutter = 0.8 + 0.2 * Math.sin(2 * Math.PI * 61 * t) * Math.sin(2 * Math.PI * 7 * t);
    raw[i] = (low * 3.2 + (w - mid) * 0.25 + mid * 0.8) * flutter + pop * 0.3;
  }
  const out = raw.slice(0, n);
  // The samples past the loop's end fade out over its first ones as those fade in: the wrap is continuous.
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    out[i] = raw[i]! * k + raw[n + i]! * (1 - k);
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]!));
  if (peak > 0) for (let i = 0; i < n; i++) out[i]! /= peak * 1.1;
  return out;
}

/** A pack's burn carries further than a drone and less than an engine at full chat. */
const PROFILE: Profile = { ref: 12, echo: 0.3, delay: false };
/** Heard no further than this (m), and at most this many at once. */
const RANGE = 140;
const MAX_VOICES = 4;

/** Level, brightness (low-pass, Hz) and pitch for each JetThrust: off, hover, climbing or moving, boost. Pure, for tests. */
export function roarTone(thrust: number): { level: number; bright: number; rate: number } {
  if (thrust >= 3) return { level: 1, bright: 5200, rate: 1.12 };
  if (thrust === 2) return { level: 0.75, bright: 2600, rate: 1 };
  if (thrust === 1) return { level: 0.45, bright: 1200, rate: 0.9 };
  return { level: 0, bright: 600, rate: 0.85 };
}

class Voice {
  private readonly chain: Chain;
  private readonly src: AudioBufferSourceNode;
  private readonly tone: BiquadFilterNode;
  private readonly gain: GainNode;

  constructor(private readonly bus: Bus, buffer: AudioBuffer, id: number) {
    const ctx = bus.ctx;
    this.chain = new Chain(bus, PROFILE.echo);
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.frequency.value = 600;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.src = ctx.createBufferSource();
    this.src.buffer = buffer;
    this.src.loop = true;
    this.src.start(0, (id * 0.41) % LOOP);
    this.src.connect(this.tone).connect(this.gain).connect(this.chain.input);
  }

  update(s: JetpackSound, listener: Listener): void {
    const t = this.bus.ctx.currentTime;
    this.chain.place(placement(listener, s, PROFILE), 1, 0.08);
    const tone = roarTone(s.thrust);
    const lx = listener.x - s.x;
    const lz = listener.z - s.z;
    const dist = Math.hypot(lx, lz);
    const closing = dist < 0.5 ? 0 : (s.vx * lx + s.vz * lz) / dist;
    // Lighting is quick and dying a touch slower, like the flame (jetpack-view.ts).
    this.gain.gain.setTargetAtTime(tone.level * 0.9, t, tone.level > 0 ? 0.06 : 0.12);
    this.tone.frequency.setTargetAtTime(tone.bright, t, 0.1);
    this.src.playbackRate.setTargetAtTime(tone.rate * dopplerFactor(closing), t, 0.15);
  }

  release(): void {
    this.gain.gain.setTargetAtTime(0, this.bus.ctx.currentTime, 0.12);
    setTimeout(() => this.dispose(), 800);
  }

  dispose(): void {
    try { this.src.stop(); } catch { /* already stopped */ }
    this.src.disconnect();
    this.tone.disconnect();
    this.gain.disconnect();
    this.chain.dispose();
  }
}

/** The nearest burning jetpacks' roar, positioned on each flyer. A pack that isn't burning has no voice. */
export class JetpackSounds {
  private readonly voices = new Map<number, Voice>();
  private buffer: AudioBuffer | null = null;

  constructor(private readonly bus: Bus) {}

  private loop(): AudioBuffer {
    if (!this.buffer) {
      const ctx = this.bus.ctx;
      const b = ctx.createBuffer(1, Math.round(ctx.sampleRate * LOOP), ctx.sampleRate);
      b.copyToChannel(jetpackRoar(ctx.sampleRate) as Float32Array<ArrayBuffer>, 0);
      this.buffer = b;
    }
    return this.buffer;
  }

  update(flyers: readonly JetpackSound[], listener: Listener): void {
    const near = flyers
      .filter((s) => s.thrust > 0)
      .map((s) => ({ s, r: Math.hypot(s.x - listener.x, s.y - listener.y, s.z - listener.z) }))
      .filter((x) => x.r < RANGE)
      .sort((a, b) => a.r - b.r)
      .slice(0, MAX_VOICES);
    const keep = new Set(near.map((x) => x.s.id));
    for (const [id, v] of this.voices) {
      if (keep.has(id)) continue;
      v.release();
      this.voices.delete(id);
    }
    for (const { s } of near) {
      let v = this.voices.get(s.id);
      if (!v) {
        v = new Voice(this.bus, this.loop(), s.id);
        this.voices.set(s.id, v);
      }
      v.update(s, listener);
    }
  }

  /** Voices playing now, for tests. */
  get playing(): number {
    return this.voices.size;
  }

  dispose(): void {
    for (const v of this.voices.values()) v.dispose();
    this.voices.clear();
  }
}
