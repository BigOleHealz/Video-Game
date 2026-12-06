import { createRng } from '../rng';
import { bankNoise } from './cay-bank';
import { cayBeachWeight, cayHeight, cayInland, cayNaturalHeight, PALM_CAY, type CayDef } from './cays';
import { nearSunbreak, sunbreakOpenAt } from './sunbreak';

/**
 * Palm Cay's hardwood hammock: the low broadleaf coppice (gumbo limbo, buttonwood, wild tamarind in the real Keys) that
 * stands in patches over the key's higher ground behind the beaches, 4 to 8 m tall over the knee-high scrub. Placed here,
 * not by the client's flora scatter, so the server stands a trunk post at each (physics.ts, HAMMOCK_TRUNK) where every
 * client draws the tree (client cays-flora.ts, Sawgrass Island's hammock oak, glades/hammock-oak).
 */
export interface HammockTree {
  x: number;
  /** The ground under the trunk. */
  y: number;
  z: number;
  yaw: number;
  /** Height (m) the tree is drawn to. */
  height: number;
}

/** A hammock tree's trunk collider: a post this wide (m radius) and high from the ground. */
export const HAMMOCK_TRUNK = { r: 0.3, h: 2.6 };

/** The grid one tree is tried per cell of (m). */
const STEP = 6.5;
/** Kept clear of a trail's centre line, the landing, a palm and a lookout (m). */
const TRAIL_CLEAR = 3.4;
const LANDING_CLEAR = 22;
const PALM_CLEAR = 3.5;
const SIGHT_CLEAR = 8;
/** Offsets round a trunk checked for a cave's opening (m). */
const CAVE_CLEAR: readonly [number, number][] = [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3], [2.2, 2.2], [-2.2, 2.2], [2.2, -2.2], [-2.2, -2.2]];

const TREES = new WeakMap<CayDef, readonly HammockTree[]>();

/** The key's hammock trees (only Palm Cay has a hammock): the same on the server and every client. */
export function hammockTrees(c: CayDef = PALM_CAY): readonly HammockTree[] {
  let t = TREES.get(c);
  if (!t) TREES.set(c, (t = c.id === PALM_CAY.id ? plan(c) : []));
  return t;
}

function segDist(points: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1]!;
    const [bx, bz] = points[i]!;
    const [ex, ez] = [bx - ax, bz - az];
    const len2 = ex * ex + ez * ez;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / len2)) : 0;
    best = Math.min(best, Math.hypot(x - (ax + ex * t), z - (az + ez * t)));
  }
  return best;
}

function plan(c: CayDef): HammockTree[] {
  const rng = createRng(c.seed ^ 0x4a3c);
  const xs = c.drawn.map((p) => p[0]);
  const zs = c.drawn.map((p) => p[1]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const out: HammockTree[] = [];
  const natural = (px: number, pz: number) => cayNaturalHeight(c, px, pz);
  for (let x = x0; x < x1; x += STEP) {
    for (let z = z0; z < z1; z += STEP) {
      const [px, pz] = [x + (rng.next() - 0.5) * STEP * 0.9, z + (rng.next() - 0.5) * STEP * 0.9];
      const roll = rng.next();
      const yaw = rng.next() * Math.PI * 2;
      const size = rng.next();
      // In patches (a hammock with clearings of scrub between), thickest on the high ground of the crescent's spine.
      const noise = bankNoise(px / 34, pz / 34, c.seed + 21) * 0.75 + bankNoise(px / 11, pz / 11, c.seed + 22) * 0.25;
      if (noise + 0.6 < -0.15) continue;
      const inland = cayInland(c, px, pz);
      // Behind the beaches and back from the salt-burnt rocky shore.
      if (inland < 16 || cayBeachWeight(c, px, pz) > 0.15) continue;
      const y = cayHeight(c, px, pz);
      if (y < 1.2) continue;
      const patch = noise + (y - 2) * 0.25;
      const chance = patch > 0.2 ? 0.9 : patch > 0 ? 0.45 : patch > -0.15 ? 0.08 : 0;
      if (roll > chance) continue;
      if (Math.hypot(px - c.landing.x, pz - c.landing.z) < LANDING_CLEAR) continue;
      if (c.trails.some((t) => segDist(t.points, px, pz) < TRAIL_CLEAR)) continue;
      if (c.sights.some((s) => !s.sea && Math.hypot(px - s.x, pz - s.z) < SIGHT_CLEAR)) continue;
      if ((c.palms ?? []).some((p) => Math.hypot(px - p.x, pz - p.z) < PALM_CLEAR)) continue;
      if (c.pools.some((p) => Math.hypot(px - p.x, pz - p.z) < p.r * 3)) continue;
      // Nowhere near a cave's opening, and only on the key's own ground (not down in a cut).
      if (c.carve && nearSunbreak(px, pz, 4) && CAVE_CLEAR.some(([dx, dz]) => sunbreakOpenAt(px + dx, pz + dz, natural))) continue;
      if (Math.abs(y - natural(px, pz)) > 1e-3) continue;
      // Taller in the sheltered middle, stunted toward the windward shore.
      const shelter = Math.min(1, (inland - 16) / 30);
      out.push({ x: px, y, z: pz, yaw, height: 4.2 + 2.6 * shelter + 1.6 * size });
    }
  }
  return out;
}
