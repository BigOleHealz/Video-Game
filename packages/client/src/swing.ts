import { TICK_DT, type WeaponDef } from '@game/shared';

/** How a melee weapon is held at one moment, as the gun root's rotation (radians, order YXZ). */
export interface SwingPose {
  /** Turn about the body's up axis: negative is to the right, positive to the left. */
  yaw: number;
  /** Tilt up from level. */
  pitch: number;
  roll: number;
}

/** Held at the ready: up and a little to the right, like a batter waiting on the pitch. */
export const READY: SwingPose = { yaw: -0.55, pitch: 1.05, roll: 0 };
/** Wound back over the right shoulder. */
const COCKED: SwingPose = { yaw: -1.75, pitch: 0.85, roll: -0.4 };
/** Level and straight ahead: the moment of contact. */
const STRIKE: SwingPose = { yaw: 0, pitch: 0.12, roll: 0 };
/** Carried through round to the left. */
const FOLLOW: SwingPose = { yaw: 1.55, pitch: 0.45, roll: 0.35 };
/** Seconds the follow-through takes after contact. */
const FOLLOW_TIME = 0.14;

const smooth = (t: number): number => t * t * (3 - 2 * t);
const mix = (a: SwingPose, b: SwingPose, t: number): SwingPose => ({ yaw: a.yaw + (b.yaw - a.yaw) * t, pitch: a.pitch + (b.pitch - a.pitch) * t, roll: a.roll + (b.roll - a.roll) * t });

/**
 * The swing, `age` seconds after it started: wind back for the first 60% of the wind-up, whip
 * through to reach the strike exactly when the server lands the hit, follow through, then settle
 * back to the ready pose before the next swing can start.
 */
export function swingPose(weapon: WeaponDef, age: number): SwingPose {
  const windup = (weapon.windup ?? 0) * TICK_DT;
  const total = weapon.interval * TICK_DT;
  if (!(age >= 0) || age >= total) return READY;
  const cock = windup * 0.6;
  if (age < cock) return mix(READY, COCKED, smooth(age / cock));
  // The whip accelerates into contact.
  if (age < windup) {
    const t = (age - cock) / (windup - cock);
    return mix(COCKED, STRIKE, t * t);
  }
  const follow = Math.min(FOLLOW_TIME, (total - windup) * 0.4);
  if (age < windup + follow) {
    const t = (age - windup) / follow;
    return mix(STRIKE, FOLLOW, 1 - (1 - t) * (1 - t));
  }
  return mix(FOLLOW, READY, smooth((age - windup - follow) / (total - windup - follow)));
}
