import { Chain, type Bus } from './chain';
import type { SoundBank } from './sound-bank';
import { closingSpeed, dopplerFactor, PROFILES, placement, type Listener } from './spatial';
import { boatSpec, isAircraft, isBoat, subSubmerged, VehicleModel } from '@game/shared';
import { SubVoice } from './sub-hum';
import { AirboatSpool } from '../airboat-load';
import { airboatEngine, boatEngine, jetskiEngine, jetskiRev, hullWash, tankEngine, tankLayers, squealOn, type BoatEngine } from './vehicle-sound';
import { engineVoiceFor, Gearbox, loadFromAccel, topSpeedFor, voiceMix, voiceSounds, VOICES, type EngineVoice } from './car-voices';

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
  /** A police cruiser: its own V8 voice. */
  police?: boolean;
  /** Your own car's throttle pedal (-1..1, W is +1); other cars' is read off their acceleration. */
  throttle?: number;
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
/** Engines fade over the last stretch before RANGE, so a car crossing it doesn't pop in or out. */
const FADE_FROM = 52;

/** 1 inside FADE_FROM, easing to 0 at RANGE: the edge of the engine voices' earshot. Pure, for tests. */
export function rangeFade(distance: number): number {
  const t = Math.min(1, Math.max(0, (RANGE - distance) / (RANGE - FADE_FROM)));
  return t * t * (3 - 2 * t);
}

/** Options from the quality tier (GameAudio). */
export interface EngineOptions {
  /** Traffic gets its idle and run as two layers and a tyre-roll layer; off (Low), a traffic car keeps one loop, as before. Your own car always gets them. */
  layered: boolean;
}

/**
 * How loud the tyres roll and scrub (the tyre-gravel loop, 0..1): a low road roar that rises with speed on paving (played
 * low-passed), and a crunching scrub on sand, grass and dirt that a slide or a spin digs in harder. Pure, for tests.
 */
export function tyreRoll(surface: CarSound['surface'], lateral: number, speed: number, wheelspin = 0): { level: number; loose: boolean } {
  const v = Math.abs(speed);
  const loose = surface === 'sand' || surface === 'grass';
  if (v < 0.6 && wheelspin < 0.05) return { level: 0, loose };
  const roll = Math.min(1, v / 30);
  if (!loose) return { level: 0.12 + 0.38 * roll, loose };
  const slide = Math.min(1, Math.abs(lateral) / 4 + wheelspin);
  return { level: Math.min(1, 0.3 + 0.5 * Math.min(1, v / 15) + 0.4 * slide), loose };
}

interface Layer { src: AudioBufferSourceNode; gain: GainNode }

class Voice {
  private chain: Chain;
  private loops: Layer[] = [];
  private squeal: Layer | null = null;
  /** The tyres' roll and scrub on the road or the dirt, through its own low-pass. */
  private roll: Layer | null = null;
  private rollTone: BiquadFilterNode | null = null;
  /** A car's engine voice (else a boat's or the tank's). */
  readonly car: EngineVoice | null;
  /** The car's voice was built with its own recordings (not first-download stand-ins). */
  readonly complete: boolean;
  /** A boat's engine (else a car). Its second loop is the hull's wash, and it has no tyres to squeal. */
  readonly boat: BoatEngine | null;

  /** The revs, and what they are read from: last frame's clock and speed, and a smoothed acceleration. */
  private rev = 0;
  private lastT = 0;
  private lastSpeed = 0;
  private accel = 0;
  private gearbox: Gearbox | null = null;
  /** Smoothed gear state (a shift glides the revs down rather than jumping). */
  private rpm = 0;
  private load = 0;
  /** The car's layers: [idle, run, high]; a missing layer is null (one-loop traffic on Low has only a run). */
  private carLayers: (Layer | null)[] = [];
  /** The tank, on its own recording (engine-tank). */
  private readonly tank: boolean;
  /** The airboat's engine load, following the throttle (airboat-load.ts); null on anything else. */
  private readonly spool: AirboatSpool | null;
  /** The airboat's load, playback rate and level last set (for `?audio` and the headless check). */
  boatLast: { load: number; rate: number; level: number } | null = null;
  /** Traffic heard far off on Low: one loop, no idle layer, no tyre roll. */
  readonly layered: boolean;

  constructor(private bus: Bus, bank: SoundBank, readonly id: number, car: EngineVoice | null, boat: BoatEngine | null = null, model?: number, layered = true, top = 50) {
    this.tank = model === VehicleModel.Tank;
    this.spool = boat === 'airboat' ? new AirboatSpool() : null;
    this.car = boat || this.tank ? null : car;
    this.boat = boat;
    this.layered = layered;
    this.chain = new Chain(bus, PROFILES.engine.echo);
    let complete = true;
    if (this.car) {
      const spec = VOICES[this.car];
      // Until a voice's own recordings land, the first download's saloon stands in (and the idle is the run, slowed).
      const pick = (name: string | undefined, fallback: string | null): AudioBuffer | null => {
        if (!name) return null;
        const own = bank.loop(name);
        if (own) return own;
        complete = false;
        return fallback ? bank.loop(fallback) : null;
      };
      const run = pick(spec.run, 'engine-sedan');
      const idle = layered ? pick(spec.idle, null) : null;
      const high = layered ? pick(spec.high, null) : null;
      this.carLayers = [idle ? this.loop(idle) : null, this.loop(run), high ? this.loop(high) : null];
      this.gearbox = new Gearbox(top, spec.gears);
    } else {
      const names = boat ? boatSounds(boat) : TANK_ENGINE_SOUNDS.slice(0, 4);
      for (const name of names) this.loops.push(this.loop(bank.loop(name)));
    }
    this.complete = complete;
    // Tracks don't squeal.
    if (boat || this.tank) return;
    const sq = bank.loop('tire-squeal');
    if (sq) this.squeal = this.loop(sq);
    const gravel = layered ? bank.loop('tyre-gravel') : null;
    if (gravel) {
      this.rollTone = bus.ctx.createBiquadFilter();
      this.rollTone.type = 'lowpass';
      this.rollTone.frequency.value = 600;
      this.rollTone.connect(this.chain.input);
      this.roll = this.loop(gravel, this.rollTone);
    }
  }

  private loop(buffer: AudioBuffer | null, into: AudioNode = this.chain.input): Layer {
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
    src.connect(gain).connect(into);
    return { src, gain };
  }

  /** The acceleration along the heading (m/s², smoothed), from the speed's change since last frame. */
  private readAccel(c: CarSound, t: number): number {
    const dt = Math.max(1 / 120, t - this.lastT);
    const accel = this.lastT > 0 && dt < 0.5 ? (c.speed - this.lastSpeed) / dt : 0;
    this.lastT = t;
    this.lastSpeed = c.speed;
    this.accel += (accel - this.accel) * Math.min(1, dt * 6);
    return dt;
  }

  update(c: CarSound, own: boolean, listener: Listener, listenerVel: { x: number; z: number }): void {
    const t = this.bus.ctx.currentTime;
    const p = placement(listener, c, PROFILES.engine);
    const vx = -Math.sin(c.yaw) * c.speed - listenerVel.x;
    const vz = -Math.cos(c.yaw) * c.speed - listenerVel.z;
    const doppler = own ? 1 : dopplerFactor(closingSpeed(listener, c, vx, vz));
    const edge = own ? 1 : rangeFade(p.distance);
    if (this.boat === 'jetski') {
      this.chain.place(p, edge, 0.06);
      // A real two-stroke: the revs chase the throttle (read off the hull's acceleration), so a launch screams ahead of the speed.
      const dt = this.readAccel(c, t);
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
      this.chain.place(p, edge, 0.06);
      const pace = c.speed / boatSpec(c).ahead;
      let e: { rate: number; level: number };
      if (this.spool) {
        // The airboat's roar follows her throttle (ours, or read off her motion), not her speed (#1074).
        const dt = this.readAccel(c, t);
        const load = this.spool.step(c.speed, c.spin ?? 0, c.driver !== 0, own ? c.throttle : undefined, dt);
        e = airboatEngine(load, pace, c.driver !== 0);
        this.boatLast = { load, rate: e.rate, level: e.level };
      } else e = boatEngine(this.boat, pace, c.driver !== 0);
      const [engine, wash] = this.loops;
      engine!.src.playbackRate.setTargetAtTime(e.rate * doppler, t, 0.08);
      engine!.gain.gain.setTargetAtTime(e.level, t, 0.08);
      // The wash follows each slap quickly, so the bow's thump over a wave comes through.
      // A destroyer's wash is a distant, steady hiss under the turbines: no bow slaps, a third of a small boat's level.
      if (this.boat === 'ship') wash!.gain.gain.setTargetAtTime(SHIP_WASH_LEVEL * Math.min(1, Math.abs(c.speed) / 14), t, 0.4);
      else wash!.gain.gain.setTargetAtTime(hullWash(c.speed, t, this.id) * 0.9, t, 0.03);
      wash!.src.playbackRate.setTargetAtTime(0.85 + 0.3 * Math.min(1, Math.abs(c.speed) / 14), t, 0.1);
    } else if (this.tank) {
      this.chain.place(p, edge, 0.06);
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
    } else if (this.car && this.gearbox) {
      const dt = this.readAccel(c, t);
      // Your own pedal when it's your car; everyone else's read off how their car speeds up and slows.
      const throttle = own && c.throttle !== undefined ? Math.max(0, c.throttle * Math.sign(c.speed || 1)) : loadFromAccel(this.accel, c.speed);
      const g = this.gearbox.step(c.speed, throttle, dt);
      // Revs rise fast and fall a little slower; a shift's drop glides over ~80 ms rather than stepping.
      this.rpm += (g.rpm - this.rpm) * Math.min(1, dt * (g.rpm > this.rpm ? 10 : 12));
      this.load += (g.load - this.load) * Math.min(1, dt * 14);
      this.last = { gear: g.gear, rpm: this.rpm, load: this.load };
      const spec = VOICES[this.car];
      const m = voiceMix(spec, { rpm: this.rpm, load: this.load }, c.driver !== 0, Math.abs(c.speed) > 0.5);
      // Off the throttle the voice closes down to the overrun; the distance's own air absorption still applies on top.
      this.chain.place({ ...p, air: Math.min(p.air, m.tone) }, edge, 0.05);
      const [idle, run, high] = this.carLayers;
      if (idle) {
        idle.src.playbackRate.setTargetAtTime(m.idle.rate * doppler, t, 0.06);
        idle.gain.gain.setTargetAtTime(m.idle.gain * m.level, t, 0.06);
      }
      // With no idle layer (Low traffic, or before the idle lands) the run carries the idle too, slowed.
      const runGain = idle ? m.run.gain : Math.max(m.run.gain, m.idle.gain * 0.8);
      const runRate = idle ? m.run.rate : m.run.rate * (1 - 0.15 * m.idle.gain);
      run!.src.playbackRate.setTargetAtTime(runRate * doppler, t, 0.04);
      run!.gain.gain.setTargetAtTime(runGain * m.level * (high ? 1 : 1 + 0.4 * m.high.gain), t, 0.05);
      if (high) {
        high.src.playbackRate.setTargetAtTime(m.high.rate * doppler, t, 0.04);
        high.gain.gain.setTargetAtTime(m.high.gain * m.level, t, 0.05);
      }
    }
    if (this.squeal) this.squeal.gain.gain.setTargetAtTime(squealOn(c.surface, c.lateral, c.speed, c.wheelspin) * 0.7, t, 0.04);
    if (this.roll && this.rollTone) {
      const r = tyreRoll(c.surface, c.lateral, c.speed, c.wheelspin);
      this.roll.gain.gain.setTargetAtTime(r.level * 0.6, t, 0.08);
      this.roll.src.playbackRate.setTargetAtTime(0.7 + 0.5 * Math.min(1, Math.abs(c.speed) / 25), t, 0.1);
      // Paving: only the low roar comes through. Dirt: the full crunch.
      this.rollTone.frequency.setTargetAtTime(r.loose ? 9000 : 380 + 420 * Math.min(1, Math.abs(c.speed) / 30), t, 0.1);
    }
  }

  /** The gear, revs and load last heard (for `?audio` and tests). */
  last: { gear: number; rpm: number; load: number } | null = null;

  /** Fades out, then frees the nodes. */
  release(): void {
    const t = this.bus.ctx.currentTime;
    this.chain.input.gain.cancelScheduledValues(t);
    this.chain.input.gain.setTargetAtTime(0, t, 0.08);
    setTimeout(() => this.dispose(), 450);
  }

  dispose(): void {
    for (const l of [...this.loops, ...this.carLayers, this.squeal, this.roll]) {
      if (!l) continue;
      try { l.src.stop(); } catch { /* never started */ }
      l.src.disconnect();
      l.gain.disconnect();
    }
    this.rollTone?.disconnect();
    this.loops = [];
    this.carLayers = [];
    this.squeal = null;
    this.roll = null;
    this.chain.dispose();
  }
}

export class EngineSounds {
  private voices = new Map<number, Voice | SubVoice>();
  private lastListener: { x: number; z: number } | null = null;
  private velocity = { x: 0, z: 0 };

  private asked = new Set<string>();

  constructor(private bus: Bus, private bank: SoundBank, private options: EngineOptions = { layered: true }) {}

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

  /** What each car voice is playing (for `?audio` and the headless check): its model's voice, gear, revs and load. */
  /** What each airboat's engine is playing (for `?audio` and the headless check): its load, playback rate and level. */
  get airboats(): { id: number; load: number; rate: number; level: number }[] {
    const out: { id: number; load: number; rate: number; level: number }[] = [];
    for (const v of this.voices.values()) {
      if (v instanceof SubVoice || !v.boatLast) continue;
      const r = (x: number): number => Math.round(x * 1000) / 1000;
      out.push({ id: v.id, load: r(v.boatLast.load), rate: r(v.boatLast.rate), level: r(v.boatLast.level) });
    }
    return out;
  }

  get playing(): { id: number; voice: string; gear: number; rpm: number; load: number; complete: boolean }[] {
    const out: { id: number; voice: string; gear: number; rpm: number; load: number; complete: boolean }[] = [];
    for (const v of this.voices.values()) {
      if (v instanceof SubVoice || !v.car) continue;
      out.push({ id: v.id, voice: v.car, gear: v.last?.gear ?? 1, rpm: Math.round((v.last?.rpm ?? 0) * 100) / 100, load: Math.round((v.last?.load ?? 0) * 100) / 100, complete: v.complete });
    }
    return out;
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
      // A car model's own idle and run, and the tyres' roll: fetched the first time one is heard, so the first download stays as it was.
      else {
        this.want(voiceSounds(engineVoiceFor(c)));
        if (this.options.layered || c.id === driving) this.want(['tyre-gravel']);
      }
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
      // The voice comes from the model, never from who is in it: a jacked sedan stays a sedan, the Cheetah in traffic stays a Cheetah.
      const car = boat || c.model === VehicleModel.Tank ? null : engineVoiceFor(c);
      const layered = this.options.layered || c.id === driving;
      // Rebuilt when the model changes, when its own recordings have landed since, or when it becomes (or stops being) your car on Low.
      const stale = v && !(v instanceof SubVoice) && (v.boat !== boat || v.car !== car || v.layered !== layered || (!v.complete && car !== null && voiceSounds(car).every((n) => this.bank.has(n))));
      if (v && (v instanceof SubVoice || stale)) {
        v.release();
        v = undefined;
      }
      if (!v) {
        v = new Voice(this.bus, this.bank, c.id, car, boat, c.model, layered, car ? topSpeedFor(c) : 50);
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
