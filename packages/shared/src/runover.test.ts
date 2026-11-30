import { describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { Axle, axlesCrossed, BODY_BUMP_SPEED_LOSS, bumpOverBody } from './runover';
import { CHEETAH, createVehicle, settleBody } from './vehicle';

describe('running over a body', () => {
  it('the front axle then the rear roll over a body in the car\'s path, one tick each', () => {
    // A car heading north (-Z) at 10 m/s over a body 6 m ahead, slightly right of centre.
    const order: number[] = [];
    const x = 0;
    let z = 0;
    for (let t = 0; t < 30; t++) {
      const nz = z - 10 * TICK_DT;
      const hit = axlesCrossed(x, z, 0, x, nz, 0, 0.4, -6);
      if (hit.axles) order.push(hit.axles);
      if (hit.axles) expect(hit.side).toBeCloseTo(0.4, 5);
      z = nz;
    }
    expect(order).toEqual([Axle.Front, Axle.Rear]);
    // Off to the side of the car: never under it.
    expect(axlesCrossed(0, 0, 0, 0, -10, 0, CHEETAH.halfWidth + 1, -5).axles).toBe(0);
  });

  it('a bump costs a little speed, nose up for the front and down for the rear, leaning away from the side', () => {
    const v = createVehicle(1, 0, 0, 0);
    v.speed = 15;
    const lost = bumpOverBody(v, Axle.Front, 0.8);
    expect(lost).toBeCloseTo(BODY_BUMP_SPEED_LOSS);
    expect(v.speed).toBeCloseTo(15 - BODY_BUMP_SPEED_LOSS);
    expect(v.pitchRate).toBeLessThan(0);
    expect(v.rollRate).toBeLessThan(0);
    // The body answers through the suspension: it pitches and settles back.
    let lowest = 0;
    for (let t = 0; t < 10; t++) {
      settleBody(v, -Math.sin(v.yaw) * v.speed, -Math.cos(v.yaw) * v.speed, v.yaw, TICK_DT);
      lowest = Math.min(lowest, v.pitch);
    }
    expect(lowest).toBeLessThan(-0.01);
    const rear = createVehicle(2, 0, 0, 0);
    rear.speed = 15;
    bumpOverBody(rear, Axle.Rear, -0.8);
    expect(rear.pitchRate).toBeGreaterThan(0);
    expect(rear.rollRate).toBeGreaterThan(0);
    // At a crawl, nothing.
    const slow = createVehicle(3, 0, 0, 0);
    slow.speed = 0.5;
    expect(bumpOverBody(slow, Axle.Front, 0)).toBe(0);
  });
});
