import { MarinePhase } from '@game/shared';

/**
 * How an alligator's attack is drawn, from footage of real ones taking prey and the biomechanics of the death roll
 * (Fish, Bostic, Nicastro and Beneski, "Death roll of the alligator: mechanics of twist feeding in water", J. Exp. Biol.
 * 2007): the strike is a burst out of the water with the head swept sideways and the jaws wide; they slam shut; then the
 * whole animal spins about its long axis, legs tucked flat against its sides and head and tail bent to one side (the
 * bend is what drives the spin), in bursts of a turn or two a second with pauses between. Pure numbers here, so they
 * can be tested; sea-life.ts puts them on the bones.
 */

/** A burst of the roll: when it starts (s into the hold), how long it lasts (s) and how many whole turns it makes. */
interface Burst {
  start: number;
  seconds: number;
  turns: number;
}

/**
 * The roll's bursts, from the jaws closing: two turns as soon as it has hold (the server's live roll lasts 2.2 s, so a
 * victim who survives sees it end square), then, if it's still holding (a kill), one more as it takes the body under.
 */
export const ROLL_BURSTS: readonly Burst[] = [
  { start: 0.05, seconds: 2.0, turns: 2 },
  { start: 2.6, seconds: 1.1, turns: 1 },
];

const TAU = Math.PI * 2;

/**
 * The roll's angle (rad, one way) `t` seconds into the hold: each burst eases in and out (its speed 1 - cos, nothing at
 * either end, twice its mean at its middle), so it always stops on whole turns, belly down.
 */
export function rollAngle(t: number): number {
  let angle = 0;
  for (const b of ROLL_BURSTS) {
    if (t <= b.start) break;
    const u = Math.min(1, (t - b.start) / b.seconds);
    angle += b.turns * TAU * (u - Math.sin(TAU * u) / TAU);
  }
  return angle;
}

/** How hard it's rolling `t` seconds into the hold, 0 (still) to 1 (a burst at its fastest). */
export function rollEffort(t: number): number {
  for (const b of ROLL_BURSTS) {
    const u = (t - b.start) / b.seconds;
    if (u > 0 && u < 1) return (1 - Math.cos(TAU * u)) / 2;
  }
  return 0;
}

/** Whether it's in a burst of the roll `t` seconds into the hold (the bend held, the tail driving). */
export function rolling(t: number): boolean {
  return ROLL_BURSTS.some((b) => t > b.start - 0.1 && t < b.start + b.seconds);
}

/** The pose an alligator's bones are eased towards, from what it's doing. */
export interface GatorPose {
  /** Jaws open (rad down from shut), and how fast they get there (1/s). */
  gape: number;
  jawRate: number;
  /** Neck: swung sideways (rad, + to its left) and raised (rad). */
  neckYaw: number;
  neckPitch: number;
  /** The tail's sweep (rad each joint) and its rate (rad/s of the stroke); its bend to one side (rad each joint, + left). */
  sweep: number;
  stroke: number;
  tailBend: number;
  /** Legs: 0 splayed as modelled (walking, basking), 1 folded back flat along the flanks (swimming hard, rolling). */
  tuck: number;
  /** The front of the body lifted out of the water (m, for a 1 m animal) and the nose raised (rad): a lunge. */
  rise: number;
  pitch: number;
}

/**
 * The pose for `phase`, `age` seconds into it, `effort` 0..1 how hard it's swimming, `side` ±1 the side it strikes and
 * rolls to (by id), `afloat` whether it's in the water.
 */
export function gatorPose(phase: MarinePhase, age: number, effort: number, side: number, afloat: boolean, time: number, id: number): GatorPose {
  const pose: GatorPose = { gape: 0, jawRate: 3, neckYaw: 0, neckPitch: 0, sweep: 0.06 + 0.3 * effort, stroke: 1.4 + 3.5 * effort, tailBend: 0, tuck: afloat ? 0.45 + 0.55 * Math.min(1, effort * 1.6) : 0, rise: 0, pitch: 0 };
  switch (phase) {
    case MarinePhase.Dead:
      return { ...pose, sweep: 0, stroke: 0, tuck: 0.3 };
    case MarinePhase.Bask:
      // Hauled out in the sun, legs splayed, mouth agape to cool.
      return { ...pose, gape: 0.32 + 0.04 * Math.sin(time * 0.3 + id), sweep: 0.015, stroke: 0.4, tuck: 0 };
    case MarinePhase.Stalk:
      // Low and slow, legs folded back, the tail sculling.
      return { ...pose, tuck: 1, sweep: 0.12 + 0.2 * effort };
    case MarinePhase.Charge: {
      // The burst: front up out of the water, head cocked away to sweep across, jaws flung wide, tail thrashing.
      const k = Math.min(1, age / 0.15);
      return { ...pose, gape: 1.1, jawRate: 16, neckYaw: -side * 0.38 * Math.min(1, age / 0.2), neckPitch: 0.16, sweep: 0.55, stroke: 12, tuck: 1, rise: 0.055 * k, pitch: 0.16 * k };
    }
    case MarinePhase.Bite: {
      // The jaws slam shut as the head sweeps through to the other side: the side-swipe strike.
      return { ...pose, gape: 0.06, jawRate: 45, neckYaw: side * 0.3, neckPitch: 0.06, sweep: 0.3, stroke: 9, tuck: 1, rise: 0.03, pitch: 0.06 };
    }
    case MarinePhase.Feed: {
      // The death roll: clamped on, legs tucked, head and tail bent hard to one side through each burst.
      const bend = rolling(age) ? 1 : 0.35;
      return { ...pose, gape: 0.1, jawRate: 20, neckYaw: side * 0.42 * bend, neckPitch: 0, sweep: 0.08 * rollEffort(age), stroke: 6, tailBend: side * 0.26 * bend, tuck: 1, rise: 0, pitch: 0 };
    }
    default:
      return pose;
  }
}
