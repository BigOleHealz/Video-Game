import { Chain, type Bus } from './chain';
import type { SoundBank } from './sound-bank';
import { dopplerFactor, placement, type Listener, type Profile } from './spatial';

/** A jetpack flyer for the audio: where they are, how they move, and the pack's thrust (shared JetThrust, 0 off). */
export interface JetpackSound {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy?: number;
  vz: number;
  thrust: number;
  /** The listener is the one flying it: no doppler on their own pack. */
  own?: boolean;
}

/** Loop length (s). The tail is cross-faded into the head, so the loop has no seam. */
const LOOP = 2;
const FADE = 0.05;

/**
 * Fills one channel with a small rocket's roar (now the hiss layer, and the whole sound until the recordings land): low-passed noise for the body of the burn, a brighter hiss over it, a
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

/** A pack's burn: loud, and carries well down a street. */
const PROFILE: Profile = { ref: 18, echo: 0.45, delay: false };
/** Heard no further than this (m), and at most this many at once. */
const RANGE = 220;
const MAX_VOICES = 4;

/**
 * The recordings layered into the burn (all CC0 and already credited in assets/audio/sfx/CREDITS.md): a real flame jet's
 * roar for the body of the burn, a fighter's afterburner pass pitched down for the rumble under it, and the
 * flamethrower's catch and sputter for lighting and cutting out. The synthesised loop above gives the nozzle's hiss.
 */
export const JETPACK_SOUNDS = ['flamethrower', 'jet-roar', 'flame-ignite', 'flame-tail'] as const;

/** Level, brightness (low-pass, Hz) and pitch for each JetThrust: off, hover, climbing or moving, boost. Pure, for tests. */
export function roarTone(thrust: number): { level: number; bright: number; rate: number } {
  if (thrust >= 3) return { level: 1, bright: 9000, rate: 1.08 };
  if (thrust === 2) return { level: 0.78, bright: 6000, rate: 1 };
  if (thrust === 1) return { level: 0.55, bright: 3800, rate: 0.9 };
  return { level: 0, bright: 1500, rate: 0.8 };
}

/**
 * The three layers' levels and pitches for a JetThrust. The hover is a steady burn with little rumble; pushing the pack
 * opens it up, and the boost brings in the afterburner's low end. Pure, for tests.
 */
export function thrustMix(thrust: number): { body: number; bodyRate: number; rumble: number; rumbleRate: number; rumbleTone: number; hiss: number; hissRate: number } {
  const t = roarTone(thrust);
  const boost = thrust >= 3 ? 1 : 0;
  return {
    body: t.level,
    bodyRate: 0.72 * t.rate,
    rumble: thrust <= 0 ? 0 : 0.22 + 0.25 * (thrust - 1) + 0.25 * boost,
    rumbleRate: 0.62 + 0.08 * thrust,
    rumbleTone: 380 + 220 * thrust,
    hiss: thrust <= 0 ? 0 : 0.16 + 0.07 * thrust,
    hissRate: 0.92 + 0.06 * thrust,
  };
}

/** How long a burn takes to spool up from lighting (s, time constant), and to die away after cutting out. */
const SPOOL_UP = 0.22;
const SPOOL_DOWN = 0.35;
/** Pitch a burn starts from, and falls to as it dies, as a share of its running pitch. */
const COLD_RATE = 0.55;

/** One looped layer: its source starts once its buffer is there (the recordings load the first time a pack burns). */
class Layer {
  src: AudioBufferSourceNode | null = null;
  readonly gain: GainNode;
  readonly filter: BiquadFilterNode;

  constructor(private readonly ctx: BaseAudioContext, out: AudioNode, type: BiquadFilterType, freq: number, private readonly offset: number) {
    this.filter = ctx.createBiquadFilter();
    this.filter.type = type;
    this.filter.frequency.value = freq;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.filter.connect(this.gain).connect(out);
  }

  /** Starts the loop on `buffer` once, at `rate`; true when it is playing. */
  ensure(buffer: AudioBuffer | null, rate: number): boolean {
    if (this.src) return true;
    if (!buffer) return false;
    this.src = this.ctx.createBufferSource();
    this.src.buffer = buffer;
    this.src.loop = true;
    this.src.playbackRate.value = rate;
    this.src.connect(this.filter);
    this.src.start(0, this.offset % buffer.duration);
    return true;
  }

  set(level: number, rate: number, t: number, attack: number, rateLag: number): void {
    this.gain.gain.setTargetAtTime(level, t, attack);
    this.src?.playbackRate.setTargetAtTime(rate, t, rateLag);
  }

  dispose(): void {
    try { this.src?.stop(); } catch { /* already stopped */ }
    this.src?.disconnect();
    this.filter.disconnect();
    this.gain.disconnect();
  }
}

class Voice {
  private readonly chain: Chain;
  private readonly body: Layer;
  private readonly rumble: Layer;
  private readonly hiss: Layer;
  /** The body runs on the synthesised loop until the flame recording has loaded, then crossfades over to it. */
  private readonly fallback: Layer;
  private lit = false;

  constructor(private readonly bus: Bus, private readonly bank: SoundBank | null, hissLoop: AudioBuffer, id: number) {
    const ctx = bus.ctx;
    this.chain = new Chain(bus, PROFILE.echo);
    this.body = new Layer(ctx, this.chain.input, 'lowpass', 1500, id * 0.73);
    this.rumble = new Layer(ctx, this.chain.input, 'lowpass', 500, id * 1.31);
    this.hiss = new Layer(ctx, this.chain.input, 'highpass', 2600, id * 0.41);
    this.fallback = new Layer(ctx, this.chain.input, 'lowpass', 1500, id * 0.41);
    this.hiss.ensure(hissLoop, COLD_RATE);
    this.fallback.ensure(hissLoop, COLD_RATE);
  }

  /** A one-shot through this voice's placement: the ignition's catch, the sputter as it cuts. */
  private shot(name: string, level: number, rate: number): void {
    const buffer = this.bank?.pick(name, Math.floor(this.bus.ctx.currentTime * 1000));
    if (!buffer) return;
    const ctx = this.bus.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = level * (this.bank?.gain(name) ?? 1);
    src.connect(g).connect(this.chain.input);
    src.onended = () => { src.disconnect(); g.disconnect(); };
    src.start();
  }

  update(s: JetpackSound, listener: Listener): void {
    const t = this.bus.ctx.currentTime;
    this.chain.place(placement(listener, s, PROFILE), 1, 0.08);
    const mix = thrustMix(s.thrust);
    const tone = roarTone(s.thrust);
    let doppler = 1;
    if (!s.own) {
      const lx = listener.x - s.x;
      const ly = listener.y - s.y;
      const lz = listener.z - s.z;
      const dist = Math.hypot(lx, ly, lz);
      doppler = dist < 0.5 ? 1 : dopplerFactor((s.vx * lx + (s.vy ?? 0) * ly + s.vz * lz) / dist);
    }
    if (!this.lit) {
      // Lighting: the catch of the flame, then the burn spools up from a low, rough pitch.
      this.lit = true;
      this.shot('flame-ignite', 0.55, 0.85);
    }
    const flame = this.bank ? this.body.ensure(this.bank.loop('flamethrower'), mix.bodyRate * COLD_RATE) : false;
    const deep = this.bank ? this.rumble.ensure(this.bank.loop('jet-roar'), mix.rumbleRate * COLD_RATE) : false;
    const gBody = this.bank?.gain('flamethrower') ?? 1;
    const gRumble = this.bank?.gain('jet-roar') ?? 1;
    // Quick to open up, a touch slower to settle back, like the flame (jetpack-view.ts).
    const attack = 0.09;
    this.body.filter.frequency.setTargetAtTime(tone.bright, t, 0.12);
    this.body.set(flame ? mix.body * 0.62 * gBody : 0, mix.bodyRate * doppler, t, attack, SPOOL_UP);
    this.fallback.filter.frequency.setTargetAtTime(tone.bright * 0.5, t, 0.12);
    this.fallback.set(flame ? 0 : mix.body * 0.85, tone.rate * doppler, t, flame ? 0.25 : attack, SPOOL_UP);
    this.rumble.filter.frequency.setTargetAtTime(mix.rumbleTone, t, 0.15);
    this.rumble.set(deep ? mix.rumble * 0.7 * gRumble : 0, mix.rumbleRate * doppler, t, 0.15, SPOOL_UP * 1.5);
    this.hiss.set(mix.hiss, mix.hissRate * doppler, t, attack, SPOOL_UP);
  }

  release(): void {
    // Cutting out: a sputter, and the burn falls in pitch as it dies.
    const t = this.bus.ctx.currentTime;
    this.shot('flame-tail', 0.5, 0.9);
    for (const l of [this.body, this.rumble, this.hiss, this.fallback]) {
      l.gain.gain.setTargetAtTime(0, t, SPOOL_DOWN);
      l.src?.playbackRate.setTargetAtTime((l.src.playbackRate.value || 1) * COLD_RATE, t, SPOOL_DOWN * 1.4);
    }
    setTimeout(() => this.dispose(), 2200);
  }

  dispose(): void {
    for (const l of [this.body, this.rumble, this.hiss, this.fallback]) l.dispose();
    this.chain.dispose();
  }
}

/** The nearest burning jetpacks' roar, positioned on each flyer. A pack that isn't burning has no voice. */
export class JetpackSounds {
  private readonly voices = new Map<number, Voice>();
  private buffer: AudioBuffer | null = null;
  private asked = false;

  constructor(private readonly bus: Bus, private readonly bank: SoundBank | null = null) {}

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
    // The recordings load the first time anyone's pack is heard; the synthesised burn covers until then.
    if (near.length && this.bank && !this.asked) {
      this.asked = true;
      void this.bank.load(JETPACK_SOUNDS);
    }
    const keep = new Set(near.map((x) => x.s.id));
    for (const [id, v] of this.voices) {
      if (keep.has(id)) continue;
      v.release();
      this.voices.delete(id);
    }
    for (const { s } of near) {
      let v = this.voices.get(s.id);
      if (!v) {
        v = new Voice(this.bus, this.bank, this.loop(), s.id);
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
