import { WATER_LEVEL } from '../water';
import { MANGROVE_KEY } from './cays';
import type { GatorHome } from './glades-wildlife';
import { mangroveCores, mangroveGroundAt, MANGROVE_OVERLOOK } from './mangrove-key';

/**
 * Mangrove Key's alligators (docs/PLAN.md, "Tropical islands"): the same animals as Sawgrass Island's (server
 * gators.ts steps both), living in the key's two tidal waters. One floats in the boat-deep east creek and one up near
 * its head, and one lies in the west inlet below the wade, so straying off the wade's line is a gamble. Each hauls out to bask
 * on the creek's mud fringe between the mangroves' roots, clear of the trails, and slides back in from anyone who walks
 * up. Pure data and pure functions, deterministic.
 */

/** The key's water the gators keep to: its bounding box, with the shallows round it (world x/z). */
export const MANGROVE_GATOR_BOX = { west: 1570, east: 1880, north: -555, south: -180 } as const;

export function inMangroveGatorBox(x: number, z: number): boolean {
  const b = MANGROVE_GATOR_BOX;
  return x >= b.west && x <= b.east && z >= b.north && z <= b.south;
}

/** The middles of the key's gator waters and how far round each one drifts (m), each deep enough to float in. */
const HOMES: readonly (readonly [number, number, number])[] = [
  // The east creek's shoaling reach up towards its head (first: it has the fewer banks to choose from), and its
  // boat-deep middle.
  [1800, -369, 4],
  [1818, -370, 7],
  // The west inlet, seaward of the wade's line (x 1740): wade straight across and it may not notice; stray down the
  // inlet towards it and it will.
  [1712, -366, 6],
];

/** How far from a home a bask bank is looked for (m), and how far it must keep from a trail or a tree's heart. */
const BANK_SEARCH = 22;
const TRAIL_CLEAR = 5;
/** Two gators' banks lie at least this far apart (m), so they never haul out on top of each other. */
const BANK_APART = 6;
const CORE_CLEAR = 1.5;
/**
 * How far a gator keeps from a trunk core (m): the prop roots arch out a couple of metres round it, and a body pushed in
 * among them shows the roots passing through it, so it lies and swims at their edge, as real ones do.
 */
export const ROOT_CLEAR = 1;

/** Trunk cores on a coarse grid, so a step's "is a tree in the way" is a few lookups, not 1,600. */
const GRID = 4;
let coreGrid: Map<number, { x: number; z: number; r: number }[]> | undefined;
const cell = (i: number, j: number): number => i * 4096 + j;

function cores(): Map<number, { x: number; z: number; r: number }[]> {
  if (coreGrid) return coreGrid;
  coreGrid = new Map();
  for (const c of mangroveCores(MANGROVE_KEY)) {
    const i = Math.floor((c.x - MANGROVE_GATOR_BOX.west) / GRID);
    const j = Math.floor((c.z - MANGROVE_GATOR_BOX.north) / GRID);
    const k = cell(i, j);
    let list = coreGrid.get(k);
    if (!list) coreGrid.set(k, (list = []));
    list.push({ x: c.x, z: c.z, r: c.radius });
  }
  return coreGrid;
}

/** Within `pad` of a mangrove's trunk core (the roots a gator can't push through). */
export function nearMangroveCore(x: number, z: number, pad = ROOT_CLEAR): boolean {
  const g = cores();
  const i = Math.floor((x - MANGROVE_GATOR_BOX.west) / GRID);
  const j = Math.floor((z - MANGROVE_GATOR_BOX.north) / GRID);
  for (let di = -1; di <= 1; di++) {
    for (let dj = -1; dj <= 1; dj++) {
      const list = g.get(cell(i + di, j + dj));
      if (!list) continue;
      for (const c of list) if (Math.hypot(x - c.x, z - c.z) < c.r + pad) return true;
    }
  }
  return false;
}

/** The bed under a gator on the key: its mud, or the bed of the creeks and shallows. */
export function mangroveGatorBedY(x: number, z: number): number {
  return mangroveGroundAt(MANGROVE_KEY, x, z);
}

/** Inside the overlook, its stair or the landing jetty, with a margin: never crawled through. */
export function mangroveGatorFenced(x: number, z: number): boolean {
  const o = MANGROVE_OVERLOOK;
  const foot = o.south + o.steps * o.tread;
  if (x > o.west - 1 && x < o.east + 1 && z > o.north - 1 && z < foot + 1) return true;
  const l = MANGROVE_KEY.landing;
  return x > l.x - l.length - 1 && x < l.x + 4 && Math.abs(z - l.z) < l.width / 2 + 1;
}

function trailDistance(x: number, z: number): number {
  let best = Infinity;
  for (const t of MANGROVE_KEY.trails) {
    for (let i = 1; i < t.points.length; i++) {
      const [ax, az] = t.points[i - 1]!;
      const [bx, bz] = t.points[i]!;
      const [ex, ez] = [bx - ax, bz - az];
      const len2 = ex * ex + ez * ez;
      const s = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / len2)) : 0;
      best = Math.min(best, Math.hypot(x - (ax + ex * s), z - (az + ez * s)));
    }
  }
  return best;
}

/** Every step of the straight crawl from the home's middle up to (x, z) is somewhere a gator can go. */
function reachable(hx: number, hz: number, x: number, z: number): boolean {
  const n = Math.ceil(Math.hypot(x - hx, z - hz) / 0.5);
  for (let s = 1; s <= n; s++) {
    const px = hx + ((x - hx) * s) / n;
    const pz = hz + ((z - hz) * s) / n;
    if (mangroveGatorBedY(px, pz) > WATER_LEVEL + 0.3 || nearMangroveCore(px, pz, ROOT_CLEAR) || mangroveGatorFenced(px, pz)) return false;
  }
  return true;
}

/**
 * The bank to bask on near a home: of the points on a 1 m grid within BANK_SEARCH that are up on the key's mud (a few
 * centimetres to a hand over the water, so the body is out of it), clear of the trees' hearts and the trails, and
 * reached in a straight crawl from the water, the nearest that isn't another gator's. Null where there is none.
 */
function bankNear(hx: number, hz: number, taken: readonly { x: number; z: number }[]): { x: number; z: number } | null {
  let best: { x: number; z: number } | null = null;
  let bestD = Infinity;
  for (let dx = -BANK_SEARCH; dx <= BANK_SEARCH; dx++) {
    for (let dz = -BANK_SEARCH; dz <= BANK_SEARCH; dz++) {
      const d = Math.hypot(dx, dz);
      if (d > BANK_SEARCH || d >= bestD) continue;
      const [x, z] = [hx + dx, hz + dz];
      const h = mangroveGatorBedY(x, z) - WATER_LEVEL;
      if (h < 0.04 || h > 0.25) continue;
      if (taken.some((t) => Math.hypot(t.x - x, t.z - z) < BANK_APART)) continue;
      if (nearMangroveCore(x, z, CORE_CLEAR) || trailDistance(x, z) < TRAIL_CLEAR || mangroveGatorFenced(x, z)) continue;
      if (!reachable(hx, hz, x, z)) continue;
      best = { x, z };
      bestD = d;
    }
  }
  return best;
}

let homes: readonly GatorHome[] | undefined;

/** Mangrove Key's gator homes, in order (the server's mangrove pods index them). */
export function mangroveGatorHomes(): readonly GatorHome[] {
  if (homes) return homes;
  const taken: { x: number; z: number }[] = [];
  homes = HOMES.map(([x, z, radius]) => {
    const bank = bankNear(x, z, taken);
    if (bank) taken.push(bank);
    return { x, z, radius, bank };
  });
  return homes;
}
