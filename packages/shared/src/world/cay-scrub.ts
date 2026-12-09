import { createRng } from '../rng';
import { ISLE_FIELD_STEP, isleField, isleFieldAt, type IsleField } from '../viaduct-physics';
import { BEACH_REACH, WATER_LEVEL } from '../water';
import { bankNoise } from './cay-bank';
import { cayBeachWeight, cayDrySand, cayInland, cayIsle, cayNaturalHeight, madeDistance, type CayDef } from './cays';
import { NATURAL_ISLES } from './north-point';
import { nearSunbreak, nearSunbreakOpening, sunbreakOpenAt } from './sunbreak';
import { batteryStand } from './turtle-battery';

/**
 * The scrub thickets on the tropical keys (world/cays.ts): where each one stands, planned here so the server knows them
 * as exactly as the client draws them (client cays-flora.ts), and how much one holds a walker back (cayScrubDrag, in the
 * sim's walk next to the glades' sawgrass). Dense coastal scrub (sea grape, bay cedar, buttonwood) slows you down as
 * you push through it; it doesn't wall you off.
 *
 * Also the keys' ground cover (coverAt), which the plan reads and the client paints the ground by.
 */

/** The ground's cover at a point: shares of sand, scrub, limestone and mangrove mud (summing to 1). */
export interface Cover {
  sand: number;
  scrub: number;
  rock: number;
  mud: number;
}

const smooth = (a: number, b: number, t: number): number => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Cheap seeded noise in the plane, -1..1, for where outcrops and bare patches fall. */
function noise2(x: number, z: number): number {
  const n = (ix: number, iz: number) => {
    const v = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453;
    return (v - Math.floor(v)) * 2 - 1;
  };
  const [ix, iz] = [Math.floor(x), Math.floor(z)];
  const [fx, fz] = [x - ix, z - iz];
  const [ux, uz] = [fx * fx * (3 - 2 * fx), fz * fz * (3 - 2 * fz)];
  const a = n(ix, iz);
  const b = n(ix + 1, iz);
  const c = n(ix, iz + 1);
  const d = n(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/**
 * How far round the caves' openings (m) their rock is drawn over the key's top, for ground drawn at `stride`: the
 * ground leaves out every triangle touching an opening, so the rim must reach past the biggest of those.
 */
export function caveRim(stride: number): number {
  return ISLE_FIELD_STEP * stride * Math.SQRT2 + 0.5;
}

/**
 * What covers a key's ground at (x, z), height `h`, `inland` metres in from the coast (negative out on the beach's
 * slope), on ground sloping `slope` (rad): a beach's sand back to the vegetation line; limestone along rocky shores, on
 * steep ground and in outcrops on the high ground; mangrove mud along a mangrove fringe; scrub everywhere else. `rim`
 * defaults to the rim of ground drawn on the physics' own grid (stride 1, what a key with a cave draws on every tier).
 */
export function coverAt(c: CayDef, x: number, z: number, h: number, inland: number, slope: number, rim = caveRim(1)): Cover {
  const beach = cayBeachWeight(c, x, z);
  const fringe = 1 - beach;
  // The dry sand reaches further back behind a wide beach; on a rocky shore only a thin strip of grit.
  const band = cayDrySand(c, x, z);
  let sand = 1 - smooth(band * 0.55, band, inland + noise2(x / 5, z / 5) * 2.5);
  let rock = 0;
  let mud = 0;
  if (c.fringe === 'rock') {
    // Ironshore: bare pitted limestone from the waterline back a few metres, with the odd sandy pocket.
    rock = fringe * (1 - smooth(4, 9, inland + noise2(x / 7, z / 7) * 3));
  } else {
    // Mangrove: dark mud under the roots, back from the water's edge, and down the foreshore to the water: no strip of
    // sand round a mangrove shore, only at its beaches.
    mud = fringe * (1 - smooth(4, 10, inland + noise2(x / 9, z / 9) * 3));
    // And the whole low ground behind it, where the inland clumps stand (mangrove-key.ts INTERIOR_TOP): a mangrove
    // swamp's floor is peat and leaf litter wherever the spring tides reach, never a lawn.
    mud = Math.max(mud, fringe * (1 - smooth(1.15, 1.7, h + noise2(x / 7, z / 7) * 0.35)));
    sand *= smooth(0, 0.6, beach);
  }
  // Steep faces and outcrops on the high ground are bare rock.
  // (Not on a mangrove key: its low ridge is a hammock's leaf litter, and a bare limestone patch there read from the air
  // as a pale concrete slab.)
  const outcrop = c.fringe === 'mangrove' || c.sand ? 0 : smooth(0.45, 0.75, noise2(x / 11, z / 11)) * smooth(1.2, 2.4, h);
  // (A sand island's steep dune faces are bare sand, not rock.)
  if (c.sand) sand = Math.max(sand, smooth(0.42, 0.7, slope) * (1 - rock));
  else rock = Math.max(rock, smooth(0.42, 0.7, slope));
  rock = Math.max(rock, outcrop);
  // A wind-scoured rock key: bare limestone pavement over most of the interior, scrub in patches and the hollows.
  if (c.barren) {
    const patch = noise2(x / 13, z / 13) * 0.65 + noise2(x / 4.5, z / 4.5) * 0.35;
    rock = Math.max(rock, smooth(-0.45, 0.05, patch + (c.barren - 0.5) * 1.3) * (1 - beach));
  }
  // Tide pools lie in shelves of bare limestone.
  for (const p of c.pools) rock = Math.max(rock, 1 - smooth(p.r * 1.6, p.r * 3.2, Math.hypot(x - p.x, z - p.z) + noise2(x / 3, z / 3) * 1.5));
  // The Sunbreak Caves' cuts and skylight open in bare limestone (the caves' drawn lip is the same rock).
  if (c.carve) rock = Math.max(rock, caveLip(c, x, z, rim));
  sand *= 1 - rock;
  mud *= 1 - rock;
  const scrub = Math.max(0, 1 - sand - rock - mud);
  const sum = sand + scrub + rock + mud || 1;
  return { sand: sand / sum, scrub: scrub / sum, rock: rock / sum, mud: mud / sum };
}

const LIP_DIRS = Array.from({ length: 12 }, (_, i) => [Math.cos((i / 12) * Math.PI * 2), Math.sin((i / 12) * Math.PI * 2)] as const);
/** How far past the rim the bare rock fades into the cover round it (m). */
const LIP_FADE = 2.4;

/** The share of bare rock at (x, z) for being near where the caves open to the sky: 1 out to `rim`, then fading. */
function caveLip(c: CayDef, x: number, z: number, rim: number): number {
  const far = rim + LIP_FADE;
  // Most of the key lies over the maze but far from any opening: skip the ring walk there (it's most of the build).
  if (!nearSunbreakOpening(x, z, far + 1)) return 0;
  const ground = (px: number, pz: number): number => cayNaturalHeight(c, px, pz);
  const open = (px: number, pz: number): boolean => sunbreakOpenAt(px, pz, ground);
  if (open(x, z)) return 1;
  for (let r = 1; r <= far; r += 1) {
    for (const [dx, dz] of LIP_DIRS) if (open(x + dx * r, z + dz * r)) return 1 - smooth(rim, far, r + noise2(x / 2.5, z / 2.5) * 0.8);
  }
  return 0;
}

/** Where one thicket stands: `kind` picks one of the four, `tint` 0 green to 1 dry and straw-coloured. */
export interface ScrubPlace {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  kind: number;
  tint: number;
}

/** A key's thickets, and how many draws of its flora's rng they took (the client's palms carry on from there). */
export interface CayScrubPlan {
  scrub: ScrubPlace[];
  draws: number;
}

/** The scan's spacing (m): one chance of a thicket per cell of this grid. */
export const CAY_SCRUB_STEP = 2.5;
/** The seed of a key's flora rng (its thickets, then the client's palms). */
export const cayFloraSeed = (c: CayDef): number => c.seed ^ 0x5eed;

/** Metres kept clear each side of a trail's centre line, round a landing's root, and round a lookout or pool. */
export const CAY_TRAIL_CLEAR = 3;
const LANDING_CLEAR = 14;
/** Metres kept clear round made ground on an isle (CayDef.made). */
const MADE_CLEAR = 4;
const SIGHT_CLEAR = 7;
/** Offsets checked round a plant for a cave's opening: kept this far off its edge. */
const CAVE_CLEAR: readonly [number, number][] = [[0, 0], [2.6, 0], [-2.6, 0], [0, 2.6], [0, -2.6], [1.9, 1.9], [-1.9, 1.9], [1.9, -1.9], [-1.9, -1.9]];

function polylineDistance(points: readonly (readonly [number, number])[], x: number, z: number): number {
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

/**
 * Whether a plant may stand at (x, z) on key `c`: `trail` metres off every trail's centre line, clear of the landing,
 * the lookouts, the tide pools and the caves' openings.
 */
export function cayClearOf(c: CayDef, x: number, z: number, trail: number): boolean {
  if (Math.hypot(x - c.landing.x, z - c.landing.z) < LANDING_CLEAR) return false;
  // Nothing grows on made ground (the Strip's blocks), nor within a few metres of it: its own gardens are planted there.
  if (c.made && madeDistance(c, x, z) < MADE_CLEAR) return false;
  for (const t of c.trails) if (polylineDistance(t.points, x, z) < trail) return false;
  for (const s of c.sights) if (!s.sea && Math.hypot(x - s.x, z - s.z) < SIGHT_CLEAR) return false;
  for (const p of c.pools) if (Math.hypot(x - p.x, z - p.z) < p.r * 2.6) return false;
  // Nothing grows on Turtle Rocks' battery or the earth bank round it (turtle-battery.ts): it would stand buried in it.
  if (c.id === 'turtle-rocks' && batteryStand(x, z) !== undefined) return false;
  // Nothing grows in a cave's open cuts or on the rock rim round them (the Sunbreak Caves).
  if (c.carve && nearSunbreak(x, z, 3)) {
    for (const [dx, dz] of CAVE_CLEAR) if (sunbreakOpenAt(x + dx, z + dz, (px, pz) => cayNaturalHeight(c, px, pz))) return false;
  }
  return true;
}

/** The ground field a key's thickets stand on (the physics' own). */
function cayField(c: CayDef): IsleField {
  return isleField(cayIsle(c));
}

/** Each key's plan, worked out once per process (a pure function of the key, a constant of the layout). */
const PLANS = new WeakMap<CayDef, CayScrubPlan>();

/**
 * A key's thickets planned a slice at a time (it yields every column of the scan, so the client can plan over several
 * frames): deterministic, from the key's heightfield and ground cover. Thickets where the cover is scrub, thinning out
 * into the sand and the rock, with open glades among them, kept off the trails, the landing and the pools. Stores the
 * finished plan for cayScrubPlan, so the sim doesn't plan it again.
 */
export function* cayScrubBuild(c: CayDef): Generator<void, CayScrubPlan> {
  const done = PLANS.get(c);
  if (done) return done;
  const f = cayField(c);
  const rng = createRng(cayFloraSeed(c));
  let draws = 0;
  const next = (): number => {
    draws++;
    return rng.next();
  };
  const [x0, z0] = [f.cx - f.sizeX / 2, f.cz - f.sizeZ / 2];
  const scrub: ScrubPlace[] = [];
  const step = CAY_SCRUB_STEP;
  for (let x = x0; x < x0 + f.sizeX; x += step) {
    for (let z = z0; z < z0 + f.sizeZ; z += step) {
      const [px, pz] = [x + (next() - 0.5) * step * 0.9, z + (next() - 0.5) * step * 0.9];
      const h = isleFieldAt(f, px, pz);
      if (h === undefined || h < WATER_LEVEL + 0.6) continue;
      const inland = cayInland(c, px, pz);
      if (inland < 2.5) continue;
      const cv = coverAt(c, px, pz, h, inland, 0);
      const glade = bankNoise(px / 38, pz / 38, c.seed + 5) * 0.7 + bankNoise(px / 13, pz / 13, c.seed + 6) * 0.3;
      const lawn = c.lawns?.some((l) => Math.hypot(px - l.x, pz - l.z) < l.r * (1 + 0.15 * glade)) ?? false;
      // Levelled shores (the Strip's, behind its gardens and its groomed beach) keep only a few clumps by the water.
      const kept = c.level ? 1 - 0.8 * c.level(px, pz) : 1;
      const chance = Math.min(1, Math.max(0, (cv.scrub - 0.3) * 2)) * (lawn ? 0.03 : glade < -0.35 ? 0.1 : glade < -0.15 ? 0.5 : 0.97) * (c.sand?.scrub ?? 1) * kept;
      if (next() > chance) continue;
      if (!cayClearOf(c, px, pz, CAY_TRAIL_CLEAR)) continue;
      // Lower and smaller toward the windward shore and on the rock; bigger in the hollows.
      const shelter = Math.min(1, inland / 25);
      const s = (0.42 + 0.28 * shelter + next() * 0.24) * (c.barren ? BARREN_GROW : 1);
      const yaw = next() * Math.PI * 2;
      const kind = Math.floor(next() * 4);
      scrub.push({
        x: px, y: h - 0.05, z: pz, yaw, scale: s, kind,
        tint: Math.min(1, Math.max(0, 0.45 + bankNoise(px / 60, pz / 60, c.seed + 7) * 0.6 + (1 - shelter) * 0.25 + (next() - 0.5) * 0.3)),
      });
    }
    yield;
  }
  const plan = PLANS.get(c) ?? { scrub, draws };
  PLANS.set(c, plan);
  return plan;
}

/** A key's thickets (cayScrubBuild run through at once, or the plan it already stored). */
export function cayScrubPlan(c: CayDef): CayScrubPlan {
  const steps = cayScrubBuild(c);
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

/**
 * The four thickets of the scrub-cards model (tools/assets/src/make-cay-scrub.ts, assets/models/cays/scrub-cards.glb,
 * meshes scrub-a to scrub-d, which `kind` indexes): each card's half-span and height (m) at scale 1, as the glb has them
 * (a test reads the glb). The bake stands the upright cards `across` = 2.04 x the foliage box's half-diagonal, and
 * `tall` = 1.03 x its height.
 */
export const SCRUB_CARDS: readonly { halfSpan: number; height: number }[] = [
  { halfSpan: 3.817, height: 2.734 },
  { halfSpan: 2.82, height: 2.331 },
  { halfSpan: 3.751, height: 2.535 },
  { halfSpan: 2.562, height: 1.824 },
];
/**
 * The foliage's own radius and height at scale 1, from the cards: the half-diagonal back to the box's half-width
 * (the bushes are about as wide as they are deep), the height back from the card's.
 */
const FOLIAGE = SCRUB_CARDS.map((k) => ({ r: k.halfSpan / 1.02 / Math.SQRT2, h: k.height / 1.03 }));
/** How much of a thicket's drawn radius holds a walker back: brushing its edge doesn't. */
const FOOTPRINT = 0.8;
/** The speed scale at a thicket's heart (pushing through), easing back to 1 at its footprint's edge. */
export const SCRUB_DRAG = 0.5;
/** The share of the footprint's radius that is all heart, before the ease out begins. */
const CORE = 0.25;
/** Feet this far under a thicket's base still count (it stands a little into the ground, on slopes more). */
const BELOW = 0.6;
/** How a bare, wind-scoured key prunes its thickets: low and wide by the salt wind (the client draws the same). */
export const BARREN_SQUAT = 0.88;
/** On a barren key the few thickets there are grow into fuller, merging clumps in the hollows (not lone tufts on the rock). */
export const BARREN_GROW = 1.35;

/** A thicket's footprint radius and height (m) at its scale on its key: what slows a walker. */
export function scrubFootprint(c: CayDef, p: ScrubPlace): { r: number; h: number } {
  const squat = c.barren ? BARREN_SQUAT : 1;
  const k = FOLIAGE[p.kind] ?? FOLIAGE[0]!;
  return { r: k.r * p.scale * (2 - squat) * FOOTPRINT, h: k.h * p.scale * squat };
}

/** Grid cell for the drag lookup (m). */
const CELL = 4;

/** A key's thickets as the drag looks them up: footprints packed, bucketed by grid cell. */
interface ScrubGrid {
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  /** cells[i]..cells[i + 1] index into `items` for cell i (x-major). */
  cells: Int32Array;
  items: Int32Array;
  /** Per thicket: x, z, base y, top y, radius, 1 / radius. */
  data: Float64Array;
}

const GRIDS = new WeakMap<CayDef, ScrubGrid>();

function buildGrid(c: CayDef): ScrubGrid {
  const { scrub } = cayScrubPlan(c);
  const f = cayField(c);
  const x0 = f.cx - f.sizeX / 2;
  const z0 = f.cz - f.sizeZ / 2;
  const nx = Math.ceil(f.sizeX / CELL) + 1;
  const nz = Math.ceil(f.sizeZ / CELL) + 1;
  const data = new Float64Array(scrub.length * 6);
  const span = (p: ScrubPlace, r: number) => {
    const i0 = Math.max(0, Math.floor((p.x - r - x0) / CELL));
    const i1 = Math.min(nx - 1, Math.floor((p.x + r - x0) / CELL));
    const j0 = Math.max(0, Math.floor((p.z - r - z0) / CELL));
    const j1 = Math.min(nz - 1, Math.floor((p.z + r - z0) / CELL));
    return [i0, i1, j0, j1] as const;
  };
  const counts = new Int32Array(nx * nz + 1);
  scrub.forEach((p, n) => {
    const { r, h } = scrubFootprint(c, p);
    data.set([p.x, p.z, p.y, p.y + h, r, 1 / r], n * 6);
    const [i0, i1, j0, j1] = span(p, r);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) counts[i * nz + j + 1]!++;
  });
  for (let i = 1; i < counts.length; i++) counts[i]! += counts[i - 1]!;
  const cells = counts.slice();
  const fill = counts.slice();
  const items = new Int32Array(cells[cells.length - 1]!);
  scrub.forEach((p, n) => {
    const [i0, i1, j0, j1] = span(p, data[n * 6 + 4]!);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) items[fill[i * nz + j]!++] = n;
  });
  return { x0, z0, nx, nz, cells, items, data };
}

/** Each key's field box (m), where its thickets can stand: the cheap test that most of the world fails. */
const BOXES = NATURAL_ISLES.map((c) => {
  const l = cayIsle(c);
  const pad = BEACH_REACH + 2;
  return { west: l.west - pad, east: l.east + pad, north: l.north - pad, south: l.south + pad };
});

/**
 * Builds the keys' (and North Point's) thicket grids now (the server's warm-up), so the first walker onto one doesn't pay
 * for it in a tick.
 */
export function prepareCayScrub(): void {
  for (const c of NATURAL_ISLES) if (!GRIDS.has(c)) GRIDS.set(c, buildGrid(c));
}

/**
 * The speed scale a walker's feet at (x, y, z) get from the keys' scrub: 1 off every thicket, easing down toward
 * SCRUB_DRAG at a thicket's heart. Overlapping thickets take the strongest, not a product. Only while the feet are below
 * a thicket's top (a jump or the jetpack clears it) and not well under its base (the caves under Palm Cay).
 */
export function cayScrubDrag(x: number, z: number, y: number): number {
  for (let k = 0; k < BOXES.length; k++) {
    const b = BOXES[k]!;
    if (x < b.west || x > b.east || z < b.north || z > b.south) continue;
    const c = NATURAL_ISLES[k]!;
    let g = GRIDS.get(c);
    if (!g) GRIDS.set(c, (g = buildGrid(c)));
    const i = Math.floor((x - g.x0) / CELL);
    const j = Math.floor((z - g.z0) / CELL);
    if (i < 0 || j < 0 || i >= g.nx || j >= g.nz) return 1;
    const cell = i * g.nz + j;
    let best = 1;
    const d = g.data;
    for (let n = g.cells[cell]!; n < g.cells[cell + 1]!; n++) {
      const o = g.items[n]! * 6;
      if (y > d[o + 3]! || y < d[o + 2]! - BELOW) continue;
      const dx = x - d[o]!;
      const dz = z - d[o + 1]!;
      const r = d[o + 4]!;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      const s = SCRUB_DRAG + (1 - SCRUB_DRAG) * smooth(CORE, 1, Math.sqrt(d2) * d[o + 5]!);
      if (s < best) best = s;
    }
    return best;
  }
  return 1;
}
