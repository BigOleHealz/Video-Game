import { polygonDistance, type Land } from './block';
import { bankNoise } from './cay-bank';
import { GLADE_COAST, GLADE_CREEKS, GLADE_ENTRY, GLADE_HAMMOCK_PLAN, GLADE_ISLETS, GLADE_MOUND, type GladeChannel } from './glades-data';
import { regionCoast, type FarRegion, type OutlinePoint } from './regions';

/**
 * Sawgrass Island (docs/PLAN.md, "Sawgrass Island"): an Everglades-style swamp north of the tropical keys. The marsh,
 * creeks, lagoon and gator holes are sea with a very shallow bed (glades-bank.ts); this module holds what stands out of
 * the water as land, built like the keys (an `isle` land with an outline and a relief, so the physics' isle heightfield,
 * the drawn ground and the map agree): the tree hammocks, blunt heads north and tails trailing south as the water's flow
 * shapes them, and the shell mound the ranger station stands on. And the mangrove thicket's walls round the coast and
 * the islets: walkers, swimmers and boats can't push through red mangroves, only up the creeks.
 *
 * Pure data and pure functions: every room and client builds the same.
 */

export interface GladeHammock {
  id: string;
  name: string;
  /** Centre, length north to south and width (m). */
  x: number;
  z: number;
  length: number;
  width: number;
  /** How high the middle stands over the coast (m). */
  rise: number;
  seed: number;
}

/** Names for the plan's hammocks, in the plan's order (glades-data.ts GLADE_HAMMOCK_PLAN). */
const HAMMOCK_NAMES: readonly [string, string][] = [
  ['arm-hammock', 'Pond Apple Hammock'],
  ['arm-north-hammock', 'Heron Hammock'],
  ['arm-east-hammock', 'Snail Kite Hammock'],
  ['gumbo-limbo', 'Gumbo Limbo Hammock'],
  ['tower-hammock', 'Tower Hammock'],
  ['east-hammock', 'Royal Palm Hammock'],
  ['west-hammock', 'Paurotis Hammock'],
  ['north-hammock', 'Live Oak Hammock'],
  ['strand-hammock', 'Marsh Rabbit Hammock'],
  ['slough-hammock', 'Coco Plum Hammock'],
];

export const GLADE_HAMMOCKS: readonly GladeHammock[] = GLADE_HAMMOCK_PLAN.map(([x, z, length, width], i) => ({
  id: HAMMOCK_NAMES[i]![0],
  name: HAMMOCK_NAMES[i]![1],
  x,
  z,
  length,
  width,
  // The big hammocks stand a little higher.
  rise: 0.35 + Math.min(0.5, length / 360),
  seed: 0x5a00 + i * 17,
}));

/** The hammock the smuggler's camp is on (phase 6). */
export const GUMBO_LIMBO = GLADE_HAMMOCKS.find((h) => h.id === 'gumbo-limbo')!;

/**
 * A hammock's drawn outline: a teardrop with its blunt head to the north (upstream) and its tail drawn out to the south,
 * leaning a little with the flow, which runs north-west to south-east here.
 */
function hammockDrawn(h: GladeHammock): OutlinePoint[] {
  const out: OutlinePoint[] = [];
  const n = 22;
  const lean = 0.22;
  for (let k = 0; k < n; k++) {
    const t = (k / n) * Math.PI * 2;
    // v runs -1 (north, the head) to 1 (south, the tail); the half-width narrows to a point toward the tail.
    const v = -Math.cos(t);
    const s = Math.sin(t);
    const half = (h.width / 2) * Math.sqrt(Math.max(0, 1 - v * v)) * (v < 0 ? 1 : 1 - 0.55 * v ** 1.5);
    const z = h.z + (v * h.length) / 2;
    const x = h.x + s * half + v * lean * (h.length / 2) * (v > 0 ? 1 : 0.4);
    out.push([Math.round(x * 2) / 2, Math.round(z * 2) / 2]);
  }
  return out;
}

const OUTLINES = new WeakMap<object, readonly (readonly [number, number])[]>();

/** A hammock's coast, roughened (closed, counter-clockwise in x/z). */
export function hammockOutline(h: GladeHammock): readonly (readonly [number, number])[] {
  let o = OUTLINES.get(h);
  if (!o) OUTLINES.set(h, (o = regionCoast({ outline: hammockDrawn(h), rough: 0.14, seed: h.seed } as unknown as FarRegion, 3)));
  return o;
}

const smooth = (a: number, b: number, t: number): number => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** A hammock's ground at (x, z), world y: a low rise from its edge to a gently humped middle, leaf litter over limestone. */
export function hammockHeight(h: GladeHammock, x: number, z: number): number {
  const inland = -polygonDistance(hammockOutline(h), x, z);
  if (inland <= 0) return 0;
  const rise = smooth(0, 9, inland);
  const middle = smooth(0, Math.min(h.width, h.length) * 0.35, inland);
  const bumps = 0.12 * bankNoise(x / 7, z / 7, h.seed) + 0.06 * bankNoise(x / 2.5, z / 2.5, h.seed + 1);
  return Math.max(0, rise * (0.12 + h.rise * middle + bumps));
}

/** The shell mound: a Calusa-style heap of shell rising 3.5 m to a level top where the ranger station stands. */
export const MOUND_TOP = 3.5;
export const GLADE_MOUND_OUTLINE: readonly (readonly [number, number])[] = regionCoast(
  { outline: pairs(GLADE_MOUND), rough: 0.05, seed: 0x6d0d } as unknown as FarRegion,
  3,
);

export function moundHeight(x: number, z: number): number {
  const inland = -polygonDistance(GLADE_MOUND_OUTLINE, x, z);
  if (inland <= 0) return 0;
  return MOUND_TOP * smooth(0, 16, inland) + 0.08 * bankNoise(x / 3, z / 3, 0x6d0e) * smooth(0, 4, inland);
}

function pairs(flat: readonly number[]): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k < flat.length; k += 2) out.push([flat[k]!, flat[k + 1]!]);
  return out;
}

function isleLand(name: string, outline: readonly (readonly [number, number])[], relief: (x: number, z: number) => number): Land {
  const xs = outline.map((p) => p[0]);
  const zs = outline.map((p) => p[1]);
  return { name, kind: 'isle', west: Math.min(...xs), east: Math.max(...xs), north: Math.min(...zs), south: Math.max(...zs), outline, relief };
}

export const GLADE_HAMMOCK_LANDS: readonly Land[] = GLADE_HAMMOCKS.map((h) => isleLand(h.name, hammockOutline(h), (x, z) => hammockHeight(h, x, z)));
export const GLADE_MOUND_LAND: Land = isleLand('Ranger Station mound', GLADE_MOUND_OUTLINE, moundHeight);
/** The ranger station's dock: a piled timber jetty from the mound's south foot out to boat depth at the entry channel's head. */
export const GLADE_DOCK: Land = { name: 'Ranger Station dock', kind: 'land', piled: true, west: 1785.5, east: 1789.5, north: -1045, south: -1018 };
/** Sawgrass Island's isle lands (the city adds them after the keys', so nothing earlier moves its index; the dock after them). */
export const GLADES_LANDS: readonly Land[] = [...GLADE_HAMMOCK_LANDS, GLADE_MOUND_LAND];

/** The hammock a land is, if it's one. */
export function hammockOf(l: Land): GladeHammock | undefined {
  const i = GLADE_HAMMOCK_LANDS.indexOf(l);
  return i >= 0 ? GLADE_HAMMOCKS[i] : GLADE_HAMMOCKS.find((h) => h.name === l.name);
}

// ---------------------------------------------------------------------------------------------------------------
// The mangrove thicket's walls

/** A wall of thicket: a box centred at (x, y, z), half sizes, turned `yaw` about y (its long side along x first). */
export interface ThicketBox {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  yaw: number;
}

/** How far inside the coast the thicket's wall stands (m), how thick it is and how high it reaches. */
const THICKET_INSET = 1.8;
const THICKET_HALF = 1.2;
const THICKET_BOTTOM = -4;
const THICKET_TOP = 7;
/** The longest a straight stretch of wall runs, and how far the coast may stray from it. */
const THICKET_RUN = 18;
const THICKET_STRAY = 1.4;

function segDistance(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const ex = bx - ax;
  const ez = bz - az;
  const len2 = ex * ex + ez * ez;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / len2)) : 0;
  return Math.hypot(x - (ax + ex * t), z - (az + ez * t));
}

function channelDistance(x: number, z: number, c: GladeChannel): number {
  let best = Infinity;
  for (let k = 0; k + 3 < c.points.length; k += 2) best = Math.min(best, segDistance(x, z, c.points[k]!, c.points[k + 1]!, c.points[k + 2]!, c.points[k + 3]!));
  return best;
}

/** The creeks and the entry channel, where the thicket opens for boats and swimmers. */
const OPENINGS: readonly GladeChannel[] = [...GLADE_CREEKS, GLADE_ENTRY];

/**
 * Walls of thicket along the inside of a coast (flat-listed, either winding): straight runs of up to THICKET_RUN metres
 * that keep within THICKET_STRAY of the coast, set THICKET_INSET in, with gaps where a creek or channel opens.
 */
function thicketAlong(coast: readonly number[]): ThicketBox[] {
  const n = coast.length / 2;
  let area = 0;
  for (let k = 0; k < n; k++) {
    const m = (k + 1) % n;
    area += coast[k * 2]! * coast[m * 2 + 1]! - coast[m * 2]! * coast[k * 2 + 1]!;
  }
  // Inward is to the left of the direction of travel when the coast winds with positive area in x/z.
  const inward = area > 0 ? 1 : -1;
  const out: ThicketBox[] = [];
  let a = 0;
  while (a < n) {
    let b = a + 1;
    for (; b - a < n; b++) {
      const [ax, az] = [coast[(a % n) * 2]!, coast[(a % n) * 2 + 1]!];
      const [bx, bz] = [coast[((b + 1) % n) * 2]!, coast[((b + 1) % n) * 2 + 1]!];
      if (Math.hypot(bx - ax, bz - az) > THICKET_RUN) break;
      let stray = 0;
      for (let c = a + 1; c <= b; c++) stray = Math.max(stray, segDistance(coast[(c % n) * 2]!, coast[(c % n) * 2 + 1]!, ax, az, bx, bz));
      if (stray > THICKET_STRAY) break;
    }
    const [ax, az] = [coast[(a % n) * 2]!, coast[(a % n) * 2 + 1]!];
    const [bx, bz] = [coast[(b % n) * 2]!, coast[(b % n) * 2 + 1]!];
    const len = Math.hypot(bx - ax, bz - az);
    if (len > 0.5) {
      const [dx, dz] = [(bx - ax) / len, (bz - az) / len];
      // Left of travel in x/z (x east, z south) is (dz, -dx).
      const [nx, nz] = [dz * inward, -dx * inward];
      const cx = (ax + bx) / 2 + nx * THICKET_INSET;
      const cz = (az + bz) / 2 + nz * THICKET_INSET;
      const open = OPENINGS.some((c) => channelDistance(cx, cz, c) < c.width / 2 + 5);
      if (!open) {
        out.push({ x: cx, y: (THICKET_TOP + THICKET_BOTTOM) / 2, z: cz, hx: len / 2 + 0.6, hy: (THICKET_TOP - THICKET_BOTTOM) / 2, hz: THICKET_HALF, yaw: Math.atan2(-dz, dx) });
      }
    }
    a = b;
  }
  return out;
}

let thickets: readonly ThicketBox[] | null = null;

/** Every wall of mangrove thicket round the island's coast and its islets (worked out once). */
export function gladeThickets(): readonly ThicketBox[] {
  return (thickets ??= [...thicketAlong(GLADE_COAST), ...GLADE_ISLETS.flatMap((i) => thicketAlong(i))]);
}

/** The island's coast as pairs (the map and the client draw it). */
export const GLADE_COAST_POINTS: readonly (readonly [number, number])[] = pairs(GLADE_COAST);
