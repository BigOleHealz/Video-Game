import type { StaticBox } from '../casino/geometry';
import type { Land } from './block';
import type { Rect } from './estates';
import type { WalkNode } from './sidewalks';

/**
 * Lantern Park: the north-west block of Lantern Point (x -41..-8, z -476..-445), a bayfront pocket park, and the
 * Sunset Overlook across the west avenue, a stone terrace out over the water.
 *
 * Four curving stone walks come in from the block's corners (where people cross the streets) to a round plaza.
 * In its middle is the Lantern Fountain: an octagonal basin with arcing jets round a tall bronze-and-glass lantern
 * that glows at night. Benches face it, and palms flank each walk where it meets the plaza. Coral-stone seat walls
 * run round the edge, with tropical beds behind them (ixora, hibiscus, bromeliads, elephant ears, sagos).
 * The north lawn has a white timber pergola with benches, the east lawn has sail shades and a coconut cart, and the
 * west lawn has a polished steel sculpture.
 *
 * Everything solid is a collider (PARK_STATICS): the basin as a low wall, the seat walls, the plinth, the posts and
 * masts, the benches and the cart. The walks join the pedestrian graph (parkWalks), so people stroll through, stop at
 * the fountain, the sculpture, the pergola, the cart and the overlook's rail, and a vendor works the cart.
 */
export const PARK: Rect = [-41, -476, -8, -445];
export const PARK_CENTRE = { x: -24.5, z: -460.5 } as const;
/** The paved plaza round the fountain. */
export const PLAZA_RADIUS = 8;
/** The fountain basin: an octagon with flat sides `apothem` from the centre (its coping's outside), coping width and height. */
export const BASIN = { apothem: 3.6, coping: 0.5, height: 0.5 } as const;
/** The lantern's stone plinth in the basin's middle, and the lantern's height above the ground. */
export const LANTERN_PLINTH = 0.9;
export const LANTERN_TOP = 6.2;
/** People walk round the plaza on this circle (well clear of the basin, inside the benches). */
export const RING_RADIUS = 6;
export const PATH_WIDTH = 3;
export const SEAT_WALL = { height: 0.5, thickness: 0.5 } as const;

/** A walk from a corner of the block to the plaza: a quadratic curve from `a` through control `c` to `b`. */
export interface ParkWalk {
  a: { x: number; z: number };
  c: { x: number; z: number };
  b: { x: number; z: number };
  /** Which corner: -1 or 1 on each axis from the centre. */
  sx: number;
  sz: number;
}

const C = PARK_CENTRE;
const HALF_X = (PARK[2] - PARK[0]) / 2;
const HALF_Z = (PARK[3] - PARK[1]) / 2;
const DIAG = Math.SQRT1_2;

/** The four walks. They all bend the same way round the plaza, so seen from above they turn like a pinwheel. */
export const PARK_WALKS: readonly ParkWalk[] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
].map(([sx, sz]) => {
  const a = { x: C.x + sx! * (HALF_X - 0.6), z: C.z + sz! * (HALF_Z - 0.6) };
  const b = { x: C.x + sx! * RING_RADIUS * DIAG, z: C.z + sz! * RING_RADIUS * DIAG };
  // Bow the walk sideways: perpendicular to its line, a quarter turn clockwise seen from above.
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz);
  const bow = 2.2;
  const c = { x: (a.x + b.x) / 2 - (dz / len) * bow, z: (a.z + b.z) / 2 + (dx / len) * bow };
  return { a, b, c, sx: sx!, sz: sz! };
});

/** A point `t` (0..1) along a walk, and the walk's direction there. */
export function walkPoint(w: ParkWalk, t: number): { x: number; z: number; dx: number; dz: number } {
  const u = 1 - t;
  const x = u * u * w.a.x + 2 * u * t * w.c.x + t * t * w.b.x;
  const z = u * u * w.a.z + 2 * u * t * w.c.z + t * t * w.b.z;
  const dx = 2 * u * (w.c.x - w.a.x) + 2 * t * (w.b.x - w.c.x);
  const dz = 2 * u * (w.c.z - w.a.z) + 2 * t * (w.b.z - w.c.z);
  const l = Math.hypot(dx, dz) || 1;
  return { x, z, dx: dx / l, dz: dz / l };
}

/** The seat walls round the edge, as rects, with gaps at the corners where the walks come in. */
const GAP = 5;
const IN = 0.75;
const T2 = SEAT_WALL.thickness / 2;
export const SEAT_WALLS: readonly Rect[] = [
  [PARK[0] + GAP, PARK[1] + IN - T2, PARK[2] - GAP, PARK[1] + IN + T2],
  [PARK[0] + GAP, PARK[3] - IN - T2, PARK[2] - GAP, PARK[3] - IN + T2],
  [PARK[0] + IN - T2, PARK[1] + GAP, PARK[0] + IN + T2, PARK[3] - GAP],
  [PARK[2] - IN - T2, PARK[1] + GAP, PARK[2] - IN + T2, PARK[3] - GAP],
];

/** The planting beds behind the seat walls (their inner edges wave a little in the view). Deeper on the south. */
export const PARK_BEDS: readonly Rect[] = [
  [PARK[0] + GAP, PARK[1] + 1.0, PARK[2] - GAP, PARK[1] + 3.2],
  [PARK[0] + GAP, PARK[3] - 4.4, PARK[2] - GAP, PARK[3] - 1.0],
  [PARK[0] + 1.0, PARK[1] + GAP, PARK[0] + 3.4, PARK[3] - GAP],
  [PARK[2] - 3.4, PARK[1] + GAP, PARK[2] - 1.0, PARK[3] - GAP],
];

/** A bench: its centre, and the yaw that turns its front (+z at yaw 0) the way the sitter looks. */
export interface ParkBench {
  x: number;
  z: number;
  yaw: number;
}
export const BENCH = { length: 1.9, depth: 0.65, height: 0.85 } as const;

/** The white timber pergola on the north lawn: its footprint, post spacing and height. */
export const PERGOLA = { west: -29.7, east: -19.3, north: -472.2, south: -469.4, spacing: 2.6, height: 3.1, post: 0.24 } as const;
export const PERGOLA_POSTS: readonly { x: number; z: number }[] = (() => {
  const out: { x: number; z: number }[] = [];
  for (let x = PERGOLA.west; x <= PERGOLA.east + 1e-6; x += PERGOLA.spacing) for (const z of [PERGOLA.north, PERGOLA.south]) out.push({ x, z });
  return out;
})();

/** The steel sculpture on the west lawn, on a granite plinth. */
export const SCULPTURE = { x: -35, z: -460.5, plinth: 1.9, plinthHeight: 0.45, height: 4.6 } as const;

/** Sail shades over the east lawn: each a triangle of mast tops (x, z, height). */
export const SAILS: readonly (readonly [number, number, number][])[] = [
  [[-16.4, -464.8, 3.3], [-11.4, -467.4, 4.6], [-11.2, -461.4, 3.1]],
  [[-16.2, -456.4, 3.1], [-11.2, -459.6, 4.4], [-11.6, -453.8, 3.4]],
];
export const MAST_RADIUS = 0.09;

/** The coconut cart beside the south-east walk, and where its vendor stands (at its west end, facing along it to the walk). */
export const COCONUT_CART = { x: -16.5, z: -450.9, hx: 0.85, hz: 0.5, height: 1.0, yaw: 0 } as const;
export const VENDOR = { x: -17.75, z: -451.1, yaw: -Math.PI / 2 } as const;

export const PARK_BENCHES: readonly ParkBench[] = [
  // Round the plaza, one on each side between the walks, facing the fountain.
  { x: C.x, z: C.z - 7.15, yaw: 0 },
  { x: C.x, z: C.z + 7.15, yaw: Math.PI },
  { x: C.x - 7.15, z: C.z, yaw: Math.PI / 2 },
  { x: C.x + 7.15, z: C.z, yaw: -Math.PI / 2 },
  // Under the pergola, facing south over the lawn to the fountain.
  { x: -25.8, z: -470.8, yaw: 0 },
  { x: -20.6, z: -470.8, yaw: 0 },
  // Under the sails, facing the plaza.
  { x: -13.4, z: -464.0, yaw: -Math.PI / 2 },
  { x: -13.4, z: -456.9, yaw: -Math.PI / 2 },
];

/** Palms: one beside each walk where it meets the plaza, and a cluster in each corner of the block. */
export const PARK_PALMS: readonly { x: number; z: number; scale: number }[] = (() => {
  const out: { x: number; z: number; scale: number }[] = [];
  PARK_WALKS.forEach((w, i) => {
    const a = Math.atan2(w.sz, w.sx);
    // One palm on the leading side of each walk's mouth (two per walk crowded the plaza).
    out.push({ x: C.x + Math.cos(a + 0.3) * 9.2, z: C.z + Math.sin(a + 0.3) * 9.2, scale: 1.2 + (i & 1) * 0.15 });
    out.push({ x: C.x + w.sx * (HALF_X - 1.4), z: C.z + w.sz * (HALF_Z - 5.4), scale: 1.35 });
    out.push({ x: C.x + w.sx * (HALF_X - 5.4), z: C.z + w.sz * (HALF_Z - 1.4), scale: 1.2 });
  });
  return out;
})();

/** Bollard lights along both edges of every walk. */
export const PARK_BOLLARDS: readonly { x: number; z: number }[] = (() => {
  const out: { x: number; z: number }[] = [];
  for (const w of PARK_WALKS) {
    for (const t of [0.2, 0.55, 0.88]) {
      const p = walkPoint(w, t);
      for (const side of [-1, 1]) out.push({ x: p.x - p.dz * side * (PATH_WIDTH / 2 + 0.35), z: p.z + p.dx * side * (PATH_WIDTH / 2 + 0.35) });
    }
  }
  return out;
})();
export const BOLLARD = { radius: 0.11, height: 0.9 } as const;

/**
 * The Sunset Overlook: a stone terrace out over the bay from Lantern Point's west shore (x -70), on the park's line.
 * It is a land of its own, so the seawall (and its rail) runs round its three water sides; the approach across the
 * shore strip from the west avenue's sidewalk is paved in the same stone.
 */
export const OVERLOOK: Land = { name: 'Sunset Overlook', kind: 'land', west: -83, east: -70, north: -467, south: -455 };
export const OVERLOOK_APPROACH: Rect = [-70, -466, -57, -456];
/** The coin binoculars at the terrace's point, and the benches facing the sunset. */
export const BINOCULARS = { x: -81.6, z: -461, radius: 0.18, height: 1.35 } as const;
export const OVERLOOK_BENCHES: readonly ParkBench[] = [
  { x: -78.5, z: -464.9, yaw: -Math.PI / 2 },
  { x: -78.5, z: -457.1, yaw: -Math.PI / 2 },
];
/** Big stone planters with a sago each, either side of the terrace where it leaves the shore. */
export const OVERLOOK_PLANTERS: readonly { x: number; z: number }[] = [
  { x: -71.4, z: -465.6 },
  { x: -71.4, z: -456.4 },
];
export const OVERLOOK_PLANTER = { half: 0.6, height: 0.6 } as const;

const box = (x: number, z: number, hx: number, hz: number, height: number): StaticBox => ({ x, y: height / 2, z, hx, hy: height / 2, hz });
const rectBox = ([w, n, e, s]: Rect, height: number): StaticBox => box((w + e) / 2, (n + s) / 2, (e - w) / 2, (s - n) / 2, height);

/**
 * The fountain basin as three boxes: a cross of two rects through the flat sides and a square through the diagonal
 * sides. Their union matches the octagon to within a few centimetres along the flats and a hand's width at the corners.
 */
function basinBoxes(): StaticBox[] {
  const a = BASIN.apothem;
  const s = a * Math.tan(Math.PI / 8);
  const h = a * DIAG;
  return [box(C.x, C.z, a, s, BASIN.height), box(C.x, C.z, s, a, BASIN.height), box(C.x, C.z, h, h, BASIN.height)];
}

const benchBox = (b: ParkBench): StaticBox => {
  const along = Math.abs(Math.sin(b.yaw)) > 0.5;
  return box(b.x, b.z, along ? BENCH.depth / 2 : BENCH.length / 2, along ? BENCH.length / 2 : BENCH.depth / 2, 0.5);
};

/** Collision for the park and the overlook's furniture. */
export const PARK_STATICS: readonly StaticBox[] = [
  ...basinBoxes(),
  ...SEAT_WALLS.map((r) => rectBox(r, SEAT_WALL.height)),
  box(SCULPTURE.x, SCULPTURE.z, SCULPTURE.plinth / 2, SCULPTURE.plinth / 2, SCULPTURE.plinthHeight),
  ...PERGOLA_POSTS.map((p) => box(p.x, p.z, PERGOLA.post / 2, PERGOLA.post / 2, PERGOLA.height)),
  ...SAILS.flat().map(([x, z, h]) => box(x, z, MAST_RADIUS, MAST_RADIUS, h)),
  box(COCONUT_CART.x, COCONUT_CART.z, COCONUT_CART.hx, COCONUT_CART.hz, COCONUT_CART.height),
  ...[...PARK_BENCHES, ...OVERLOOK_BENCHES].map(benchBox),
  box(BINOCULARS.x, BINOCULARS.z, BINOCULARS.radius, BINOCULARS.radius, BINOCULARS.height),
  ...OVERLOOK_PLANTERS.map((p) => box(p.x, p.z, OVERLOOK_PLANTER.half, OVERLOOK_PLANTER.half, OVERLOOK_PLANTER.height)),
];

/** Where people stop in the park: a walk edge (as node indices into the graph), metres along it, and which way they face. */
export interface ParkSpot {
  from: number;
  to: number;
  s: number;
  yaw: number;
  name: string;
}

/** Facing yaw from (x, z) towards (tx, tz), in the pedestrians' convention (yaw 0 faces -z). */
const facing = (x: number, z: number, tx: number, tz: number): number => Math.atan2(-(tx - x), -(tz - z));

/**
 * Adds the park's walks to a sidewalk graph (in place): the four corner walks from the sidewalk corners to a ring of
 * nodes round the fountain, short spurs to the sculpture, the pergola and the cart, and a walk from the west avenue's
 * far sidewalk out to the overlook's rail. Returns the spots where people linger. Leaves the graph alone (and returns
 * none) when the layout has no Lantern Point, i.e. no sidewalk corners near the park.
 */
export function parkWalks(nodes: WalkNode[]): ParkSpot[] {
  const near = (x: number, z: number, within: number): number => {
    let best = -1;
    let bestD = within;
    for (const n of nodes) {
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bestD) {
        bestD = d;
        best = n.id;
      }
    }
    return best;
  };
  const corners = PARK_WALKS.map((w) => near(C.x + w.sx * (HALF_X + 1.5), C.z + w.sz * (HALF_Z + 1.5), 1.5));
  if (corners.some((c) => c < 0)) return [];
  const add = (x: number, z: number): number => {
    nodes.push({ id: nodes.length, x, z, edges: [] });
    return nodes.length - 1;
  };
  const link = (a: number, b: number): void => {
    nodes[a]!.edges.push({ to: b });
    nodes[b]!.edges.push({ to: a });
  };
  const unlink = (a: number, b: number): void => {
    nodes[a]!.edges = nodes[a]!.edges.filter((e) => e.to !== b);
    nodes[b]!.edges = nodes[b]!.edges.filter((e) => e.to !== a);
  };
  const spots: ParkSpot[] = [];
  const spotAt = (from: number, to: number, tx: number, tz: number, name: string): void => {
    const a = nodes[from]!;
    const b = nodes[to]!;
    const s = Math.hypot(b.x - a.x, b.z - a.z);
    spots.push({ from, to, s, yaw: facing(b.x, b.z, tx, tz), name });
  };

  // The ring round the fountain: eight nodes, the diagonal ones where the walks arrive.
  const ring: number[] = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    ring.push(add(C.x + Math.cos(a) * RING_RADIUS, C.z + Math.sin(a) * RING_RADIUS));
  }
  for (let k = 0; k < 8; k++) link(ring[k]!, ring[(k + 1) % 8]!);
  const ringAt = (x: number, z: number): number => ring.reduce((best, n) => (Math.hypot(nodes[n]!.x - x, nodes[n]!.z - z) < Math.hypot(nodes[best]!.x - x, nodes[best]!.z - z) ? n : best), ring[0]!);
  // The walks: corner, entrance, halfway, then the ring.
  const mids: number[] = [];
  PARK_WALKS.forEach((w, i) => {
    const entrance = add(w.a.x, w.a.z);
    const mid = walkPoint(w, 0.5);
    const m = add(mid.x, mid.z);
    mids.push(m);
    link(corners[i]!, entrance);
    link(entrance, m);
    link(m, ringAt(w.b.x, w.b.z));
  });
  // Stopping at the fountain: arriving at each cardinal ring node, facing the lantern.
  for (let k = 0; k < 8; k += 2) spotAt(ring[(k + 1) % 8]!, ring[k]!, C.x, C.z, 'fountain');
  // Spurs: the sculpture (from the ring's west node), the pergola (from its north node), the cart (off the south-east walk).
  // (The spurs leave from the diagonal nodes, so they pass between the plaza's benches rather than through them.)
  const sw = ringAt(C.x - RING_RADIUS * DIAG, C.z + RING_RADIUS * DIAG);
  const sculpture = add(SCULPTURE.x + SCULPTURE.plinth / 2 + 0.9, SCULPTURE.z + 2.7);
  link(sw, sculpture);
  spotAt(sw, sculpture, SCULPTURE.x, SCULPTURE.z, 'sculpture');
  const nw = ringAt(C.x - RING_RADIUS * DIAG, C.z - RING_RADIUS * DIAG);
  const pergola = add(C.x - 1.5, PERGOLA.south + 0.2);
  link(nw, pergola);
  spotAt(nw, pergola, C.x - 1.5, PERGOLA.north, 'pergola');
  const se = PARK_WALKS.findIndex((w) => w.sx > 0 && w.sz > 0);
  const cart = add(COCONUT_CART.x + 0.4, COCONUT_CART.z - COCONUT_CART.hz - 0.8);
  link(mids[se]!, cart);
  spotAt(mids[se]!, cart, COCONUT_CART.x, COCONUT_CART.z, 'cart');

  // The overlook: split the west avenue's far sidewalk where the approach meets it, and walk out to the rail.
  const zLine = (OVERLOOK.north + OVERLOOK.south) / 2;
  const xWalk = OVERLOOK_APPROACH[2] + 1.5;
  for (const a of nodes) {
    if (Math.abs(a.x - xWalk) > 0.6) continue;
    const e = a.edges.find((ed) => {
      const b = nodes[ed.to]!;
      return ed.cross === undefined && Math.abs(b.x - a.x) < 0.01 && (a.z - zLine) * (b.z - zLine) < 0;
    });
    if (!e) continue;
    const b = e.to;
    const split = add(a.x, zLine);
    unlink(a.id, b);
    link(a.id, split);
    link(split, b);
    const terrace = add(OVERLOOK.west + 6.5, zLine);
    const rail = add(OVERLOOK.west + 1.6, zLine + 1.4);
    link(split, terrace);
    link(terrace, rail);
    spotAt(terrace, rail, OVERLOOK.west - 10, zLine + 1.4, 'overlook');
    const rail2 = add(OVERLOOK.west + 1.6, zLine - 1.6);
    link(terrace, rail2);
    spotAt(terrace, rail2, OVERLOOK.west - 10, zLine - 1.6, 'overlook');
    break;
  }
  return spots;
}

/** Lantern Park's palms as stand poses (trees.ts adds them to the layout's palms where Lantern Point exists). */
export function parkPalmPoses(): { x: number; z: number; yaw: number; scale: number }[] {
  return PARK_PALMS.map((p, i) => ({ x: p.x, z: p.z, yaw: (i * 2.39) % (Math.PI * 2), scale: p.scale }));
}
