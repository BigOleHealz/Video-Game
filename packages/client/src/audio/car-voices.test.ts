import { describe, expect, it } from 'vitest';
import { ARMORED_TRUCK_ID_BASE, carClassIndex, CHEETAH, VehicleModel } from '@game/shared';
import { engineVoiceFor, Gearbox, gearTops, loadFromAccel, topSpeedFor, voiceMix, voiceSounds, VOICES, type EngineVoice } from './car-voices';
import { readFileSync } from 'node:fs';

/** The first traffic id of each car class (CAR_CLASSES order). */
const idOfClass = (cls: number): number => {
  for (let id = 100; id < 10000; id++) if (carClassIndex(id) === cls) return id;
  throw new Error(`no id for class ${cls}`);
};

/** Drives a gearbox from `from` to `to` m/s at a steady acceleration, returning each step's state. */
function drive(box: Gearbox, from: number, to: number, throttle: number, accel = 4, dt = 1 / 60) {
  const out = [];
  for (let v = from; accel > 0 ? v <= to : v >= to; v += accel * dt) out.push({ v, ...box.step(v, throttle, dt) });
  return out;
}

describe('engine voice by model', () => {
  it('gives each traffic class its own voice, keyed by the car, never by who drives it', () => {
    const voices: EngineVoice[] = [0, 1, 2, 3, 4, 5].map((cls) => engineVoiceFor({ id: cls === 0 ? 1 : idOfClass(cls) }));
    expect(voices).toEqual(['supercar', 'sedan', 'suv', 'coupe', 'pickup', 'taxi']);
    // The voice has no input for the driver at all: a jacked sedan stays a sedan, the Cheetah stays a Cheetah.
    expect(engineVoiceFor.length).toBe(1);
  });

  it('gives police, the cash truck and the military trucks theirs', () => {
    expect(engineVoiceFor({ id: idOfClass(1), police: true })).toBe('police');
    expect(engineVoiceFor({ id: ARMORED_TRUCK_ID_BASE })).toBe('diesel');
    expect(engineVoiceFor({ id: 5000, model: VehicleModel.Humvee })).toBe('diesel');
    expect(engineVoiceFor({ id: 5000, model: VehicleModel.Himars })).toBe('diesel');
    expect(engineVoiceFor({ id: 37, model: VehicleModel.Bus })).toBe('diesel');
    // Every id of a baggage truck gets the utility motor, whatever traffic class the id falls in.
    for (let id = 30; id < 40; id++) expect(engineVoiceFor({ id, model: VehicleModel.BaggageTruck })).toBe('pickup');
  });

  it('spreads the gears over each model\'s own top speed: the Cheetah to 200 mph, a pickup to its 45 m/s', () => {
    expect(topSpeedFor({ id: 1 })).toBe(CHEETAH.maxSpeed);
    expect(topSpeedFor({ id: idOfClass(4) })).toBe(45);
    const tops = gearTops(CHEETAH.maxSpeed, VOICES.supercar.gears);
    expect(tops.at(-1)).toBeCloseTo(CHEETAH.maxSpeed);
    for (let i = 1; i < tops.length; i++) expect(tops[i]!).toBeGreaterThan(tops[i - 1]!);
  });

  it('ships every recording a voice names', () => {
    const audio = readFileSync(new URL('../../../../tools/assets/src/audio.ts', import.meta.url), 'utf8');
    for (const v of Object.keys(VOICES) as EngineVoice[]) {
      for (const name of [...voiceSounds(v), VOICES[v].horn]) expect(audio).toContain(`'${name}':`);
    }
  });
});

describe('gearbox', () => {
  it('climbs through every gear flat out to top speed, the revs rising in each and dropping at each shift', () => {
    const box = new Gearbox(CHEETAH.maxSpeed, 7);
    const run = drive(box, 0, CHEETAH.maxSpeed, 1);
    expect(run.at(-1)!.gear).toBe(7);
    let shifts = 0;
    for (let i = 1; i < run.length; i++) {
      if (run[i]!.gear > run[i - 1]!.gear) {
        shifts++;
        expect(run[i]!.rpm).toBeLessThan(run[i - 1]!.rpm);
      } else expect(run[i]!.gear).toBe(run[i - 1]!.gear);
    }
    expect(shifts).toBe(6);
    // Revs still climbing at highway speed (the old table stopped at 30 m/s).
    const at = (v: number) => run.find((s) => s.v >= v)!;
    expect(at(80).rpm).toBeGreaterThan(at(70).rpm);
  });

  it('shifts early cruising and late flat out', () => {
    const shiftSpeed = (throttle: number) => drive(new Gearbox(51, 6), 0, 51, throttle).find((s) => s.gear === 2)!.v;
    expect(shiftSpeed(0.25)).toBeLessThan(shiftSpeed(1) * 0.75);
  });

  it('cuts the load for a moment at each upshift', () => {
    const run = drive(new Gearbox(51, 6), 0, 30, 1);
    const shift = run.findIndex((s, i) => i > 0 && s.gear > run[i - 1]!.gear);
    expect(run[shift]!.shifting).toBe(true);
    expect(run[shift]!.load).toBeLessThan(0.3);
    expect(run[shift + 30]!.load).toBe(1);
  });

  it('does not hunt between gears at a steady pace', () => {
    for (const throttle of [0.1, 0.3, 0.6, 1]) {
      const box = new Gearbox(51, 6);
      drive(box, 0, 20, throttle);
      const gears = new Set(Array.from({ length: 300 }, () => box.step(20, throttle, 1 / 60).gear));
      expect(gears.size).toBe(1);
    }
  });

  it('falls back to first at a stop, revs a launch before the wheels catch up, and idles still', () => {
    const box = new Gearbox(51, 6);
    drive(box, 0, 40, 1);
    drive(box, 40, 0, 0, -8);
    const still = box.step(0, 0, 1 / 60);
    expect(still.gear).toBe(1);
    expect(still.rpm).toBe(0);
    expect(box.step(0, 1, 1 / 60).rpm).toBeGreaterThan(0.3);
    // Reverse is first gear.
    expect(box.step(-3, 1, 1 / 60).gear).toBe(1);
  });

  it('stays in range at and beyond top speed', () => {
    const box = new Gearbox(45, 4);
    for (const v of [45, 60, -10]) {
      const g = box.step(v, 1, 1 / 60);
      expect(g.rpm).toBeGreaterThanOrEqual(0);
      expect(g.rpm).toBeLessThanOrEqual(1);
    }
  });
});

describe('throttle and mix', () => {
  it('reads a pull-away as a hard push, a steady pace as light, slowing as off the throttle (reversing too)', () => {
    expect(loadFromAccel(4, 5)).toBeGreaterThan(0.8);
    expect(loadFromAccel(0, 15)).toBeCloseTo(0.3);
    expect(loadFromAccel(-3, 15)).toBe(0);
    expect(loadFromAccel(-3, -4)).toBeGreaterThan(0.5);
  });

  it('crossfades the idle into the run as the revs rise, and the supercar\'s high layer near the redline', () => {
    const idle = voiceMix(VOICES.sedan, { rpm: 0, load: 0 }, true, false);
    const mid = voiceMix(VOICES.sedan, { rpm: 0.5, load: 0.5 }, true, true);
    expect(idle.idle.gain).toBeCloseTo(1);
    expect(idle.run.gain).toBeCloseTo(0);
    expect(mid.idle.gain).toBeCloseTo(0);
    expect(mid.run.rate).toBeGreaterThan(idle.run.rate);
    expect(voiceMix(VOICES.sedan, { rpm: 1, load: 1 }, true, true).high.gain).toBe(0);
    expect(voiceMix(VOICES.supercar, { rpm: 1, load: 1 }, true, true).high.gain).toBeGreaterThan(0.9);
  });

  it('sounds louder and brighter on the throttle than off it at the same revs, and is silent parked and empty', () => {
    const on = voiceMix(VOICES.police, { rpm: 0.6, load: 1 }, true, true);
    const off = voiceMix(VOICES.police, { rpm: 0.6, load: 0 }, true, true);
    expect(on.level).toBeGreaterThan(off.level);
    expect(on.tone).toBeGreaterThan(off.tone * 3);
    expect(voiceMix(VOICES.sedan, { rpm: 0, load: 0 }, false, false).level).toBe(0);
  });

  it('pitches a pickup lower than a coupé at the same revs', () => {
    const at = (v: EngineVoice) => voiceMix(VOICES[v], { rpm: 0.6, load: 0.5 }, true, true).run.rate;
    expect(at('pickup')).toBeLessThan(at('coupe'));
  });
});
