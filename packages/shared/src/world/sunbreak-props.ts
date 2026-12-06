import { WATER_LEVEL } from '../water';
import { SUNBREAK_FRONT, SUNBREAK_POOLS, SUNBREAK_SKYLIGHT, sunbreakCache, sunbreakColumn, sunbreakPlan } from './sunbreak';

/*
 * What stands in the Sunbreak Caves besides the bare rock: stalactites hanging from the roof, flowstone at the foot of
 * the walls and limestone blocks fallen from the roof (breakdown) lying on the floor of the rooms. Seeded and pure, so
 * every client draws the same caves and the server's physics blocks the same fallen blocks.
 *
 * Kept out of the way: no stalactite comes lower than WALK_HEAD over the floor where anyone walks (only near the walls
 * do they hang lower), and blocks and flowstone lie only against the walls of the wide rooms, never in a passage, a
 * pool, the skylight's patch or in front of the cache.
 */

export type SunbreakPropKind = 'stalactite' | 'flowstone' | 'block';

export interface SunbreakProp {
  kind: SunbreakPropKind;
  x: number;
  /** Where the model's origin goes: a stalactite's base (its top, in the roof), a block's or flowstone's foot. */
  y: number;
  z: number;
  yaw: number;
  /** Uniform scale over the model's own size (stalactite 1 m long, flowstone 1.5 m, block 1.6 m across). */
  scale: number;
  /** Extra stretch along y (stalactites thin and long, blocks squat). */
  stretch: number;
}

/** The headroom kept clear of stalactite tips (m over the floor) away from the walls. */
export const WALK_HEAD = 2.15;
/** Model sizes (m, before scale): the stalactite's length, the flowstone's and block's half extents. */
const STALACTITE_LENGTH = 1;
export const SUNBREAK_BLOCK_HALF = { x: 0.74, y: 0.25, z: 0.8 } as const;
export const SUNBREAK_FLOWSTONE_HALF = { x: 0.52, y: 0.39, z: 0.74 } as const;

const SEED = 0x5b13;

/** A small seeded generator (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Which way is out of the rock at (x, z): the plan's wall distance falls toward the void. */
function inward(x: number, z: number): number {
  const e = 0.3;
  const gx = sunbreakPlan(x + e, z).wall - sunbreakPlan(x - e, z).wall;
  const gz = sunbreakPlan(x, z + e).wall - sunbreakPlan(x, z - e).wall;
  // Facing -gradient (toward the void): yaw such that the model's +z points that way.
  return Math.atan2(-gx, -gz);
}

const clearOf = (x: number, z: number): boolean => {
  for (const p of SUNBREAK_POOLS) if (Math.hypot(x - p.x, z - p.z) < p.r + 0.9) return false;
  if (Math.hypot(x - SUNBREAK_SKYLIGHT.x, z - SUNBREAK_SKYLIGHT.z) < SUNBREAK_SKYLIGHT.r + 1) return false;
  const cache = sunbreakCache();
  if (Math.hypot(x - cache.x, z - cache.z) < 2.8) return false;
  return true;
};

let cached: { ground: (x: number, z: number) => number; props: SunbreakProp[] } | null = null;

/** Every prop in the caves over the key's natural ground (built once per ground function, a pure lookup table). */
export function sunbreakProps(ground: (x: number, z: number) => number): readonly SunbreakProp[] {
  if (cached && cached.ground === ground) return cached.props;
  const out: SunbreakProp[] = [];
  const r = rng(SEED);
  // Only the hand-drawn front caves have them for now (the labyrinth's detail comes later).
  const b = SUNBREAK_FRONT;
  // A jittered grid over the plan: one try per cell.
  const cell = 1.15;
  for (let z = b.z0; z < b.z1; z += cell) {
    for (let x = b.x0; x < b.x1; x += cell) {
      const px = x + r() * cell;
      const pz = z + r() * cell;
      const roll = r();
      const size = r();
      const turn = r() * Math.PI * 2;
      const p = sunbreakPlan(px, pz);
      if (p.wall > -0.25) continue;
      const c = sunbreakColumn(px, pz, ground(px, pz));
      if (!c.inside || c.open) continue;
      const height = c.roof - c.floor;
      // Stalactites: thickest in clusters near the walls and over the rooms, few in the passages' crowns.
      const nearWall = p.wall > -1.4;
      if (roll < (nearWall ? 0.3 : 0.1)) {
        // Longer ones only against the walls of the wide rooms; in a passage every tip keeps clear of a walker's head.
        const room = nearWall && p.r >= 3 && p.wall > -1 ? height - 0.9 : height - WALK_HEAD;
        const len = Math.min(0.25 + size * size * 1.1, room);
        if (len > 0.18) {
          // The base sunk 0.3 m into the roof's knobbly surface so no gap shows where it meets the rock.
          out.push({ kind: 'stalactite', x: px, y: c.roof + 0.3, z: pz, yaw: turn, scale: 0.35 + size * 0.35, stretch: (len + 0.3) / STALACTITE_LENGTH / (0.35 + size * 0.35) });
        }
      }
      // On the floor, only in the rooms (wide), against their walls, dry, clear of the ways through.
      if (p.r < 3 || !clearOf(px, pz) || c.floor < WATER_LEVEL + 0.3) continue;
      if (p.wall < -0.9 && p.wall > -1.8 && roll > 0.8) {
        out.push({ kind: 'block', x: px, y: c.floor - 0.12, z: pz, yaw: turn, scale: 0.55 + size * 0.6, stretch: 0.9 + size * 0.5 });
      } else if (p.wall >= -0.9 && roll > 0.7) {
        out.push({ kind: 'flowstone', x: px, y: c.floor - 0.1, z: pz, yaw: inward(px, pz), scale: 0.9 + size * 0.7, stretch: 1.1 + size * 0.6 });
      }
    }
  }
  cached = { ground, props: out };
  return out;
}

/** The fallen blocks and flowstone as boxes for the physics: centre, half extents and yaw. */
export function sunbreakPropBoxes(ground: (x: number, z: number) => number): { x: number; y: number; z: number; hx: number; hy: number; hz: number; yaw: number }[] {
  return sunbreakProps(ground)
    .filter((p) => p.kind !== 'stalactite')
    .map((p) => {
      const h = p.kind === 'block' ? SUNBREAK_BLOCK_HALF : SUNBREAK_FLOWSTONE_HALF;
      // A little inside the drawn rock, so walkers brush against the stone rather than an invisible box.
      const hx = h.x * p.scale * 0.85;
      const hy = h.y * p.scale * p.stretch;
      const hz = h.z * p.scale * 0.85;
      return { x: p.x, y: p.y + hy, z: p.z, hx, hy, hz, yaw: p.yaw };
    });
}
