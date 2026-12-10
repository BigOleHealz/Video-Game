import { describe, expect, it } from 'vitest';
import { BrakeLamps, carLit } from './car-lights';
import { ARMORED_STYLE, POLICE_STYLE, STYLES } from './car-styles';

const car = { id: 2, x: 0, y: 0, z: 0, yaw: 0, wrecked: false };

/** Runs a car through a speed profile at 60 fps; returns the brake lamp level after each frame. */
const drive = (lamps: BrakeLamps, speeds: readonly number[], id = 1): number[] =>
  speeds.map((s) => {
    lamps.begin();
    const level = lamps.level(id, s, 1 / 60);
    lamps.end();
    return level;
  });
const hold = (speed: number, seconds: number): number[] => Array.from({ length: Math.round(seconds * 60) }, () => speed);
const ramp = (from: number, to: number, seconds: number): number[] => Array.from({ length: Math.round(seconds * 60) }, (_, i) => from + ((to - from) * (i + 1)) / Math.round(seconds * 60));

describe('car lights', () => {
  it('come on for a driven car, a traffic driver or a patrol, never a parked car or a wreck', () => {
    expect(carLit({ ...car })).toBe(false);
    expect(carLit({ ...car, occupant: 0 })).toBe(false);
    expect(carLit({ ...car, driven: true })).toBe(true);
    expect(carLit({ ...car, occupant: 3 })).toBe(true);
    expect(carLit({ ...car, police: true })).toBe(true);
    expect(carLit({ ...car, driven: true, wrecked: true })).toBe(false);
  });

  it('every car model lights its own lamp lenses (no floating lamp cards)', () => {
    for (const style of [...STYLES, POLICE_STYLE, ARMORED_STYLE]) {
      expect(style.lamps?.head.length, style.id).toBeGreaterThan(0);
      expect(style.lamps?.tail.length, style.id).toBeGreaterThan(0);
    }
  });
});

describe('brake lamps', () => {
  it('stay off at a steady speed and while speeding up', () => {
    const lamps = new BrakeLamps();
    expect(Math.max(...drive(lamps, [...hold(15, 1), ...ramp(15, 25, 2), ...hold(25, 1)]))).toBe(0);
  });

  it('stay off while coasting down gently', () => {
    const lamps = new BrakeLamps();
    // About 0.5 m/s² of drag.
    expect(Math.max(...drive(lamps, [...hold(20, 0.5), ...ramp(20, 18, 4)]))).toBe(0);
  });

  it('light under hard braking, fade in over a few frames, and stay lit at the stop', () => {
    const lamps = new BrakeLamps();
    const levels = drive(lamps, [...hold(20, 0.5), ...ramp(20, 0, 2.5), ...hold(0, 2)]);
    const braking = levels.slice(30, 30 + 150);
    expect(Math.max(...braking)).toBe(1);
    // Not a snap: the first lit frame isn't full.
    const first = levels.findIndex((l) => l > 0);
    expect(levels[first]).toBeLessThan(1);
    expect(levels[levels.length - 1]).toBe(1);
  });

  it('fade out softly when the car pulls away again', () => {
    const lamps = new BrakeLamps();
    drive(lamps, [...hold(20, 0.5), ...ramp(20, 0, 2.5), ...hold(0, 1)]);
    const away = drive(lamps, [...ramp(0, 10, 2)]);
    const firstDim = away.findIndex((l) => l < 1);
    expect(firstDim).toBeGreaterThan(0);
    expect(away[firstDim]).toBeGreaterThan(0);
    expect(away[away.length - 1]).toBe(0);
  });

  it('forgets cars that leave', () => {
    const lamps = new BrakeLamps();
    drive(lamps, [10, 10], 1);
    drive(lamps, [10], 2);
    expect(lamps.size).toBe(1);
  });
});

describe('brake lamps on a slow frame', () => {
  it('light for a car that stops within one long frame', () => {
    const lamps = new BrakeLamps();
    lamps.begin();
    lamps.level(5, 10, 0.5);
    lamps.end();
    lamps.begin();
    expect(lamps.level(5, 0, 0.5)).toBe(1);
    lamps.end();
  });
});
