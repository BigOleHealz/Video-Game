import { Chain, type Bus } from './chain';
import type { CarSound } from './engines';
import { placement, type Listener, type Profile } from './spatial';
import type { SoundBank } from './sound-bank';
import { VehicleModel } from '@game/shared';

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

class HornVoice {
  private chain: Chain;
  private oscs: OscillatorNode[];
  private tone: BiquadFilterNode;
  private gain: GainNode;

  private ship: AudioBufferSourceNode | null = null;
  private readonly profile: Profile;

  constructor(private bus: Bus, readonly id: number, shipHorn: AudioBuffer | null = null) {
    const ctx = bus.ctx;
    this.profile = shipHorn ? SHIP_HORN_PROFILE : HORN_PROFILE;
    this.chain = new Chain(bus, this.profile.echo);
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    if (shipHorn) {
      // A recording, not a diaphragm: starts from its onset when the voice is made (a voice exists only while the horn sounds).
      const src = ctx.createBufferSource();
      src.buffer = shipHorn;
      src.loop = true;
      src.loopStart = SHIP_HORN_LOOP.start;
      src.loopEnd = Math.min(SHIP_HORN_LOOP.end, shipHorn.duration);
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
    this.gain.gain.setTargetAtTime(car.horn ? (this.ship ? 1.1 : 0.22) : 0, ctx.currentTime, car.horn ? 0.008 : this.ship ? 0.25 : 0.03);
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

/** Synthesised car horns for the nearest cars sounding theirs. A voice lingers a moment after its horn stops, to release cleanly. */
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
        // The destroyer blows a real ship's horn once its recording has landed; until then (and for every other vehicle) the synthesised pair.
        const ship = c.model === VehicleModel.Destroyer ? this.bank?.loop('ship-horn') ?? null : null;
        if (c.model === VehicleModel.Destroyer && !ship) void this.bank?.load(['ship-horn']);
        v = { voice: new HornVoice(this.bus, c.id, ship), quietSince: now };
        this.voices.set(c.id, v);
      }
      v.voice.update(c, listener);
    }
  }

  dispose(): void {
    for (const v of this.voices.values()) v.voice.dispose();
    this.voices.clear();
  }
}
