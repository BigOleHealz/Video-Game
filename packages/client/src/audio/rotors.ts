import { Chain, type Bus } from './chain';
import type { SoundBank } from './sound-bank';
import { placement, PROFILES, type Listener } from './spatial';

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
  /** A military helicopter (the Apache and the Black Hawk): the Sea Hawk recording instead of the police helicopter's. */
  military?: boolean;
}

/** The military helicopters' rotor, loaded the first time one is about. */
export const MILITARY_ROTOR = 'rotor-military';

/** A spooling rotor's level and pitch: it whines up from a slow chop to the full thud. Pure, for tests. */
export function rotorSpool(rpm: number | undefined): { level: number; rate: number } {
  if (rpm === undefined) return { level: 1, rate: 1 };
  const r = Math.max(0, Math.min(1, rpm));
  return { level: r < 0.05 ? 0 : 0.25 + 0.75 * r, rate: 0.45 + 0.55 * r };
}

const MAX_ROTORS = 2;
/** Heard from this far (m): a helicopter carries across the bay. */
const RANGE = 400;

/** Rotor level by range: full overhead, falling with distance but still a distant thud far out. Pure, for tests. */
export function rotorLevel(d: number): number {
  if (d >= RANGE) return 0;
  return Math.min(1, 40 / Math.max(40, d)) * (1 - d / RANGE) ** 0.5;
}

class Rotor {
  private chain: Chain;
  private src: AudioBufferSourceNode;
  private gain: GainNode;

  constructor(private bus: Bus, buffer: AudioBuffer, id: number, readonly military = false) {
    this.chain = new Chain(bus, PROFILES.rotor.echo);
    this.gain = bus.ctx.createGain();
    this.gain.gain.value = 0;
    this.src = bus.ctx.createBufferSource();
    this.src.buffer = buffer;
    this.src.loop = true;
    this.src.start(0, (id * 0.37) % buffer.duration);
    this.src.connect(this.gain).connect(this.chain.input);
  }

  update(h: RotorSound, listener: Listener, gain: number): void {
    const t = this.bus.ctx.currentTime;
    const p = placement(listener, h, PROFILES.rotor);
    this.chain.place(p, 1, 0.1);
    const spool = rotorSpool(h.rpm);
    this.gain.gain.setTargetAtTime(h.stopped ? 0 : rotorLevel(p.distance) * gain * spool.level, t, 0.3);
    this.src.playbackRate.setTargetAtTime(spool.rate, t, 0.4);
  }

  release(): void {
    this.gain.gain.setTargetAtTime(0, this.bus.ctx.currentTime, 0.4);
    setTimeout(() => this.dispose(), 2000);
  }

  dispose(): void {
    try { this.src.stop(); } catch { /* already stopped */ }
    this.src.disconnect();
    this.gain.disconnect();
    this.chain.dispose();
  }
}

/** The thud of the nearest police helicopters' rotors. */
export class RotorSounds {
  private rotors = new Map<number, Rotor>();
  private requested = false;

  constructor(private bus: Bus, private bank: SoundBank) {}

  get active(): number {
    return this.rotors.size;
  }

  update(helis: readonly RotorSound[], listener: Listener): void {
    if (!this.requested && helis.some((h) => h.military)) {
      this.requested = true;
      void this.bank.load([MILITARY_ROTOR]);
    }
    const police = this.bank.loop('rotor');
    if (!police) return;
    const military = this.bank.loop(MILITARY_ROTOR);
    const near = helis
      .map((h) => ({ h, d: Math.hypot(h.x - listener.x, h.y - listener.y, h.z - listener.z) }))
      .filter((x) => x.d < RANGE)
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
      if (r && r.military !== sea) {
        // The Sea Hawk recording has just come in: swap to it.
        r.release();
        r = undefined;
      }
      if (!r) {
        r = new Rotor(this.bus, sea ? military! : police, h.id, sea);
        this.rotors.set(h.id, r);
      }
      r.update(h, listener, this.bank.gain(sea ? MILITARY_ROTOR : 'rotor'));
    }
  }

  dispose(): void {
    for (const r of this.rotors.values()) r.dispose();
    this.rotors.clear();
  }
}
