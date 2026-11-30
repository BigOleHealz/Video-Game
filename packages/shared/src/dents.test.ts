import { describe, expect, it } from 'vitest';
import { Dent, dentPull, dentRoof, dentSpeedScale, dentVehicle, DENT_FULL, DENT_TOP_SPEED_LOSS } from './dents';
import { CHEETAH, createVehicle, stepVehicle } from './vehicle';

describe('dents', () => {
  it('lands on the end or side the hit came from, relative to the car', () => {
    // Facing -Z: its front is -Z and its right is +X.
    const v = createVehicle(1, 0, 0, 0);
    dentVehicle(v, 0, -1, 100);
    expect(v.dents).toEqual([100, 0, 0, 0, 0]);
    dentVehicle(v, 3, 0, 50);
    expect(v.dents).toEqual([100, 0, 0, 50, 0]);
    // Turned to face +X: a hit from +X is now the front, one from -Z its left.
    const w = createVehicle(2, 0, 0, -Math.PI / 2);
    dentVehicle(w, 1, 0, 40);
    dentVehicle(w, 0, -1, 30);
    expect(w.dents).toEqual([40, 0, 30, 0, 0]);
  });

  it('splits a corner hit between the end and the side, and saturates', () => {
    const v = createVehicle(1, 0, 0, 0);
    // Rear-left corner: +Z and -X.
    dentVehicle(v, -1, 1, 100);
    expect(v.dents).toEqual([0, 50, 50, 0, 0]);
    dentVehicle(v, 0, 1, 1000);
    dentRoof(v, 1000);
    expect(v.dents![Dent.Rear]).toBe(DENT_FULL);
    expect(v.dents![Dent.Roof]).toBe(DENT_FULL);
  });

  it('ignores nothing-hits', () => {
    const v = createVehicle(1, 0, 0, 0);
    dentVehicle(v, 0, -1, 0);
    dentVehicle(v, 0, 0, 50);
    dentRoof(v, -3);
    expect(v.dents).toBeUndefined();
  });

  it('a caved-in front loses top speed', () => {
    const top = (dents?: number[]) => {
      const v = { ...createVehicle(1, 0, 0, 0), ...(dents ? { dents } : {}) };
      for (let i = 0; i < 30 * 30; i++) stepVehicle(v, { throttle: 1, steer: 0 }, 1 / 30);
      return v.speed;
    };
    const clean = top();
    const wrecked = top([DENT_FULL, 0, 0, 0, 0]);
    expect(clean).toBeCloseTo(CHEETAH.maxSpeed, 0);
    expect(wrecked).toBeCloseTo(CHEETAH.maxSpeed * (1 - DENT_TOP_SPEED_LOSS), 0);
    expect(dentSpeedScale({})).toBe(1);
    // The rear doesn't slow it.
    expect(top([0, DENT_FULL, 0, 0, 0])).toBeCloseTo(clean, 3);
  });

  it('a car caved in on one side pulls toward it while it rolls, and sits still at rest', () => {
    expect(dentPull({ dents: [0, 0, DENT_FULL, 0, 0] })).toBeLessThan(0);
    expect(dentPull({ dents: [0, 0, 0, DENT_FULL, 0] })).toBeGreaterThan(0);
    expect(dentPull({ dents: [0, 0, 90, 90, 0] })).toBe(0);
    const v = { ...createVehicle(1, 0, 0, 0), dents: [0, 0, 0, DENT_FULL, 0] };
    for (let i = 0; i < 60; i++) stepVehicle(v, { throttle: 0, steer: 0 }, 1 / 30);
    expect(v.steer).toBe(0);
    expect(v.yaw).toBe(0);
    for (let i = 0; i < 90; i++) stepVehicle(v, { throttle: 1, steer: 0 }, 1 / 30);
    // Pulled right: yaw goes negative (positive yaw turns toward -X, the left).
    expect(v.steer).toBeGreaterThan(0);
    expect(v.yaw).toBeLessThan(-0.05);
  });
});
