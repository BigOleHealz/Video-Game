import { Chain, type Bus } from './chain';
import type { SoundBank } from './sound-bank';
import { closingSpeed, dopplerFactor, PROFILES, placement, type Listener } from './spatial';
import { boatSpec, isAircraft, isBoat, subSubmerged, VehicleModel } from '@game/shared';
import { SubVoice } from './sub-hum';
import { boatEngine, engineState, jetskiEngine, jetskiRev, hullWash, tankEngine, tankLayers, trafficEngine, squealOn, type BoatEngine } from './vehicle-sound';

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
  /** What the tyres are on; only 'hard' (or unset) squeals. */
  surface?: 'hard' | 'sand' | 'grass' | undefined;
  /** A police car with its lights and siren on. */
  siren?: boolean;
  /** Its horn is sounding. */
  horn?: boolean;
  /** Vehicle model (VehicleModel): boats get an engine of their own and the hull's wash. */
  model?: number;
  /** A jet ski clear of the water (a client-side hop), so its engine screams. */
  air?: boolean;
  /** Squashed flat under a tank: a crunch as it goes, and no fire. */
  crushed?: boolean;
  /** Someone is at the wheel (a player or a traffic driver), so a crush draws a scream. */
  occupied?: boolean;
  /** Yaw rate (rad/s): the tank's engine works hard in a pivot turn. */
  spin?: number;
}

/** The engine each boat runs on, and the recording for it. */
export function boatKind(model: number | undefined): BoatEngine {
  if (model === VehicleModel.JetSki) return 'jetski';
  if (model === VehicleModel.Paloma) return 'inboard';
  // The submarine has its own synthesised drive (sub-hum.ts); this is only a fallback.
  if (model === VehicleModel.Sub) return 'inboard';
  // The destroyer's turbines and the Sawgrass airboat each have a recording of their own.
  if (model === VehicleModel.Destroyer) return 'ship';
  if (model === VehicleModel.Airboat) return 'airboat';
  return 'outboard';
}
/** The destroyer's hull wash at full speed, against 0.9 for a small boat and 0.5-0.9 for its own turbines. */
export const SHIP_WASH_LEVEL = 0.18;

const BOAT_RECORDING: Record<BoatEngine, string> = { inboard: 'engine-inboard', jetski: 'jetski-run', outboard: 'engine-outboard', ship: 'engine-ship', airboat: 'engine-airboat' };

/**
 * The recordings a boat's engine needs, and the tank's. Neither is in the first download: they are fetched the first time
 * such a vehicle is moving within earshot (EngineSounds.update), so a player who never goes near one never pays for them.
 */
export function boatSounds(kind: BoatEngine): readonly string[] {
  return kind === 'jetski' ? ['jetski-run', 'jetski-idle', 'jetski-hard'] : [BOAT_RECORDING[kind], 'boat-wash'];
}
export const TANK_ENGINE_SOUNDS: readonly string[] = ['engine-tank', 'tank-turbine', 'tank-tracks', 'tank-squeal', 'tank-crush'];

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
  /** The jet ski's rev, and what the revs are read from: last frame's clock and speed, and a smoothed acceleration. */
  private rev = 0;
  private lastT = 0;
  private lastSpeed = 0;
  private accel = 0;
  private heavy: { pitch: number; level: number };
  /** The tank, on its own recording (engine-tank). */
  private readonly tank: boolean;

  constructor(private bus: Bus, bank: SoundBank, readonly id: number, supercar: boolean, boat: BoatEngine | null = null, model?: number) {
    this.heavy = model === VehicleModel.Humvee ? { pitch: 0.72, level: 1.25 } : model === VehicleModel.Himars ? { pitch: 0.55, level: 1.45 } : { pitch: 1, level: 1 };
    this.tank = model === VehicleModel.Tank;
    this.supercar = supercar;
    this.boat = boat;
    this.chain = new Chain(bus, PROFILES.engine.echo);
    const names = boat ? boatSounds(boat) : this.tank ? TANK_ENGINE_SOUNDS.slice(0, 4) : supercar ? ['engine-supercar', 'engine-supercar-high'] : ['engine-sedan'];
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
    if (this.boat === 'jetski') {
      // A real two-stroke: the revs chase the throttle (read off the hull's acceleration), so a launch screams ahead of the speed.
      const dt = Math.max(1 / 120, t - this.lastT);
      const accel = this.lastT > 0 && dt < 0.5 ? (c.speed - this.lastSpeed) / dt : 0;
      this.lastT = t;
      this.lastSpeed = c.speed;
      this.accel += (accel - this.accel) * Math.min(1, dt * 8);
      const target = jetskiRev(c.speed / boatSpec(c).ahead, this.accel, c.driver !== 0, !!c.air);
      this.rev += (target - this.rev) * Math.min(1, dt * (target > this.rev ? 9 : 4));
      const e = jetskiEngine(this.rev);
      const [run, idle, hard] = this.loops;
      run!.src.playbackRate.setTargetAtTime(e.rate * doppler, t, 0.05);
      hard!.src.playbackRate.setTargetAtTime(e.rate * doppler, t, 0.05);
      idle!.src.playbackRate.setTargetAtTime(e.idleRate * doppler, t, 0.08);
      const occupied = c.driver !== 0 || Math.abs(c.speed) > 0.5;
      const level = occupied ? e.level : 0;
      run!.gain.gain.setTargetAtTime(e.run * level, t, 0.06);
      hard!.gain.gain.setTargetAtTime(e.hard * level, t, 0.06);
      idle!.gain.gain.setTargetAtTime(e.idle * level * 0.9, t, 0.08);
    } else if (this.boat) {
      const e = boatEngine(this.boat, c.speed / boatSpec(c).ahead, c.driver !== 0);
      const [engine, wash] = this.loops;
      engine!.src.playbackRate.setTargetAtTime(e.rate * doppler, t, 0.08);
      engine!.gain.gain.setTargetAtTime(e.level, t, 0.08);
      // The wash follows each slap quickly, so the bow's thump over a wave comes through.
      // A destroyer's wash is a distant, steady hiss under the turbines: no bow slaps, a third of a small boat's level.
      if (this.boat === 'ship') wash!.gain.gain.setTargetAtTime(SHIP_WASH_LEVEL * Math.min(1, Math.abs(c.speed) / 14), t, 0.4);
      else wash!.gain.gain.setTargetAtTime(hullWash(c.speed, t, this.id) * 0.9, t, 0.03);
      wash!.src.playbackRate.setTargetAtTime(0.85 + 0.3 * Math.min(1, Math.abs(c.speed) / 14), t, 0.1);
    } else if (this.tank) {
      const manned = c.driver !== 0;
      const e = tankEngine(c.speed, c.spin ?? 0, manned);
      const l = tankLayers(c.speed, c.spin ?? 0, manned);
      const [diesel, turbine, tracks, squeal] = this.loops;
      diesel!.src.playbackRate.setTargetAtTime(e.rate * doppler, t, 0.12);
      // The Leopard's recording carries the low rumble; the turbine and the tracks sit over it.
      diesel!.gain.gain.setTargetAtTime(e.level * 0.7, t, 0.12);
      turbine!.src.playbackRate.setTargetAtTime(l.turbine.rate * doppler, t, 0.15);
      turbine!.gain.gain.setTargetAtTime(l.turbine.level, t, 0.15);
      tracks!.src.playbackRate.setTargetAtTime(l.tracks.rate * doppler, t, 0.1);
      tracks!.gain.gain.setTargetAtTime(l.tracks.level, t, 0.08);
      squeal!.src.playbackRate.setTargetAtTime(l.squeal.rate * doppler, t, 0.1);
      squeal!.gain.gain.setTargetAtTime(l.squeal.level, t, 0.12);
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
    if (this.squeal) this.squeal.gain.gain.setTargetAtTime(squealOn(c.surface, c.lateral, c.speed, c.wheelspin) * 0.7, t, 0.04);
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
  private voices = new Map<number, Voice | SubVoice>();
  private lastListener: { x: number; z: number } | null = null;
  private velocity = { x: 0, z: 0 };

  private asked = new Set<string>();

  constructor(private bus: Bus, private bank: SoundBank) {}

  /** Fetches a group of recordings once. */
  private want(names: readonly string[]): void {
    const key = names.join();
    if (this.asked.has(key)) return;
    this.asked.add(key);
    void this.bank.load(names);
  }

  get active(): number {
    return this.voices.size;
  }

  update(cars: readonly CarSound[], driving: number, own: CarSound | undefined, listener: Listener, dt: number): void {
    // Voices built before the recordings decode would stay silent for good.
    if (!this.bank.has('engine-sedan') || !this.bank.has('engine-supercar')) return;
    // Boats and the tank load theirs the first time one is moving within earshot, and stay silent until they land.
    const boatReady = (c: CarSound): boolean => c.model === VehicleModel.Sub || boatSounds(boatKind(c.model)).every((n) => this.bank.has(n));
    const tankReady = TANK_ENGINE_SOUNDS.every((n) => this.bank.has(n));
    if (this.lastListener && dt > 0) {
      const k = Math.min(1, dt * 6);
      this.velocity.x += ((listener.x - this.lastListener.x) / dt - this.velocity.x) * k;
      this.velocity.z += ((listener.z - this.lastListener.z) / dt - this.velocity.z) * k;
    }
    this.lastListener = { x: listener.x, z: listener.z };

    // The pilot's own helicopter or jet comes in as `own` too: it must not get a car's engine and tyres.
    const all = own ? [...cars.filter((c) => c.id !== own.id), own] : cars;
    for (const c of all) {
      const heard = c.id === driving || ((Math.abs(c.speed) > 0.5 || c.driver !== 0) && Math.hypot(c.x - listener.x, c.z - listener.z) < RANGE);
      if (!heard || c.wrecked) continue;
      if (c.model === VehicleModel.Sub) continue;
      if (isBoat(c)) this.want(boatSounds(boatKind(c.model)));
      else if (c.model === VehicleModel.Tank) this.want(TANK_ENGINE_SOUNDS);
    }
    const candidates = all
      .filter((c) => hasEngineVoice(c) && !c.wrecked && (!isBoat(c) || boatReady(c)) && (tankReady || c.model !== VehicleModel.Tank) && (c.id === driving || ((Math.abs(c.speed) > 0.5 || c.driver !== 0) && Math.hypot(c.x - listener.x, c.z - listener.z) < RANGE)))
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
      if (c.model === VehicleModel.Sub) {
        // The sub's drive is synthesised (sub-hum.ts): nothing to download.
        if (v && !(v instanceof SubVoice)) {
          v.release();
          v = undefined;
        }
        if (!v) {
          v = new SubVoice(this.bus, c.id);
          this.voices.set(c.id, v);
        }
        const own = c.id === driving;
        const doppler = own ? 1 : dopplerFactor(closingSpeed(listener, c, -Math.sin(c.yaw) * c.speed - this.velocity.x, -Math.cos(c.yaw) * c.speed - this.velocity.z));
        (v as SubVoice).update(c, subSubmerged(c), own, listener, doppler);
        continue;
      }
      const boat = isBoat(c) ? boatKind(c.model) : null;
      if (v && (v instanceof SubVoice || v.boat !== boat)) {
        v.release();
        v = undefined;
      }
      if (!v) {
        // Cars a player sits in are the supercar; traffic uses the saloon recording; boats their own engine.
        // The Humvee and the HIMARS are diesels: the saloon's recording pitched down, whoever drives. The tank has its own.
        const heavy = c.model === VehicleModel.Humvee || c.model === VehicleModel.Tank || c.model === VehicleModel.Himars;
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
