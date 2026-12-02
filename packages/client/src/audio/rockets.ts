import { Chain, type Bus } from './chain';
import type { SoundBank } from './sound-bank';
import { dopplerFactor, placement, PROFILES, type Listener, type Profile } from './spatial';

/** A rocket in flight for the audio: where it is and which way it flies (unit), at ROCKET_SPEED. */
export interface RocketSound {
  id: number;
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
}

/** A looped sound on moving sources: which loop, how many of the nearest play, how far they carry, and how. */
export interface LoopKind {
  name: string;
  max: number;
  range: number;
  profile: Profile;
  /** The sources' speed along (dx, dy, dz) for the doppler shift (m/s); 0 for none. */
  speed: number;
  /** Seconds a source's loop takes to swell to full (an ignition's one-shot covers the start); 0 for none. */
  attack?: number;
  /** What to fetch when the first source appears (default: just the loop's own recording). */
  lazy?: readonly string[];
  /** A source's loop has begun, and ended (at its last place): the one-shots that bracket it. */
  onStart?: (r: RocketSound) => void;
  onStop?: (r: RocketSound) => void;
}

/** The nearest few rockets roar; more would only be noise. Heard from 220 m. */
export const ROCKET_LOOP = (speed: number): LoopKind => ({ name: 'rocket', max: 3, range: 220, profile: PROFILES.rocket, speed });

/**
 * Closing speed of a rocket flying along (dx, dy, dz) at `speed` on the listener (m/s, positive when it comes
 * toward them), in three dimensions: a rocket fired up at a tower passes over the listener. Pure, for tests.
 */
export function rocketClosing(listener: Listener, r: RocketSound, speed: number): number {
  const lx = listener.x - r.x;
  const ly = listener.y - r.y;
  const lz = listener.z - r.z;
  const d = Math.hypot(lx, ly, lz);
  return d < 0.5 ? 0 : (speed * (r.dx * lx + r.dy * ly + r.dz * lz)) / d;
}

/** Where in the loop a rocket's roar starts, so two rockets don't phase: never negative (our predicted rocket is id -1). */
export function loopOffset(id: number, duration: number): number {
  return (((id * 0.61) % duration) + duration) % duration;
}

class Loop {
  private chain: Chain;
  private src: AudioBufferSourceNode;
  private born: number;
  /** Where it was last placed, for the sound that closes it. */
  last: RocketSound | null = null;

  constructor(private bus: Bus, buffer: AudioBuffer, id: number, private kind: LoopKind) {
    this.chain = new Chain(bus, kind.profile.echo);
    this.chain.input.gain.value = 0;
    this.src = bus.ctx.createBufferSource();
    this.src.buffer = buffer;
    this.src.loop = true;
    this.src.start(0, loopOffset(id, buffer.duration));
    this.src.connect(this.chain.input);
    this.born = bus.ctx.currentTime;
  }

  update(r: RocketSound, listener: Listener, gain: number): void {
    const { profile, range, speed, attack } = this.kind;
    this.last = r;
    if (attack) gain *= Math.min(1, (this.bus.ctx.currentTime - this.born) / attack) ** 2;
    const p = placement(listener, r, profile);
    if (p.distance >= range) {
      this.chain.place(p, 0, 0.05);
      return;
    }
    this.chain.place(p, gain * (1 - p.distance / range) ** 0.5, 0.03);
    // A rocket motor's pitch rises as it comes on and drops as it passes: the doppler shift sells the fly-by.
    if (speed) this.src.playbackRate.setTargetAtTime(dopplerFactor(rocketClosing(listener, r, speed)), this.bus.ctx.currentTime, 0.04);
  }

  /** The rocket has burst (its blast takes over) or gone out of range: cut quickly but without a click. */
  release(): void {
    this.chain.input.gain.setTargetAtTime(0, this.bus.ctx.currentTime, 0.03);
    setTimeout(() => this.dispose(), 400);
  }

  dispose(): void {
    try { this.src.stop(); } catch { /* already stopped */ }
    this.src.disconnect();
    this.chain.dispose();
  }
}

/**
 * A loop on each of the nearest moving sources: the roar of rockets in flight (each with its own doppler shift), a
 * flamethrower's hiss and roar, the crackle of someone on fire.
 */
export class RocketSounds {
  private rockets = new Map<number, Loop>();
  private asked = false;

  constructor(private bus: Bus, private bank: SoundBank, private kind: LoopKind) {}

  get active(): number {
    return this.rockets.size;
  }

  update(rockets: readonly RocketSound[], listener: Listener): void {
    const { name, range, max } = this.kind;
    // Fetched when the first one appears, not in the first download.
    if (!this.asked && rockets.length) {
      this.asked = true;
      void this.bank.load(this.kind.lazy ?? [name]);
    }
    const buffer = this.bank.loop(name);
    if (!buffer) return;
    const near = rockets
      .map((r) => ({ r, d: Math.hypot(r.x - listener.x, r.y - listener.y, r.z - listener.z) }))
      .filter((x) => x.d < range)
      .sort((a, b) => a.d - b.d)
      .slice(0, max);
    const keep = new Set(near.map((x) => x.r.id));
    for (const [id, r] of this.rockets) {
      if (!keep.has(id)) {
        if (r.last) this.kind.onStop?.(r.last);
        r.release();
        this.rockets.delete(id);
      }
    }
    for (const { r } of near) {
      let s = this.rockets.get(r.id);
      if (!s) {
        s = new Loop(this.bus, buffer, r.id, this.kind);
        this.rockets.set(r.id, s);
        this.kind.onStart?.(r);
      }
      s.update(r, listener, this.bank.gain(name));
    }
  }

  dispose(): void {
    for (const r of this.rockets.values()) r.dispose();
    this.rockets.clear();
  }
}
