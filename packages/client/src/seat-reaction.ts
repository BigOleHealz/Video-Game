import { slumpFromPush, slumpSpring } from './seated-pose';

/**
 * A seated body's reaction to a round (#783): the head and trunk thrown the way the round was flying, worked out from
 * the shot event alone (its direction in the car's frame), so every client that saw the shot poses it the same.
 *
 * All angles in radians, over the seat's own pose: `lean` folds the trunk forward (negative throws it back), `roll`
 * tips it toward the car's right (negative, its left); `headPitch` and `headRoll` the same for the head on the neck.
 */
export interface SeatReaction {
  lean: number;
  roll: number;
  headPitch: number;
  headRoll: number;
}

export const NO_REACTION: SeatReaction = { lean: 0, roll: 0, headPitch: 0, headRoll: 0 };

/** How long a survivable hit's snap takes to die away, s (after this the reaction is nothing). */
export const HIT_REACTION_TIME = 1.4;

/** How far a survivable hit throws the head and the trunk at its peak, rad. */
const HIT_HEAD = 0.85;
const HIT_TRUNK = 0.3;
/** A killing round: how far past the plain slump (vehicle-seat.ts) the head and trunk roll toward the push, rad. */
const KILL_HEAD_ROLL = 0.55;
const KILL_TRUNK_ROLL = 0.32;
/** Of the plain slump's forward fold (SLUMP_SPINE, SLUMP_HEAD), the share one unit of `fwd` changes. */
const KILL_FOLD = 0.7;
const KILL_HEAD_FOLD = 0.55;

/**
 * A survivable hit's shape over time `t` (s since the round): a snap that peaks within a tenth of a second, a damped
 * wobble on the neck, and gone by HIT_REACTION_TIME. 0 before the round and after.
 */
export function hitCurve(t: number): number {
  if (t <= 0 || t >= HIT_REACTION_TIME) return 0;
  const snap = 1 - Math.exp(-t / 0.025);
  const recover = Math.exp(-t / 0.28);
  const wobble = 0.8 + 0.2 * Math.cos(16 * t);
  // Eased to exactly nothing at the end, so the pose doesn't step.
  const tail = Math.min(1, (HIT_REACTION_TIME - t) / 0.3);
  return snap * recover * wobble * tail;
}

/**
 * The reaction `t` seconds after a round flying along `push` (its direction in the car's frame: +x the car's right,
 * -z its front, as `toCarFrame` has it) hit a seated body. A survivable hit snaps the head and chest away from the
 * shooter and lets them come back; a kill (`dead`) springs into a slump down the push, on top of the plain slump, and
 * holds it. `fallback` is the side a round flying straight along the car rolls the body to.
 */
export function seatReaction(push: { x: number; z: number }, dead: boolean, t: number, fallback: 1 | -1 = 1): SeatReaction {
  const len = Math.hypot(push.x, push.z);
  if (len < 1e-6 || t < 0) return NO_REACTION;
  const x = push.x / len;
  const z = push.z / len;
  if (dead) {
    // slumpFromPush's side is -1 for the car's right (its SLUMP_RIGHT): turn it into this file's + right.
    const aim = slumpFromPush({ x, z }, fallback);
    const right = -aim.side;
    const k = slumpSpring(t);
    return {
      lean: (aim.fwd - 1) * KILL_FOLD * k,
      roll: right * aim.lat * KILL_TRUNK_ROLL * k,
      headPitch: (aim.fwd - 1) * KILL_HEAD_FOLD * k,
      headRoll: right * aim.lat * KILL_HEAD_ROLL * k,
    };
  }
  const k = hitCurve(t);
  if (k === 0) return NO_REACTION;
  // Flying toward the back of the car (z > 0, shot from ahead) throws the head back; from behind, forward.
  return { lean: -z * HIT_TRUNK * 0.6 * k, roll: x * HIT_TRUNK * k, headPitch: -z * HIT_HEAD * k, headRoll: x * HIT_HEAD * k };
}

/** A round's direction (world) turned into a car's frame (+x its right, -z its front): as `toCarFrame` turns directions. */
export function pushInCar(dir: readonly [number, number, number] | readonly number[], carYaw: number): { x: number; z: number } {
  const c = Math.cos(carYaw);
  const s = Math.sin(carYaw);
  return { x: dir[0]! * c - dir[2]! * s, z: dir[0]! * s + dir[2]! * c };
}

/** Whether a round into someone splashes the ground beyond them: not when they sat in a car (the cabin takes it). */
export function bleedsOnGround(shot: { seated?: boolean }): boolean {
  return !shot.seated;
}
