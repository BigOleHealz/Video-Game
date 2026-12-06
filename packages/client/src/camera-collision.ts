import { caveStone, inCave, inSunbreakFlood, nearCaves, swimFloor, type Land } from '@game/shared';

/**
 * The on-foot camera against walls, ceilings and furniture, as modern third-person games do it. Two sweeps of a small
 * ball each frame:
 *
 * 1. Head to shoulder. The camera orbits a point over the right shoulder; with the right side against a wall that point
 *    is in the wall, and a camera behind it sees the wall from inside (or the street through it). The point comes in
 *    toward the head until it's clear.
 * 2. Shoulder to camera. Anything solid between them pulls the camera in along the same line, so it stays on the aim
 *    and never sits behind a wall, under a slab or inside a wardrobe.
 *
 * Both come in at once (a wall must never be seen through, even for a frame) and ease back out when the way clears, so
 * walking along a wall or past a doorframe doesn't make the camera pump in and out. Nothing here turns the view: free
 * look is the player's, and is never recentred.
 */

/** How far a ball of `radius` gets from o along the unit d before touching something, at most `max`. */
export type SphereCast = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, radius: number) => number;

type V3 = { x: number; y: number; z: number };

/** The camera's ball (m): wider than the near plane's half-width (~0.1 m), so no wall slips into the picture at an angle. */
export const CAMERA_RADIUS = 0.16;
/** The shoulder sweep's ball: thinner, so a doorframe beside the head doesn't push the view about. */
export const SHOULDER_RADIUS = 0.12;
/** Never nearer the aim point than this (m). */
export const NEAREST = 0.3;
/** How quickly the camera eases back out once clear (1/s): about a third of a second to get most of the way. */
export const EASE_OUT = 6;
/** Inside this distance of the aim point the player's own body would fill the screen: it is hidden. */
export const HIDE_BODY_WITHIN = 0.6;

export class CameraCollision {
  /** How much of the shoulder offset is in use (0..1), as drawn. */
  private shoulder = 1;
  /** The camera's distance from the aim point, as drawn (m). Infinity: nothing has held it in yet. */
  private boom = Infinity;

  /** Forget the eased state (getting into a vehicle, a teleport): the next frame starts from where it should be. */
  reset(): void {
    this.shoulder = 1;
    this.boom = Infinity;
  }

  /**
   * The aim point to orbit, pulled in from `shoulderAt` toward `head` when the shoulder is in a wall. Writes into `out`.
   */
  shoulderPoint(cast: SphereCast, head: V3, shoulderAt: V3, dt: number, out: V3): V3 {
    const dx = shoulderAt.x - head.x;
    const dy = shoulderAt.y - head.y;
    const dz = shoulderAt.z - head.z;
    const length = Math.hypot(dx, dy, dz);
    let want = 1;
    if (length > 1e-3) want = Math.max(0, cast(head.x, head.y, head.z, dx / length, dy / length, dz / length, length, SHOULDER_RADIUS)) / length;
    this.shoulder = want < this.shoulder ? want : this.shoulder + (want - this.shoulder) * Math.min(1, dt * EASE_OUT);
    out.x = head.x + dx * this.shoulder;
    out.y = head.y + dy * this.shoulder;
    out.z = head.z + dz * this.shoulder;
    return out;
  }

  /**
   * Where the camera goes: `wanted` (the orbit's place for it), pulled in along the line from `target` to just short of
   * the first thing in the way, easing back out once it clears. Writes into `out`; returns its distance from `target`.
   */
  boomPoint(cast: SphereCast, target: V3, wanted: V3, dt: number, out: V3): number {
    const dx = wanted.x - target.x;
    const dy = wanted.y - target.y;
    const dz = wanted.z - target.z;
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-3) {
      out.x = wanted.x;
      out.y = wanted.y;
      out.z = wanted.z;
      this.boom = length;
      return length;
    }
    const clear = Math.max(Math.min(NEAREST, length), cast(target.x, target.y, target.z, dx / length, dy / length, dz / length, length, CAMERA_RADIUS));
    // In at once; out smoothly. A zoom (length shrinking) is followed at once too.
    this.boom = clear <= this.boom ? clear : Math.min(clear, this.boom + (clear - this.boom) * Math.min(1, dt * EASE_OUT));
    const t = this.boom / length;
    out.x = target.x + dx * t;
    out.y = target.y + dy * t;
    out.z = target.z + dz * t;
    return this.boom;
  }
}

/** Steps along the boom the seabed check samples. */
const SEABED_STEPS = 12;
/** The camera stays this far (m) over the seabed. */
const SEABED_CLEAR = 0.3;

/**
 * How much of the boom from `from` to `to` (0..1) is clear of the seabed (a diver's camera among the reef wall's
 * ledges and cliffs, which aren't physics colliders): up to the last sample before one that is within SEABED_CLEAR of
 * the bed or under it. 1 when it's all clear.
 */
export function seabedClearance(lands: readonly Land[], from: V3, to: V3): number {
  let clear = 0;
  for (let i = 1; i <= SEABED_STEPS; i++) {
    const t = i / SEABED_STEPS;
    const x = from.x + (to.x - from.x) * t;
    const z = from.z + (to.z - from.z) * t;
    const y = from.y + (to.y - from.y) * t;
    // In Blackwater Caves the seabed is the roof: the tunnels' walls are physics colliders, which the sphere cast meets.
    // (So under Palm Cay in the Sunbreak Caves' flooded level, whose tiles the sweeps meet.)
    if (y < swimFloor(lands, x, z) + SEABED_CLEAR && !inCave(x, y, z, -0.2) && !inSunbreakFlood(x, y, z, -0.2)) return clear;
    clear = t;
  }
  return 1;
}

/** How close (m) the camera may come to the caves' stone as its formula has it (the drawn mesh can bulge past the physics one). */
const CAVE_STONE_CLEAR = 0.15;
/** The shortest step (m) the march along the boom takes, so knobbly walls can't stall it. */
const CAVE_MIN_STEP = 0.06;

/**
 * How far a ball of `radius` gets from o along the unit d before it meets Blackwater Caves' stone, from the cave's own
 * distance formula (caveStone) rather than its physics mesh: a sphere-trace along the boom. Used with the physics
 * sweep, so the camera stays inside the bore whether or not the trimesh is built yet and wherever the drawn mesh
 * (finer than the physics one on higher tiers) bulges in.
 */
export function caveStoneCast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, radius: number): number {
  if (!nearCaves(ox, oz, max + 1)) return max;
  const clear = Math.min(radius, CAVE_STONE_CLEAR);
  let t = 0;
  while (t < max) {
    const free = caveStone(ox + dx * t, oy + dy * t, oz + dz * t) - clear;
    if (free <= 0) return t;
    // The formula's noise makes it steeper than a true distance: step a little short of it.
    t += Math.max(CAVE_MIN_STEP, free * 0.7);
  }
  return max;
}

/** A sweep that stops at whichever comes first: `cast`'s colliders or the caves' stone. */
export function withCaveStone(cast: SphereCast): SphereCast {
  return (ox, oy, oz, dx, dy, dz, max, radius) => Math.min(cast(ox, oy, oz, dx, dy, dz, max, radius), caveStoneCast(ox, oy, oz, dx, dy, dz, max, radius));
}
