import { describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { ALL_WHEELS, axleGrip, flatCount, Wheel, wheelHit } from './tyres';
import { CHEETAH, createVehicle, stepVehicle, type VehicleState } from './vehicle';

/** Drives straight with the wheel centred for `seconds` from `speed` (m/s), flat out unless `throttle` says otherwise. */
const drive = (flats: number, seconds: number, speed = 0, throttle = 1): VehicleState => {
  const v = createVehicle(1, 0, 0, 0);
  v.speed = speed;
  if (flats) v.flats = flats;
  for (let t = 0; t < seconds / TICK_DT; t++) stepVehicle(v, { throttle, steer: 0 }, TICK_DT);
  return v;
};

describe('flat tyres', () => {
  it('counts and grips per axle', () => {
    expect(flatCount(0)).toBe(0);
    expect(flatCount(ALL_WHEELS)).toBe(4);
    expect(axleGrip(Wheel.FrontLeft)[0]).toBeLessThan(1);
    expect(axleGrip(Wheel.FrontLeft)[1]).toBe(1);
  });

  it('a shot low on the side of the car by an axle hits that wheel; bodywork and the roof miss', () => {
    const axles = CHEETAH.axles;
    const w = CHEETAH.halfWidth;
    expect(wheelHit(-axles[0], -w, 0.3, axles, w)).toBe(Wheel.FrontLeft);
    expect(wheelHit(-axles[0], w, 0.3, axles, w)).toBe(Wheel.FrontRight);
    expect(wheelHit(-axles[1], -w, 0.3, axles, w)).toBe(Wheel.RearLeft);
    expect(wheelHit(-axles[1], w, 0.3, axles, w)).toBe(Wheel.RearRight);
    // The door between the wheels, the roof, the bonnet.
    expect(wheelHit(0, w, 0.3, axles, w)).toBe(0);
    expect(wheelHit(-axles[0], w, 1.1, axles, w)).toBe(0);
    expect(wheelHit(-axles[0], 0, 0.3, axles, w)).toBe(0);
  });

  it('a flat on one side pulls the car toward it with the wheel straight', () => {
    // Positive yaw turns toward -X, the car's left.
    const left = drive(Wheel.FrontLeft, 3, 20);
    const right = drive(Wheel.FrontRight, 3, 20);
    const none = drive(0, 3, 20);
    expect(none.yaw).toBeCloseTo(0, 5);
    expect(left.yaw).toBeGreaterThan(0.08);
    expect(right.yaw).toBeLessThan(-0.08);
    // Rear flats pull too.
    expect(drive(Wheel.RearLeft, 3, 20).yaw).toBeGreaterThan(0.04);
  });

  it('lowers the top speed, more with each flat', () => {
    const top = (flats: number) => Math.abs(drive(flats, 30).speed);
    const full = top(0);
    const one = top(Wheel.RearLeft | Wheel.RearRight);
    const all = top(ALL_WHEELS);
    expect(one).toBeLessThan(full * 0.75);
    expect(all).toBeLessThan(one * 0.8);
    expect(all).toBeGreaterThan(5);
  });

  it('brakes take longer to stop the car on the rims', () => {
    const stop = (flats: number) => {
      const v = createVehicle(1, 0, 0, 0);
      v.speed = 25;
      if (flats) v.flats = flats;
      let t = 0;
      while (v.speed > 0.5 && t < 20) {
        // Both sides flat, so it brakes straight.
        stepVehicle(v, { throttle: -1, steer: 0 }, TICK_DT);
        t += TICK_DT;
      }
      return t;
    };
    expect(stop(ALL_WHEELS)).toBeGreaterThan(stop(0) * 1.3);
  });
});
