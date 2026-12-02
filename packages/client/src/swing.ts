import { TICK_DT, type WeaponDef } from '@game/shared';

/** Where the hands are (avatar frame: right, up from the feet, forward is -Z) and how the weapon is turned at one moment. */
export interface SwingPose {
  /** The grip point between the hands. */
  at: [number, number, number];
  /** Turn about the body's up axis: negative is to the right, positive to the left. */
  yaw: number;
  /** Tilt up from level; past a quarter turn the tip leans back over the batter. */
  pitch: number;
  roll: number;
  /** How far the hips and chest have turned about the body's up axis (negative is to the right). */
  twist: number;
}

/** At rest and on the move: the bat leans back on the right shoulder, held at the knob by both hands in front of it. */
export const READY: SwingPose = { at: [0.2, 1.26, -0.26], yaw: -0.15, pitch: 1.95, roll: 0, twist: 0 };
/** Loaded: hands drawn back by the right ear, the bat laid back and out to the right, the hips and chest coiled away. */
const COCKED: SwingPose = { at: [0.25, 1.4, -0.1], yaw: -1.8, pitch: 1.05, roll: -0.3, twist: -0.75 };
/** Contact: arms out in front, the bat level and straight ahead, the hips already open. */
const STRIKE: SwingPose = { at: [0.02, 1.2, -0.5], yaw: 0, pitch: 0.05, roll: 0, twist: 0.25 };
/** Carried through round to the left, the bat finishing up behind the left shoulder. */
const FOLLOW: SwingPose = { at: [-0.1, 1.4, -0.24], yaw: 2.0, pitch: 0.9, roll: 0.3, twist: 0.9 };
/** Seconds the follow-through takes after contact. */
const FOLLOW_TIME = 0.16;

const smooth = (t: number): number => t * t * (3 - 2 * t);
const mix = (a: SwingPose, b: SwingPose, t: number): SwingPose => ({
  at: [a.at[0] + (b.at[0] - a.at[0]) * t, a.at[1] + (b.at[1] - a.at[1]) * t, a.at[2] + (b.at[2] - a.at[2]) * t],
  yaw: a.yaw + (b.yaw - a.yaw) * t,
  pitch: a.pitch + (b.pitch - a.pitch) * t,
  roll: a.roll + (b.roll - a.roll) * t,
  twist: a.twist + (b.twist - a.twist) * t,
});

/**
 * The swing, `age` seconds after it started: load back for the first 60% of the wind-up, whip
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

/** The gun root's turn and drop for a C4 throw or a mine being laid, and whether the charge is still in the hands. */
export interface ChargePose {
  pitch: number;
  yaw: number;
  drop: number;
  held: boolean;
}

const C4_BACK = 0.16;
const C4_RELEASE = 0.27;
const MINE_DOWN = 0.36;

/**
 * `age` seconds into a throw (C4: an underarm lob, the arms swung back and then up and out, letting go on the way up)
 * or a lay (mine: reaching down to the ground and setting it there), `total` seconds from one to the next. The next
 * charge comes back into the hands just before the next can go.
 */
export function chargePose(mine: boolean, age: number, total: number): ChargePose {
  const back = total - 0.1;
  if (!(age >= 0) || age >= total) return { pitch: 0, yaw: 0, drop: 0, held: true };
  if (mine) {
    if (age < MINE_DOWN) {
      const k = smooth(age / MINE_DOWN);
      return { pitch: -1.15 * k, yaw: 0, drop: -0.3 * k, held: true };
    }
    const k = smooth(Math.min(1, (age - MINE_DOWN) / Math.max(0.05, back - MINE_DOWN)));
    return { pitch: -1.15 * (1 - k), yaw: 0, drop: -0.3 * (1 - k), held: age >= back };
  }
  if (age < C4_BACK) {
    const k = smooth(age / C4_BACK);
    return { pitch: -1.05 * k, yaw: 0.35 * k, drop: -0.05 * k, held: true };
  }
  if (age < C4_RELEASE + 0.08) {
    const k = Math.min(1, (age - C4_BACK) / (C4_RELEASE + 0.08 - C4_BACK));
    return { pitch: -1.05 + 1.85 * k * (2 - k), yaw: 0.35 * (1 - k), drop: -0.05 * (1 - k), held: age < C4_RELEASE };
  }
  const k = smooth(Math.min(1, (age - C4_RELEASE - 0.08) / Math.max(0.05, back - C4_RELEASE - 0.08)));
  return { pitch: 0.8 * (1 - k), yaw: 0, drop: 0, held: age >= back };
}
