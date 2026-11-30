import type { VehicleState } from './vehicle';

/**
 * Bailing out of a moving car. Below CAR_BAIL_SPEED the driver steps out as before. Faster, they leave with part of the
 * car's momentum: knocked down, sliding and tumbling along the road (the knockdown slide, so the server and the
 * client's prediction move them the same way), and hurt in proportion to how fast the car was going.
 */
export const CAR_BAIL_SPEED = 5;
/** The share of the car's velocity the body carries out of the door: a roll and a slide, not a launch. */
export const CAR_BAIL_CARRY = 0.5;
/** The fastest a bailing body slides (m/s): with the knockdown slide's braking that's at most about 4.6 m along the road. */
export const CAR_BAIL_MAX_SLIDE = 8;
/** Damage per m/s of car speed over CAR_BAIL_SPEED, and the most a bail does. */
export const CAR_BAIL_DAMAGE_PER_MS = 2.2;
export const CAR_BAIL_MAX_DAMAGE = 75;

/** The car's velocity over the ground (forward plus the sideways slip), m/s. */
export function carVelocity(v: Pick<VehicleState, 'yaw' | 'speed' | 'lateral'>): { vx: number; vz: number } {
  const s = Math.sin(v.yaw);
  const c = Math.cos(v.yaw);
  // Forward is (-sin, -cos); the car's right is (cos, -sin).
  return { vx: -s * v.speed + c * v.lateral, vz: -c * v.speed - s * v.lateral };
}

/** The slide a driver bails out with, or null when the car is slow enough to step out of. */
export function bailVelocity(v: Pick<VehicleState, 'yaw' | 'speed' | 'lateral'>): { vx: number; vz: number; speed: number } | null {
  const car = carVelocity(v);
  const speed = Math.hypot(car.vx, car.vz);
  if (speed < CAR_BAIL_SPEED) return null;
  const k = Math.min(CAR_BAIL_CARRY, CAR_BAIL_MAX_SLIDE / speed);
  return { vx: Math.fround(car.vx * k), vz: Math.fround(car.vz * k), speed };
}

/** What bailing out at `speed` m/s costs in health. */
export const bailDamage = (speed: number): number => Math.min(CAR_BAIL_MAX_DAMAGE, Math.max(0, (speed - CAR_BAIL_SPEED) * CAR_BAIL_DAMAGE_PER_MS));
