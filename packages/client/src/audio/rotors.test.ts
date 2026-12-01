import { describe, expect, it } from 'vitest';
import { VehicleModel } from '@game/shared';
import { heliMix, rotorClosing, rotorLoad } from './rotors';
import { hasEngineVoice } from './engines';
import { dopplerFactor } from './spatial';

const listener = { x: 0, y: 0, z: 0, yaw: 0 };

describe('helicopter sound', () => {
  // The Apache played the supercar's engine and tyre squeal to its own pilot: the flown aircraft reached the car
  // engines as the "own" vehicle.
  it('gives no aircraft a car engine or tyres', () => {
    for (const model of [VehicleModel.Apache, VehicleModel.BlackHawk, VehicleModel.F35B]) expect(hasEngineVoice({ model })).toBe(false);
    expect(hasEngineVoice({})).toBe(true);
    expect(hasEngineVoice({ model: VehicleModel.Humvee })).toBe(true);
    expect(hasEngineVoice({ model: VehicleModel.JetSki })).toBe(true);
  });

  it('spools up turbine first: the whine is there before the rotor is, and rises in pitch', () => {
    const cold = heliMix(0, 0.3);
    expect(cold.rotor).toBe(0);
    expect(cold.whine).toBe(0);
    const lit = heliMix(0.15, 0.3);
    expect(lit.whine).toBeGreaterThan(lit.rotor);
    const up = heliMix(1, 0.3);
    expect(up.whineRate).toBeGreaterThan(lit.whineRate);
    expect(up.rotorRate).toBeGreaterThan(lit.rotorRate);
    expect(up.rotor).toBeGreaterThan(up.whine);
  });

  it('slaps harder as the collective loads the rotor', () => {
    const hover = rotorLoad({ vy: 0, speed: 0, tilt: 0, top: 72 });
    const climb = rotorLoad({ vy: 10, speed: 0, tilt: 0, top: 72 });
    const settling = rotorLoad({ vy: -4, speed: 3, tilt: 0, top: 72 });
    const dash = rotorLoad({ vy: 0, speed: 70, tilt: 0.45, top: 72 });
    expect(hover).toBeGreaterThan(0.2);
    expect(hover).toBeLessThan(0.4);
    for (const l of [climb, settling, dash]) expect(l).toBeGreaterThan(hover + 0.2);
    const a = heliMix(1, hover);
    const b = heliMix(1, climb);
    expect(b.thump).toBeGreaterThan(a.thump + 3);
    expect(b.crack).toBeGreaterThan(a.crack + 2);
    expect(b.rotor).toBeGreaterThan(a.rotor);
    // The rotor turns at a constant speed in flight: load changes the slap, not the pitch.
    expect(b.rotorRate).toBe(a.rotorRate);
  });

  it('doppler-shifts a passing helicopter for others, never for its own pilot', () => {
    const coming = { id: 1, x: 100, y: 30, z: 0, stopped: false, vx: -60, vy: 0, vz: 0 };
    expect(dopplerFactor(rotorClosing(listener, coming))).toBeGreaterThan(1.1);
    expect(dopplerFactor(rotorClosing(listener, { ...coming, vx: 60 }))).toBeLessThan(0.9);
    expect(rotorClosing(listener, { ...coming, own: true })).toBe(0);
  });
});
