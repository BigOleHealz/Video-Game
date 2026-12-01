import { Chain, type Bus } from './chain';
import type { SoundBank } from './sound-bank';
import { closingSpeed, dopplerFactor, PROFILES, placement, type Listener } from './spatial';
import { boatSpec, isAircraft, isBoat, VehicleModel } from '@game/shared';
import { boatEngine, engineState, hullWash, tankEngine, trafficEngine, tyreLevel, type BoatEngine } from './vehicle-sound';

export interface CarSound {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  lateral: number;
  driver: number;
  wrecked: boolean;
  /** 0..VEHICLE_HEALTH, for crash sounds. */
  health?: number;
  /** Driven wheels spinning, 0..1: a burnout screeches. */
  wheelspin?: number | undefined;
  /** A police car with its lights and siren on. */
  siren?: boolean;
  /** Its horn is sounding. */
  horn?: boolean;
  /** Vehicle model (VehicleModel): boats get an engine of their own and the hull's wash. */
  model?: number;
  /** Squashed flat under a tank: a crunch as it goes, and no fire. */
  crushed?: boolean;
  /** Yaw rate (rad/s): the tank's engine works hard in a pivot turn. */
  spin?: number;
}

/** The engine each boat runs on, and the recording for it. */
export function boatKind(model: number | undefined): BoatEngine {
  if (model === VehicleModel.JetSki) return 'jetski';
  if (model === VehicleModel.Paloma) return 'inboard';
  return 'outboard';
}
const BOAT_RECORDING: Record<BoatEngine, string> = { inboard: 'engine-inboard', jetski: 'engine-outboard', outboard: 'engine-outboard' };

/**
 * Whether a vehicle gets an engine voice here (a car's or a boat's engine, and tyres): aircraft never do, they have
 * their own rotor and turbine sounds (rotors.ts, jets.ts). Pure, for tests.
 */
export function hasEngineVoice(c: Pick<CarSound, 'model'>): boolean {
  return !isAircraft(c);
}

/** Engine loops, and tyre squeal, for the nearest cars. */
const MAX_VOICES = 5;
const RANGE = 70;

class Voice {
  private chain: Chain;
  private loops: { src: AudioBufferSourceNode; gain: GainNode }[] = [];
  private squeal: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  readonly supercar: boolean;
  /** A boat's engine (else a car). Its second loop is the hull's wash, and it has no tyres to squeal. */
  readonly boat: BoatEngine | null;

  /** The saloon recording's pitch for the Humvee's diesel, and its loudness; 1 for a car. */
  private heavy: { pitch: number; level: number };
  /** The tank, on its own recording (engine-tank). */
  private readonly tank: boolean;

  constructor(private bus: Bus, bank: SoundBank, readonly id: number, supercar: boolean, boat: BoatEngine | null = null, model?: number) {
    this.heavy = model === VehicleModel.Humvee ? { pitch: 0.72, level: 1.25 } : { pitch: 1, level: 1 };
    this.tank = model === VehicleModel.Tank;
    this.supercar = supercar;
    this.boat = boat;
    this.chain = new Chain(bus, PROFILES.engine.echo);
    const names = boat ? [BOAT_RECORDING[boat], 'boat-wash'] : this.tank ? ['engine-tank'] : supercar ? ['engine-supercar', 'engine-supercar-high'] : ['engine-sedan'];
    for (const name of names) this.loops.push(this.loop(bank.loop(name)));
    // Tracks don't squeal.
    if (boat || model === VehicleModel.Tank) return;
    const sq = bank.loop('tire-squeal');
    if (sq) this.squeal = this.loop(sq);
  }

  private loop(buffer: AudioBuffer | null): { src: AudioBufferSourceNode; gain: GainNode } {
    const ctx = this.bus.ctx;
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    gain.gain.value = 0;
    if (buffer) {
      src.buffer = buffer;
      src.loop = true;
      // Cars must not start in phase with each other.
      src.start(0, (this.id * 0.37) % buffer.duration);
    }
    src.connect(gain).connect(this.chain.input);
    return { src, gain };
  }

  update(c: CarSound, own: boolean, listener: Listener, listenerVel: { x: number; z: number }): void {
    const t = this.bus.ctx.currentTime;
    const p = placement(listener, c, PROFILES.engine);
    const vx = -Math.sin(c.yaw) * c.speed - listenerVel.x;
    const vz = -Math.cos(c.yaw) * c.speed - listenerVel.z;
    const doppler = own ? 1 : dopplerFactor(closingSpeed(listener, c, vx, vz));
    this.chain.place(p, 1, 0.06);
    if (this.boat) {
      const e = boatEngine(this.boat, c.speed / boatSpec(c).ahead, c.driver !== 0);
      const [engine, wash] = this.loops;
      engine!.src.playbackRate.setTargetAtTime(e.rate * doppler, t, 0.08);
      engine!.gain.gain.setTargetAtTime(e.level, t, 0.08);
      // The wash follows each slap quickly, so the bow's thump over a wave comes through.
      wash!.gain.gain.setTargetAtTime(hullWash(c.speed, t, this.id) * 0.9, t, 0.03);
      wash!.src.playbackRate.setTargetAtTime(0.85 + 0.3 * Math.min(1, Math.abs(c.speed) / 14), t, 0.1);
    } else if (this.tank) {
      const e = tankEngine(c.speed, c.spin ?? 0, c.driver !== 0);
      const [only] = this.loops;
      only!.src.playbackRate.setTargetAtTime(e.rate * doppler, t, 0.12);
      only!.gain.gain.setTargetAtTime(e.level, t, 0.12);
    } else if (this.supercar) {
      const e = engineState(c.speed, c.driver !== 0);
      const [low, high] = this.loops;
      low!.src.playbackRate.setTargetAtTime(e.rate * doppler, t, 0.05);
      high!.src.playbackRate.setTargetAtTime((e.rate * 0.85 + 0.2) * doppler, t, 0.05);
      low!.gain.gain.setTargetAtTime(e.level * (1 - e.high * 0.6), t, 0.06);
      high!.gain.gain.setTargetAtTime(e.level * e.high, t, 0.06);
    } else {
      const e = trafficEngine(c.speed);
      const [only] = this.loops;
      only!.src.playbackRate.setTargetAtTime(e.rate * this.heavy.pitch * doppler, t, 0.08);
      only!.gain.gain.setTargetAtTime(Math.min(1, e.level * this.heavy.level), t, 0.08);
    }
    if (this.squeal) this.squeal.gain.gain.setTargetAtTime(tyreLevel(c.lateral, c.speed, c.wheelspin) * 0.7, t, 0.04);
  }

  /** Fades out, then frees the nodes. */
  release(): void {
    const t = this.bus.ctx.currentTime;
    this.chain.input.gain.cancelScheduledValues(t);
    this.chain.input.gain.setTargetAtTime(0, t, 0.03);
    setTimeout(() => this.dispose(), 250);
  }

  dispose(): void {
    for (const l of [...this.loops, ...(this.squeal ? [this.squeal] : [])]) {
      try { l.src.stop(); } catch { /* never started */ }
      l.src.disconnect();
      l.gain.disconnect();
    }
    this.loops = [];
    this.squeal = null;
    this.chain.dispose();
  }
}

export class EngineSounds {
  private voices = new Map<number, Voice>();
  private lastListener: { x: number; z: number } | null = null;
  private velocity = { x: 0, z: 0 };

  constructor(private bus: Bus, private bank: SoundBank) {}

  get active(): number {
    return this.voices.size;
  }

  update(cars: readonly CarSound[], driving: number, own: CarSound | undefined, listener: Listener, dt: number): void {
    // Voices built before the recordings decode would stay silent for good.
    if (!this.bank.has('engine-sedan') || !this.bank.has('engine-supercar')) return;
    // Boats wait for theirs too (they load with the rest; this only matters for the first second or so).
    const boatsReady = this.bank.has('engine-outboard') && this.bank.has('engine-inboard') && this.bank.has('boat-wash');
    const tankReady = this.bank.has('engine-tank');
    if (this.lastListener && dt > 0) {
      const k = Math.min(1, dt * 6);
      this.velocity.x += ((listener.x - this.lastListener.x) / dt - this.velocity.x) * k;
      this.velocity.z += ((listener.z - this.lastListener.z) / dt - this.velocity.z) * k;
    }
    this.lastListener = { x: listener.x, z: listener.z };

    // The pilot's own helicopter or jet comes in as `own` too: it must not get a car's engine and tyres.
    const all = own ? [...cars.filter((c) => c.id !== own.id), own] : cars;
    const candidates = all
      .filter((c) => hasEngineVoice(c) && !c.wrecked && (boatsReady || !isBoat(c)) && (tankReady || c.model !== VehicleModel.Tank) && (c.id === driving || ((Math.abs(c.speed) > 0.5 || c.driver !== 0) && Math.hypot(c.x - listener.x, c.z - listener.z) < RANGE)))
      .map((c) => ({ c, d: c.id === driving ? -1 : Math.hypot(c.x - listener.x, c.z - listener.z) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, MAX_VOICES);
    const keep = new Set(candidates.map((x) => x.c.id));
    for (const [id, v] of this.voices) {
      if (!keep.has(id)) {
        v.release();
        this.voices.delete(id);
      }
    }
    for (const { c } of candidates) {
      let v = this.voices.get(c.id);
      const boat = isBoat(c) ? boatKind(c.model) : null;
      if (v && v.boat !== boat) {
        v.release();
        v = undefined;
      }
      if (!v) {
        // Cars a player sits in are the supercar; traffic uses the saloon recording; boats their own engine.
        // The Humvee is a diesel: the saloon's recording pitched down, whoever drives. The tank has its own.
        const heavy = c.model === VehicleModel.Humvee || c.model === VehicleModel.Tank;
        v = new Voice(this.bus, this.bank, c.id, !heavy && (c.driver !== 0 || c.id === driving), boat, c.model);
        this.voices.set(c.id, v);
      }
      v.update(c, c.id === driving, listener, this.velocity);
    }
  }

  dispose(): void {
    for (const v of this.voices.values()) v.dispose();
    this.voices.clear();
  }
}
