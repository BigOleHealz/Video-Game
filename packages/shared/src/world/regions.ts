import { BACKDROP_BAY, BAY_BOUNDS } from '../water';

/**
 * The land beyond the bay: a mainland west and north, a barrier island chain east, a key south, small isles and
 * mangrove keys between. Today they are scenery (the client draws them with towns and cities, skyline.ts); none is
 * reachable, since the bay's walls stand short of every coast.
 *
 * They live here, in shared, as plain data so the world can grow into them without moving anything: each region has
 * one id, one coastline (seeded, so the same everywhere and at every level of detail), and its own districts. To open
 * one up later, author its layout (lands, roads, buildings) inside its coast, widen the bay's walls and the airspace
 * to take it in, and set `playable`: the backdrop then leaves it out and the real thing stands on the same shore.
 *
 * Coastlines are drawn from a coarse outline by midpoint displacement: every edge is split and its middle pushed
 * sideways by a seeded amount, again and again, so the shore wanders like a real one. Coarser detail is just an
 * earlier stop of the same splitting, so a phone and a desktop see the same shore, only with fewer bends.
 */

export type RegionKind = 'mainland' | 'island' | 'key';

/** A district: a centre of town where towers cluster, falling off over its radius. */
export interface District {
  x: number;
  z: number;
  radius: number;
  /** 0..1: how built-up the centre is (1 is a downtown of 250 m towers). */
  peak: number;
}

/** A point of the outline; the third value, if given, is the roughness of the edge leaving it (default the region's). */
export type OutlinePoint = readonly [number, number] | readonly [number, number, number];

export interface FarRegion {
  id: string;
  name: string;
  kind: RegionKind;
  outline: readonly OutlinePoint[];
  seed: number;
  /** How much each split pushes the shore sideways, as a share of the edge's length. */
  rough: number;
  /** 0..1: how built-up the land is away from its districts (0 is wild: scrub, mangrove and hills). */
  urban: number;
  districts: readonly District[];
  /** Share of towers that are glass offices (the rest are condos). */
  glass: number;
  /** Mid-rises are pastel stucco (true) or a glass and condo mix. */
  stucco: boolean;
  /** Street grid heading (rad). */
  grid: number;
  /** Height of the hills on its wild ground (m). */
  hills: number;
  /** Shoreline: sand beaches, or seawalls where the city meets the water. */
  shore: 'beach' | 'seawall' | 'mangrove';
  /** Lighthouses and the like: a white tower with a light. */
  landmarks?: readonly { x: number; z: number; h: number }[];
  /** Opened up as part of the world: the backdrop leaves it out. */
  playable: boolean;
}

/** A bridge between two regions (or to nowhere off the map), drawn as a deck on piers. */
export interface FarBridge {
  from: readonly [number, number];
  to: readonly [number, number];
  width: number;
  /** Deck height above the water (m). */
  clearance: number;
}

/**
 * The regions were first drawn against the bay's original walls, these. Since then the bay has been pulled in (the
 * user wanted the far land half as far off), and `moveIn` carries the drawing across: see MOVED_IN below.
 */
const ORIGINAL_BAY = { west: -850, east: 700, north: -1110, south: 690 } as const;
const { west: W, east: E, north: N, south: S } = ORIGINAL_BAY;

const AUTHORED_REGIONS: readonly FarRegion[] = [
  {
    id: 'westshore',
    name: 'Westshore',
    kind: 'mainland',
    // The downtown shore faces the bay 100-150 m past its west wall; a river runs in at z -350.
    outline: [
      [W - 170, -1900],
      [W - 110, -1500],
      [W - 150, -1250],
      [W - 105, -1000],
      [W - 150, -760],
      [W - 100, -560],
      [W - 150, -425, 0.04],
      [W - 330, -410, 0.03],
      [W - 470, -395, 0.03],
      [W - 470, -345, 0.03],
      [W - 330, -330, 0.03],
      [W - 150, -300],
      [W - 100, -100],
      [W - 110, 150],
      [W - 150, 400],
      [W - 125, 600],
      [W - 210, 850],
      [W - 350, 1100],
      [W - 600, 1400],
      [W - 950, 1700],
      [-2600, 1950],
      [-4400, 1950],
      [-4400, -2300],
      [-1600, -2300],
      [W - 350, -2100],
    ],
    seed: 0x1e51,
    rough: 0.16,
    urban: 0.3,
    districts: [
      { x: W - 400, z: -150, radius: 420, peak: 1 },
      { x: W - 350, z: 520, radius: 320, peak: 0.75 },
      { x: W - 380, z: -850, radius: 320, peak: 0.6 },
    ],
    glass: 0.68,
    stucco: false,
    grid: 0,
    hills: 0,
    shore: 'seawall',
    playable: false,
  },
  {
    id: 'northgate',
    name: 'Northgate',
    kind: 'mainland',
    outline: [
      [-760, -1700],
      [-520, -1560],
      [-220, -1490],
      [60, -1530],
      [180, -1460, 0.05],
      [330, -1460],
      [560, -1510],
      [690, -1620],
      [700, -2100],
      [640, -2700],
      [640, -4300],
      [-900, -4300],
      [-1080, -2650],
      [-900, -2050],
    ],
    seed: 0x2077,
    rough: 0.17,
    urban: 0.22,
    districts: [
      { x: -220, z: -1760, radius: 320, peak: 0.7 },
      { x: 420, z: -1720, radius: 260, peak: 0.45 },
    ],
    glass: 0.55,
    stucco: false,
    grid: 0.12,
    hills: 0,
    shore: 'seawall',
    playable: false,
  },
  {
    id: 'bird-key',
    name: 'Bird Key',
    kind: 'island',
    outline: [
      [-720, N - 155],
      [-600, N - 105],
      [-400, N - 90],
      [-230, N - 120],
      [-200, N - 190],
      [-340, N - 245],
      [-600, N - 235],
    ],
    seed: 0xb1d,
    rough: 0.16,
    urban: 0,
    districts: [],
    glass: 0,
    stucco: true,
    grid: 0,
    hills: 14,
    shore: 'beach',
    playable: false,
  },
  {
    id: 'palm-isle',
    name: 'Palm Isle',
    kind: 'island',
    outline: [
      [70, N - 120],
      [290, N - 95],
      [430, N - 130],
      [420, N - 195],
      [210, N - 215],
      [70, N - 185],
    ],
    seed: 0x9a1,
    rough: 0.15,
    urban: 0.45,
    districts: [{ x: 250, z: N - 155, radius: 160, peak: 0.35 }],
    glass: 0.2,
    stucco: true,
    grid: -0.08,
    hills: 0,
    shore: 'beach',
    playable: false,
  },
  {
    id: 'north-beach',
    name: 'North Beach',
    kind: 'island',
    // A barrier island: the bay on one side, the open ocean on the other, cut from South Beach by an inlet.
    outline: [
      [E + 95, -4300],
      [E + 90, -2300],
      [E + 85, -1800],
      [E + 95, -1300],
      [E + 85, -900],
      [E + 95, -600],
      [E + 120, -365],
      [E + 330, -345],
      [E + 400, -620],
      [E + 440, -1200],
      [E + 470, -2000],
      [E + 520, -2700],
      [E + 560, -4300],
    ],
    seed: 0x4b,
    rough: 0.12,
    urban: 0.4,
    districts: [{ x: E + 260, z: -720, radius: 300, peak: 0.42 }],
    glass: 0.2,
    stucco: true,
    grid: 0.03,
    hills: 0,
    shore: 'beach',
    playable: false,
  },
  {
    id: 'south-beach',
    name: 'South Beach',
    kind: 'island',
    outline: [
      [E + 95, -250],
      [E + 330, -240],
      [E + 400, 200],
      [E + 430, 700],
      [E + 380, 1020],
      [E + 210, 1080],
      [E + 105, 800],
      [E + 95, 400],
      [E + 85, 0],
    ],
    seed: 0x5b,
    rough: 0.12,
    urban: 0.45,
    districts: [{ x: E + 250, z: 260, radius: 280, peak: 0.5 }],
    glass: 0.25,
    stucco: true,
    grid: 0.03,
    hills: 0,
    shore: 'beach',
    playable: false,
  },
  {
    id: 'coral-key',
    name: 'Coral Key',
    kind: 'key',
    // Condos along its north shore, a park and a lighthouse at its east point.
    outline: [
      [-660, S + 135],
      [-300, S + 85],
      [0, S + 80],
      [250, S + 105],
      [380, S + 165],
      [430, S + 260],
      [300, S + 410],
      [0, S + 560],
      [-300, S + 610],
      [-560, S + 520],
      [-720, S + 320],
    ],
    seed: 0xc0a1,
    rough: 0.12,
    urban: 0.12,
    districts: [{ x: -330, z: S + 170, radius: 260, peak: 0.45 }],
    glass: 0.25,
    stucco: true,
    grid: -0.05,
    hills: 6,
    shore: 'beach',
    landmarks: [{ x: 395, z: S + 250, h: 28 }],
    playable: false,
  },
  {
    id: 'star-island',
    name: 'Star Island',
    kind: 'island',
    outline: [
      [500, S + 95],
      [600, S + 90],
      [640, S + 150],
      [590, S + 210],
      [500, S + 200],
      [470, S + 145],
    ],
    seed: 0x57a,
    rough: 0.15,
    urban: 0.5,
    districts: [{ x: 555, z: S + 150, radius: 90, peak: 0.3 }],
    glass: 0.3,
    stucco: true,
    grid: 0,
    hills: 0,
    shore: 'seawall',
    playable: false,
  },
  {
    id: 'pelican-key',
    name: 'Pelican Key',
    kind: 'key',
    outline: [
      [560, S + 300],
      [640, S + 285],
      [690, S + 330],
      [650, S + 390],
      [570, S + 380],
    ],
    seed: 0x9e1,
    rough: 0.18,
    urban: 0,
    districts: [],
    glass: 0,
    stucco: true,
    grid: 0,
    hills: 0,
    shore: 'mangrove',
    playable: false,
  },
  {
    id: 'heron-key',
    name: 'Heron Key',
    kind: 'key',
    outline: [
      [-935, S + 85],
      [-880, S + 70],
      [-835, S + 100],
      [-860, S + 140],
      [-920, S + 135],
    ],
    seed: 0x4e2,
    rough: 0.2,
    urban: 0,
    districts: [],
    glass: 0,
    stucco: true,
    grid: 0,
    hills: 0,
    shore: 'mangrove',
    playable: false,
  },
];

const AUTHORED_BRIDGES: readonly FarBridge[] = [
  // Coral Key's causeway to the mainland.
  { from: [-700, S + 300], to: [W - 260, S + 230], width: 14, clearance: 9 },
  // Palm Isle to Northgate.
  { from: [250, N - 210], to: [250, -1470], width: 10, clearance: 6 },
  // (Northgate to North Beach and South Beach to Star Island went when the barrier islands moved east of Isla Larga.)
];

/**
 * Carries a point drawn against ORIGINAL_BAY to today's bay: beyond a wall it moves in by as much as that wall did, and
 * between two walls it is stretched between their new places. Continuous and always increasing on each axis, so no
 * coast crosses another, every inlet stays open, and land that faced a wall still faces it, the same distance off.
 */
function axisMoveIn(v: number, a0: number, b0: number, a1: number, b1: number): number {
  if (v <= a0) return v + (a1 - a0);
  if (v >= b0) return v + (b1 - b0);
  return a1 + ((v - a0) / (b0 - a0)) * (b1 - a1);
}
function moveIn(x: number, z: number): [number, number] {
  const o = ORIGINAL_BAY;
  const b = BACKDROP_BAY;
  return [axisMoveIn(x, o.west, o.east, b.west, b.east), axisMoveIn(z, o.north, o.south, b.north, b.south)];
}

/**
 * The barrier islands east of the bay stood across the line the Isla Larga highway now takes. They were carried out
 * east, past Isla Larga and the sea's east wall, keeping their shape; the sea north and south of the crossing is open
 * ocean, so the cruise channel under the high bridge reaches open water both ways.
 */
const EAST_OF_CROSSING = new Set(['north-beach', 'south-beach']);
const EAST_SHIFT = BAY_BOUNDS.east - BACKDROP_BAY.east;
const placed = (id: string, x: number, z: number): [number, number] => {
  const [mx, mz] = moveIn(x, z);
  return [mx + (EAST_OF_CROSSING.has(id) ? EAST_SHIFT : 0), mz];
};

/** The far land as it stands round today's bay. */
export const FAR_REGIONS: readonly FarRegion[] = AUTHORED_REGIONS.map((r) => ({
  ...r,
  outline: r.outline.map((p): OutlinePoint => {
    const [x, z] = placed(r.id, p[0], p[1]);
    return p[2] === undefined ? [x, z] : [x, z, p[2]];
  }),
  districts: r.districts.map((d) => {
    const [x, z] = placed(r.id, d.x, d.z);
    return { ...d, x, z };
  }),
  ...(r.landmarks && {
    landmarks: r.landmarks.map((l) => {
      const [x, z] = placed(r.id, l.x, l.z);
      return { ...l, x, z };
    }),
  }),
}));

export const FAR_BRIDGES: readonly FarBridge[] = AUTHORED_BRIDGES.map((b) => ({ ...b, from: moveIn(b.from[0], b.from[1]), to: moveIn(b.to[0], b.to[1]) }));

/** Signed hash in [-0.5, 0.5) of a region's seed and a path through the splits: the same split gives the same push. */
function splitHash(seed: number, edge: number, path: number): number {
  let h = (seed ^ Math.imul(edge + 1, 0x9e3779b1) ^ Math.imul(path + 7, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296 - 0.5;
}

/**
 * A region's coastline, split until no edge is longer than `spacing` (m). Closed (the last point joins the first),
 * counter-clockwise seen from above with +x east and +z south (so the land is on the left walking along it).
 */
export function regionCoast(region: FarRegion, spacing: number): [number, number][] {
  const out: [number, number][] = [];
  const pts = region.outline;
  for (let e = 0; e < pts.length; e++) {
    const a = pts[e]!;
    const b = pts[(e + 1) % pts.length]!;
    const rough = a[2] ?? region.rough;
    const split = (ax: number, az: number, bx: number, bz: number, path: number, depth: number) => {
      const len = Math.hypot(bx - ax, bz - az);
      if (len <= spacing || depth > 14) {
        out.push([ax, az]);
        return;
      }
      // Long edges are pushed no more than a 160 m one: the outline sets the big shapes, the splits add the wander.
      const push = splitHash(region.seed, e, path) * 2 * rough * Math.min(len, 160);
      const mx = (ax + bx) / 2 + (-(bz - az) / len) * push;
      const mz = (az + bz) / 2 + ((bx - ax) / len) * push;
      split(ax, az, mx, mz, path * 2, depth + 1);
      split(mx, mz, bx, bz, path * 2 + 1, depth + 1);
    };
    split(a[0], a[1], b[0], b[1], 1, 0);
  }
  if (signedArea(out) < 0) out.reverse();
  return out;
}

/** Twice the signed area (positive when counter-clockwise in x/z as above). */
export function signedArea(poly: readonly (readonly [number, number])[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!;
    const q = poly[(i + 1) % poly.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a;
}

export function insidePolygon(poly: readonly (readonly [number, number])[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!;
    const [xj, zj] = poly[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** How built-up a region is at a point, 0..1: its base plus its districts, each falling off over its radius. */
export function regionIntensity(region: FarRegion, x: number, z: number): number {
  let v = region.urban * 0.35;
  for (const d of region.districts) v += d.peak * Math.exp(-((Math.hypot(x - d.x, z - d.z) / d.radius) ** 2));
  return Math.min(1, v);
}
