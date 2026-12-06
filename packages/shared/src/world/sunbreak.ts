import { createRng } from '../rng';
import { noise3 } from '../sea-arches';
import { WATER_LEVEL } from '../water';
import { bankNoise } from './cay-bank';
// (A cycle: cays.ts takes sunbreakCarve for Palm Cay. Nothing here touches cays.ts until the maze is first laid out.)
import { cayInland, cayNaturalHeight, PALM_CAY } from './cays';
import { FLOOD_NOISE, sunbreakFloodBore, sunbreakFloodOver, sunbreakFloodRange, sunbreakFloodRough, sunbreakSumpDip } from './sunbreak-flood';

/*
 * The Sunbreak Caves: a labyrinth in the limestone under Palm Cay's east, far bigger than a real key's caves would be.
 *
 * The front of it is drawn by hand (SUNBREAK_NODES): a sea entrance in a notch on the north shore leads into a grotto
 * with a tidal pool, then a tunnel to the skylit chamber (its roof broken through over a pool), a side room, and two
 * ramps up to cuts on the key's top by the loop trail. Out of the front a maze runs on under most of the key's east:
 * winding passages on a jittered 8 m grid (a growing-tree maze, so long corridors and plenty of dead ends), some loops,
 * chambers where the rock is thick enough, alcoves at the dead ends, more ramps up to the key's top at the maze's edge,
 * and skylights in a few chambers. The scavenger cache lies at the dead end farthest from every way in.
 *
 * Floors follow the rock: dry where the key stands high (its north-east ridge), down to shin-deep sea water in the
 * galleries where the key is low, so the way on goes up and down. Below about WATER_LEVEL - 0.65 the caves would be
 * flooded passages for divers, which this plan doesn't have yet.
 *
 * The caves are a plan of passages and rooms (nodes joined by edges, each with a floor height, a half-width and a
 * headroom), so the void is 2.5D: a floor and a roof over each point of the plan, never a passage over a passage. Where
 * the roof would come within ROOF_MIN of the ground along an entrance's ramp (and under a skylight) the cave is open to
 * the sky; elsewhere the roof is held ROOF_THICK under the ground. Palm Cay's ground (cays.ts) is carved down to the
 * floor where it's open, so the key's heightfield collider follows the cuts; the rest of the cave runs under the ground.
 *
 * The rock is meshed (surface nets) in square tiles, so the physics and the drawing build only the tiles someone is
 * near. Pure and seeded: every client and the server build the same rock. Positions are world (x, y, z); y is up, the
 * sea at WATER_LEVEL, the key's coast at y 0.
 */

export const SUNBREAK_NAME = 'Sunbreak Caves';

export interface SunbreakNode {
  x: number;
  z: number;
  /** Floor height (world y). */
  floor: number;
  /** Half-width (m) of the passage, or the room's radius. */
  r: number;
  /** Headroom over the floor at the middle (m). */
  head: number;
}

/** The caves' front, drawn by hand: the sea entrance, the grotto, the skylit chamber, the side room and two dry exits. */
export const SUNBREAK_NODES = {
  // The sea entrance, from the coast in to the grotto.
  mouth: { x: 1268, z: -424, floor: 0, r: 1.8, head: 2.6 },
  notch: { x: 1263, z: -414, floor: -0.15, r: 1.9, head: 2.7 },
  grotto: { x: 1256, z: -403, floor: -0.3, r: 5.5, head: 3.0 },
  g2: { x: 1258, z: -390, floor: -0.35, r: 1.7, head: 2.6 },
  // The skylit chamber.
  sky: { x: 1262, z: -376, floor: -0.4, r: 7.5, head: 3.6 },
  // The side room, east (where the way on into the labyrinth starts).
  c1: { x: 1273, z: -386, floor: -0.3, r: 1.5, head: 2.6 },
  cache: { x: 1284, z: -392, floor: -0.25, r: 4, head: 2.7 },
  // The west exit, up to the loop trail.
  a1: { x: 1250, z: -368, floor: -0.3, r: 1.6, head: 2.6 },
  aTop: { x: 1235, z: -361, floor: 1.6, r: 1.7, head: 2.6 },
  // The south exit, up onto the head by the trail.
  b1: { x: 1271, z: -362, floor: -0.3, r: 1.6, head: 2.6 },
  b2: { x: 1285, z: -359, floor: 0.6, r: 1.6, head: 2.6 },
  bTop: { x: 1298, z: -351, floor: 3.0, r: 1.7, head: 2.6 },
} as const satisfies Record<string, SunbreakNode>;

export type SunbreakNodeName = keyof typeof SUNBREAK_NODES;

export const SUNBREAK_EDGES: readonly (readonly [SunbreakNodeName, SunbreakNodeName])[] = [
  ['mouth', 'notch'],
  ['notch', 'grotto'],
  ['grotto', 'g2'],
  ['g2', 'sky'],
  ['sky', 'c1'],
  ['c1', 'cache'],
  ['sky', 'a1'],
  ['a1', 'aTop'],
  ['sky', 'b1'],
  ['b1', 'b2'],
  ['b2', 'bTop'],
];

/** The hole in the skylit chamber's roof. */
export const SUNBREAK_SKYLIGHT = { x: 1263, z: -377, r: 2.8 } as const;
/** The pools of sea water on the floor (tidal: their surface is the sea's), centre and radius of the dip. */
export const SUNBREAK_POOLS: readonly { x: number; z: number; r: number; floor: number }[] = [
  { x: 1263, z: -377, r: 3.4, floor: WATER_LEVEL - 0.45 },
  { x: 1261, z: -409, r: 2.6, floor: WATER_LEVEL - 0.35 },
];
/** The ends of the front's ways in: the sea notch at the coast and the tops of the two dry exits. */
export const SUNBREAK_ENTRANCES: readonly SunbreakNodeName[] = ['mouth', 'aTop', 'bTop'];
/** The box round the hand-drawn front (its props, stalactites and blocks, stay in here for now). */
export const SUNBREAK_FRONT = { x0: 1222, x1: 1302, z0: -432, z1: -330 } as const;

/** The thinnest roof (m of rock over the void) the caves keep; thinner than this and the cave is open to the sky. */
export const ROOF_MIN = 0.55;
/** Where the cave stays roofed, the roof sits at least this far under the ground (a thinner sheet tears in the mesh). */
const ROOF_THICK = 1.0;
/** How far from an entrance's node (m) its ramp may lie open to the sky (the sea entrance is a notch, not a ramp). */
const ENTRANCE_CUT: Record<string, number> = { mouth: 13, aTop: 20, bTop: 20 };

/** Everything the caves touch lies in here (with a margin). */
export const SUNBREAK_BOUNDS = { x0: 1140, x1: 1372, z0: -472, z1: -160, y0: WATER_LEVEL - 30, y1: 6 } as const;
/** The lowest the labyrinth's own rock goes (but in the sumps): the flooded level (sunbreak-flood.ts) lies under it. */
const DRY_Y0 = WATER_LEVEL - 1.7;

/** Whether (x, z) is anywhere near the caves (quick rejection). */
export function nearSunbreak(x: number, z: number, pad = 0): boolean {
  const b = SUNBREAK_BOUNDS;
  return x > b.x0 - pad && x < b.x1 + pad && z > b.z0 - pad && z < b.z1 + pad;
}

const smooth = (a: number, b: number, t: number): number => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
const smin = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
const smax = (a: number, b: number, k: number): number => -smin(-a, -b, k);

// ---------------------------------------------------------------------------------------------------------------
// The labyrinth's layout

/** The maze's grid spacing (m) and how far each node is jittered off it. */
const GRID = 8;
const JITTER = 1.9;
/** Where the maze may run (it keeps to where the rock is thick enough, inside this). */
const REGION = { x0: 1150, x1: 1364, z0: -464, z1: -170 } as const;
/** The lowest floor (m): a shin's depth of sea water. Lower than this would want swimming. */
export const SUNBREAK_FLOOR_LOW = WATER_LEVEL - 0.8;
/** The highest a maze floor goes (the key's top is only a few metres up). */
const FLOOR_HIGH = 1.5;
/** Headroom kept along the middle of every passage (m). */
const HEAD_MIN = 2.2;
/** Headroom kept over HEAD_MIN when laying out, for the floor's and roof's roughness. */
const HEAD_SPARE = 0.15;
/** Ground (m) a passage needs over it: the lowest floor, the headroom and the roof's rock. */
const GROUND_NEED = SUNBREAK_FLOOR_LOW + HEAD_MIN + HEAD_SPARE + ROOF_THICK + 0.05;
/** How far in from the coast (m) the maze keeps. */
const INLAND_MIN = 9;
/** The steepest a floor runs along a passage (rise over run). */
const SLOPE_MAX = 0.22;
/** Ramps up to the key's top. */
const RAMP_SLOPE = 0.19;
const RAMP_MAX = 20;
/** How many ramps the maze adds to the front's ways in, and the skylights it adds. */
const MAZE_ENTRANCES = 5;
const MAZE_SKYLIGHTS = 3;

/** An edge of the plan, with what the plan needs ready. */
interface PlanEdge {
  ax: number;
  az: number;
  ex: number;
  ez: number;
  len: number;
  len2: number;
  ra: number;
  rb: number;
  fa: number;
  fb: number;
  ha: number;
  hb: number;
}

/** A way in: the node at its top (or the sea notch), and how far round it a ramp may lie open. */
export interface SunbreakOpening {
  x: number;
  z: number;
  cut: number;
  /** A labyrinth ramp's foot: its cut opens only along the ramp, not anywhere within `cut` of the top. */
  from?: { x: number; z: number; r: number };
}

/** The whole plan: every node (the front's first, by name), every edge, the ways in, the skylights and the cache. */
export interface SunbreakLayout {
  nodes: readonly SunbreakNode[];
  edges: readonly (readonly [number, number])[];
  entrances: readonly SunbreakOpening[];
  skylights: readonly { x: number; z: number; r: number }[];
  /** Where the scavenger cache stands, and which way it faces (into its alcove's way in). */
  cache: { x: number; z: number; yaw: number };
  /** Index of the node the cache stands at. */
  cacheNode: number;
  /** Nodes that are the maze's dead ends, and its chambers. */
  deadEnds: readonly number[];
  chambers: readonly number[];
}

interface Built {
  layout: SunbreakLayout;
  edges: PlanEdge[];
  /** Edge indices per bucket (BUCKET m squares over the bounds), for every edge within reach of the bucket. */
  buckets: (number[] | undefined)[];
  bnx: number;
  maxR: number;
}

const BUCKET = 8;
/** How far past an edge's side (m) the plan is wanted: the widest mesh shell, the rim and the smooth blend. */
const PLAN_REACH = 10;
const SEED = 0x5b12;

let built: Built | null = null;

const palmGround = (x: number, z: number): number => cayNaturalHeight(PALM_CAY, x, z);

/** The lowest ground (m) round (x, z) out to `r`. */
function groundMin(x: number, z: number, r: number): number {
  let g = palmGround(x, z);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    g = Math.min(g, palmGround(x + Math.cos(a) * r, z + Math.sin(a) * r), palmGround(x + Math.cos(a) * r * 0.5, z + Math.sin(a) * r * 0.5));
  }
  return g;
}

function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const ex = bx - ax;
  const ez = bz - az;
  const t = Math.min(1, Math.max(0, ((px - ax) * ex + (pz - az) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(px - ax - ex * t, pz - az - ez * t);
}

/** The least distance between two segments (they don't cross in this plan, or it's 0). */
function segSeg(a: SunbreakNode, b: SunbreakNode, c: SunbreakNode, d: SunbreakNode): number {
  const cross = (o: SunbreakNode, p: SunbreakNode, q: SunbreakNode) => (p.x - o.x) * (q.z - o.z) - (p.z - o.z) * (q.x - o.x);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if (d1 * d2 < 0 && d3 * d4 < 0) return 0;
  return Math.min(segDist(a.x, a.z, c.x, c.z, d.x, d.z), segDist(b.x, b.z, c.x, c.z, d.x, d.z), segDist(c.x, c.z, a.x, a.z, b.x, b.z), segDist(d.x, d.z, a.x, a.z, b.x, b.z));
}

/** Lays out the labyrinth (once: a pure lookup table, built the first time anything asks about the caves). */
function layoutMaze(): Built {
  const rng = createRng(SEED);
  const nodes: SunbreakNode[] = [];
  const edges: [number, number][] = [];
  const front = Object.keys(SUNBREAK_NODES) as SunbreakNodeName[];
  for (const n of front) nodes.push({ ...SUNBREAK_NODES[n] });
  const idx = (n: SunbreakNodeName) => front.indexOf(n);
  for (const [a, b] of SUNBREAK_EDGES) edges.push([idx(a), idx(b)]);
  const frontEdges = edges.slice();
  /** Clear of the hand-drawn front (keeping `gap` m of rock to its passages, besides the passage's own width). */
  const clearOfFront = (a: SunbreakNode, b: SunbreakNode, r: number, gap: number): boolean =>
    frontEdges.every(([i, j]) => segSeg(a, b, nodes[i]!, nodes[j]!) > Math.max(nodes[i]!.r, nodes[j]!.r) + r + gap);

  // The grid, jittered, where the rock is thick enough and away from the coast and the front.
  const gx = Math.floor((REGION.x1 - REGION.x0) / GRID) + 1;
  const gz = Math.floor((REGION.z1 - REGION.z0) / GRID) + 1;
  const cellNode = new Int32Array(gx * gz).fill(-1);
  for (let k = 0; k < gz; k++) {
    for (let i = 0; i < gx; i++) {
      const jx = (rng.next() * 2 - 1) * JITTER;
      const jz = (rng.next() * 2 - 1) * JITTER;
      const width = rng.next();
      const head = rng.next();
      const x = REGION.x0 + i * GRID + jx;
      const z = REGION.z0 + k * GRID + jz;
      if (cayInland(PALM_CAY, x, z) < INLAND_MIN) continue;
      if (groundMin(x, z, 2.6) < GROUND_NEED) continue;
      const here = { x, z, floor: 0, r: 0, head: 0 };
      if (!clearOfFront(here, here, 2.6, 4)) continue;
      // Mostly 1.3 to 1.9 m half-widths; now and then a squeeze.
      const r = width < 0.08 ? 1.05 : 1.3 + width * 0.6;
      cellNode[k * gx + i] = nodes.length;
      nodes.push({ x, z, floor: 0, r, head: 2.55 + head * 0.35 });
    }
  }
  const mazeStart = front.length;
  // Neighbours (4-way) whose way between keeps clear of the front and stays under thick enough rock.
  const adj = new Map<number, number[]>();
  const link = (a: number, b: number) => {
    (adj.get(a) ?? adj.set(a, []).get(a)!).push(b);
    (adj.get(b) ?? adj.set(b, []).get(b)!).push(a);
  };
  const edgeOk = (a: SunbreakNode, b: SunbreakNode): boolean => {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z));
    for (let s = 0; s <= n; s++) {
      const x = a.x + ((b.x - a.x) * s) / n;
      const z = a.z + ((b.z - a.z) * s) / n;
      if (palmGround(x, z) < GROUND_NEED || cayInland(PALM_CAY, x, z) < INLAND_MIN - 1) return false;
    }
    return clearOfFront(a, b, Math.max(a.r, b.r), 4);
  };
  for (let k = 0; k < gz; k++) {
    for (let i = 0; i < gx; i++) {
      const a = cellNode[k * gx + i]!;
      if (a < 0) continue;
      for (const [di, dk] of [[1, 0], [0, 1]] as const) {
        if (i + di >= gx || k + dk >= gz) continue;
        const b = cellNode[(k + dk) * gx + i + di]!;
        if (b >= 0 && edgeOk(nodes[a]!, nodes[b]!)) link(a, b);
      }
    }
  }

  // The way on from the front: from the side room ('cache', east of the skylit chamber) to the nearest maze node it can
  // reach clear of the rest of the front. Then a second link from the south exit's ramp foot, for a loop through.
  const linkFrom = (from: SunbreakNodeName, reach: number): number => {
    const f = nodes[idx(from)]!;
    let best = -1;
    let bestD = reach;
    for (let n = mazeStart; n < nodes.length; n++) {
      const d = Math.hypot(nodes[n]!.x - f.x, nodes[n]!.z - f.z);
      if (d >= bestD || d < 5 || !adj.has(n)) continue;
      const others = frontEdges.filter(([i, j]) => i !== idx(from) && j !== idx(from));
      if (!others.every(([i, j]) => segSeg(f, nodes[n]!, nodes[i]!, nodes[j]!) > Math.max(nodes[i]!.r, nodes[j]!.r) + nodes[n]!.r + 3)) continue;
      best = n;
      bestD = d;
    }
    return best;
  };
  const start = linkFrom('cache', 16);
  // The maze: a growing tree from the way on (mostly the newest cell, a long winding corridor; sometimes a random one,
  // a branch off somewhere already dug).
  const tree = new Set<number>();
  const inMaze = new Set<number>();
  const key = (a: number, b: number) => (a < b ? a * 65536 + b : b * 65536 + a);
  if (start >= 0) {
    const active = [start];
    inMaze.add(start);
    while (active.length) {
      const at = rng.next() < 0.72 ? active.length - 1 : Math.floor(rng.next() * active.length);
      const cell = active[at]!;
      const open = (adj.get(cell) ?? []).filter((n) => !inMaze.has(n));
      if (!open.length) {
        active.splice(at, 1);
        continue;
      }
      const next = open[Math.floor(rng.next() * open.length)]!;
      inMaze.add(next);
      tree.add(key(cell, next));
      edges.push([cell, next]);
      active.push(next);
    }
    edges.push([idx('cache'), start]);
    // Loops: now and then a wall between two dug cells is broken through.
    for (const [a, list] of adj) {
      for (const b of list) {
        if (b <= a || !inMaze.has(a) || !inMaze.has(b) || tree.has(key(a, b))) continue;
        if (rng.next() < 0.1) edges.push([a, b]);
      }
    }
    const second = linkFrom('b2', 14);
    if (second >= 0 && inMaze.has(second)) edges.push([idx('b2'), second]);
  }
  const degree = new Map<number, number>();
  for (const [a, b] of edges) {
    degree.set(a, (degree.get(a) ?? 0) + 1);
    degree.set(b, (degree.get(b) ?? 0) + 1);
  }
  const maze = [...inMaze].sort((a, b) => a - b);

  // Chambers: spread through the maze (farthest from the others), where the rock over them is thick enough.
  const chambers: number[] = [];
  const candidates = maze.filter((n) => (degree.get(n) ?? 0) >= 2);
  const far = (n: number) => Math.min(...chambers.map((c) => Math.hypot(nodes[c]!.x - nodes[n]!.x, nodes[c]!.z - nodes[n]!.z)), Math.hypot(nodes[n]!.x - SUNBREAK_NODES.sky.x, nodes[n]!.z - SUNBREAK_NODES.sky.z));
  for (let tries = 0; tries < 14 && candidates.length; tries++) {
    let best = -1;
    let bestD = 24;
    for (const n of candidates) {
      if (chambers.includes(n)) continue;
      const d = far(n);
      if (d > bestD) {
        best = n;
        bestD = d;
      }
    }
    if (best < 0) break;
    const node = nodes[best]!;
    const r = 3.6 + rng.next() * 1.0;
    const head = 3.3 + rng.next() * 0.9;
    // As tall as the rock allows (a chamber may stand in the shallows to get its height).
    const fits = (rr: number) => Math.min(head, groundMin(node.x, node.z, rr) - ROOF_THICK - SUNBREAK_FLOOR_LOW);
    if (fits(r) >= 2.7) Object.assign(node, { r, head: fits(r) });
    else if (fits(3) >= 2.6) Object.assign(node, { r: 3, head: fits(3) });
    else {
      candidates.splice(candidates.indexOf(best), 1);
      continue;
    }
    chambers.push(best);
  }
  // Dead ends open out into a little alcove.
  const deadEnds = maze.filter((n) => degree.get(n) === 1);
  for (const n of deadEnds) nodes[n]!.r = Math.max(nodes[n]!.r, 2);

  // Floors: under the rock's thinnest point round each node, the headroom and the roof's rock, lowered here and there
  // by a slow wander so the way runs up and down; never below shin-deep water, never higher than FLOOR_HIGH.
  for (const n of maze) {
    const node = nodes[n]!;
    const g = groundMin(node.x, node.z, Math.max(1.5, node.r * 0.7));
    // The wander only takes a dry floor down toward the water's edge, never into it.
    // A passage gives up some of its headroom (down to HEAD_MIN) to keep its floor out of the water.
    if (!chambers.includes(n)) node.head = Math.max(HEAD_MIN + 0.1, Math.min(node.head, g - ROOF_THICK - (WATER_LEVEL + 0.15)));
    const high = Math.min(FLOOR_HIGH, g - ROOF_THICK - node.head);
    const dip = Math.max(0, bankNoise(node.x / 42, node.z / 42, SEED + 7) + 0.2) * Math.min(1.1, Math.max(0, high - WATER_LEVEL - 0.25));
    node.floor = Math.max(SUNBREAK_FLOOR_LOW, high - dip);
    node.head = Math.min(node.head, g - ROOF_THICK - node.floor);
  }
  const fixed = (n: number) => n < mazeStart;
  const mazeEdges = edges.filter(([a, b]) => !fixed(a) || !fixed(b));
  // Headroom along every passage: where the rock over it thins, both ends come down (the floor blends between them).
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    for (const [a, b] of mazeEdges) {
      const na = nodes[a]!;
      const nb = nodes[b]!;
      const n = Math.ceil(Math.hypot(nb.x - na.x, nb.z - na.z));
      let deficit = 0;
      for (let s = 0; s <= n; s++) {
        const t = s / n;
        const u = smooth(0, 1, t);
        const floor = na.floor + (nb.floor - na.floor) * u;
        deficit = Math.max(deficit, floor + HEAD_MIN + HEAD_SPARE + ROOF_THICK - palmGround(na.x + (nb.x - na.x) * t, na.z + (nb.z - na.z) * t));
      }
      if (deficit <= 1e-3) continue;
      for (const m of [a, b]) if (!fixed(m)) nodes[m]!.floor = Math.max(SUNBREAK_FLOOR_LOW, nodes[m]!.floor - deficit - 0.02);
      changed = true;
    }
    if (!changed) break;
  }
  // No passage steeper than SLOPE_MAX: the higher end comes down.
  for (let pass = 0; pass < 40; pass++) {
    let changed = false;
    for (const [a, b] of mazeEdges) {
      const na = nodes[a]!;
      const nb = nodes[b]!;
      const max = Math.hypot(nb.x - na.x, nb.z - na.z) * SLOPE_MAX;
      const [hi, lo] = na.floor > nb.floor ? [a, b] : [b, a];
      if (nodes[hi]!.floor - nodes[lo]!.floor <= max + 1e-3 || fixed(hi)) continue;
      nodes[hi]!.floor = nodes[lo]!.floor + max;
      changed = true;
    }
    if (!changed) break;
  }
  // (The dome is never let down below 2.45 m: where the rock is thinner the roof is held under the ground instead.)
  for (const n of maze) {
    const node = nodes[n]!;
    node.head = Math.max(2.45, Math.min(node.head, groundMin(node.x, node.z, Math.max(1.5, node.r * 0.7)) - ROOF_THICK - node.floor));
  }

  // Ways in: ramps from the maze's edge out and up to cuts on the key's top, spread round it (none near another).
  const entrances: SunbreakOpening[] = SUNBREAK_ENTRANCES.map((n) => ({ x: SUNBREAK_NODES[n].x, z: SUNBREAK_NODES[n].z, cut: ENTRANCE_CUT[n] ?? 0 }));
  const entranceNodes = SUNBREAK_ENTRANCES.map(idx);
  const allSegs = () => edges.map(([a, b]) => [nodes[a]!, nodes[b]!] as const);
  const rampFrom = (n: number): { top: SunbreakNode; len: number } | null => {
    const node = nodes[n]!;
    let best: { top: SunbreakNode; len: number; score: number } | null = null;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      // Out where no passage goes from this node.
      if (edges.some(([a, b]) => (a === n || b === n) && ((nodes[a === n ? b : a]!.x - node.x) * dx + (nodes[a === n ? b : a]!.z - node.z) * dz) > 3)) continue;
      let len = 10;
      let top: SunbreakNode | null = null;
      for (let it = 0; it < 3; it++) {
        const x = node.x + dx * len;
        const z = node.z + dz * len;
        const g = palmGround(x, z);
        len = Math.min(RAMP_MAX, Math.max(9, (g - node.floor) / RAMP_SLOPE));
        top = { x: node.x + dx * len, z: node.z + dz * len, floor: palmGround(node.x + dx * len, node.z + dz * len) - 0.08, r: 1.7, head: 2.6 };
      }
      if (!top || top.floor < 0.7 || cayInland(PALM_CAY, top.x, top.z) < 5) continue;
      // Clear of every other passage (the ramp's cut must not open into one).
      const clear = allSegs().every(([a, b]) => a === node || b === node || segSeg(node, top!, a, b) > Math.max(a.r, b.r) + 1.7 + 3.5);
      if (!clear) continue;
      const score = -len;
      if (!best || score > best.score) best = { top, len, score };
    }
    return best;
  };
  const candidatesIn = [...deadEnds, ...maze.filter((n) => !deadEnds.includes(n))];
  for (let tries = 0; tries < MAZE_ENTRANCES; tries++) {
    let pick: { n: number; top: SunbreakNode; len: number; d: number } | null = null;
    for (const n of candidatesIn) {
      const node = nodes[n]!;
      const d = Math.min(...entrances.map((e) => Math.hypot(e.x - node.x, e.z - node.z)));
      if (d < 38 || (pick && d <= pick.d)) continue;
      const ramp = rampFrom(n);
      if (ramp) pick = { n, ...ramp, d };
    }
    if (!pick) break;
    const top = nodes.length;
    nodes.push(pick.top);
    edges.push([pick.n, top]);
    entrances.push({ x: pick.top.x, z: pick.top.z, cut: pick.len + 3, from: { x: nodes[pick.n]!.x, z: nodes[pick.n]!.z, r: 1.7 + 1.5 } });
    entranceNodes.push(top);
  }

  // The cache: at the dead end farthest (passage by passage) from every way in.
  const graph = new Map<number, number[]>();
  for (const [a, b] of edges) {
    (graph.get(a) ?? graph.set(a, []).get(a)!).push(b);
    (graph.get(b) ?? graph.set(b, []).get(b)!).push(a);
  }
  const dist = new Map<number, number>();
  const queue = entranceNodes.slice();
  for (const n of queue) dist.set(n, 0);
  for (let q = 0; q < queue.length; q++) {
    const n = queue[q]!;
    for (const m of graph.get(n) ?? []) {
      if (dist.has(m)) continue;
      dist.set(m, dist.get(n)! + Math.hypot(nodes[m]!.x - nodes[n]!.x, nodes[m]!.z - nodes[n]!.z));
      queue.push(m);
    }
  }
  const finalDead = deadEnds.filter((n) => (graph.get(n)?.length ?? 0) === 1);
  let cacheNode = idx('cache');
  for (const n of finalDead) if ((dist.get(n) ?? 0) > (dist.get(cacheNode) ?? 0)) cacheNode = n;
  const cn = nodes[cacheNode]!;
  const prev = nodes[graph.get(cacheNode)?.[0] ?? cacheNode]!;
  const along = Math.hypot(cn.x - prev.x, cn.z - prev.z) || 1;
  const [ux, uz] = [(cn.x - prev.x) / along, (cn.z - prev.z) / along];
  const cache = { x: cn.x + ux * (cn.r - 1.1), z: cn.z + uz * (cn.r - 1.1), yaw: Math.atan2(-ux, -uz) };

  // Skylights: in the chambers deepest from the ways in (not the cache's), a hole broken through the roof.
  const skylights: { x: number; z: number; r: number }[] = [{ ...SUNBREAK_SKYLIGHT }];
  const lit = chambers.filter((c) => graph.has(c)).sort((a, b) => (dist.get(b) ?? 0) - (dist.get(a) ?? 0));
  for (const c of lit) {
    if (skylights.length > MAZE_SKYLIGHTS) break;
    const node = nodes[c]!;
    if (skylights.some((s) => Math.hypot(s.x - node.x, s.z - node.z) < 50) || Math.hypot(node.x - cache.x, node.z - cache.z) < 30) continue;
    skylights.push({ x: node.x, z: node.z, r: Math.min(2.2, node.r * 0.5) });
  }

  // Ready for the plan: each edge's numbers, and buckets of the edges near each square.
  const planEdges: PlanEdge[] = edges.map(([a, b]) => {
    const na = nodes[a]!;
    const nb = nodes[b]!;
    const ex = nb.x - na.x;
    const ez = nb.z - na.z;
    return { ax: na.x, az: na.z, ex, ez, len: Math.hypot(ex, ez), len2: ex * ex + ez * ez, ra: na.r, rb: nb.r, fa: na.floor, fb: nb.floor, ha: na.head, hb: nb.head };
  });
  const b = SUNBREAK_BOUNDS;
  const bnx = Math.ceil((b.x1 - b.x0) / BUCKET);
  const bnz = Math.ceil((b.z1 - b.z0) / BUCKET);
  const buckets: (number[] | undefined)[] = new Array(bnx * bnz);
  let maxR = 0;
  planEdges.forEach((e, i) => {
    const pad = Math.max(e.ra, e.rb) + PLAN_REACH;
    maxR = Math.max(maxR, e.ra, e.rb);
    const i0 = Math.max(0, Math.floor((Math.min(e.ax, e.ax + e.ex) - pad - b.x0) / BUCKET));
    const i1 = Math.min(bnx - 1, Math.floor((Math.max(e.ax, e.ax + e.ex) + pad - b.x0) / BUCKET));
    const k0 = Math.max(0, Math.floor((Math.min(e.az, e.az + e.ez) - pad - b.z0) / BUCKET));
    const k1 = Math.min(bnz - 1, Math.floor((Math.max(e.az, e.az + e.ez) + pad - b.z0) / BUCKET));
    for (let k = k0; k <= k1; k++) {
      for (let j = i0; j <= i1; j++) {
        // Only squares the edge's reach actually touches.
        const cx = b.x0 + (j + 0.5) * BUCKET;
        const cz = b.z0 + (k + 0.5) * BUCKET;
        if (segDist(cx, cz, e.ax, e.az, e.ax + e.ex, e.az + e.ez) > pad + BUCKET * 0.71) continue;
        (buckets[k * bnx + j] ??= []).push(i);
      }
    }
  });
  const layout: SunbreakLayout = {
    nodes,
    edges,
    entrances,
    skylights,
    cache,
    cacheNode,
    deadEnds: finalDead,
    chambers: chambers.filter((c) => graph.has(c)),
  };
  return { layout, edges: planEdges, buckets, bnx, maxR };
}

function maze(): Built {
  return (built ??= layoutMaze());
}

/** The labyrinth's layout: every node and edge, its ways in, skylights and the cache. */
export function sunbreakLayout(): SunbreakLayout {
  return maze().layout;
}

/** Where the scavenger cache stands, deep in the labyrinth. */
export function sunbreakCache(): { x: number; z: number; yaw: number } {
  return maze().layout.cache;
}

/** Whether (x, z) is within `pad` of anywhere the caves could lie open to the sky (an entrance's cut or a skylight). */
export function nearSunbreakOpening(x: number, z: number, pad = 0): boolean {
  if (!nearSunbreak(x, z, pad)) return false;
  const l = maze().layout;
  for (const s of l.skylights) if (Math.hypot(x - s.x, z - s.z) < s.r + 0.6 + pad) return true;
  for (const e of l.entrances) if (Math.hypot(x - e.x, z - e.z) < e.cut + pad) return true;
  return false;
}

/** The plan at (x, z): signed distance to the void's wall (negative inside), and the floor and headroom there. */
export interface SunbreakPlan {
  wall: number;
  floor: number;
  head: number;
  /** The local half-width, for the roof's dome. */
  r: number;
  /** A sump's funnel and shaft: the floor dips to this (Infinity away from every sump; the roof keeps to `floor`). */
  dip: number;
}

const OUT_OF_PLAN: SunbreakPlan = { wall: Infinity, floor: 0, head: 0, r: 1, dip: Infinity };

/** The plan at (x, z) (see SunbreakPlan). The floor and headroom follow the nearest passage, eased along it. */
export function sunbreakPlan(x: number, z: number): SunbreakPlan {
  const b = SUNBREAK_BOUNDS;
  if (x <= b.x0 || x >= b.x1 || z <= b.z0 || z >= b.z1) return OUT_OF_PLAN;
  const m = maze();
  const list = m.buckets[Math.floor((z - b.z0) / BUCKET) * m.bnx + Math.floor((x - b.x0) / BUCKET)];
  if (!list) return OUT_OF_PLAN;
  let wall = Infinity;
  let best = Infinity;
  let floor = 0;
  let head = 0;
  let r = 1;
  for (const i of list) {
    const e = m.edges[i]!;
    const t = Math.min(1, Math.max(0, ((x - e.ax) * e.ex + (z - e.az) * e.ez) / e.len2));
    const d = Math.hypot(x - e.ax - e.ex * t, z - e.az - e.ez * t);
    // Rooms are round: the passage swells to a room's radius only near it.
    const width = Math.max(Math.min(e.ra, e.rb), e.ra * (1 - smooth(0, e.ra / e.len + 0.15, t)), e.rb * smooth(1 - e.rb / e.len - 0.15, 1, t));
    const s = d - width;
    wall = smin(wall, s, 1.6);
    if (s < best) {
      best = s;
      const u = smooth(0, 1, t);
      floor = e.fa + (e.fb - e.fa) * u;
      head = e.ha + (e.hb - e.ha) * u;
      r = width;
    }
  }
  if (wall > PLAN_REACH) return OUT_OF_PLAN;
  // Knobbly walls, a slightly uneven floor.
  wall += bankNoise(x / 2.3, z / 2.3, SEED) * 0.35 + bankNoise(x / 0.9, z / 0.9, SEED + 1) * 0.12;
  floor += bankNoise(x / 3.1, z / 3.1, SEED + 2) * 0.06;
  for (const p of SUNBREAK_POOLS) {
    const w = 1 - smooth(p.r * 0.45, p.r, Math.hypot(x - p.x, z - p.z));
    if (w > 0) floor += (p.floor - floor) * w;
  }
  return { wall, floor, head, r, dip: wall < 1 ? sunbreakSumpDip(x, z) : Infinity };
}

/** The roof over (x, z) for the plan there: a low dome, highest over the middle of a passage or room. */
function roofOf(p: SunbreakPlan, x: number, z: number): number {
  const inward = Math.min(1, Math.max(0, -p.wall / Math.max(1, p.r)));
  return p.floor + p.head * (0.52 + 0.48 * Math.sqrt(inward)) + bankNoise(x / 1.7, z / 1.7, SEED + 3) * 0.18;
}

/** Whether the cave lies open to the sky at (x, z) over a void whose roof would be `roof`, the ground there `ground`. */
function openTo(roof: number, ground: number, x: number, z: number): boolean {
  const l = maze().layout;
  for (const sky of l.skylights) if (Math.hypot(x - sky.x, z - sky.z) < sky.r + bankNoise(x / 1.3, z / 1.3, SEED + 4) * 0.5) return true;
  // Thin rock gives way only along the entrances' ramps; anywhere else the roof is held under the ground (ROOF_THICK)
  // rather than leaving stray holes. (A labyrinth ramp opens as soon as the rock over it is thinner than that, so its
  // roof never pinches the headroom on the way up.)
  if (!(roof > ground - ROOF_THICK)) return false;
  for (const e of l.entrances) {
    if (Math.hypot(x - e.x, z - e.z) >= e.cut) continue;
    if (e.from ? segDist(x, z, e.from.x, e.from.z, e.x, e.z) < e.from.r : roof > ground - ROOF_MIN) return true;
  }
  return false;
}

/** The caves at (x, z), against the key's natural ground there: in the plan, open to the sky, the floor and roof. */
export interface SunbreakColumn {
  inside: boolean;
  open: boolean;
  floor: number;
  /** Infinity where open. */
  roof: number;
  wall: number;
}

const OUTSIDE: SunbreakColumn = { inside: false, open: false, floor: 0, roof: 0, wall: Infinity };

function columnOf(p: SunbreakPlan, x: number, z: number, ground: number): SunbreakColumn {
  if (p.wall === Infinity) return OUTSIDE;
  const roof = roofOf(p, x, z);
  const open = p.wall < 0 && openTo(roof, ground, x, z);
  return { inside: p.wall < 0, open, floor: Math.min(p.floor, p.dip), roof: open ? Infinity : Math.min(roof, ground - ROOF_THICK), wall: p.wall };
}

export function sunbreakColumn(x: number, z: number, ground: number): SunbreakColumn {
  if (!nearSunbreak(x, z)) return OUTSIDE;
  return columnOf(sunbreakPlan(x, z), x, z, ground);
}

/** Palm Cay's ground carved by the caves: down to the floor where they lie open to the sky. */
export function sunbreakCarve(x: number, z: number, ground: number): number {
  if (!nearSunbreakOpening(x, z, 1)) return ground;
  const c = sunbreakColumn(x, z, ground);
  return c.open ? c.floor : ground;
}

/** Whether the caves lie open to the sky at (x, z) (the drawn ground leaves a hole there). */
export function sunbreakOpen(x: number, z: number, ground: number): boolean {
  return nearSunbreakOpening(x, z, 1) && sunbreakColumn(x, z, ground).open;
}

/**
 * {@link sunbreakOpen} with the ground worked out only where it matters (near an opening). The key's natural ground is a
 * coast-distance lookup and noise, and the rim walks round the openings ask about hundreds of thousands of points.
 */
export function sunbreakOpenAt(x: number, z: number, ground: (x: number, z: number) => number): boolean {
  return nearSunbreakOpening(x, z, 1) && sunbreakColumn(x, z, ground(x, z)).open;
}

/** Metres past the void's wall within which a walker on the surface stands on the natural ground (not the carved field). */
const RIM = 2.6;

/**
 * Where a walker with feet at `ref` stands at (x, z) because of the caves, or undefined where the caves make no
 * difference (use the key's field). Under the roof, a walker below it stands on the floor; one up on top stands on
 * the ground. Near a cut's edge, the natural ground (the field's 2 m cells there slope down into the cut).
 */
export function sunbreakStand(x: number, z: number, ref: number | undefined, ground: (x: number, z: number) => number): number | undefined {
  if (!nearSunbreak(x, z)) return undefined;
  const p = sunbreakPlan(x, z);
  if (p.wall > RIM) return undefined;
  const g = ground(x, z);
  const c = columnOf(p, x, z, g);
  if (!c.inside) return g;
  if (c.open) return c.floor;
  return ref !== undefined && ref < c.roof - 0.9 ? c.floor : g;
}

/**
 * The labyrinth's floor at (x, z) where it's a floor a swimmer can stand up on (in a passage, a sump's funnel included),
 * or undefined out of the passages.
 */
export function sunbreakWadeFloor(x: number, z: number): number | undefined {
  if (!nearSunbreak(x, z)) return undefined;
  const p = sunbreakPlan(x, z);
  return p.wall < -0.2 ? Math.min(p.floor, p.dip) : undefined;
}

/** Whether a point is inside the caves' void under the roof (not out under the open sky). */
export function inSunbreak(x: number, y: number, z: number, ground: (x: number, z: number) => number): boolean {
  if (!nearSunbreak(x, z)) return false;
  const p = sunbreakPlan(x, z);
  if (!(p.wall < 0)) return false;
  const c = columnOf(p, x, z, ground(x, z));
  return c.inside && !c.open && y > c.floor - 0.6 && y < c.roof;
}

/**
 * How dark it is at (x, z) in the caves (0 out in the open, up to 1 deep in): by the distance to the nearest place open
 * to the sky (the entrances' cuts and the skylights), measured roughly as the crow flies.
 */
export function sunbreakDark(x: number, z: number, ground: (x: number, z: number) => number): number {
  if (!nearSunbreak(x, z)) return 0;
  const p = sunbreakPlan(x, z);
  if (!(p.wall < 0)) return 0;
  const c = columnOf(p, x, z, ground(x, z));
  if (!c.inside || c.open) return 0;
  const l = maze().layout;
  let near = Infinity;
  for (const s of l.skylights) near = Math.min(near, Math.hypot(x - s.x, z - s.z) - s.r);
  for (const e of l.entrances) near = Math.min(near, Math.hypot(x - e.x, z - e.z) - 9);
  // Half dark as soon as the roof is overhead (the sky no longer lights it), and black a dozen metres in.
  return 0.5 * smooth(-1, 2, near) + 0.5 * smooth(3, 12, near);
}

/** The stone at height y in a column whose plan, openness and roof are known (see sunbreakStone). */
function stoneIn(p: SunbreakPlan, open: boolean, roof: number, x: number, y: number, z: number, ground: number): number {
  const bumps = noise3(x * 0.6, y * 0.6, z * 0.6, SEED + 5) * 0.14;
  const voidD = Math.max(p.wall, Math.min(p.floor, p.dip) - y, open ? -Infinity : y - roof) + bumps;
  return smax(y - ground, -voidD, 0.35);
}

/** Stone with the flooded level's water (its signed distance `bore`) taken out of it too. */
function withBore(stone: number, bore: number): number {
  return bore === Infinity ? stone : smax(stone, -bore, 0.6);
}

/** The labyrinth's stone at a point with the flooded level's water taken out of it too. */
function withFlood(stone: number, x: number, y: number, z: number): number {
  return y > WATER_LEVEL + 1 ? stone : withBore(stone, sunbreakFloodBore(x, y, z));
}

/**
 * The caves' rock at (x, y, z), signed (negative inside the stone), against the key's natural ground: everything under
 * the ground that isn't the void. Out of the plan's shell this is just the ground.
 */
export function sunbreakStone(x: number, y: number, z: number, ground: number): number {
  const p = sunbreakPlan(x, z);
  if (p.wall === Infinity) return withFlood(y - ground, x, y, z);
  const raw = roofOf(p, x, z);
  return withFlood(stoneIn(p, openTo(raw, ground, x, z), Math.min(raw, ground - ROOF_THICK), x, y, z, ground), x, y, z);
}

// ---------------------------------------------------------------------------------------------------------------
// The rock as meshes, a tile at a time

/** A triangle mesh: positions (x, y, z world) and triangle indices. */
export interface SunbreakMesh {
  positions: Float32Array;
  indices: Uint32Array;
}

/** The cell size (m) of the mesh the physics uses. */
export const SUNBREAK_COLLISION_CELL = 0.6;
/** Cells along each side of a tile. */
export const SUNBREAK_TILE_CELLS = 32;

/** How far past the void's wall the rock is meshed. */
const SHELL = 3.3;

export interface SunbreakMeshes {
  /** The rock the caves show: walls, roof, floor, and a rim of the key's top round every opening (empty when not asked for). */
  drawn: SunbreakMesh;
  /** Smooth normals for the drawn rock, the same across a tile's seam as its neighbour's. */
  normals: Float32Array;
  /** The walls and roof (faces not facing up), for walkers to slide along. */
  walls: SunbreakMesh;
  /** The floor (faces facing up, under the ground), for falls, bodies and things dropped. */
  floor: SunbreakMesh;
}

/** How far past the rim round an opening (m) the caves' rock can be seen from out on the key's top. */
export const SUNBREAK_SEEN = 5;

/** How far round an opening (m) the key's top is drawn as a rim, by default. */
export const SUNBREAK_RIM = 3.2;

/** The whole grid at `cell`: sample counts along x, y and z, and the tiles along x and z. */
export function sunbreakGrid(cell: number): { nx: number; ny: number; nz: number; tx: number; tz: number; size: number } {
  const b = SUNBREAK_BOUNDS;
  const nx = Math.ceil((b.x1 - b.x0) / cell) + 1;
  const ny = Math.ceil((b.y1 - b.y0) / cell) + 1;
  const nz = Math.ceil((b.z1 - b.z0) / cell) + 1;
  return { nx, ny, nz, tx: Math.ceil(nx / SUNBREAK_TILE_CELLS), tz: Math.ceil(nz / SUNBREAK_TILE_CELLS), size: SUNBREAK_TILE_CELLS * cell };
}

/** A tile's square (world x and z). */
export function sunbreakTileBox(cell: number, ti: number, tk: number): { x0: number; z0: number; x1: number; z1: number } {
  const b = SUNBREAK_BOUNDS;
  const size = SUNBREAK_TILE_CELLS * cell;
  return { x0: b.x0 + ti * size, z0: b.z0 + tk * size, x1: b.x0 + (ti + 1) * size, z1: b.z0 + (tk + 1) * size };
}

const tileLists = new Map<string, readonly { ti: number; tk: number; opening: boolean }[]>();

/**
 * Every tile at `cell` that holds any of the caves' rock, and whether it holds an opening's rim (seen from the key's
 * top, so drawn whenever the key is). Worked out once per cell size and rim (a pure lookup table).
 */
export function sunbreakTiles(cell: number, rimReach = SUNBREAK_RIM): readonly { ti: number; tk: number; opening: boolean }[] {
  const id = `${cell}:${rimReach}`;
  const known = tileLists.get(id);
  if (known) return known;
  const m = maze();
  const g = sunbreakGrid(cell);
  const shell = Math.max(SHELL, rimReach + 2 * cell) + 2 * cell;
  const out: { ti: number; tk: number; opening: boolean }[] = [];
  for (let tk = 0; tk < g.tz; tk++) {
    for (let ti = 0; ti < g.tx; ti++) {
      const t = sunbreakTileBox(cell, ti, tk);
      const [cx, cz] = [(t.x0 + t.x1) / 2, (t.z0 + t.z1) / 2];
      const half = (t.x1 - t.x0) / 2;
      const has = m.edges.some((e) => {
        const d = segDist(cx, cz, e.ax, e.az, e.ax + e.ex, e.az + e.ez);
        return d < half * Math.SQRT2 + Math.max(e.ra, e.rb) + shell + 1;
      });
      if (!has && !sunbreakFloodOver(t.x0, t.z0, t.x1, t.z1, shell)) continue;
      const near = (x: number, z: number, r: number) => Math.max(Math.abs(x - cx) - half, 0) ** 2 + Math.max(Math.abs(z - cz) - half, 0) ** 2 < r * r;
      const opening = openPoints().some(([x, z]) => near(x, z, rimReach + SUNBREAK_SEEN));
      out.push({ ti, tk, opening });
    }
  }
  tileLists.set(id, out);
  return out;
}

let opens: [number, number][] | null = null;

/** Points a metre apart over everywhere the caves lie open to the sky (worked out once). */
function openPoints(): [number, number][] {
  if (opens) return opens;
  const l = maze().layout;
  const out: [number, number][] = [];
  const b = SUNBREAK_BOUNDS;
  const discs = [...l.skylights.map((s) => ({ x: s.x, z: s.z, r: s.r + 1 })), ...l.entrances.map((e) => ({ x: e.x, z: e.z, r: e.cut }))];
  const seen = new Set<number>();
  for (const d of discs) {
    for (let z = Math.floor(d.z - d.r); z <= d.z + d.r; z++) {
      for (let x = Math.floor(d.x - d.r); x <= d.x + d.r; x++) {
        const key = (z - b.z0) * 1000 + (x - b.x0);
        if (seen.has(key) || Math.hypot(x - d.x, z - d.z) > d.r) continue;
        seen.add(key);
        if (sunbreakColumn(x, z, palmGround(x, z)).open) out.push([x, z]);
      }
    }
  }
  return (opens = out);
}

const seenGrids = new Map<number, Uint8Array>();

/**
 * Whether rock at (x, z) can be seen from out on the key's top: within `reach` of where the caves lie open to the sky
 * (the cuts' walls, the rim round them, the floor under a skylight). Everything else is seen only from inside.
 */
export function sunbreakSeenFromOutside(x: number, z: number, reach: number): boolean {
  const b = SUNBREAK_BOUNDS;
  const nx = Math.ceil(b.x1 - b.x0) + 1;
  const nz = Math.ceil(b.z1 - b.z0) + 1;
  let grid = seenGrids.get(reach);
  if (!grid) {
    grid = new Uint8Array(nx * nz);
    const r = Math.ceil(reach);
    for (const [px, pz] of openPoints()) {
      const [ci, ck] = [Math.round(px - b.x0), Math.round(pz - b.z0)];
      for (let dk = -r; dk <= r; dk++) {
        for (let di = -r; di <= r; di++) {
          const [i, k] = [ci + di, ck + dk];
          if (i >= 0 && k >= 0 && i < nx && k < nz && di * di + dk * dk <= reach * reach) grid[k * nx + i] = 1;
        }
      }
    }
    seenGrids.set(reach, grid);
  }
  const [i, k] = [Math.round(x - b.x0), Math.round(z - b.z0)];
  return i >= 0 && k >= 0 && i < nx && k < nz && grid[k * nx + i] === 1;
}

/** The tile (at `cell`) that holds (x, z). */
export function sunbreakTileAt(cell: number, x: number, z: number): { ti: number; tk: number } {
  const b = SUNBREAK_BOUNDS;
  const size = SUNBREAK_TILE_CELLS * cell;
  return { ti: Math.floor((x - b.x0) / size), tk: Math.floor((z - b.z0) / size) };
}

/** One tile's meshes now (tests, and the physics, which builds a tile the moment someone comes near it). */
export function sunbreakTileMesh(cell: number, ti: number, tk: number, ground: (x: number, z: number) => number, rimReach = SUNBREAK_RIM, drawn = true): SunbreakMeshes {
  const build = sunbreakTileSteps(cell, ti, tk, ground, rimReach, drawn);
  for (;;) {
    const step = build.next();
    if (step.done) return step.value;
  }
}

/**
 * One tile of the rock, a slab at a time. Naive surface nets over the stone, in the shell within SHELL of the void's
 * wall. Faces wind out of the stone. The top of the key is left out but for a rim round each opening (lifted a few
 * centimetres over the ground, so the drawn ground and the rim don't fight).
 *
 * The tile takes the grid edges whose low corner lies in its square; it also looks one sample past its square all
 * round, so its vertices along a seam are its neighbour's exactly, and its normals there take in the faces just over
 * the seam (the neighbour's), so the shading doesn't break either.
 */
export function* sunbreakTileSteps(cell: number, ti: number, tk: number, ground: (x: number, z: number) => number, rimReach = SUNBREAK_RIM, drawn = true): Generator<void, SunbreakMeshes> {
  const b = SUNBREAK_BOUNDS;
  const G = sunbreakGrid(cell);
  const T = SUNBREAK_TILE_CELLS;
  const I0 = ti * T;
  const K0 = tk * T;
  // Local samples: global I0 - 2 .. I0 + T + 1 (and the same along z); every sample along y.
  const L = T + 4;
  const S0 = I0 - 2;
  const Z0 = K0 - 2;
  const ny = G.ny;
  const at = (li: number, j: number, lk: number): number => (lk * ny + j) * L + li;
  const field = new Float32Array(L * ny * L).fill(NaN);
  const groundAt = new Float32Array(L * L);
  const wallAt = new Float32Array(L * L).fill(Infinity);
  const shell = Math.max(SHELL, rimReach + 2 * cell);
  // The key's ground looked up every other sample and blended between (it's the slow part: a walk round the coast for
  // each point; and smooth at this scale, and drawn on a 2 m grid anyway).
  const half = (L >> 1) + 1;
  const coarse = new Float32Array(half * half);
  for (let hk = 0; hk < half; hk++) for (let hi = 0; hi < half; hi++) coarse[hk * half + hi] = ground(b.x0 + (S0 + hi * 2) * cell, b.z0 + (Z0 + hk * 2) * cell);
  const groundOf = (li: number, lk: number): number => {
    const [hi, hk] = [li >> 1, lk >> 1];
    const [u, w] = [(li & 1) * 0.5, (lk & 1) * 0.5];
    const at2 = (i: number, k: number) => coarse[Math.min(half - 1, k) * half + Math.min(half - 1, i)]!;
    return (at2(hi, hk) * (1 - u) + at2(hi + 1, hk) * u) * (1 - w) + (at2(hi, hk + 1) * (1 - u) + at2(hi + 1, hk + 1) * u) * w;
  };
  // The flooded level's water, looked up every other sample (along all three axes) and blended between: it's most of
  // the samples, and its walls are smooth at this scale. On a grid fixed to the world's, so tiles agree.
  const H = (L >> 1) + 2;
  const HY = (ny >> 1) + 2;
  const coarseBore = new Float32Array(H * HY * H).fill(NaN);
  const cbore = (hi: number, hj: number, hk: number): number => {
    const k = (hk * HY + hj) * H + hi;
    let v = coarseBore[k]!;
    if (Number.isNaN(v)) coarseBore[k] = v = sunbreakFloodBore(b.x0 + (S0 + hi * 2) * cell, b.y0 + hj * 2 * cell, b.z0 + (Z0 + hk * 2) * cell);
    return v;
  };
  const boreAt = (li: number, j: number, lk: number, x: number, y: number, z: number): number => {
    if (y > WATER_LEVEL + 1) return Infinity;
    const [hi, hj, hk] = [li >> 1, j >> 1, lk >> 1];
    const [u, v, w] = [li & 1, j & 1, lk & 1];
    let sum = 0;
    let n = 0;
    for (let c = 0; c < 8; c++) {
      const [di, dj, dk] = [c & 1, (c >> 1) & 1, c >> 2];
      if ((di && !u) || (dj && !v) || (dk && !w)) continue;
      const q = cbore(hi + di, hj + dj, hk + dk);
      if (!Number.isFinite(q)) return sunbreakFloodBore(x, y, z);
      sum += q;
      n++;
    }
    return sum / n;
  };
  for (let lk = 0; lk < L; lk++) {
    const gk = Z0 + lk;
    if (gk < 0 || gk >= G.nz) continue;
    const z = b.z0 + gk * cell;
    for (let li = 0; li < L; li++) {
      const gi = S0 + li;
      if (gi < 0 || gi >= G.nx) continue;
      const x = b.x0 + gi * cell;
      const g = groundOf(li, lk);
      groundAt[lk * L + li] = g;
      const p = sunbreakPlan(x, z);
      wallAt[lk * L + li] = p.wall;
      const dry = p.wall <= shell;
      const range = sunbreakFloodRange(x, z);
      if (!dry && !range) continue;
      const raw = dry ? roofOf(p, x, z) : 0;
      const open = dry && openTo(raw, g, x, z);
      const roof = Math.min(raw, g - ROOF_THICK);
      // The labyrinth's rows (down to its floor's shell, deeper in a sump), and the flooded level's near its walls: samples
      // far from any of its walls are left out (no surface can cross a cell there). Whether a sample is wanted is a pure
      // function of where it is, so neighbouring tiles agree on their shared samples.
      const dryLo = Math.min(DRY_Y0, p.dip - 1.5);
      const want = FLOOD_NOISE + 2 * cell + 0.4;
      let skip = -Infinity;
      for (let j = 0; j < ny; j++) {
        const y = b.y0 + j * cell;
        if (y > g + 1.2) break;
        if (!(dry && y >= dryLo)) {
          if (!range || y < range.y0 || y > range.y1 || y < skip) continue;
          const d = Math.abs(sunbreakFloodRough(x, y, z));
          if (d > want) {
            skip = y + (d - want) * 0.9;
            continue;
          }
        }
        field[at(li, j, lk)] = withBore(dry ? stoneIn(p, open, roof, x, y, z, g) : y - g, boreAt(li, j, lk, x, y, z));
      }
    }
    yield;
  }
  // Which columns are within reach of an opening (their top is drawn as a rim).
  const reach = Math.ceil(rimReach / cell);
  const openNear = new Uint8Array(L * L);
  const t = sunbreakTileBox(cell, ti, tk);
  if (rimReach > 0 && nearSunbreakOpening((t.x0 + t.x1) / 2, (t.z0 + t.z1) / 2, (t.x1 - t.x0) * 0.71 + rimReach + 2 * cell)) {
    const W = L + 2 * reach;
    const isOpen = new Uint8Array(W * W);
    for (let wk = 0; wk < W; wk++) {
      for (let wi = 0; wi < W; wi++) {
        const x = b.x0 + (S0 - reach + wi) * cell;
        const z = b.z0 + (Z0 - reach + wk) * cell;
        if (!nearSunbreakOpening(x, z, 0.5)) continue;
        const c = sunbreakColumn(x, z, ground(x, z));
        if (c.inside && c.open) isOpen[wk * W + wi] = 1;
      }
    }
    for (let lk = 0; lk < L; lk++) {
      for (let li = 0; li < L; li++) {
        let hit = 0;
        // (Round: a square's corners stood out as a blocky rim on the key's top.)
        for (let dk = 0; dk <= 2 * reach && !hit; dk++) {
          for (let di = 0; di <= 2 * reach && !hit; di++) if ((di - reach) ** 2 + (dk - reach) ** 2 <= reach * reach) hit = isOpen[(lk + dk) * W + li + di]!;
        }
        openNear[lk * L + li] = hit;
      }
    }
  }
  yield;
  // A vertex in every cell the surface crosses (local cells 0 .. L - 2).
  const C = L - 1;
  const cny = ny - 1;
  const vertexOf = new Int32Array(C * cny * C).fill(-1);
  const cellAt = (ci: number, j: number, ck: number): number => (ck * cny + j) * C + ci;
  const pos: number[] = [];
  const corner = [
    [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
  ] as const;
  const cubeEdges = [
    [0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7],
  ] as const;
  const f = new Float64Array(8);
  for (let ck = 0; ck < C; ck++) {
    for (let j = 0; j < cny; j++) {
      for (let ci = 0; ci < C; ci++) {
        let inside = 0;
        let unset = false;
        for (let c = 0; c < 8; c++) {
          const [di, dj, dk] = corner[c]!;
          const v = field[at(ci + di, j + dj, ck + dk)]!;
          if (Number.isNaN(v)) {
            unset = true;
            break;
          }
          f[c] = v;
          if (v < 0) inside++;
        }
        if (unset || inside === 0 || inside === 8) continue;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        let n = 0;
        for (const [a, c] of cubeEdges) {
          const fa = f[a]!;
          const fc = f[c]!;
          if (fa < 0 === fc < 0) continue;
          const u = fa / (fa - fc);
          const [ai, aj, ak] = corner[a]!;
          const [cI, cJ, cK] = corner[c]!;
          sx += ai + (cI - ai) * u;
          sy += aj + (cJ - aj) * u;
          sz += ak + (cK - ak) * u;
          n++;
        }
        vertexOf[cellAt(ci, j, ck)] = pos.length / 3;
        pos.push(b.x0 + (S0 + ci + sx / n) * cell, b.y0 + (j + sy / n) * cell, b.z0 + (Z0 + ck + sz / n) * cell);
      }
    }
    if (ck % 4 === 3) yield;
  }
  // Each vertex: on the key's top (within a hand's breadth of the ground, outside the void) or not.
  const nv = pos.length / 3;
  const top = new Uint8Array(nv);
  const rim = new Uint8Array(nv);
  // The surface as the grid found it, before the rim's lift: which way each quad faces is read from this.
  const found = Float32Array.from(pos);
  for (let v = 0; v < nv; v++) {
    const x = pos[v * 3]!;
    const y = pos[v * 3 + 1]!;
    const z = pos[v * 3 + 2]!;
    const li = Math.min(L - 1, Math.max(0, Math.round((x - b.x0) / cell) - S0));
    const lk = Math.min(L - 1, Math.max(0, Math.round((z - b.z0) / cell) - Z0));
    const g = groundAt[lk * L + li]!;
    if (y > g - 0.22 && wallAt[lk * L + li]! > -0.2) {
      top[v] = 1;
      // A rim only on land (out over the water the key's ground reads 0, a sheet of stone the sea would hide).
      if (openNear[lk * L + li] && g > 0.02) {
        rim[v] = 1;
        pos[v * 3 + 1] = Math.max(y, ground(x, z)) + 0.04;
      }
    }
  }
  const drawnIdx: number[] = [];
  const walls: number[] = [];
  const floor: number[] = [];
  const normals = new Float32Array(drawn ? nv * 3 : 0);
  // `own`: whether the face is this tile's (else it only lends its normal to the vertices on the seam).
  const tri = (a: number, c: number, d: number, own: boolean) => {
    const [ax, ay, az] = [pos[a * 3]!, pos[a * 3 + 1]!, pos[a * 3 + 2]!];
    const [ux, uy, uz] = [pos[c * 3]! - ax, pos[c * 3 + 1]! - ay, pos[c * 3 + 2]! - az];
    const [vx, vy, vz] = [pos[d * 3]! - ax, pos[d * 3 + 1]! - ay, pos[d * 3 + 2]! - az];
    const [nx2, ny2, nz2] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const len = Math.hypot(nx2, ny2, nz2);
    if (len < 1e-9) return;
    const isTop = top[a] && top[c] && top[d];
    const shown = !isTop || rim[a] || rim[c] || rim[d];
    if (drawn && shown) {
      for (const v of [a, c, d]) {
        normals[v * 3] = normals[v * 3]! + nx2;
        normals[v * 3 + 1] = normals[v * 3 + 1]! + ny2;
        normals[v * 3 + 2] = normals[v * 3 + 2]! + nz2;
      }
      if (own) drawnIdx.push(a, c, d);
    }
    if (!own || isTop) return;
    // Whether it faces up (a floor).
    (ny2 / len > 0.55 ? floor : walls).push(a, c, d);
  };
  /** A quad round a grid edge along `axis`, whose low end is solid (`here`) or air. */
  const quad = (a: number, b2: number, c: number, d: number, here: boolean, axis: 0 | 1 | 2, own: boolean) => {
    if (a < 0 || b2 < 0 || c < 0 || d < 0) return;
    const p = (v: number, e: number): number => found[v * 3 + e]!;
    const e1 = [p(c, 0) - p(a, 0), p(c, 1) - p(a, 1), p(c, 2) - p(a, 2)];
    const e2 = [p(d, 0) - p(b2, 0), p(d, 1) - p(b2, 1), p(d, 2) - p(b2, 2)];
    const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    // a, b2, c, d wound with normal n (diagonals a-c and b2-d): keep that order if n points out of the stone. (The
    // stone itself can't be probed for which way is out: across the edge of an opening it jumps from roof to open sky
    // between neighbouring columns.)
    if (n[axis]! * (here ? 1 : -1) >= 0) {
      tri(a, b2, c, own);
      tri(a, c, d, own);
    } else {
      tri(a, c, b2, own);
      tri(a, d, c, own);
    }
  };
  const solid = (v: number): boolean => v < 0;
  // Grid edges from local samples 1 .. L - 2 (global I0 - 1 .. I0 + T): the tile's own (I0 .. I0 + T - 1) and a ring.
  for (let lk = 1; lk <= L - 2; lk++) {
    const gk = Z0 + lk;
    if (gk < 1 || gk > G.nz - 2) continue;
    for (let j = 1; j < ny - 1; j++) {
      for (let li = 1; li <= L - 2; li++) {
        const gi = S0 + li;
        if (gi < 1 || gi > G.nx - 2) continue;
        const own = gi >= I0 && gi < I0 + T && gk >= K0 && gk < K0 + T;
        if (!own && !drawn) continue;
        const v = field[at(li, j, lk)]!;
        if (Number.isNaN(v)) continue;
        const here = solid(v);
        const ux = field[at(li + 1, j, lk)]!;
        const uy = field[at(li, j + 1, lk)]!;
        const uz = field[at(li, j, lk + 1)]!;
        const ci = li;
        const ck = lk;
        if (!Number.isNaN(ux) && here !== solid(ux)) quad(vertexOf[cellAt(ci, j - 1, ck - 1)]!, vertexOf[cellAt(ci, j, ck - 1)]!, vertexOf[cellAt(ci, j, ck)]!, vertexOf[cellAt(ci, j - 1, ck)]!, here, 0, own);
        if (!Number.isNaN(uy) && here !== solid(uy)) quad(vertexOf[cellAt(ci - 1, j, ck - 1)]!, vertexOf[cellAt(ci - 1, j, ck)]!, vertexOf[cellAt(ci, j, ck)]!, vertexOf[cellAt(ci, j, ck - 1)]!, here, 1, own);
        if (!Number.isNaN(uz) && here !== solid(uz)) quad(vertexOf[cellAt(ci - 1, j - 1, ck)]!, vertexOf[cellAt(ci, j - 1, ck)]!, vertexOf[cellAt(ci, j, ck)]!, vertexOf[cellAt(ci - 1, j, ck)]!, here, 2, own);
      }
    }
    if (lk % 4 === 0) yield;
  }
  for (let v = 0; v < normals.length; v += 3) {
    const len = Math.hypot(normals[v]!, normals[v + 1]!, normals[v + 2]!) || 1;
    normals[v] = normals[v]! / len;
    normals[v + 1] = normals[v + 1]! / len;
    normals[v + 2] = normals[v + 2]! / len;
  }
  const positions = new Float32Array(pos);
  return {
    drawn: { positions, indices: new Uint32Array(drawnIdx) },
    normals,
    walls: { positions, indices: new Uint32Array(walls) },
    floor: { positions, indices: new Uint32Array(floor) },
  };
}

/** Where a player must be to open the cache. */
export const SUNBREAK_CACHE_REACH = 2.2;
