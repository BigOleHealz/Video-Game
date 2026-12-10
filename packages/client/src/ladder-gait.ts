import { DIVE_HEIGHT, DOCK_LADDER_OUT, DOCK_LADDER_RAIL_HALF, DOCK_LADDER_RAIL_Y, DOCK_LADDER_TREADS, RUNG_COUNT, RUNG_HALF, RUNG_PITCH, STILE_TOP } from '@game/shared';

/**
 * The ladder gait: where each hand and foot of a climber on the high-dive's ladder is, from the climber's height
 * alone. Each limb holds a rung while it takes weight and moves up four rungs at a time, diagonal pairs in turn
 * (left hand with right foot, then right hand with left foot). Pure numbers, so locomotion.ts (the clip's timing)
 * and ladder-pose.ts (the IK) share it and tests can check it.
 */

/** One full cycle of the climb (m): every limb goes up four rungs, the body 1.2 m. */
export const LADDER_CYCLE = 4 * RUNG_PITCH;
/** Shifts the cycle so the climb tops out with the left-hand pair just planted and the other about to go. */
const PHASE_Y = RUNG_PITCH;
/** The share of the cycle each limb spends moving to its next rung; it holds its rung for the rest. */
const MOVE = 0.5;
/** Where in the climb clip (0..1) its left hand leaves its hold: the clip is played from there, locked to the rungs. */
export const CLIP_LEAD = 0.1;

export const Limb = { LeftHand: 0, RightHand: 1, LeftFoot: 2, RightFoot: 3 } as const;
/** Each limb's start in the cycle and its rung offset (rungs above the body's when it lets go). */
const LIMBS = [
  { phase: 0, rung: 3 },
  { phase: 0.5, rung: 5 },
  { phase: 0.5, rung: 1 },
  { phase: 0, rung: -1 },
] as const;

export const ease = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** How far through the climb clip (0..1) a climber at height `y` is. Pure, for tests. */
export const ladderClipPhase = (y: number): number => {
  const u = (y + PHASE_Y) / LADDER_CYCLE + CLIP_LEAD;
  return u - Math.floor(u);
};

/** Where one limb goes: its rung (counted from the ground, 0), the target's height, out from the rung plane toward the climber, and across. */
export interface LimbTarget {
  rung: number;
  y: number;
  out: number;
  across: number;
  /** 0 while it holds its rung, rising to 1 mid-move and back. */
  lift: number;
}

/**
 * Where limb `limb` of a climber whose feet are at height `y` goes. Pure, for tests. The high-dive's ladder by default;
 * another (a building's, on the same rung pitch from the ground) gives its deck's height, its rung count and its
 * stiles' top.
 */
export function ladderLimb(limb: number, y: number, deck: number = DIVE_HEIGHT, rungs: number = RUNG_COUNT, stileTop: number = STILE_TOP): LimbTarget {
  const spec = LIMBS[limb]!;
  const hand = limb < 2;
  const left = limb === Limb.LeftHand || limb === Limb.LeftFoot;
  const u = (y + PHASE_Y) / LADDER_CYCLE - spec.phase;
  const n = Math.floor(u);
  const t = (u - n) / MOVE;
  const e = ease(t);
  const lift = t < 1 ? Math.sin(Math.PI * Math.min(1, t)) : 0;
  const rung = 4 * (n + e) + spec.rung;
  const side = left ? -1 : 1;
  if (hand) {
    // Over the top rung, the stiles (they stand up past the deck as handholds).
    const h = rung * RUNG_PITCH;
    if (h > rungs * RUNG_PITCH + 0.05) return { rung, y: Math.min(h, stileTop - 0.08), out: 0.04 + 0.1 * lift, across: side * RUNG_HALF, lift };
    return { rung, y: h + 0.04, out: 0.05 + 0.12 * lift, across: side * 0.17, lift };
  }
  // Feet: the ankle a little over the rung and behind it, the ball of the foot on it; on the ground below the
  // first rung, and on the deck past the last.
  const h = Math.max(0, Math.min(deck, rung * RUNG_PITCH));
  return { rung, y: h + 0.075, out: 0.09 + 0.14 * lift, across: side * 0.11, lift };
}

/** A limb's target on a dock ladder: out from the deck's edge, across (to the climber's right), height, and IK weight. */
export interface DockLimb {
  out: number;
  across: number;
  y: number;
  weight: number;
}

/** Fades: 0 before `a`, 1 from `b`. */
const ramp = (t: number, a: number, b: number): number => ease((t - a) / (b - a));

/**
 * Where the hands and feet go `t` (0..1) of the way up a dock's boarding ladder out of the water (swim.ts
 * stepLadder): both hands on the rails' loops, pushing down as the body comes up; the left foot onto the first
 * tread, the right onto the second, then each onto the deck as the body steps in over its edge. Pure, for tests.
 */
export function dockLadderLimbs(t: number): DockLimb[] {
  const rail = DOCK_LADDER_OUT + 0.08;
  const tread = DOCK_LADDER_OUT + 0.24;
  const hands = ramp(t, 0, 0.1) * (1 - ramp(t, 0.66, 0.78));
  const feetOff = 1 - ramp(t, 0.86, 0.97);
  /** A foot from `from` to `to` (height, out) over [a, b], lifting clear of the treads on the way. */
  const step = (a: number, b: number, from: [number, number], to: [number, number]): [number, number] => {
    const k = ramp(t, a, b);
    const lift = Math.sin(Math.PI * Math.min(1, Math.max(0, (t - a) / (b - a)))) * 0.08;
    return [from[0] + (to[0] - from[0]) * k + lift, from[1] + (to[1] - from[1]) * k + lift];
  };
  // Each foot leaves its tread before the body rises past it, and lands on the deck a little ahead of the body as it steps in.
  const [t1, t2] = DOCK_LADDER_TREADS;
  const [ly, lo] = t < 0.5 ? [t1 + 0.075, tread] : step(0.5, 0.64, [t1 + 0.075, tread], [0.075, -0.15]);
  const [ry, ro] = t < 0.62 ? [t2 + 0.075, tread] : step(0.62, 0.78, [t2 + 0.075, tread], [0.075, -0.42]);
  return [
    { out: rail, across: -DOCK_LADDER_RAIL_HALF, y: DOCK_LADDER_RAIL_Y + 0.03, weight: hands },
    { out: rail, across: DOCK_LADDER_RAIL_HALF, y: DOCK_LADDER_RAIL_Y + 0.03, weight: hands },
    { out: lo, across: -0.12, y: ly, weight: ramp(t, 0.18, 0.3) * feetOff },
    { out: ro, across: 0.12, y: ry, weight: ramp(t, 0.3, 0.42) * feetOff },
  ];
}
