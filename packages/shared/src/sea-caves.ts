import { noise3 } from './sea-arches';
import { deepSeabedY, WATER_LEVEL } from './water';

/*
 * Blackwater Caves: a dark, branching tunnel network bored into the reef wall's north face, under the plateau east of
 * the shipwreck. Two mouths open in the wall's face (about 19 m and 33 m down); a main passage runs about 120 m back
 * under the plateau, sloping down, past two air pockets (domes of trapped air a diver can come up into and breathe)
 * to a chamber at the back, about 40 m down, where a smuggler's stash lies. Off it: a dead end with a find, a
 * squeeze that cuts the corner (with another find) and a loop.
 *
 * The cave is a graph: nodes (position and bore radius) joined by tubes, plus the pockets' domes and the stash
 * chamber. Its stone is everything under the seabed that isn't in a bore (caveStone: negative inside the stone), so the
 * cave needs no rock of its own above the bed: the plateau and the wall are its roof. The surface mesh (caveMesh,
 * surface nets) is meshed only in a shell round the bores, so what's drawn and what the physics' trimesh is are the
 * tunnels' walls plus a rim of seabed round each mouth; the reef wall's own mesh is cut away inside each mouth.
 *
 * Pure and seeded: every client and the server build the same rock. Positions are world (x, y, z).
 */

/** Where the cave is, for the map and sea life: over its mouths, out from the wall. */
export const CAVE_SITE = { x: 150, z: -600, radius: 30 } as const;
/** The display name (map). */
export const CAVE_NAME = 'Blackwater Caves';

/** A point on the cave's graph: position and the bore's radius there (m). */
export interface CaveNode {
  x: number;
  y: number;
  z: number;
  r: number;
}

/** The z (north) at which the wall's face at x comes down to height y: where a bore at that height opens. */
function faceZ(x: number, y: number): number {
  let z = -585;
  while (z > -640 && deepSeabedY(x, z) > y) z -= 0.25;
  return z;
}

const MOUTH_A = { x: 150, y: WATER_LEVEL - 19 };
const MOUTH_B = { x: 137, y: WATER_LEVEL - 33 };
const FACE_A = faceZ(MOUTH_A.x, MOUTH_A.y);
const FACE_B = faceZ(MOUTH_B.x, MOUTH_B.y);

/** The graph's nodes, by name. A mouth node stands a few metres out from the face, so its bore opens cleanly. */
export const CAVE_NODES = {
  mouthA: { x: MOUTH_A.x, y: MOUTH_A.y + 0.5, z: FACE_A - 6, r: 3.6 },
  a1: { x: 151, y: MOUTH_A.y - 1, z: FACE_A + 7, r: 3 },
  a2: { x: 148, y: WATER_LEVEL - 23, z: -578, r: 2.6 },
  a3: { x: 153, y: WATER_LEVEL - 26, z: -562, r: 2.6 },
  a4: { x: 150, y: WATER_LEVEL - 28.5, z: -546, r: 2.4 },
  a5: { x: 155, y: WATER_LEVEL - 31, z: -530, r: 2.5 },
  a6: { x: 150, y: WATER_LEVEL - 34, z: -514, r: 2.4 },
  a7: { x: 146, y: WATER_LEVEL - 36, z: -500, r: 2.5 },
  stash: { x: 150, y: WATER_LEVEL - 39, z: -484, r: 3 },
  // Out to the second, deeper mouth, from the main passage near its start.
  b1: { x: 141, y: WATER_LEVEL - 26, z: -584, r: 2.4 },
  b2: { x: 138, y: WATER_LEVEL - 30, z: FACE_B + 7, r: 2.6 },
  mouthB: { x: MOUTH_B.x, y: MOUTH_B.y, z: FACE_B - 6, r: 3.4 },
  // The dead end, east off the main passage.
  d1: { x: 163, y: WATER_LEVEL - 26.5, z: -556, r: 2.2 },
  d2: { x: 173, y: WATER_LEVEL - 28, z: -549, r: 2 },
  d3: { x: 178, y: WATER_LEVEL - 29.5, z: -539, r: 1.9 },
  // The squeeze, west: a long tight bore that cuts the corner to the back of the cave.
  s1: { x: 139, y: WATER_LEVEL - 24.5, z: -568, r: 2 },
  s2: { x: 134, y: WATER_LEVEL - 28, z: -551, r: 1.45 },
  s3: { x: 137, y: WATER_LEVEL - 32, z: -532, r: 1.45 },
  s4: { x: 143, y: WATER_LEVEL - 34, z: -517, r: 1.9 },
  // The loop, east of the deep half of the main passage.
  l1: { x: 165, y: WATER_LEVEL - 32, z: -522, r: 2.2 },
  l2: { x: 163, y: WATER_LEVEL - 34.5, z: -507, r: 2.2 },
  l3: { x: 155, y: WATER_LEVEL - 36, z: -498, r: 2.3 },
  // Up from the passage into each air pocket (the shafts' tops, just under the pockets' water).
  p1: { x: 150, y: WATER_LEVEL - 23.6, z: -546, r: 1.7 },
  p2: { x: 146, y: WATER_LEVEL - 31.6, z: -500, r: 1.7 },
} as const satisfies Record<string, CaveNode>;
export type CaveNodeName = keyof typeof CAVE_NODES;

/** The bores: pairs of nodes. */
export const CAVE_EDGES: readonly (readonly [CaveNodeName, CaveNodeName])[] = [
  ['mouthA', 'a1'], ['a1', 'a2'], ['a2', 'a3'], ['a3', 'a4'], ['a4', 'a5'], ['a5', 'a6'], ['a6', 'a7'], ['a7', 'stash'],
  ['a1', 'b1'], ['b1', 'b2'], ['b2', 'mouthB'],
  ['a3', 'd1'], ['d1', 'd2'], ['d2', 'd3'],
  ['a2', 's1'], ['s1', 's2'], ['s2', 's3'], ['s3', 's4'], ['s4', 'a6'],
  ['a5', 'l1'], ['l1', 'l2'], ['l2', 'l3'], ['l3', 'a7'],
  ['a4', 'p1'], ['a7', 'p2'],
];

/** An air pocket: a dome of trapped air over a still water surface (`surface`, world y), `radius` across. */
export interface CavePocket {
  node: CaveNodeName;
  x: number;
  z: number;
  surface: number;
  radius: number;
}
export const CAVE_POCKETS: readonly CavePocket[] = [
  { node: 'p1', x: CAVE_NODES.p1.x, z: CAVE_NODES.p1.z, surface: WATER_LEVEL - 21.8, radius: 3.6 },
  { node: 'p2', x: CAVE_NODES.p2.x, z: CAVE_NODES.p2.z, surface: WATER_LEVEL - 29.8, radius: 3.6 },
];
/** A pocket's dome: its height over the water and how far below it the dome's sides reach. */
const DOME_UP = 2.6;
const DOME_DOWN = 1.6;

/** The stash chamber at the back: a wide, low room round the stash node. */
export const STASH_ROOM = { x: CAVE_NODES.stash.x, y: CAVE_NODES.stash.y + 0.6, z: CAVE_NODES.stash.z - 2, rx: 7.5, ry: 4, rz: 7 } as const;
/** Where the stash sits (on the chamber's floor, centre found by caveFloorAt) and the two finds. */
export const STASH_SPOT = { x: STASH_ROOM.x + 1.5, z: STASH_ROOM.z + 2.5 } as const;
export const CAVE_FIND_SPOTS: readonly { x: number; z: number; near: CaveNodeName }[] = [
  { x: CAVE_NODES.d3.x - 0.6, z: CAVE_NODES.d3.z - 0.6, near: 'd3' },
  { x: (CAVE_NODES.s2.x + CAVE_NODES.s3.x) / 2, z: (CAVE_NODES.s2.z + CAVE_NODES.s3.z) / 2, near: 's2' },
];

/** The nodes a breathless diver is carried to: the mouths (out in the open sea) and the pockets. */
const CAVE_AIR: readonly CaveNodeName[] = ['mouthA', 'mouthB', 'p1', 'p2'];
/** The mouths: what "how far in" is measured from. */
export const CAVE_MOUTHS: readonly CaveNodeName[] = ['mouthA', 'mouthB'];

/** The box everything is inside (meshing, quick rejection). */
export const CAVE_BOUNDS = { x0: 125, x1: 190, y0: WATER_LEVEL - 46, y1: WATER_LEVEL - 12, z0: -628, z1: -470 } as const;

/** Beyond this (m) past a bore's wall the mesh isn't built: the shell round the tunnels. */
const SHELL = 2.4;

const smax = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
};
const sminf = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

/** Distance from p to the segment ab (world). */
function segmentDistance(px: number, py: number, pz: number, a: CaveNode, b: CaveNode): { d: number; t: number } {
  const bx = b.x - a.x;
  const by = b.y - a.y;
  const bz = b.z - a.z;
  const t = Math.min(1, Math.max(0, ((px - a.x) * bx + (py - a.y) * by + (pz - a.z) * bz) / (bx * bx + by * by + bz * bz)));
  return { d: Math.hypot(px - a.x - bx * t, py - a.y - by * t, pz - a.z - bz * t), t };
}

/** Whether (x, z) is anywhere near the cave (quick rejection). */
export function nearCaves(x: number, z: number, pad = 0): boolean {
  const b = CAVE_BOUNDS;
  return x > b.x0 - pad && x < b.x1 + pad && z > b.z0 - pad && z < b.z1 + pad;
}

/**
 * The open water of the cave at (x, y, z): signed distance (m, roughly) to the nearest bore's wall, negative inside a
 * bore, a pocket's dome or the stash chamber. Ignores the seabed (see caveStone). The bores swell and pinch, and the
 * walls are knobbly.
 */
export function caveBore(x: number, y: number, z: number): number {
  let best = Infinity;
  const swell = noise3(x * 0.21, y * 0.21, z * 0.21, 41) * 0.45;
  for (const [an, bn] of CAVE_EDGES) {
    const a = CAVE_NODES[an];
    const b = CAVE_NODES[bn];
    const s = segmentDistance(x, y, z, a, b);
    const r = a.r + (b.r - a.r) * s.t;
    best = sminf(best, s.d - r - swell * Math.min(1, r / 2.2), 0.9);
  }
  // The pockets' domes: flattened balls with the water surface a third of the way up.
  for (const p of CAVE_POCKETS) {
    const cy = p.surface + (DOME_UP - DOME_DOWN) / 2;
    const ry = (DOME_UP + DOME_DOWN) / 2;
    const k = Math.hypot((x - p.x) / p.radius, (y - cy) / ry, (z - p.z) / p.radius);
    best = sminf(best, (k - 1) * Math.min(p.radius, ry), 1.2);
  }
  const s = STASH_ROOM;
  const k = Math.hypot((x - s.x) / s.rx, (y - s.y) / s.ry, (z - s.z) / s.rz);
  best = sminf(best, (k - 1) * s.ry + noise3(x * 0.3, y * 0.3, z * 0.3, 43) * 0.5, 1.5);
  return best + noise3(x * 0.5, y * 0.5, z * 0.5, 42) * 0.35 + noise3(x * 1.4, y * 1.4, z * 1.4, 44) * 0.12;
}

/** The cave's stone at (x, y, z): negative inside it (under the seabed, not in a bore). */
export function caveStone(x: number, y: number, z: number): number {
  return smax(y - deepSeabedY(x, z), -caveBore(x, y, z), 0.8);
}

/** Whether a point is in the cave's water: in a bore (or within `pad` of its wall) and under the seabed's top. */
export function inCave(x: number, y: number, z: number, pad = 0.4): boolean {
  if (!nearCaves(x, z) || y > CAVE_BOUNDS.y1 || y < CAVE_BOUNDS.y0) return false;
  if (y > deepSeabedY(x, z) + 1) return false;
  return caveBore(x, y, z) < pad;
}

/** The air pocket whose column (x, y, z) is in, if any: under its dome, above the bottom of its shaft. */
export function cavePocketAt(x: number, y: number, z: number): CavePocket | undefined {
  if (!nearCaves(x, z)) return undefined;
  for (const p of CAVE_POCKETS) {
    if (Math.hypot(x - p.x, z - p.z) > p.radius - 0.4) continue;
    const bottom = CAVE_NODES[p.node === 'p1' ? 'a4' : 'a7'].y - 3;
    if (y > bottom && y < p.surface + DOME_UP) return p;
  }
  return undefined;
}

/** Edges as node pairs, with their lengths. */
const EDGES = CAVE_EDGES.map(([a, b]) => ({ a, b, length: Math.hypot(CAVE_NODES[a].x - CAVE_NODES[b].x, CAVE_NODES[a].y - CAVE_NODES[b].y, CAVE_NODES[a].z - CAVE_NODES[b].z) }));

/** Shortest distance along the graph from every node to the nearest of `sources`. */
function graphDistance(sources: readonly CaveNodeName[]): Record<CaveNodeName, number> {
  const dist = Object.fromEntries(Object.keys(CAVE_NODES).map((k) => [k, Infinity])) as Record<CaveNodeName, number>;
  for (const s of sources) dist[s] = 0;
  // Bellman-Ford: a couple of dozen nodes.
  for (let i = 0; i < EDGES.length; i++) {
    let changed = false;
    for (const e of EDGES) {
      if (dist[e.a] + e.length < dist[e.b]) {
        dist[e.b] = dist[e.a] + e.length;
        changed = true;
      }
      if (dist[e.b] + e.length < dist[e.a]) {
        dist[e.a] = dist[e.b] + e.length;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return dist;
}
const TO_AIR = graphDistance(CAVE_AIR);
const FROM_MOUTH = graphDistance(CAVE_MOUTHS);
/** Exported for tests: every node's distance along the graph from a mouth. */
export const caveDistanceFromMouth = (n: CaveNodeName): number => FROM_MOUTH[n];

/** The edge nearest (x, y, z), and how far along it. */
function nearestEdge(x: number, y: number, z: number): { e: (typeof EDGES)[number]; t: number; d: number } {
  let best = { e: EDGES[0]!, t: 0, d: Infinity };
  for (const e of EDGES) {
    const s = segmentDistance(x, y, z, CAVE_NODES[e.a], CAVE_NODES[e.b]);
    if (s.d < best.d) best = { e, t: s.t, d: s.d };
  }
  return best;
}

/**
 * Where a diver out of breath in the cave is carried next: the node on the shortest way (along the graph) to air, a
 * mouth or a pocket. Nobody drowns: they're carried along the tunnels instead of up into the roof.
 */
export function caveCarryTarget(x: number, y: number, z: number): CaveNode {
  const { e, t } = nearestEdge(x, y, z);
  const a = CAVE_NODES[e.a];
  const b = CAVE_NODES[e.b];
  const viaA = t * e.length + TO_AIR[e.a];
  const viaB = (1 - t) * e.length + TO_AIR[e.b];
  const name = viaA <= viaB ? e.a : e.b;
  const target = CAVE_NODES[name];
  // At the node already: on to the next one on the way.
  if (TO_AIR[name] > 0 && Math.hypot(target.x - x, target.y - y, target.z - z) < 0.5) return CAVE_NODES[NEXT_TO_AIR[name]];
  return target;
}

/** Each node's next node on the shortest way to air. */
const NEXT_TO_AIR = Object.fromEntries(
  (Object.keys(CAVE_NODES) as CaveNodeName[]).map((n) => {
    let best = n;
    let cost = Infinity;
    for (const e of EDGES) {
      const other = e.a === n ? e.b : e.b === n ? e.a : null;
      if (other && e.length + TO_AIR[other] < cost) {
        cost = e.length + TO_AIR[other];
        best = other;
      }
    }
    return [n, best];
  }),
) as Record<CaveNodeName, CaveNodeName>;

/** How far in from the nearer mouth (m, along the tunnels) a point in the cave is: what darkens it. */
export function caveDepthAlong(x: number, y: number, z: number): number {
  const { e, t } = nearestEdge(x, y, z);
  return Math.min(t * e.length + FROM_MOUTH[e.a], (1 - t) * e.length + FROM_MOUTH[e.b]);
}

/** How dark it is in the cave at (x, y, z), 0 (in the open, or at a mouth) .. 1 (well in). */
export function caveDark(x: number, y: number, z: number): number {
  if (!inCave(x, y, z, 1.5)) return 0;
  const along = caveDepthAlong(x, y, z);
  const u = Math.min(1, Math.max(0, (along - 6) / 16));
  return u * u * (3 - 2 * u);
}

/** The cave's floor under (x, z), searching down from `from` (the first stone under open water). */
export function caveFloorAt(x: number, z: number, from: number): number {
  let y = from;
  while (y > CAVE_BOUNDS.y0 && caveStone(x, y, z) > 0) y -= 0.1;
  for (let i = 0; i < 6; i++) y += caveStone(x, y, z) > 0 ? -0.02 : 0.02;
  return y;
}

/** A triangle mesh: positions (x, y, z world) and triangle indices. */
export interface CaveMesh {
  positions: Float32Array;
  indices: Uint32Array;
}

const meshes = new Map<number, CaveMesh>();

/** The cell size (m) of the mesh the physics uses (and Low draws). */
export const CAVE_COLLISION_CELL = 0.8;

/** The cave's surface mesh at `cell` (built once and kept, a pure lookup table). Faces wind out of the stone. */
export function caveMesh(cell: number): CaveMesh {
  const cached = meshes.get(cell);
  if (cached) return cached;
  const build = caveMeshSteps(cell);
  for (;;) {
    const step = build.next();
    if (step.done) return step.value;
  }
}

export function caveMeshReady(cell: number): boolean {
  return meshes.has(cell);
}

/** Coarse occupancy step (m): only blocks this size near a bore have the stone field worked out. */
const BLOCK = 3;

/**
 * caveMesh a little at a time (each step a slab of the grid). Naive surface nets over the stone, but only in the shell
 * within SHELL of a bore's wall: a sample further out is left unset and no cell touching one is meshed, so the plateau
 * and the wall's face aren't meshed again here, just a rim of them round each mouth.
 */
export function* caveMeshSteps(cell: number): Generator<void, CaveMesh> {
  const cached = meshes.get(cell);
  if (cached) return cached;
  const b = CAVE_BOUNDS;
  const nx = Math.ceil((b.x1 - b.x0) / cell) + 1;
  const ny = Math.ceil((b.y1 - b.y0) / cell) + 1;
  const nz = Math.ceil((b.z1 - b.z0) / cell) + 1;
  const at = (i: number, j: number, k: number): number => (k * ny + j) * nx + i;
  const field = new Float32Array(nx * ny * nz).fill(NaN);
  // Which coarse blocks are near a bore (by the bore distance at the block's middle).
  const bx = Math.ceil((b.x1 - b.x0) / BLOCK);
  const by = Math.ceil((b.y1 - b.y0) / BLOCK);
  const bz = Math.ceil((b.z1 - b.z0) / BLOCK);
  const reach = SHELL + BLOCK * 0.9 + 1;
  const near = new Uint8Array(bx * by * bz);
  for (let k = 0; k < bz; k++) {
    for (let j = 0; j < by; j++) {
      for (let i = 0; i < bx; i++) {
        const d = caveBore(b.x0 + (i + 0.5) * BLOCK, b.y0 + (j + 0.5) * BLOCK, b.z0 + (k + 0.5) * BLOCK);
        if (d < reach) near[(k * by + j) * bx + i] = 1;
      }
    }
    yield;
  }
  for (let k = 0; k < nz; k++) {
    const z = b.z0 + k * cell;
    const kb = Math.min(bz - 1, Math.floor((z - b.z0) / BLOCK));
    for (let j = 0; j < ny; j++) {
      const y = b.y0 + j * cell;
      const jb = Math.min(by - 1, Math.floor((y - b.y0) / BLOCK));
      for (let i = 0; i < nx; i++) {
        const x = b.x0 + i * cell;
        const ib = Math.min(bx - 1, Math.floor((x - b.x0) / BLOCK));
        if (!near[(kb * by + jb) * bx + ib]) continue;
        const bore = caveBore(x, y, z);
        if (bore > SHELL) continue;
        field[at(i, j, k)] = smax(y - deepSeabedY(x, z), -bore, 0.8);
      }
    }
    yield;
  }
  const vertexOf = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
  const cellAt = (i: number, j: number, k: number): number => (k * (ny - 1) + j) * (nx - 1) + i;
  const pos: number[] = [];
  const corner = [
    [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
  ] as const;
  const edges = [
    [0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7],
  ] as const;
  const f = new Float64Array(8);
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let inside = 0;
        let unset = false;
        for (let c = 0; c < 8; c++) {
          const [di, dj, dk] = corner[c]!;
          const v = field[at(i + di, j + dj, k + dk)]!;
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
        for (const [a, c] of edges) {
          const fa = f[a]!;
          const fc = f[c]!;
          if (fa < 0 === fc < 0) continue;
          const t = fa / (fa - fc);
          const [ai, aj, ak] = corner[a]!;
          const [ci, cj, ck] = corner[c]!;
          sx += ai + (ci - ai) * t;
          sy += aj + (cj - aj) * t;
          sz += ak + (ck - ak) * t;
          n++;
        }
        vertexOf[cellAt(i, j, k)] = pos.length / 3;
        pos.push(b.x0 + (i + sx / n) * cell, b.y0 + (j + sy / n) * cell, b.z0 + (k + sz / n) * cell);
      }
    }
    yield;
  }
  const idx: number[] = [];
  const quad = (a: number, b2: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b2 < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, b2, c, a, c, d);
    else idx.push(a, c, b2, a, d, c);
  };
  const solid = (v: number): boolean => v < 0;
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const v = field[at(i, j, k)]!;
        if (Number.isNaN(v)) continue;
        const here = solid(v);
        const ux = field[at(i + 1, j, k)]!;
        const uy = field[at(i, j + 1, k)]!;
        const uz = field[at(i, j, k + 1)]!;
        if (!Number.isNaN(ux) && here !== solid(ux)) quad(vertexOf[cellAt(i, j - 1, k - 1)]!, vertexOf[cellAt(i, j, k - 1)]!, vertexOf[cellAt(i, j, k)]!, vertexOf[cellAt(i, j - 1, k)]!, here);
        if (!Number.isNaN(uy) && here !== solid(uy)) quad(vertexOf[cellAt(i - 1, j, k - 1)]!, vertexOf[cellAt(i - 1, j, k)]!, vertexOf[cellAt(i, j, k)]!, vertexOf[cellAt(i, j, k - 1)]!, here);
        if (!Number.isNaN(uz) && here !== solid(uz)) quad(vertexOf[cellAt(i - 1, j - 1, k)]!, vertexOf[cellAt(i, j - 1, k)]!, vertexOf[cellAt(i, j, k)]!, vertexOf[cellAt(i - 1, j, k)]!, here);
      }
    }
    yield;
  }
  const done = meshes.get(cell);
  if (done) return done;
  const mesh = { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
  meshes.set(cell, mesh);
  return mesh;
}

/** The mouths in the wall's face (world centre and radius), where the reef wall's own mesh is cut away. */
export const CAVE_OPENINGS: readonly { x: number; y: number; z: number; r: number }[] = [
  { x: MOUTH_A.x, y: MOUTH_A.y, z: FACE_A, r: CAVE_NODES.mouthA.r + 0.6 },
  { x: MOUTH_B.x, y: MOUTH_B.y, z: FACE_B, r: CAVE_NODES.mouthB.r + 0.6 },
];

/** A diver's body this close (m) to the stash or a find takes it. */
export const CAVE_LOOT_REACH = 2.2;
/** How long (ticks at 30 Hz) before the same diver can take the stash or a find again: twenty minutes. */
export const CAVE_LOOT_REFRESH_TICKS = 20 * 60 * 30;
/** The guns the stash's weapon case may hold (one the diver doesn't carry yet), in rooms that hand out guns. */
export const CAVE_CASE_WEAPONS: readonly number[] = [2, 6, 7, 19];
