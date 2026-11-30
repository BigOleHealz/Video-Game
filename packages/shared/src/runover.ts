/**
 * A car rolling over someone lying in the road (a body, or a person knocked down): each axle bumps
 * over them in turn, the front then the rear. Each bump costs a little speed and kicks the sprung
 * body (nose up as the front wheels climb, then nose down as the rears do; leaning away from the side
 * that rode over). The server applies it; clients hear and see it from the car's pose.
 */
import { CHEETAH, type VehicleState } from './vehicle';

/** Axle bits for axlesCrossed. */
export const Axle = { Front: 1, Rear: 2 } as const;

/** Below this road speed (m/s) a wheel just eases over a body. */
export const BODY_BUMP_MIN_SPEED = 1;
/** Speed a bump takes (m/s) at BODY_BUMP_FULL_SPEED and above, less below it. */
export const BODY_BUMP_SPEED_LOSS = 0.35;
const BODY_BUMP_FULL_SPEED = 10;
/** The kick a bump gives the sprung body (rad/s of pitch and roll rate) at full speed. */
export const BODY_BUMP_PITCH_RATE = 0.9;
export const BODY_BUMP_ROLL_RATE = 0.7;
/** How far either side of the centre line (m) a body is under the car's wheels or floor. */
export const BODY_UNDER_REACH = CHEETAH.halfWidth + 0.35;

/** Where each axle is, metres ahead of the car's centre (front positive). */
const FRONT_AT = -CHEETAH.axles[0];
const REAR_AT = -CHEETAH.axles[1];

/**
 * The axles (Axle bits) that rolled over a point (bx, bz) as the car moved from one pose to the next, and how far
 * to the car's right the point lies (m; negative is left). 0 axles when it was never under the car.
 */
export function axlesCrossed(
  fromX: number,
  fromZ: number,
  fromYaw: number,
  toX: number,
  toZ: number,
  toYaw: number,
  bx: number,
  bz: number,
): { axles: number; side: number } {
  const side = (bx - toX) * Math.cos(toYaw) - (bz - toZ) * Math.sin(toYaw);
  if (Math.abs(side) > BODY_UNDER_REACH) return { axles: 0, side };
  const before = (bx - fromX) * -Math.sin(fromYaw) + (bz - fromZ) * -Math.cos(fromYaw);
  const after = (bx - toX) * -Math.sin(toYaw) + (bz - toZ) * -Math.cos(toYaw);
  let axles = 0;
  if ((before - FRONT_AT) * (after - FRONT_AT) < 0) axles |= Axle.Front;
  if ((before - REAR_AT) * (after - REAR_AT) < 0) axles |= Axle.Rear;
  return { axles, side };
}

/**
 * One axle rolling over a body `side` metres right of the centre line: a little speed lost and a kick to the body's
 * pitch and roll. Returns the speed taken (m/s).
 */
export function bumpOverBody(v: VehicleState, axle: number, side: number): number {
  const pace = Math.abs(v.speed);
  if (pace < BODY_BUMP_MIN_SPEED) return 0;
  const k = Math.min(1, pace / BODY_BUMP_FULL_SPEED);
  const lost = Math.min(pace, BODY_BUMP_SPEED_LOSS * k);
  v.speed -= Math.sign(v.speed) * lost;
  // Going forward the front climbs first (nose up is negative pitch); reversing, the same axle lifts the same end.
  v.pitchRate += (axle === Axle.Front ? -1 : 1) * BODY_BUMP_PITCH_RATE * k;
  // The side that rides up leans the roof away from it (positive roll leans right).
  const off = Math.max(-1, Math.min(1, side / CHEETAH.halfWidth));
  v.rollRate -= off * BODY_BUMP_ROLL_RATE * k;
  return lost;
}
