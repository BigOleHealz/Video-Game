import type { StaticBox } from '../casino/geometry';
import { createRng } from '../rng';

/**
 * Harbor Key beach's sunbeds: two rows of umbrella sets on the bay side of the beach (east of the volleyball
 * court), each an umbrella between two loungers, their feet towards the water. Some places are left empty so
 * the rows don't read as a grid. Shared so the server's colliders and the client's art agree.
 */
export interface BeachSet {
  /** The umbrella's pole. */
  x: number;
  z: number;
  /** Index into the client's canopy palette. */
  colour: number;
  /** Small turn of the whole set (radians), so the rows aren't ruled. */
  yaw: number;
}

/** A lounger's footprint: long axis along x (head west, feet east), 1.95 × 0.68 m, seat 0.38 m up. */
export const LOUNGER = { length: 1.95, width: 0.68, height: 0.38 } as const;
/** Where each set's two loungers sit from its pole (before the set's yaw). */
export const LOUNGER_OFFSETS: readonly (readonly [dx: number, dz: number])[] = [
  [0.2, -0.85],
  [0.2, 0.85],
];
export const BEACH_UMBRELLA = { height: 2.4, radius: 1.35 } as const;

const ROWS = [68.2, 72.4] as const;
const NORTH = -272;
const SOUTH = -158;
const STEP = 6.6;

function beachSets(): BeachSet[] {
  const rng = createRng(0xbeac4);
  const out: BeachSet[] = [];
  ROWS.forEach((x, row) => {
    for (let z = NORTH + (row ? STEP / 2 : 0); z <= SOUTH; z += STEP) {
      const empty = rng.next() < 0.2;
      const colour = rng.int(0, 4);
      const yaw = (rng.next() - 0.5) * 0.16;
      const jitter = (rng.next() - 0.5) * 0.8;
      if (!empty) out.push({ x: x + jitter * 0.5, z: z + jitter, colour, yaw });
    }
  });
  return out;
}

export const BEACH_SETS: readonly BeachSet[] = beachSets();

/** Where a set's lounger (0 or 1) sits, with the set's yaw applied. */
export function loungerAt(set: BeachSet, i: number): { x: number; z: number; yaw: number } {
  const [dx, dz] = LOUNGER_OFFSETS[i]!;
  const [c, s] = [Math.cos(set.yaw), Math.sin(set.yaw)];
  return { x: set.x + dx * c + dz * s, z: set.z - dx * s + dz * c, yaw: set.yaw };
}

/**
 * Colliders: each lounger as a box (axis-aligned; the sets' yaw is under 5°, so a box over the footprint fits),
 * and each umbrella's pole.
 */
export const BEACH_STATICS: readonly StaticBox[] = BEACH_SETS.flatMap((set) => [
  ...[0, 1].map((i) => {
    const l = loungerAt(set, i);
    return { x: l.x, y: LOUNGER.height / 2, z: l.z, hx: LOUNGER.length / 2, hy: LOUNGER.height / 2, hz: LOUNGER.width / 2 };
  }),
  { x: set.x, y: BEACH_UMBRELLA.height / 2, z: set.z, hx: 0.04, hy: BEACH_UMBRELLA.height / 2, hz: 0.04 },
]);
