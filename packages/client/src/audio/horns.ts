import { Chain, type Bus } from './chain';
import type { CarSound } from './engines';
import { placement, type Listener, type Profile } from './spatial';
import type { SoundBank } from './sound-bank';
import { VehicleModel } from '@game/shared';
import { engineVoiceFor, VOICES } from './car-voices';

/** The warship's horn: one real ship's horn (ship-horn): the onset, then the steady note looped (seconds into the file) while the key is held. */
export const SHIP_HORN_LOOP = { start: 1.2, end: 4.2 } as const;
/** A ship's horn is a deep blast that carries across the bay. */
export const SHIP_HORN_PROFILE: Profile = { ref: 90, echo: 0.8, delay: true };

/** A car horn carries down a block or two. */
export const HORN_PROFILE: Profile = { ref: 14, echo: 0.6, delay: false };
/** Horns voiced at once (the nearest), and how far they reach. */
const MAX_HORNS = 3;
const RANGE = 90;

/**
 * The two notes of a car's dual-tone horn (Hz): a low and a high horn about a major third apart, the way most
 * cars are fitted, pitched a little differently per car so a street of them doesn't sound like one.
 */
export function hornNotes(id: number): [number, number] {
  const low = 380 + ((id * 37) % 9) * 11;
  return [low, low * 1.26];
}

/** The recorded horn a vehicle blows and its pitch, or null for the synthesised pair (boats but the destroyer). Pure, for tests. */
export function hornFor(c: Pick<CarSound, 'id' | 'model' | 'police'>): { sound: string; rate: number } | null {
  if (c.model === VehicleModel.Destroyer) return { sound: 'ship-horn', rate: 1 };
  if (c.model !== undefined && c.model !== VehicleModel.Cheetah && c.model !== VehicleModel.Humvee && c.model !== VehicleModel.Himars) return null;
  const spec = VOICES[engineVoiceFor(c)];
  // Each car a little different, so a street of one model doesn't sound like one horn.
  return { sound: spec.horn, rate: spec.hornRate * (0.97 + ((c.id * 37) % 7) * 0.01) };
}

class HornVoice {
  private chain: Chain;
  private oscs: OscillatorNode[];
  private tone: BiquadFilterNode;
  private gain: GainNode;

  private ship: AudioBufferSourceNode | null = null;
  private readonly profile: Profile;
  /** The level the horn sounds at: the ship's, a recorded car horn's, or the synthesised pair's. */
  private readonly level: number;
  private readonly isShip: boolean;

  /**
   * `recorded`: a real horn to play instead of the synthesised pair. The ship's starts from its onset and loops its
   * steady note; a car horn's recording is its steady note already looped, pitched for the model.
   */
  constructor(private bus: Bus, readonly id: number, recorded: { buffer: AudioBuffer; ship: boolean; rate?: number } | null = null) {
    const ctx = bus.ctx;
    this.isShip = !!recorded?.ship;
    this.profile = this.isShip ? SHIP_HORN_PROFILE : HORN_PROFILE;
    this.level = this.isShip ? 1.1 : recorded ? 0.5 : 0.22;
    this.chain = new Chain(bus, this.profile.echo);
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    if (recorded) {
      // A recording, not a diaphragm (a voice exists only while the horn sounds).
      const src = ctx.createBufferSource();
      src.buffer = recorded.buffer;
      src.loop = true;
      if (recorded.ship) {
        src.loopStart = SHIP_HORN_LOOP.start;
        src.loopEnd = Math.min(SHIP_HORN_LOOP.end, recorded.buffer.duration);
      }
      src.playbackRate.value = recorded.rate ?? 1;
      src.connect(this.gain).connect(this.chain.input);
      src.start();
      this.ship = src;
      this.oscs = [];
      this.tone = ctx.createBiquadFilter();
      return;
    }
    // Each horn is a buzzing diaphragm: a sawtooth through a resonant band-pass.
    this.oscs = hornNotes(id).map((f) => {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      return o;
    });
    this.tone = ctx.createBiquadFilter();
    this.tone.type = 'bandpass';
    this.tone.frequency.value = hornNotes(id)[1] * 2.2;
    this.tone.Q.value = 1.4;
    for (const o of this.oscs) o.connect(this.tone);
    this.tone.connect(this.gain).connect(this.chain.input);
    for (const o of this.oscs) o.start();
  }

  update(car: CarSound, listener: Listener): void {
    const ctx = this.bus.ctx;
    this.chain.place(placement(listener, { x: car.x, y: 0.8, z: car.z }, this.profile), 1, 0.03);
    // A sharp onset and a short release, like a horn relay.
    this.gain.gain.setTargetAtTime(car.horn ? this.level : 0, ctx.currentTime, car.horn ? 0.008 : this.isShip ? 0.25 : 0.03);
  }

  dispose(): void {
    if (this.ship) {
      try { this.ship.stop(); } catch { /* already stopped */ }
      this.ship.disconnect();
    }
    for (const o of this.oscs) {
      try { o.stop(); } catch { /* already stopped */ }
      o.disconnect();
    }
    this.tone.disconnect();
    this.gain.disconnect();
    this.chain.dispose();
  }
}

/** Car horns (recorded, synthesised until the recording lands) for the nearest cars sounding theirs. A voice lingers a moment after its horn stops, to release cleanly. */
export class HornSounds {
  private voices = new Map<number, { voice: HornVoice; quietSince: number }>();

  constructor(private bus: Bus, private bank?: SoundBank) {}

  get active(): number {
    return this.voices.size;
  }

  update(cars: readonly CarSound[], listener: Listener, now: number): void {
    const near = cars
      .filter((c) => c.horn && !c.wrecked)
      .map((c) => ({ c, d: Math.hypot(c.x - listener.x, c.z - listener.z) }))
      .filter((e) => e.d < RANGE)
      .sort((a, b) => a.d - b.d)
      .slice(0, MAX_HORNS);
    const sounding = new Set(near.map((e) => e.c.id));
    const byId = new Map(cars.map((c) => [c.id, c]));
    for (const [id, v] of this.voices) {
      const car = byId.get(id);
      if (sounding.has(id)) v.quietSince = now;
      else if (car) v.voice.update({ ...car, horn: false }, listener);
      if (!car || now - v.quietSince > 0.3) {
        v.voice.dispose();
        this.voices.delete(id);
      }
    }
    for (const { c } of near) {
      let v = this.voices.get(c.id);
      if (!v) {
        if (this.voices.size >= MAX_HORNS) continue;
        v = { voice: new HornVoice(this.bus, c.id, this.recording(c)), quietSince: now };
        this.voices.set(c.id, v);
      }
      v.voice.update(c, listener);
    }
  }

  /**
   * The real horn for a vehicle: the destroyer's ship's horn, or a car model's own (a saloon's dual tone, a pickup's
   * truck horn, the coupé's little one). Fetched the first time one sounds; the synthesised pair plays until it lands.
   */
  private recording(c: CarSound): { buffer: AudioBuffer; ship: boolean; rate?: number } | null {
    const name = hornFor(c);
    if (!name || !this.bank) return null;
    const buffer = this.bank.loop(name.sound);
    if (!buffer) {
      void this.bank.load([name.sound]);
      return null;
    }
    return { buffer, ship: name.sound === 'ship-horn', rate: name.rate };
  }

  dispose(): void {
    for (const v of this.voices.values()) v.voice.dispose();
    this.voices.clear();
  }
}
