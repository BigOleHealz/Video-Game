import { polygonDistance, polygonDistanceWithin, type Land } from './block';
import { bankNoise } from './cay-bank';
import { PALM_CAY_PALMS } from './palm-cay-palms';
import { sunbreakCarve } from './sunbreak';
import { batteryCarve } from './turtle-battery';
import { regionCoast, type FarRegion, type OutlinePoint } from './regions';

/**
 * Palm Cay, Mangrove Key and Turtle Rocks (docs/PLAN.md, "Tropical islands"): three low limestone and coral keys north
 * of the Isla Larga highway and west of the cruise channel, west to east in that order, on the shallow bank of
 * cay-bank.ts. Each is reached by boat: a marked timber landing on a sandy shore, a walking route from it, and the way
 * back to the boat the same way.
 *
 * Each key is a land of kind 'isle' with an outline (its shoreline) and a relief: the ground's height inside the coast,
 * at most about 4 m, rising gently behind beaches and quickly behind rocky shores, with ridges, dips and tide pools.
 * The physics' heightfield (viaduct-physics isleField), the client's terrain and the map all read these, so the drawn
 * ground, the ground underfoot and the map agree. Pure data and pure functions: every room and client builds the same.
 */

/**
 * A ridge: a long low rise along a segment, `h` metres at its crest, falling off over about `w` metres either side.
 * `hummock` (0 to about 0.6) breaks its crest into the knolls and saddles of a dune line instead of one even bank.
 */
export interface CayRidge {
  a: readonly [number, number];
  b: readonly [number, number];
  h: number;
  w: number;
  hummock?: number;
}

/**
 * A dip: the ground drawn to height `to` (world y) within `r` of the centre, blending back over `edge` metres. Tide pools,
 * low wet flats, the cave's sinks.
 */
export interface CayDip {
  x: number;
  z: number;
  r: number;
  to: number;
  edge: number;
}

/**
 * A beach: where the shore within `r` of (x, z) is sand, with the ground rising gently behind it. `band` is how far in
 * from the coast its dry sand reaches (m; about 18 when left out): a wide ocean beach and its fore-dune run 80 m and more.
 */
export interface CayBeach {
  x: number;
  z: number;
  r: number;
  band?: number;
}

/** An open lawn (a picnic ground, a park's clearing): grass with only the odd thicket, centre and radius (m). */
export interface CayLawn {
  x: number;
  z: number;
  r: number;
}

/** A tide pool: a basin in the rock flats holding still water at `surface` over its floor (the dip's `to`). */
export interface CayPool {
  x: number;
  z: number;
  r: number;
  floor: number;
  surface: number;
}

/**
 * The boat landing: a timber jetty (a piled land, as the marina's piers) from the beach out into water at least 1.5 m
 * deep, with clear water round its head to turn in. `x, z` is where it meets the shore; it runs out `length` metres
 * toward `dir`, `width` wide.
 */
export interface CayLanding {
  name: string;
  x: number;
  z: number;
  dir: 'w' | 'e' | 'n' | 's';
  length: number;
  width: number;
}

/** A walking route: a polyline over the key's ground, a loop or an out-and-back spur. */
export interface CayTrail {
  id: string;
  name: string;
  kind: 'loop' | 'spur';
  points: readonly (readonly [number, number])[];
}

/**
 * A palm placed by hand (CayDef `palms`): leaning `lean` radians toward (sin leanYaw, cos leanYaw) in x, z (-π/2 is due
 * west), `yaw` about its trunk first, `scale` on the street palm. The physics stands a trunk post (PALM_TRUNK) at each.
 */
export interface CayPalm {
  x: number;
  z: number;
  lean: number;
  leanYaw: number;
  scale: number;
  yaw: number;
}

/** A hand-placed palm's trunk collider: a post this wide (m radius) and high from the ground. */
export const PALM_TRUNK = { r: 0.2, h: 2.4 };

/** A place on the key worth marking on the map. */
export interface CaySight {
  id: string;
  name: string;
  note: string;
  x: number;
  z: number;
  sea?: boolean;
}

export interface CayDef {
  id: string;
  name: string;
  /** The coast's drawn corners; seeded splits roughen it (regions.ts regionCoast). A third value sets an edge's roughness. */
  drawn: readonly OutlinePoint[];
  rough: number;
  seed: number;
  /**
   * The key each drawn edge's seeded wander comes from, by edge (optional; each edge's own index otherwise): so a coast can
   * take new edges without the wander of its old ones moving (North Point's, when the Strip's shore joined it).
   */
  edgeKeys?: readonly number[];
  /** The shore that isn't beach: limestone ironshore, or a mangrove fringe. */
  fringe: 'rock' | 'mangrove';
  /**
   * A rocky shore as a low ironshore bench (optional): the ground rises over `rise` metres inland instead of the default
   * gentle slope, and `jag` metres of pitted, jagged relief roughen the last few metres to the water.
   */
  ironshore?: { rise: number; jag: number };
  /** The interior's height before ridges (m), and how much the ground wanders by. */
  base: number;
  bumps: number;
  beaches: readonly CayBeach[];
  ridges: readonly CayRidge[];
  dips: readonly CayDip[];
  pools: readonly CayPool[];
  /**
   * How much of the interior is bare limestone pavement rather than scrub (0 to 1, none if left out): a wind-scoured
   * rock key like Turtle Rocks is mostly bare rock, the scrub in its hollows.
   */
  barren?: number;
  /**
   * A sand island (a barrier island's dunes and hammock) rather than a limestone key: no bare rock outcrops on its high
   * ground or its steep dune faces, only the rock armouring its rocky shore. And how thick its thickets grow (0 to 1).
   */
  sand?: { scrub: number };
  /** Open lawns kept mostly clear of thickets (a park's picnic grounds). */
  lawns?: readonly CayLawn[];
  /** Palms placed by hand, with trunk colliders, instead of the flora's seeded scatter of drawn-only ones. */
  palms?: readonly CayPalm[];
  landing: CayLanding;
  /**
   * How much of the interior's base height (and its bumps) is levelled down to street level at (x, z), 0 to 1 (none if
   * left out): the Strip's shores on North Point's isle, where the island is built on and its beach is a groomed flat at
   * the level of the streets behind it, while the park's dunes and hammock keep their height. Ridges and dips still apply.
   */
  level?: (x: number, z: number) => number;
  /**
   * Made ground standing on the isle (optional): flat rectangular lands of the layout (the Strip's built blocks on North
   * Point's isle) that draw and collide as themselves. The isle's ground comes down to street level over `ramp` metres
   * round each, and inside them (MADE_INSET in from their edges) it drops out of the way (MADE_VOID): no terrain is drawn
   * there, nothing grows there, and the walk stands on the made land instead. `flat` lands (the Strip's beach under its
   * boardwalk) are the other way about: the isle's own ground is drawn over them, flat at street level, its natural sand
   * running on without a seam, and the land only collides.
   */
  made?: { rects: readonly MadeRect[]; flat?: readonly MadeRect[]; ramp: number };
  /** A cave under the key: carves its ground down to the cave's floor where the cave lies open to the sky. */
  carve?: (x: number, z: number, ground: number) => number;
  trails: readonly CayTrail[];
  sights: readonly CaySight[];
}

/** A made land's rectangle on an isle (CayDef.made). */
export interface MadeRect {
  west: number;
  east: number;
  north: number;
  south: number;
}

/**
 * How far in from a made land's edge (m) the isle's ground drops out of the way: more than the heightfield's 2 m cell
 * (plus a margin), so every cell straddling the edge stays at street level and only cells wholly under the made land drop.
 */
export const MADE_INSET = 2.6;
/** The isle's ground under its made lands (world y): well under the water and under every pool's floor. */
export const MADE_VOID = -4;

/** Metres from (x, z) to the nearest made or flat rectangle (0 inside one; Infinity when the key has none). */
export function madeDistance(c: CayDef, x: number, z: number): number {
  if (!c.made) return Infinity;
  let best = Infinity;
  for (const r of c.made.flat ? [...c.made.rects, ...c.made.flat] : c.made.rects) {
    const dx = Math.max(r.west - x, 0, x - r.east);
    const dz = Math.max(r.north - z, 0, z - r.south);
    best = Math.min(best, Math.hypot(dx, dz));
  }
  return best;
}

/** Whether (x, z) is under one of the isle's made lands, `inset` metres in from its edges (0: anywhere on it). */
export function inMade(c: CayDef, x: number, z: number, inset = 0): boolean {
  return !!c.made?.rects.some((r) => x > r.west + inset && x < r.east - inset && z > r.north + inset && z < r.south - inset);
}

/** The highest any key's ground may stand (m). */
export const CAY_MAX_HEIGHT = 4.2;
/** How far a tide pool's rock shelf stands over the water in the pool. */
export const POOL_SHELF = 0.22;
/** How far inland (m) the ground takes to rise behind rocky and sandy shores. */
const ROCK_RISE = 6;
const MANGROVE_RISE = 16;
const SAND_RISE = 28;

// ---------------------------------------------------------------------------------------------------------------
// Palm Cay: a broad crescent open to the west, its sheltered cove inside the horns, the landing on the cove's beach.

export const PALM_CAY: CayDef = {
  id: 'palm-cay',
  name: 'Palm Cay',
  drawn: [
    // The north horn's tip, then east along the outer (north) shore, round the head and back west along the south.
    [925, -418], [958, -446], [1010, -459], [1070, -463], [1132, -456], [1190, -449], [1242, -430], [1292, -404],
    [1332, -368], [1360, -322], [1368, -274], [1354, -228], [1322, -194], [1278, -171], [1218, -161], [1158, -165],
    [1100, -176], [1048, -191], [1004, -203], [984, -216, 0.03],
    // The cove's beach, from the south horn's tip round to the north horn's (smooth: a beach's sweep).
    [1016, -230, 0.03], [1062, -242, 0.03], [1094, -264, 0.03], [1108, -296, 0.03], [1106, -330, 0.03],
    [1092, -362, 0.03], [1064, -387, 0.03], [1026, -401, 0.03], [984, -405, 0.03], [948, -404],
  ],
  rough: 0.07,
  seed: 0x9a1c,
  fringe: 'rock',
  ironshore: { rise: 3, jag: 0.35 },
  base: 1.25,
  bumps: 0.4,
  beaches: [
    // The cove's beach, all round inside the horns.
    { x: 1104, z: -300, r: 48 },
    { x: 1070, z: -250, r: 40 },
    { x: 1080, z: -375, r: 40 },
    { x: 1018, z: -399, r: 34 },
    // A strip of beach on the south shore.
    { x: 1190, z: -164, r: 42 },
  ],
  ridges: [
    // The crescent's spine, highest over its broad north-east head.
    { a: [985, -432], b: [1130, -432], h: 0.6, w: 14 },
    { a: [1130, -432], b: [1262, -392], h: 1.6, w: 26 },
    { a: [1262, -392], b: [1320, -300], h: 2.1, w: 30 },
    { a: [1320, -300], b: [1268, -205], h: 1.2, w: 26 },
  ],
  // A cleft down through the ironshore bench to the Sunbreak Caves' sea notch, so the notch lies open to the sky.
  dips: [{ x: 1265, z: -418, r: 4, to: 1.6, edge: 3 }],
  // Tide pools in the ironshore bench along the north horn's outer shore, a few metres back from the surf, reached by
  // the tide-pool spur from the loop.
  pools: [
    { x: 1020, z: -454, r: 2.8, floor: 0.38, surface: 0.7 },
    { x: 1046, z: -458, r: 2.2, floor: 0.42, surface: 0.72 },
    { x: 1062, z: -458, r: 3.2, floor: 0.34, surface: 0.68 },
    { x: 1089, z: -457, r: 2.4, floor: 0.4, surface: 0.72 },
  ],
  palms: PALM_CAY_PALMS,
  landing: { name: 'Palm Cay landing', x: 1107, z: -300, dir: 'w', length: 36, width: 3.2 },
  carve: sunbreakCarve,
  trails: [
    {
      id: 'palm-loop',
      name: 'Palm Cay loop',
      kind: 'loop',
      points: [
        [1110, -300], [1140, -302], [1178, -318], [1214, -342], [1250, -360], [1288, -340], [1308, -298], [1300, -254],
        [1268, -222], [1222, -210], [1178, -222], [1146, -250], [1124, -278], [1110, -300],
      ],
    },
    {
      id: 'palm-pools',
      name: 'Tide pool spur',
      kind: 'spur',
      // Off the loop just past the landing, north over the horn's neck through the hammock to the pools on its outer shore.
      points: [[1138, -302], [1133, -330], [1131, -360], [1124, -388], [1108, -408], [1090, -428], [1076, -440], [1066, -449]],
    },
  ],
  sights: [
    { id: 'palm-cay', name: 'Palm Cay', note: 'boat landing in the west cove, 0.5 km island loop', x: 1220, z: -300 },
    { id: 'palm-tide-pools', name: 'Palm Cay tide pools', note: 'rock pools in the north shore ironshore, up the spur from the loop', x: 1054, z: -452 },
    { id: 'sunbreak-caves', name: 'Sunbreak Caves', note: 'a limestone labyrinth: sea entrance on the north shore, ramps down from the key, sumps down to flooded caverns (scuba)', x: 1262, z: -376 },
  ],
};

// ---------------------------------------------------------------------------------------------------------------
// Mangrove Key: a long teardrop, broad end south, its tail running north into mangroves; two flooded inlets, one each
// side (the east one a creek a boat can nose into, the west one shoaling to a knee-deep head the wade crosses), and a
// dry ridge down its east side. Its fringe, overlook and wade markers are mangrove-key.ts.

export const MANGROVE_KEY: CayDef = {
  id: 'mangrove-key',
  name: 'Mangrove Key',
  drawn: [
    // The south-west landing beach, east round the broad south end, then up the east shore.
    [1601, -242], [1640, -212], [1700, -200], [1760, -212], [1810, -245], [1840, -290], [1846, -334],
    // The east creek: a winding tidal creek reaching in west, wide enough at its mouth for a boat to nose in between the
    // mangroves and shoaling to mud at its head (its corners smooth so the splits can't close it).
    [1844, -338, 0.02], [1824, -344, 0.02], [1804, -348, 0.02], [1788, -355, 0.02], [1777, -365, 0.02], [1784, -376, 0.02],
    [1802, -384, 0.02], [1822, -394, 0.02], [1840, -404],
    [1834, -440], [1822, -474], [1806, -506], [1790, -532], [1772, -524], [1752, -494], [1730, -458], [1712, -420],
    [1706, -406],
    // The west inlet, reaching in east from the west shore to a knee-deep head by the overlook (the wade crosses it).
    [1700, -392, 0.02], [1714, -383, 0.02], [1731, -378, 0.02], [1746, -373, 0.02], [1755, -362, 0.02], [1746, -351, 0.02],
    [1728, -346, 0.02], [1708, -340, 0.02], [1688, -330],
    [1666, -316], [1650, -304], [1622, -288], [1598, -268],
  ],
  rough: 0.06,
  seed: 0x3a9e,
  fringe: 'mangrove',
  base: 0.7,
  bumps: 0.25,
  beaches: [
    // The landing's beach on the south-west, and round onto the south end.
    { x: 1604, z: -258, r: 38 },
    { x: 1650, z: -214, r: 40 },
  ],
  ridges: [
    // The dry ridge down the east side, with the overlook at its north end.
    { a: [1752, -232], b: [1800, -300], h: 1.4, w: 30 },
    { a: [1800, -300], b: [1768, -346], h: 2.1, w: 20 },
    // A low rise over the neck between the inlets and up the tail.
    { a: [1768, -346], b: [1770, -420], h: 0.6, w: 12 },
    { a: [1770, -420], b: [1790, -490], h: 0.5, w: 14 },
  ],
  dips: [],
  pools: [],
  landing: { name: 'Mangrove Key landing', x: 1601, z: -258, dir: 'w', length: 40, width: 3.2 },
  trails: [
    {
      id: 'mangrove-loop',
      name: 'Mangrove Key nature loop',
      kind: 'loop',
      points: [
        [1603, -258], [1634, -258], [1670, -266], [1706, -282], [1736, -304], [1756, -330], [1738, -326], [1708, -310],
        [1676, -296], [1646, -282], [1622, -270], [1603, -258],
      ],
    },
    {
      // From the overlook down to the west inlet's head and across it, knee-deep, between marker posts.
      id: 'mangrove-wade',
      name: 'Inlet wade',
      kind: 'spur',
      points: [[1756, -330], [1746, -340], [1740, -349], [1740, -377]],
    },
    {
      // The dry way back from the far bank: round the inlet's head and over the neck between the creeks.
      id: 'mangrove-wade-return',
      name: 'Inlet wade (dry return)',
      kind: 'spur',
      points: [[1740, -377], [1754, -379], [1766, -366], [1774, -357], [1773, -346], [1768, -343]],
    },
    {
      // Up from the loop's turn to the foot of the overlook's stair (mangrove-key.ts MANGROVE_OVERLOOK).
      id: 'mangrove-overlook',
      name: 'Overlook path',
      kind: 'spur',
      points: [[1756, -330], [1762, -336], [1768, -343]],
    },
  ],
  sights: [
    { id: 'mangrove-key', name: 'Mangrove Key', note: 'boat landing on the south-west beach, nature loop', x: 1700, z: -250 },
    { id: 'mangrove-overlook', name: 'Mangrove overlook', note: 'timber deck looking north over the creeks, the inlet wade below it', x: 1768, z: -350 },
  ],
};

// ---------------------------------------------------------------------------------------------------------------
// Turtle Rocks: two weathered lobes, the big one south and a small one north, joined by a dry saddle; a lee beach on the
// south-west, tide pools in the rock flats, and a snorkel reef off the north-west (cay-bank.ts CAY_FLATS).

export const TURTLE_ROCKS: CayDef = {
  id: 'turtle-rocks',
  name: 'Turtle Rocks',
  drawn: [
    // The big lobe from the lee beach round east, the saddle's east side, the small lobe, the saddle's west side.
    [2084, -240], [2104, -216], [2140, -209], [2174, -219], [2194, -246], [2197, -276], [2184, -300], [2166, -311],
    [2164, -322], [2182, -334], [2196, -352], [2190, -373], [2166, -383], [2141, -378], [2124, -360], [2126, -338],
    [2136, -325], [2132, -313], [2110, -304], [2088, -290], [2078, -264],
  ],
  rough: 0.08,
  seed: 0x7e17,
  fringe: 'rock',
  base: 1.1,
  bumps: 0.45,
  beaches: [{ x: 2080, z: -252, r: 30 }],
  ridges: [
    { a: [2128, -248], b: [2172, -268], h: 1.0, w: 20 },
    // The saddle: kept a metre and more above the sea all the way across.
    { a: [2150, -296], b: [2152, -336], h: 0.5, w: 9 },
    { a: [2150, -352], b: [2178, -360], h: 1.6, w: 13 },
  ],
  dips: [],
  pools: [
    // In the rock flats on the big lobe's east side, a few metres back from the surf.
    // (Out past the battery's parapet: turtle-battery.ts.)
    { x: 2186, z: -257, r: 3.0, floor: 0.32, surface: 0.62 },
    { x: 2186, z: -281, r: 2.6, floor: 0.4, surface: 0.66 },
    { x: 2168, z: -230, r: 3, floor: 0.36, surface: 0.6 },
  ],
  barren: 0.62,
  // A ragged stand of coconuts at the back of the lee beach, where blown nuts wash up and root, and one bent survivor
  // in the saddle's shelter, all bowed hard away from the trade wind (west and west-south-west).
  palms: [
    { x: 2097, z: -229, lean: 0.42, leanYaw: -1.75, scale: 1.05, yaw: 0.4 },
    { x: 2104, z: -226, lean: 0.3, leanYaw: -1.45, scale: 0.85, yaw: 2.1 },
    { x: 2092, z: -276, lean: 0.48, leanYaw: -1.35, scale: 1.0, yaw: 4.0 },
    { x: 2101, z: -281, lean: 0.36, leanYaw: -1.6, scale: 1.15, yaw: 1.2 },
    { x: 2121, z: -250, lean: 0.22, leanYaw: -1.9, scale: 0.9, yaw: 5.3 },
    { x: 2141, z: -300, lean: 0.55, leanYaw: -1.5, scale: 0.8, yaw: 3.1 },
  ],
  landing: { name: 'Turtle Rocks landing', x: 2080, z: -254, dir: 'w', length: 38, width: 3.2 },
  // The battery's pad (turtle-battery.ts): the ground levelled under it and blended back round it.
  carve: batteryCarve,
  trails: [
    {
      id: 'turtle-circuit',
      name: 'Turtle Rocks circuit',
      kind: 'loop',
      points: [[2082, -254], [2100, -238], [2124, -229], [2144, -240], [2136, -259], [2110, -264], [2082, -254]],
    },
    {
      id: 'turtle-saddle',
      name: 'Saddle to the north lobe',
      kind: 'spur',
      points: [[2136, -259], [2148, -282], [2151, -304], [2150, -324], [2160, -346], [2176, -360]],
    },
    {
      // Off the circuit's east corner to the battery's apron, in front of its magazine doors (turtle-battery.ts).
      id: 'turtle-battery',
      name: 'Battery road',
      kind: 'spur',
      points: [[2144, -240], [2152, -248], [2160, -256]],
    },
  ],
  sights: [
    { id: 'turtle-rocks', name: 'Turtle Rocks', note: 'boat landing on the lee beach, tide pools', x: 2140, z: -262 },
    { id: 'turtle-reef', name: 'Turtle Rocks reef', note: 'snorkel 2-4 m down, swim back to the beach', x: 2092, z: -386, sea: true },
  ],
};

export const CAYS: readonly CayDef[] = [PALM_CAY, MANGROVE_KEY, TURTLE_ROCKS];

// ---------------------------------------------------------------------------------------------------------------
// Shapes and heights

/** Spacing (m) of the coast's points. */
const COAST_SPACING = 4;

/** Each key's coast, closed, counter-clockwise in x/z. */
export function cayOutline(c: CayDef): readonly (readonly [number, number])[] {
  let o = OUTLINES.get(c);
  if (!o) OUTLINES.set(c, (o = regionCoast({ outline: c.drawn, rough: c.rough, seed: c.seed } as unknown as FarRegion, COAST_SPACING, c.edgeKeys)));
  return o;
}
const OUTLINES = new WeakMap<CayDef, readonly (readonly [number, number])[]>();

const smooth = (a: number, b: number, t: number): number => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Distance from a point to a segment. */
function segmentDistance(x: number, z: number, a: readonly [number, number], b: readonly [number, number]): number {
  const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
  const len2 = ex * ex + ez * ez;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / len2)) : 0;
  return Math.hypot(x - (a[0] + ex * t), z - (a[1] + ez * t));
}

/**
 * How far in from the coast (m) the dry sand reaches near (x, z): 2 m of grit on a rocky shore, about 18 m behind a
 * beach, or a beach's own `band` where it has one.
 */
export function cayDrySand(c: CayDef, x: number, z: number): number {
  let band = 2 + 16 * cayBeachWeight(c, x, z);
  for (const b of c.beaches) {
    if (b.band === undefined) continue;
    // Measured from the beach's own stretch of coast: a point up the beach's band lies that much further from its centre.
    const w = 1 - smooth(b.r * 0.6 + b.band, b.r + b.band, Math.hypot(x - b.x, z - b.z));
    if (w > 0) band = Math.max(band, 2 + (b.band - 2) * w);
  }
  return band;
}

/** How much of the shore near (x, z) is beach: 1 at a beach, 0 on rock or mangrove. */
export function cayBeachWeight(c: CayDef, x: number, z: number): number {
  let w = 0;
  for (const b of c.beaches) {
    // (Most beaches are far from most points: a box test first.)
    if (Math.abs(x - b.x) >= b.r || Math.abs(z - b.z) >= b.r) continue;
    w = Math.max(w, 1 - smooth(b.r * 0.6, b.r, Math.hypot(x - b.x, z - b.z)));
  }
  // Every landing comes ashore on sand, rising gently, so the jetty's root sits level with the ground.
  const l = c.landing;
  w = Math.max(w, 1 - smooth(8, 16, Math.hypot(x - l.x, z - l.z)));
  return w;
}

/**
 * The key's ground at (x, z), world y, given how far inland the point is (m, from cayInland): street level at the coast,
 * rising behind it over a few metres of rock or tens of metres of beach, to the interior's height with its ridges and
 * dips, never above CAY_MAX_HEIGHT.
 */
export function cayGround(c: CayDef, x: number, z: number, inland: number): number {
  const h = naturalGround(c, x, z, inland);
  return c.carve && inland > 0 ? c.carve(x, z, h) : h;
}

/** The key's ground before anything (a cave's open cuts) carves it. */
function naturalGround(c: CayDef, x: number, z: number, inland: number): number {
  if (inland <= 0) return 0;
  if (c.made && inMade(c, x, z, MADE_INSET)) return MADE_VOID;
  const sand = cayBeachWeight(c, x, z);
  const shore = c.fringe === 'mangrove' ? MANGROVE_RISE : (c.ironshore?.rise ?? ROCK_RISE);
  const rise = smooth(0, shore + (SAND_RISE - shore) * sand, inland);
  // Ironshore: jagged, pitted rock along the water (not on the beaches).
  const jag = c.ironshore ? c.ironshore.jag * (1 - sand) * (1 - smooth(1, 5, inland)) * (bankNoise(x / 6, z / 6, c.seed + 2) * 0.6 + bankNoise(x / 3, z / 3, c.seed + 3) * 0.4 + 0.3) : 0;
  let h = c.base + c.bumps * (bankNoise(x / 19, z / 19, c.seed) * 0.7 + bankNoise(x / 6, z / 6, c.seed + 1) * 0.3);
  if (c.level) h *= 1 - c.level(x, z);
  for (const r of c.ridges) {
    const reach = r.w * 2.5;
    if (x < Math.min(r.a[0], r.b[0]) - reach || x > Math.max(r.a[0], r.b[0]) + reach || z < Math.min(r.a[1], r.b[1]) - reach || z > Math.max(r.a[1], r.b[1]) + reach) continue;
    const d = segmentDistance(x, z, r.a, r.b);
    if (d < r.w * 2.5) h += r.h * (r.hummock ? Math.max(0.25, 1 + r.hummock * (bankNoise(x / 11, z / 11, c.seed + 11) * 0.75 + bankNoise(x / 4, z / 4, c.seed + 12) * 0.25)) : 1) * Math.exp(-((d / r.w) ** 2));
  }
  // Bare karst: the pavement weathered into low knobs and runnels a few metres apart.
  if (c.barren) h += c.barren * 0.45 * (0.5 - Math.abs(bankNoise(x / 4.5, z / 4.5, c.seed + 3)));
  h = h * rise + jag * smooth(0, 0.6, inland);
  for (const d of c.dips) {
    const w = 1 - smooth(d.r, d.r + d.edge, Math.hypot(x - d.x, z - d.z));
    if (w > 0) h += (d.to - h) * w;
  }
  for (const p of c.pools) {
    const d = Math.hypot(x - p.x, z - p.z);
    // A low shelf of bare rock round the basin, a hand's breadth over the water in it, so the pool lies in a flat and
    // not at the bottom of a pit.
    const flat = 1 - smooth(p.r * 1.3, p.r * 2.8, d);
    if (flat > 0) h += (p.surface + POOL_SHELF - h) * flat;
    const w = 1 - smooth(p.r * 0.55, p.r, d);
    if (w > 0) h += (p.floor - h) * w;
  }
  // Round made ground (the Strip's blocks) the isle comes down to street level, to meet it flush.
  if (c.made) {
    const d = madeDistance(c, x, z);
    if (d < c.made.ramp) h *= smooth(0, c.made.ramp, d);
  }
  return Math.min(CAY_MAX_HEIGHT, Math.max(0, h));
}

/** Metres inland from the key's coast at (x, z): positive inside, negative out over the water. */
export function cayInland(c: CayDef, x: number, z: number): number {
  return -polygonDistance(cayOutline(c), x, z);
}

/**
 * How far inland the ground's shape looks: every use of `inland` in naturalGround levels off by SAND_RISE (the widest
 * shore rise, past every ironshore's and mangrove's), so past this the exact distance changes nothing and isn't worked out.
 */
const INLAND_CAP = 32;

/** cayInland, exact up to INLAND_CAP (±INLAND_CAP past it): all the ground's height needs, and far quicker deep inland. */
function groundInland(c: CayDef, x: number, z: number): number {
  return -polygonDistanceWithin(cayOutline(c), x, z, INLAND_CAP);
}

/** The key's ground at (x, z) before a cave carves it (a cave's roof stands at this height over the void). */
export function cayNaturalHeight(c: CayDef, x: number, z: number): number {
  // (Under made ground first: it's inside the coast, and the coast's distance is the slow part.)
  if (c.made && inMade(c, x, z, MADE_INSET)) return MADE_VOID;
  return naturalGround(c, x, z, groundInland(c, x, z));
}

/** The key's ground at (x, z): its height inland, 0 out over the water (the beach is water.ts's). */
export function cayHeight(c: CayDef, x: number, z: number): number {
  if (c.made && inMade(c, x, z, MADE_INSET)) return MADE_VOID;
  return cayGround(c, x, z, groundInland(c, x, z));
}

// ---------------------------------------------------------------------------------------------------------------
// Lands

/** The landing's jetty as a land: a piled timber deck from 3 m inside the shore out `length` metres. */
export function landingLand(c: CayDef): Land {
  const l = c.landing;
  const [hw, back] = [l.width / 2, 3];
  const box =
    l.dir === 'w' ? { west: l.x - l.length, east: l.x + back, north: l.z - hw, south: l.z + hw }
    : l.dir === 'e' ? { west: l.x - back, east: l.x + l.length, north: l.z - hw, south: l.z + hw }
    : l.dir === 'n' ? { west: l.x - hw, east: l.x + hw, north: l.z - l.length, south: l.z + back }
    : { west: l.x - hw, east: l.x + hw, north: l.z - back, south: l.z + l.length };
  return { name: l.name, kind: 'land', piled: true, ...box };
}

/** The key as a land (one per key, the same object every time): an isle with its outline, its relief its ground. */
export function cayIsle(c: CayDef): Land {
  let l = ISLES.get(c);
  if (!l) ISLES.set(c, (l = cayLand(c)));
  return l;
}
const ISLES = new WeakMap<CayDef, Land>();

function cayLand(c: CayDef): Land {
  const outline = cayOutline(c);
  const xs = outline.map((p) => p[0]);
  const zs = outline.map((p) => p[1]);
  return {
    name: c.name,
    kind: 'isle',
    west: Math.min(...xs),
    east: Math.max(...xs),
    north: Math.min(...zs),
    south: Math.max(...zs),
    outline,
    relief: (x, z) => cayHeight(c, x, z),
    reliefIn: (x, z, inland) => (c.made && inMade(c, x, z, MADE_INSET) ? MADE_VOID : cayGround(c, x, z, Math.min(inland, INLAND_CAP))),
    ...(c.made ? { madeAt: (x: number, z: number) => inMade(c, x, z, MADE_INSET) } : {}),
  };
}

export const CAY_ISLES: readonly Land[] = CAYS.map(cayIsle);
export const CAY_LANDINGS: readonly Land[] = CAYS.map(landingLand);
/** Every land the keys add to the city (after everything else, so nothing earlier moves its index). */
export const CAY_LANDS: readonly Land[] = [...CAY_ISLES, ...CAY_LANDINGS];

/** The key a land is, if it's one. */
export function cayOf(l: Land): CayDef | undefined {
  const i = CAY_ISLES.indexOf(l);
  return i >= 0 ? CAYS[i] : CAYS.find((c) => c.name === l.name);
}

/** The total length of a trail (m). */
export function trailLength(t: CayTrail): number {
  let s = 0;
  for (let i = 1; i < t.points.length; i++) s += Math.hypot(t.points[i]![0] - t.points[i - 1]![0], t.points[i]![1] - t.points[i - 1]![1]);
  return s;
}
