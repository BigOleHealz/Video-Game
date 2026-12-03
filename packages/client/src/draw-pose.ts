import { holsterOf, type HolsterId } from './holsters';

type Vec3 = [number, number, number];

/** Seconds from the hand on the holster to the weapon up in the ready hold. */
export const DRAW_TIME = 0.45;
/** How far into the draw the left hand joins the right on the weapon. */
export const DRAW_TWO_HANDS = 0.55;

/**
 * Where each holster wears its weapon, as where its grip (the right hand's place on it) sits and how it's turned, in
 * the avatar's frame (metres, YXZ Euler; forward is -Z, +X the right, the gun runs along its root's -Z). A draw starts
 * here and blends into the hold.
 * The long guns sling diagonally across the back, muzzle up past the left shoulder; the tubes ride up the right
 * shoulder; the pistols sit muzzle-down on the right hip; the remote hangs at the left wrist; charges sit in a chest
 * pouch; a bat or sword hangs low in the right hand. The pack holds no weapon, and throwables keep their own pose.
 */
export const WORN: Readonly<Record<HolsterId, { at: Vec3; turn: Vec3 } | null>> = {
  back: { at: [0.14, 1.08, 0.15], turn: [2.2, -1.2, 0] },
  shoulder: { at: [0.2, 1.22, 0.1], turn: [1.75, 0, 0.2] },
  hip: { at: [0.22, 0.95, 0.03], turn: [-1.5, 0, 0] },
  wrist: { at: [-0.2, 1.0, -0.06], turn: [-0.7, 0.4, 0] },
  chest: { at: [0.04, 1.24, -0.15], turn: [-1.2, 0, 0] },
  hands: { at: [0.3, 0.9, 0.02], turn: [-1.3, 0, 0] },
  pack: null,
};

/** The worn pose a weapon is drawn from, or null for one drawn some other way (fists, throwables). */
export function wornPose(weapon: number): { at: Vec3; turn: Vec3 } | null {
  const h = holsterOf(weapon);
  return h ? WORN[h] : null;
}

/**
 * How far a draw has come `age` seconds after the switch: 0 on the holster, 1 in the hold (eased in and out), and
 * whether the left hand is on the weapon yet. Null once it's done.
 */
export function drawBlend(age: number): { t: number; twoHands: boolean } | null {
  if (!(age < DRAW_TIME)) return null;
  const x = Math.max(0, age / DRAW_TIME);
  return { t: x * x * (3 - 2 * x), twoHands: x >= DRAW_TWO_HANDS };
}
