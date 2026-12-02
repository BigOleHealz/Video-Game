import { Chain, type Bus } from './chain';
import type { SoundBank } from './sound-bank';
import { dopplerFactor, placement, PROFILES, type Listener } from './spatial';

/** A jet for the audio: where it is, how it moves, and what its engine is doing. */
export interface JetSound {
  id: number;
  x: number;
  y: number;
  z: number;
  /** Velocity (m/s), for the doppler shift of a fly-by. */
  vx: number;
  vy: number;
  vz: number;
  /** Throttle 0..1 (in the hover the engine follows the stick, so this is its power there too). */
  throttle: number;
  /** How far the nozzle is turned down for the hover, 0 (aft) .. 1 (straight down, lift fan open). */
  nozzle: number;
  /** Someone is at the controls (the engine idles), or the throttle is open. False for a parked or wrecked jet. */
  running: boolean;
  /** The listener is flying it: no doppler shift on their own engine. */
  own?: boolean;
}

/** The recordings: the F-35B's own roar, a turbine's whine, and a fighter's afterburner pass for the burner's rumble. */
export const JET_SOUNDS = ['jet-f35', 'jet-whine', 'jet-roar'] as const;
const MAX_JETS = 2;
/** Heard from this far (m): a fighter carries right across the bay. */
const RANGE = 1200;

/** Level by range: the roar stays loud a long way out, then falls to a distant rumble. Pure, for tests. */
export function jetLevel(d: number): number {
  if (d >= RANGE) return 0;
  return Math.min(1, 60 / Math.max(60, d)) ** 0.8 * (1 - d / RANGE) ** 0.6;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How loud each layer plays (0..1) and how fast (playback rate). */
export interface JetMix {
  roar: number;
  whine: number;
  burner: number;
  roarRate: number;
  whineRate: number;
  /** The low-pass on the roar (Hz): a spooled-down engine is a dull hum, full power is bright and tearing. */
  tone: number;
}

/**
 * The engine's mix for a throttle and nozzle. Idle is mostly turbine whine under a soft hum; the roar rises with the
 * throttle; the afterburner's rumble comes in over the last fifth of the throttle, wing-borne only (the F-35B has no
 * burner in the hover, where the lift fan's roar is the jet at full power instead). Pure, for tests.
 */
export function jetMix(throttle: number, nozzle: number, running: boolean): JetMix {
  if (!running) return { roar: 0, whine: 0, burner: 0, roarRate: 0.7, whineRate: 0.7, tone: 800 };
  const t = Math.max(0, Math.min(1, throttle));
  const hover = Math.max(0, Math.min(1, nozzle));
  // In the hover the lift fan and the turned-down nozzle roar together: louder and heavier for the same throttle.
  const power = Math.min(1, t * (1 + 0.35 * hover));
  return {
    roar: 0.22 + 0.78 * power,
    whine: 0.55 * (1 - power) + 0.18,
    burner: smooth(0.8, 1, t) * (1 - hover),
    roarRate: 0.8 + 0.24 * power,
    whineRate: 0.85 + 0.35 * power,
    tone: 1500 + 16000 * power ** 1.5,
  };
}

/** Closing speed of a moving source on the listener (m/s, positive when it comes toward them). Pure, for tests. */
export function closingSpeed(listener: Listener, s: Pick<JetSound, 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz'>): number {
  const lx = listener.x - s.x;
  const ly = listener.y - s.y;
  const lz = listener.z - s.z;
  const d = Math.hypot(lx, ly, lz);
  return d < 0.5 ? 0 : (s.vx * lx + s.vy * ly + s.vz * lz) / d;
}

class Layer {
  readonly src: AudioBufferSourceNode;
  readonly gain: GainNode;

  constructor(ctx: AudioContext, buffer: AudioBuffer, offset: number, out: AudioNode) {
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.src = ctx.createBufferSource();
    this.src.buffer = buffer;
    this.src.loop = true;
    this.src.start(0, offset % buffer.duration);
    this.src.connect(this.gain).connect(out);
  }

  set(level: number, rate: number, t: number): void {
    this.gain.gain.setTargetAtTime(level, t, 0.15);
    this.src.playbackRate.setTargetAtTime(rate, t, 0.25);
  }

  dispose(): void {
    try { this.src.stop(); } catch { /* already stopped */ }
    this.src.disconnect();
    this.gain.disconnect();
  }
}

class Jet {
  private chain: Chain;
  private tone: BiquadFilterNode;
  private roar: Layer;
  private whine: Layer;
  private burner: Layer;

  constructor(private bus: Bus, buffers: { roar: AudioBuffer; whine: AudioBuffer; burner: AudioBuffer }, id: number) {
    const ctx = bus.ctx;
    this.chain = new Chain(bus, PROFILES.jet.echo);
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.frequency.value = 2000;
    this.tone.connect(this.chain.input);
    this.roar = new Layer(ctx, buffers.roar, id * 0.83, this.tone);
    this.whine = new Layer(ctx, buffers.whine, id * 0.41, this.chain.input);
    this.burner = new Layer(ctx, buffers.burner, id * 1.7, this.chain.input);
  }

  update(j: JetSound, listener: Listener, gains: { roar: number; whine: number; burner: number }): void {
    const t = this.bus.ctx.currentTime;
    const p = placement(listener, j, PROFILES.jet);
    this.chain.place(p, jetLevel(p.distance), 0.08);
    const mix = jetMix(j.throttle, j.nozzle, j.running);
    const doppler = j.own ? 1 : dopplerFactor(closingSpeed(listener, j));
    this.roar.set(mix.roar * gains.roar, mix.roarRate * doppler, t);
    this.whine.set(mix.whine * gains.whine * 0.6, mix.whineRate * doppler, t);
    // The burner's rumble: the pass recording slowed down, a deep crackling roar under the engine.
    this.burner.set(mix.burner * gains.burner * 0.9, 0.72 * doppler, t);
    this.tone.frequency.setTargetAtTime(mix.tone, t, 0.2);
  }

  release(): void {
    this.chain.input.gain.setTargetAtTime(0, this.bus.ctx.currentTime, 0.4);
    setTimeout(() => this.dispose(), 2000);
  }

  dispose(): void {
    this.roar.dispose();
    this.whine.dispose();
    this.burner.dispose();
    this.tone.disconnect();
    this.chain.dispose();
  }
}

/** The F-35B's engine: the nearest jets, each a mix of its roar, its whine and its afterburner, doppler-shifted. */
export class JetSounds {
  private jets = new Map<number, Jet>();
  private requested = false;

  constructor(private bus: Bus, private bank: SoundBank) {}

  get active(): number {
    return this.jets.size;
  }

  update(jets: readonly JetSound[], listener: Listener): void {
    // Loaded the first time a running jet is within earshot: only the military base has one, parked with its engine off.
    if (!this.requested && jets.some((j) => j.running && Math.hypot(j.x - listener.x, j.z - listener.z) < RANGE)) {
      this.requested = true;
      void this.bank.load(JET_SOUNDS);
    }
    const roar = this.bank.loop('jet-f35');
    const whine = this.bank.loop('jet-whine');
    const burner = this.bank.loop('jet-roar');
    if (!roar || !whine || !burner) return;
    const near = jets
      .map((j) => ({ j, d: Math.hypot(j.x - listener.x, j.y - listener.y, j.z - listener.z) }))
      .filter((x) => x.d < RANGE)
      .sort((a, b) => a.d - b.d)
      .slice(0, MAX_JETS);
    const keep = new Set(near.map((x) => x.j.id));
    for (const [id, jet] of this.jets) {
      if (!keep.has(id)) {
        jet.release();
        this.jets.delete(id);
      }
    }
    const gains = { roar: this.bank.gain('jet-f35'), whine: this.bank.gain('jet-whine'), burner: this.bank.gain('jet-roar') };
    for (const { j } of near) {
      let jet = this.jets.get(j.id);
      if (!jet) {
        jet = new Jet(this.bus, { roar, whine, burner }, j.id);
        this.jets.set(j.id, jet);
      }
      jet.update(j, listener, gains);
    }
  }

  dispose(): void {
    for (const j of this.jets.values()) j.dispose();
    this.jets.clear();
  }
}
