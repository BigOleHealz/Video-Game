import { describe, expect, it } from 'vitest';
import { closingSpeed, jetLevel, jetMix } from './jets';
import { rotorSpool } from './rotors';
import { lockToneAt } from './lock-tone';

describe('the F-35 engine mix', () => {
  it('idles on its whine, roars with the throttle, and burns only wing-borne at full throttle', () => {
    const idle = jetMix(0, 0, true);
    const full = jetMix(1, 0, true);
    const hover = jetMix(1, 1, true);
    expect(idle.whine).toBeGreaterThan(idle.roar);
    expect(full.roar).toBeGreaterThan(idle.roar * 3);
    expect(full.roarRate).toBeGreaterThan(idle.roarRate);
    expect(full.tone).toBeGreaterThan(idle.tone * 5);
    expect(full.burner).toBe(1);
    expect(jetMix(0.7, 0, true).burner).toBe(0);
    expect(hover.burner).toBe(0);
    // The lift fan: the hover is as loud as anything at a lower throttle.
    expect(jetMix(0.75, 1, true).roar).toBeGreaterThan(jetMix(0.75, 0, true).roar);
    expect(jetMix(1, 0, false)).toMatchObject({ roar: 0, whine: 0, burner: 0 });
  });

  it('carries a long way and falls off with range', () => {
    expect(jetLevel(30)).toBeCloseTo(1, 1);
    expect(jetLevel(600)).toBeGreaterThan(0.05);
    expect(jetLevel(600)).toBeLessThan(jetLevel(200));
    expect(jetLevel(1300)).toBe(0);
  });

  it('closes on a listener ahead of it and recedes once past', () => {
    const listener = { x: 0, y: 0, z: 0, yaw: 0 };
    expect(closingSpeed(listener, { x: 0, y: 0, z: -500, vx: 0, vy: 0, vz: 200 })).toBeCloseTo(200);
    expect(closingSpeed(listener, { x: 0, y: 0, z: 500, vx: 0, vy: 0, vz: 200 })).toBeCloseTo(-200);
  });
});

describe('rotor spool', () => {
  it('chops slowly and quietly at low rpm, full thud at full rpm, silent when stopped; unknown rpm is flat out', () => {
    expect(rotorSpool(undefined)).toEqual({ level: 1, rate: 1 });
    expect(rotorSpool(1)).toEqual({ level: 1, rate: 1 });
    expect(rotorSpool(0).level).toBe(0);
    expect(rotorSpool(0.3).rate).toBeLessThan(0.7);
  });
});

describe('cockpit tones', () => {
  it('beeps while acquiring, holds a steady high tone when locked, and warbles for an incoming missile', () => {
    const beeps = [0, 0.05, 0.1, 0.15, 0.2].map((t) => lockToneAt(1, false, t).on);
    expect(beeps).toContain(true);
    expect(beeps).toContain(false);
    expect([0, 0.13, 0.3].every((t) => lockToneAt(2, false, t).on)).toBe(true);
    expect(lockToneAt(2, false, 0).freq).toBeGreaterThan(lockToneAt(1, false, 0).freq);
    expect(new Set([0, 0.13, 0.26].map((t) => lockToneAt(0, true, t).freq)).size).toBe(2);
    expect(lockToneAt(0, false, 0).on).toBe(false);
  });
});
