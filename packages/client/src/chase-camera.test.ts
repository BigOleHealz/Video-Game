import { describe, expect, it } from 'vitest';
import { ChaseYaw } from './chase-camera';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const dt = 1 / 60;

describe('chase camera yaw', () => {
  it('swings behind the car once on getting in', () => {
    const c = new ChaseYaw();
    let yaw = 2;
    for (let i = 0; i < 60 * 4; i++) yaw = c.update(yaw, 0, false, dt);
    expect(Math.abs(wrap(yaw))).toBeLessThan(0.02);
  });

  it('never pulls a look-back round behind the car, however long it is held', () => {
    const c = new ChaseYaw();
    let yaw = 0;
    for (let i = 0; i < 60; i++) yaw = c.update(yaw, 0, false, dt);
    // The player looks back over their shoulder, then lets go of the mouse.
    yaw += Math.PI;
    yaw = c.update(yaw, 0, true, dt);
    for (let i = 0; i < 60 * 20; i++) yaw = c.update(yaw, 0, false, dt);
    expect(Math.abs(wrap(yaw - Math.PI))).toBeLessThan(1e-9);
  });

  it('turns with the car, so the view keeps its angle to the car through a corner', () => {
    const c = new ChaseYaw();
    let yaw = 0;
    for (let i = 0; i < 60 * 3; i++) yaw = c.update(yaw, 0, false, dt);
    yaw = c.update(yaw + 0.8, 0, true, dt);
    let car = 0;
    for (let i = 0; i < 60 * 5; i++) {
      car += 0.6 * dt;
      yaw = c.update(yaw, car, false, dt);
    }
    expect(Math.abs(wrap(yaw - car - 0.8))).toBeLessThan(1e-6);
  });

  it('cancels the getting-in swing as soon as the player looks around', () => {
    const c = new ChaseYaw();
    let yaw = c.update(2, 0, false, dt);
    yaw = c.update(yaw, 0, true, dt);
    const held = yaw;
    for (let i = 0; i < 60 * 4; i++) yaw = c.update(yaw, 0, false, dt);
    expect(yaw).toBeCloseTo(held, 9);
  });

  it('leaves the on-foot camera alone', () => {
    const c = new ChaseYaw();
    expect(c.update(1.3, null, false, dt)).toBe(1.3);
    for (let i = 0; i < 100; i++) expect(c.update(1.3, null, false, dt)).toBe(1.3);
  });
});
