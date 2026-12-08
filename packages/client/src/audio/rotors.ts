import { Chain, type Bus } from './chain';
import type { SoundBank } from './sound-bank';
import { dopplerFactor, placement, PROFILES, type Listener } from './spatial';

/** A helicopter for the audio: where it is, and whether its rotor is turning. */
export interface RotorSound {
  id: number;
  x: number;
  y: number;
  z: number;
  /** Shot down and on the ground: the rotor has stopped. */
  stopped: boolean;
  /** The rotor's speed, 0..1, when it's known (the military helicopters spool up and down); left out is flat out. */
  rpm?: number;
  /** A military helicopter (the Apache and the Black Hawk): the Sea Hawk recording and a turbine, instead of the police helicopter's loop. */
  military?: boolean;
  /** Velocity (m/s), for the doppler shift as it passes someone. */
  vx?: number;
  vy?: number;
  vz?: number;
  /** How hard the rotor is working, 0..1 (see rotorLoad): the blades slap harder under load. */
  load?: number;
  /** The listener is flying it: no doppler, and the turbine is right overhead. */
  own?: boolean;
}

/** The military helicopters' rotor, and the turbine that drives it, loaded the first time one is about. */
export const MILITARY_ROTOR = 'rotor-military';
/** How near a police helicopter must be for its rotor recording to be fetched (m). */
const POLICE_EARSHOT = 700;
export const HELI_TURBINE = 'heli-turbine';

/** A spooling rotor's level and pitch: it whines up from a slow chop to the full thud. Pure, for tests. */
export function rotorSpool(rpm: number | undefined): { level: number; rate: number } {
  if (rpm === undefined) return { level: 1, rate: 1 };
  const r = Math.max(0, Math.min(1, rpm));
  return { level: r < 0.05 ? 0 : 0.25 + 0.75 * r, rate: 0.45 + 0.55 * r };
}

/**
 * How hard a helicopter's rotor is working, 0..1, from how it moves: pulling collective to climb, the disc tilted
 * hard over (accelerating, braking, banking), and fast flight all load the blades, and a descent into its own wake
 * (blade-vortex interaction) is when the slap is loudest of all. A steady hover is about a third. Pure, for tests.
 */
export function rotorLoad(m: { vy: number; speed: number; tilt: number; top: number }): number {
  const climb = Math.max(0, m.vy) / 10;
  const settle = Math.min(1, Math.max(0, -m.vy) / 5) * Math.max(0, 1 - m.speed / 25);
  const tilt = Math.min(1, Math.abs(m.tilt) / 0.45);
  const fast = Math.min(1, Math.max(0, m.speed) / Math.max(1, m.top));
  return Math.max(0, Math.min(1, 0.32 + 0.4 * climb + 0.35 * settle + 0.25 * tilt + 0.2 * fast));
}

/** How a military helicopter's two layers play: the rotor's thud and slap, and the turbine's whine. */
export interface HeliMix {
  rotor: number;
  rotorRate: number;
  whine: number;
  whineRate: number;
  /** Boost (dB) of the blade slap's thump (~90 Hz) and its crack (~1.8 kHz): both rise with the load. */
  thump: number;
  crack: number;
}

/**
 * The mix for a rotor speed and load. Starting up, the turbine lights first and screams up on its own before the
 * blades get going, then the chop comes in under it and slows to the full-speed thud; the slap sharpens and thumps
 * harder as the collective comes up. Pure, for tests.
 */
export function heliMix(rpm: number, load: number, own = false): HeliMix {
  const r = Math.max(0, Math.min(1, rpm));
  const l = Math.max(0, Math.min(1, load));
  const spool = rotorSpool(r);
  // The turbine leads the rotor: it's at most of its pitch by half rotor speed.
  const turbine = r < 0.02 ? 0 : Math.min(1, r * 1.8);
  return {
    // The blades start as a slow, soft swish and only build to the full thud near speed.
    rotor: (r < 0.05 ? 0 : r ** 1.3) * (0.7 + 0.45 * l),
    rotorRate: spool.rate,
    // Loudest while spooling (nothing masks it yet), then a steady scream under the rotor; louder in the cockpit.
    whine: turbine === 0 ? 0 : (own ? 0.4 : 0.22) + 0.45 * (1 - r) * turbine,
    whineRate: 0.55 + 0.5 * turbine + 0.05 * l,
    thump: 9 * Math.max(0, l - 0.3),
    crack: 7 * Math.max(0, l - 0.35),
  };
}

const MAX_ROTORS = 2;
/** Heard from this far (m): a helicopter carries across the bay. */
const RANGE = 400;

/** Rotor level by range: full overhead, falling with distance but still a distant thud far out. Pure, for tests. */
export function rotorLevel(d: number): number {
  if (d >= RANGE) return 0;
  return Math.min(1, 40 / Math.max(40, d)) * (1 - d / RANGE) ** 0.5;
}

/** Closing speed (m/s, positive coming towards the listener) of a helicopter, in 3D. Pure, for tests. */
export function rotorClosing(listener: Listener, h: RotorSound): number {
  if (h.own || h.vx === undefined) return 0;
  const lx = listener.x - h.x;
  const ly = listener.y - h.y;
  const lz = listener.z - h.z;
  const d = Math.hypot(lx, ly, lz);
  return d < 0.5 ? 0 : ((h.vx ?? 0) * lx + (h.vy ?? 0) * ly + (h.vz ?? 0) * lz) / d;
}

interface Loop {
  src: AudioBufferSourceNode;
  gain: GainNode;
}

function loop(ctx: AudioContext, buffer: AudioBuffer, offset: number, out: AudioNode): Loop {
  const gain = ctx.createGain();
  gain.gain.value = 0;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  src.start(0, offset % buffer.duration);
  src.connect(gain).connect(out);
  return { src, gain };
}

class Rotor {
  private chain: Chain;
  private rotor: Loop;
  private turbine: Loop | null = null;
  /** The blade slap's thump and crack (military helicopters). */
  private thump: BiquadFilterNode | null = null;
  private crack: BiquadFilterNode | null = null;

  constructor(private bus: Bus, buffer: AudioBuffer, id: number, readonly military = false, turbine: AudioBuffer | null = null) {
    const ctx = bus.ctx;
    this.chain = new Chain(bus, PROFILES.rotor.echo);
    let out: AudioNode = this.chain.input;
    if (military) {
      this.thump = ctx.createBiquadFilter();
      this.thump.type = 'peaking';
      this.thump.frequency.value = 90;
      this.thump.Q.value = 1.1;
      this.crack = ctx.createBiquadFilter();
      this.crack.type = 'highshelf';
      this.crack.frequency.value = 1800;
      this.thump.connect(this.crack).connect(this.chain.input);
      out = this.thump;
    }
    this.rotor = loop(ctx, buffer, id * 0.37, out);
    if (turbine) this.turbine = loop(ctx, turbine, id * 0.61, this.chain.input);
  }

  /** Whether this voice has the turbine layer. */
  get whines(): boolean {
    return !!this.turbine;
  }

  update(h: RotorSound, listener: Listener, gain: number, turbineGain: number): void {
    const t = this.bus.ctx.currentTime;
    const p = placement(listener, h, PROFILES.rotor);
    this.chain.place(p, 1, 0.1);
    const doppler = dopplerFactor(rotorClosing(listener, h));
    const level = h.stopped ? 0 : rotorLevel(p.distance) * gain;
    if (this.military) {
      const mix = heliMix(h.rpm ?? 1, h.load ?? 0.32, !!h.own);
      this.rotor.gain.gain.setTargetAtTime(level * mix.rotor, t, 0.3);
      this.rotor.src.playbackRate.setTargetAtTime(mix.rotorRate * doppler, t, 0.4);
      this.thump!.gain.setTargetAtTime(mix.thump, t, 0.25);
      this.crack!.gain.setTargetAtTime(mix.crack, t, 0.25);
      if (this.turbine) {
        // The turbine is a small source: it fades with distance faster than the rotor's thud.
        const near = Math.min(1, 30 / Math.max(30, p.distance));
        this.turbine.gain.gain.setTargetAtTime(h.stopped ? 0 : level * mix.whine * turbineGain * near, t, 0.3);
        this.turbine.src.playbackRate.setTargetAtTime(mix.whineRate * doppler, t, 0.5);
      }
      return;
    }
    const spool = rotorSpool(h.rpm);
    this.rotor.gain.gain.setTargetAtTime(level * spool.level, t, 0.3);
    this.rotor.src.playbackRate.setTargetAtTime(spool.rate * doppler, t, 0.4);
  }

  release(): void {
    this.chain.input.gain.setTargetAtTime(0, this.bus.ctx.currentTime, 0.4);
    setTimeout(() => this.dispose(), 2000);
  }

  dispose(): void {
    for (const l of [this.rotor, ...(this.turbine ? [this.turbine] : [])]) {
      try { l.src.stop(); } catch { /* already stopped */ }
      l.src.disconnect();
      l.gain.disconnect();
    }
    this.thump?.disconnect();
    this.crack?.disconnect();
    this.chain.dispose();
  }
}

/** How near a military helicopter must come before its recordings download (m). */
const MILITARY_EARSHOT = 250;

/** The thud of the nearest helicopters' rotors: the police helicopter's loop, and the military helicopters' rotor and turbine. */
export class RotorSounds {
  private rotors = new Map<number, Rotor>();
  private requested = false;

  constructor(private bus: Bus, private bank: SoundBank) {}

  get active(): number {
    return this.rotors.size;
  }

  private policeAsked = false;

  update(helis: readonly RotorSound[], listener: Listener): void {
    // Every room has the base's helicopters: their recordings download once one is within earshot, not at the spawn.
    if (!this.requested && helis.some((h) => h.military && Math.hypot(h.x - listener.x, h.z - listener.z) < MILITARY_EARSHOT)) {
      this.requested = true;
      void this.bank.load([MILITARY_ROTOR, HELI_TURBINE]);
    }
    if (!this.policeAsked && helis.some((h) => !h.military && Math.hypot(h.x - listener.x, h.z - listener.z) < POLICE_EARSHOT)) {
      this.policeAsked = true;
      void this.bank.load(['rotor']);
    }
    // Each kind waits only for its own recording: the military helicopters must not wait on the police loop, which only
    // downloads once a police helicopter is about (4 stars), or the Apache and the Black Hawk fly silent.
    const police = this.bank.loop('rotor');
    const military = this.bank.loop(MILITARY_ROTOR);
    const turbine = this.bank.loop(HELI_TURBINE);
    const near = helis
      .map((h) => ({ h, d: h.own ? -1 : Math.hypot(h.x - listener.x, h.y - listener.y, h.z - listener.z) }))
      .filter((x) => x.d < RANGE && (x.h.military ? !!military || !!police : !!police))
      .sort((a, b) => a.d - b.d)
      .slice(0, MAX_ROTORS);
    const keep = new Set(near.map((x) => x.h.id));
    for (const [id, r] of this.rotors) {
      if (!keep.has(id)) {
        r.release();
        this.rotors.delete(id);
      }
    }
    for (const { h } of near) {
      let r = this.rotors.get(h.id);
      const sea = !!h.military && !!military;
      if (r && (r.military !== sea || (sea && !r.whines && !!turbine))) {
        // The Sea Hawk recording or the turbine has just come in: swap to it.
        r.release();
        r = undefined;
      }
      if (!r) {
        r = new Rotor(this.bus, sea ? military! : police!, h.id, sea, sea ? turbine : null);
        this.rotors.set(h.id, r);
      }
      r.update(h, listener, this.bank.gain(sea ? MILITARY_ROTOR : 'rotor'), this.bank.gain(HELI_TURBINE));
    }
  }

  dispose(): void {
    for (const r of this.rotors.values()) r.dispose();
    this.rotors.clear();
  }
}
