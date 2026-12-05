import { noise3 } from '../sea-arches';
import { WATER_LEVEL } from '../water';
import { bankNoise } from './cay-bank';

/*
 * The Sunbreak Caves: a small dry cave system in the limestone under Palm Cay's north-east head, where the key stands
 * highest (about 4 m). The rock is only a few metres thick, so the caves are a single storey a little above the sea:
 *
 * - A sea entrance: a notch in the north shore's ironshore, open to the sky, where a boat can lie off and a swimmer
 *   wades up out of the water, leading into the north-shore grotto (a low chamber with a tidal pool on its seaward side).
 * - The skylit chamber: the biggest room, its roof broken through in one place so the sun (or the moon) comes down onto
 *   a pool of sea water, a dry ledge all round it.
 * - A side room with the scavenger cache.
 * - Two dry exits: tunnels whose floors ramp up to the key's surface, the last stretch of each an open-topped cut, one
 *   coming out by the loop trail west of the head and one by it on the head's south side.
 *
 * The caves are a plan of passages and rooms (nodes joined by edges, each with a floor height, a half-width and a
 * headroom), so the void is 2.5D: a floor and a roof over each point of the plan. Where the roof would come within
 * ROOF_MIN of the ground along an entrance's ramp (and under the skylight) the cave is open to the sky; elsewhere the
 * roof is held ROOF_THICK under the ground. Palm Cay's ground (cays.ts) is carved down to the floor where it's open, so
 * the key's heightfield collider follows the cuts; the rest of the cave runs under the ground.
 *
 * Pure and seeded: every client and the server build the same rock. Positions are world (x, y, z); y is up, the sea at
 * WATER_LEVEL, the key's coast at y 0.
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

export const SUNBREAK_NODES = {
  // The sea entrance, from the coast in to the grotto.
  mouth: { x: 1268, z: -424, floor: 0, r: 1.8, head: 2.6 },
  notch: { x: 1263, z: -414, floor: -0.15, r: 1.9, head: 2.7 },
  grotto: { x: 1256, z: -403, floor: -0.3, r: 5.5, head: 3.0 },
  g2: { x: 1258, z: -390, floor: -0.35, r: 1.7, head: 2.6 },
  // The skylit chamber.
  sky: { x: 1262, z: -376, floor: -0.4, r: 7.5, head: 3.6 },
  // The cache room, east.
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
/** Where the scavenger cache stands, against the back of its room. */
export const SUNBREAK_CACHE = { x: 1286.5, z: -394, yaw: -2.3 } as const;
/** The ends of the ways in: the sea notch at the coast and the tops of the two dry exits. */
export const SUNBREAK_ENTRANCES: readonly SunbreakNodeName[] = ['mouth', 'aTop', 'bTop'];

/** The thinnest roof (m of rock over the void) the caves keep; thinner than this and the cave is open to the sky. */
export const ROOF_MIN = 0.55;
/** Where the cave stays roofed, the roof sits at least this far under the ground (a thinner sheet tears in the mesh). */
const ROOF_THICK = 1.0;
/** How far from an entrance's node (m) its ramp may lie open to the sky (the sea entrance is a notch, not a ramp). */
const ENTRANCE_CUT: Record<string, number> = { mouth: 13, aTop: 20, bTop: 20 };

/** Everything the caves touch lies in here (with a margin). */
export const SUNBREAK_BOUNDS = { x0: 1222, x1: 1302, z0: -432, z1: -330, y0: WATER_LEVEL - 1.2, y1: 5 } as const;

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

/** The plan at (x, z): signed distance to the void's wall (negative inside), and the floor and headroom there. */
export interface SunbreakPlan {
  wall: number;
  floor: number;
  head: number;
  /** The local half-width, for the roof's dome. */
  r: number;
}

const SEED = 0x5b12;

/** The plan at (x, z) (see SunbreakPlan). The floor and headroom follow the nearest passage, eased along it. */
export function sunbreakPlan(x: number, z: number): SunbreakPlan {
  let wall = Infinity;
  let best = Infinity;
  let floor = 0;
  let head = 0;
  let r = 1;
  for (const [an, bn] of SUNBREAK_EDGES) {
    const a: SunbreakNode = SUNBREAK_NODES[an];
    const b: SunbreakNode = SUNBREAK_NODES[bn];
    const ex = b.x - a.x;
    const ez = b.z - a.z;
    const t = Math.min(1, Math.max(0, ((x - a.x) * ex + (z - a.z) * ez) / (ex * ex + ez * ez)));
    const d = Math.hypot(x - a.x - ex * t, z - a.z - ez * t);
    // Rooms are round: the passage swells to a room's radius only near it.
    const len = Math.hypot(ex, ez);
    const width = Math.max(Math.min(a.r, b.r), a.r * (1 - smooth(0, a.r / len + 0.15, t)), b.r * smooth(1 - b.r / len - 0.15, 1, t));
    const s = d - width;
    wall = smin(wall, s, 1.6);
    if (s < best) {
      best = s;
      const u = smooth(0, 1, t);
      floor = a.floor + (b.floor - a.floor) * u;
      head = a.head + (b.head - a.head) * u;
      r = width;
    }
  }
  // Knobbly walls, a slightly uneven floor.
  wall += bankNoise(x / 2.3, z / 2.3, SEED) * 0.35 + bankNoise(x / 0.9, z / 0.9, SEED + 1) * 0.12;
  floor += bankNoise(x / 3.1, z / 3.1, SEED + 2) * 0.06;
  for (const p of SUNBREAK_POOLS) {
    const w = 1 - smooth(p.r * 0.45, p.r, Math.hypot(x - p.x, z - p.z));
    if (w > 0) floor += (p.floor - floor) * w;
  }
  return { wall, floor, head, r };
}

/** The roof over (x, z) for the plan there: a low dome, highest over the middle of a passage or room. */
function roofOf(p: SunbreakPlan, x: number, z: number): number {
  const inward = Math.min(1, Math.max(0, -p.wall / Math.max(1, p.r)));
  return p.floor + p.head * (0.52 + 0.48 * Math.sqrt(inward)) + bankNoise(x / 1.7, z / 1.7, SEED + 3) * 0.18;
}

/** Whether the cave lies open to the sky at (x, z) over a void whose roof would be `roof`, the ground there `ground`. */
function openTo(roof: number, ground: number, x: number, z: number): boolean {
  const sky = SUNBREAK_SKYLIGHT;
  if (Math.hypot(x - sky.x, z - sky.z) < sky.r + bankNoise(x / 1.3, z / 1.3, SEED + 4) * 0.5) return true;
  // Thin rock gives way only along the entrances' ramps; anywhere else the roof is held under the ground (ROOF_THICK)
  // rather than leaving stray holes.
  if (!(roof > ground - ROOF_MIN)) return false;
  for (const n of SUNBREAK_ENTRANCES) if (Math.hypot(x - SUNBREAK_NODES[n].x, z - SUNBREAK_NODES[n].z) < (ENTRANCE_CUT[n] ?? 0)) return true;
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

export function sunbreakColumn(x: number, z: number, ground: number): SunbreakColumn {
  if (!nearSunbreak(x, z)) return { inside: false, open: false, floor: 0, roof: 0, wall: Infinity };
  const p = sunbreakPlan(x, z);
  const roof = roofOf(p, x, z);
  const open = p.wall < 0 && openTo(roof, ground, x, z);
  return { inside: p.wall < 0, open, floor: p.floor, roof: open ? Infinity : Math.min(roof, ground - ROOF_THICK), wall: p.wall };
}

/** Palm Cay's ground carved by the caves: down to the floor where they lie open to the sky. */
export function sunbreakCarve(x: number, z: number, ground: number): number {
  if (!nearSunbreak(x, z)) return ground;
  const c = sunbreakColumn(x, z, ground);
  return c.open ? c.floor : ground;
}

/** Whether the caves lie open to the sky at (x, z) (the drawn ground leaves a hole there). */
export function sunbreakOpen(x: number, z: number, ground: number): boolean {
  return nearSunbreak(x, z) && sunbreakColumn(x, z, ground).open;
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
  const g = ground(x, z);
  const c = sunbreakColumn(x, z, g);
  if (c.wall > RIM) return undefined;
  if (!c.inside) return g;
  if (c.open) return c.floor;
  return ref !== undefined && ref < c.roof - 0.9 ? c.floor : g;
}

/** Whether a point is inside the caves' void under the roof (not out under the open sky). */
export function inSunbreak(x: number, y: number, z: number, ground: (x: number, z: number) => number): boolean {
  if (!nearSunbreak(x, z)) return false;
  const c = sunbreakColumn(x, z, ground(x, z));
  return c.inside && !c.open && y > c.floor - 0.6 && y < c.roof;
}

/**
 * How dark it is at (x, z) in the caves (0 out in the open, up to 1 deep in): by the distance to the nearest place open
 * to the sky (the entrances' cuts and the skylight), measured along the plan roughly as the crow flies.
 */
export function sunbreakDark(x: number, z: number, ground: (x: number, z: number) => number): number {
  if (!nearSunbreak(x, z)) return 0;
  const c = sunbreakColumn(x, z, ground(x, z));
  if (!c.inside || c.open) return 0;
  // The distance to the nearest opening's edge: the skylight's rim, or roughly where an entrance's cut gives way to roof.
  const sky = SUNBREAK_SKYLIGHT;
  let near = Math.hypot(x - sky.x, z - sky.z) - sky.r;
  for (const n of SUNBREAK_ENTRANCES) near = Math.min(near, Math.hypot(x - SUNBREAK_NODES[n].x, z - SUNBREAK_NODES[n].z) - 9);
  // Half dark as soon as the roof is overhead (the sky no longer lights it), and black a dozen metres in.
  return 0.5 * smooth(-1, 2, near) + 0.5 * smooth(3, 12, near);
}

/**
 * The caves' rock at (x, y, z), signed (negative inside the stone), against the key's natural ground: everything under
 * the ground that isn't the void. Out of the plan's shell this is just the ground.
 */
export function sunbreakStone(x: number, y: number, z: number, ground: number): number {
  const p = sunbreakPlan(x, z);
  const raw = roofOf(p, x, z);
  const open = openTo(raw, ground, x, z);
  const roof = Math.min(raw, ground - ROOF_THICK);
  const bumps = noise3(x * 0.6, y * 0.6, z * 0.6, SEED + 5) * 0.14;
  const voidD = Math.max(p.wall, p.floor - y, open ? -Infinity : y - roof) + bumps;
  return smax(y - ground, -voidD, 0.35);
}

/** A triangle mesh: positions (x, y, z world) and triangle indices, with which faces are floor (facing up). */
export interface SunbreakMesh {
  positions: Float32Array;
  indices: Uint32Array;
}

/** The cell size (m) of the mesh the physics uses. */
export const SUNBREAK_COLLISION_CELL = 0.6;

/** How far past the void's wall the rock is meshed. */
const SHELL = 3.3;

export interface SunbreakMeshes {
  /** The rock the caves show: walls, roof, floor, and a rim of the key's top round every opening. */
  drawn: SunbreakMesh;
  /** The walls and roof (faces not facing up), for walkers to slide along. */
  walls: SunbreakMesh;
  /** The floor (faces facing up, under the ground), for falls, bodies and things dropped. */
  floor: SunbreakMesh;
}

const meshes = new Map<string, SunbreakMeshes>();

/** How far round an opening (m) the key's top is drawn as a rim, by default. */
export const SUNBREAK_RIM = 3.2;

export function sunbreakMeshReady(cell: number, rimReach = SUNBREAK_RIM): boolean {
  return meshes.has(`${cell}:${rimReach}`);
}

/** The caves' meshes at `cell` (built once and kept, a pure lookup table), over the key's natural ground. */
export function sunbreakMesh(cell: number, ground: (x: number, z: number) => number, rimReach = SUNBREAK_RIM): SunbreakMeshes {
  const cached = meshes.get(`${cell}:${rimReach}`);
  if (cached) return cached;
  const build = sunbreakMeshSteps(cell, ground, rimReach);
  for (;;) {
    const step = build.next();
    if (step.done) return step.value;
  }
}

/**
 * sunbreakMesh a slab at a time. Naive surface nets over the stone, in the shell within SHELL of the void's wall. Faces
 * wind out of the stone. The top of the key is left out but for a rim round each opening (lifted a few centimetres
 * over the ground, so the drawn ground and the rim don't fight).
 */
export function* sunbreakMeshSteps(cell: number, ground: (x: number, z: number) => number, rimReach = SUNBREAK_RIM): Generator<void, SunbreakMeshes> {
  const key = `${cell}:${rimReach}`;
  const cached = meshes.get(key);
  if (cached) return cached;
  const b = SUNBREAK_BOUNDS;
  const nx = Math.ceil((b.x1 - b.x0) / cell) + 1;
  const ny = Math.ceil((b.y1 - b.y0) / cell) + 1;
  const nz = Math.ceil((b.z1 - b.z0) / cell) + 1;
  const at = (i: number, j: number, k: number): number => (k * ny + j) * nx + i;
  const field = new Float32Array(nx * ny * nz).fill(NaN);
  const groundAt = new Float32Array(nx * nz);
  const wallAt = new Float32Array(nx * nz);
  const openNear = new Uint8Array(nx * nz);
  // Far enough out to hold the rim.
  const shell = Math.max(SHELL, rimReach + 2 * cell);
  for (let k = 0; k < nz; k++) {
    const z = b.z0 + k * cell;
    for (let i = 0; i < nx; i++) {
      const x = b.x0 + i * cell;
      const g = ground(x, z);
      groundAt[k * nx + i] = g;
      const p = sunbreakPlan(x, z);
      wallAt[k * nx + i] = p.wall;
      if (p.wall > shell) continue;
      for (let j = 0; j < ny; j++) {
        const y = b.y0 + j * cell;
        if (y > g + 1.2) break;
        field[at(i, j, k)] = sunbreakStone(x, y, z, g);
      }
    }
    yield;
  }
  // Which columns are within reach of an opening (their top is drawn as a rim).
  const reach = Math.ceil(rimReach / cell);
  const isOpen = new Uint8Array(nx * nz);
  for (let k = 0; k < nz; k++) {
    for (let i = 0; i < nx; i++) {
      if (wallAt[k * nx + i]! >= 0) continue;
      const x = b.x0 + i * cell;
      const z = b.z0 + k * cell;
      if (sunbreakColumn(x, z, groundAt[k * nx + i]!).open) isOpen[k * nx + i] = 1;
    }
  }
  for (let k = 0; k < nz; k++) {
    for (let i = 0; i < nx; i++) {
      if (!isOpen[k * nx + i]) continue;
      for (let dk = -reach; dk <= reach; dk++) {
        for (let di = -reach; di <= reach; di++) {
          const [ii, kk] = [i + di, k + dk];
          if (ii >= 0 && kk >= 0 && ii < nx && kk < nz) openNear[kk * nx + ii] = 1;
        }
      }
    }
  }
  yield;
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
    const i = Math.min(nx - 1, Math.max(0, Math.round((x - b.x0) / cell)));
    const k = Math.min(nz - 1, Math.max(0, Math.round((z - b.z0) / cell)));
    const g = groundAt[k * nx + i]!;
    if (y > g - 0.22 && wallAt[k * nx + i]! > -0.2) {
      top[v] = 1;
      // A rim only on land (out over the water the key's ground reads 0, a sheet of stone the sea would hide).
      if (openNear[k * nx + i] && g > 0.02) {
        rim[v] = 1;
        pos[v * 3 + 1] = Math.max(y, ground(x, z)) + 0.04;
      }
    }
  }
  const drawn: number[] = [];
  const walls: number[] = [];
  const floor: number[] = [];
  // Each face is wound out of the stone: the grid edge it crosses says which way that is (from the solid end toward the
  // air), and a triangle facing against it is flipped. (The stone itself can't be probed for it: across the edge of an
  // opening it jumps from roof to open sky between neighbouring columns.)
  // Each face is wound out of the stone: the grid edge its quad crosses says which way that is (from the solid end
  // toward the air), and a quad facing against it (by its diagonals, so both halves of a folded quad agree) is flipped.
  // (The stone itself can't be probed for it: across the edge of an opening it jumps from roof to open sky between
  // neighbouring columns.)
  const tri = (a: number, c: number, d: number) => {
    const [ax, ay, az] = [pos[a * 3]!, pos[a * 3 + 1]!, pos[a * 3 + 2]!];
    const [ux, uy, uz] = [pos[c * 3]! - ax, pos[c * 3 + 1]! - ay, pos[c * 3 + 2]! - az];
    const [vx, vy, vz] = [pos[d * 3]! - ax, pos[d * 3 + 1]! - ay, pos[d * 3 + 2]! - az];
    const [nx2, ny2, nz2] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const len = Math.hypot(nx2, ny2, nz2);
    if (len < 1e-9) return;
    if (top[a] && top[c] && top[d]) {
      if (rim[a] || rim[c] || rim[d]) drawn.push(a, c, d);
      return;
    }
    drawn.push(a, c, d);
    // Whether it faces up (a floor).
    (ny2 / len > 0.55 ? floor : walls).push(a, c, d);
  };
  /** A quad round a grid edge along `axis`, whose low end is solid (`here`) or air. */
  const quad = (a: number, b2: number, c: number, d: number, here: boolean, axis: 0 | 1 | 2) => {
    if (a < 0 || b2 < 0 || c < 0 || d < 0) return;
    const p = (v: number, e: number): number => found[v * 3 + e]!;
    const e1 = [p(c, 0) - p(a, 0), p(c, 1) - p(a, 1), p(c, 2) - p(a, 2)];
    const e2 = [p(d, 0) - p(b2, 0), p(d, 1) - p(b2, 1), p(d, 2) - p(b2, 2)];
    const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    // a, b2, c, d wound with normal n (diagonals a-c and b2-d): keep that order if n points out of the stone.
    if (n[axis]! * (here ? 1 : -1) >= 0) {
      tri(a, b2, c);
      tri(a, c, d);
    } else {
      tri(a, c, b2);
      tri(a, d, c);
    }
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
        if (!Number.isNaN(ux) && here !== solid(ux)) quad(vertexOf[cellAt(i, j - 1, k - 1)]!, vertexOf[cellAt(i, j, k - 1)]!, vertexOf[cellAt(i, j, k)]!, vertexOf[cellAt(i, j - 1, k)]!, here, 0);
        if (!Number.isNaN(uy) && here !== solid(uy)) quad(vertexOf[cellAt(i - 1, j, k - 1)]!, vertexOf[cellAt(i - 1, j, k)]!, vertexOf[cellAt(i, j, k)]!, vertexOf[cellAt(i, j, k - 1)]!, here, 1);
        if (!Number.isNaN(uz) && here !== solid(uz)) quad(vertexOf[cellAt(i - 1, j - 1, k)]!, vertexOf[cellAt(i, j - 1, k)]!, vertexOf[cellAt(i, j, k)]!, vertexOf[cellAt(i - 1, j, k)]!, here, 2);
      }
    }
    yield;
  }
  const done = meshes.get(key);
  if (done) return done;
  const positions = new Float32Array(pos);
  const out: SunbreakMeshes = {
    drawn: { positions, indices: new Uint32Array(drawn) },
    walls: { positions, indices: new Uint32Array(walls) },
    floor: { positions, indices: new Uint32Array(floor) },
  };
  meshes.set(key, out);
  return out;
}

/** Where a player must be to open the cache. */
export const SUNBREAK_CACHE_REACH = 2.2;
