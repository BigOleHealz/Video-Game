import type { StaticBox } from '../casino/geometry';
import { createRng } from '../rng';
import { polygonDistance } from './block';
import { bankNoise } from './cay-bank';
import { ISLA_BUILDINGS, ISLA_OUTLINE, ISLA_ROADS } from './isla-larga';

/**
 * Isla Larga's dressing (#914): what makes the island's town read as a lived-in beach town rather than buildings on a
 * lawn. The beach all round it (umbrella sets, two lifeguard towers, palms, sea grape and dune grass along the top of
 * the sand, boardwalks over it from the street ends), a seaside park on the open ground north of the north street, and
 * between and behind the buildings parking lots, courtyards, hedges, garden walls and shade trees.
 *
 * Pure data and pure functions, so the physics (trunks, walls, towers, benches: world/isla-dressing colliders) and the
 * client (isla-dressing-view.ts) place the same things. Seeded by its own stream, so nothing here moves another
 * module's dice. Everything stands on Isla Larga's flat ground (y = 0) inside its coast.
 */

/** An axis-aligned rectangle in world x/z: west, east, north (-z) and south edges (m). */
export interface IslaRect {
  w: number;
  e: number;
  n: number;
  s: number;
}

/** A row of parking stalls: along `axis` from `from` to `to`, its stalls reaching STALL.depth from the line `at` toward `dir`. */
export interface StallRow {
  axis: 'x' | 'z';
  from: number;
  to: number;
  at: number;
  dir: 1 | -1;
}

/** A parking lot: its asphalt, rows of stalls, the driveway across the sidewalk to its street, planted islands. */
export interface IslaLot extends IslaRect {
  rows: StallRow[];
  apron: IslaRect;
  islands: IslaRect[];
}

/** A painted parking stall: 2.6 m wide, 5 m deep. */
export const STALL = { width: 2.6, depth: 5 } as const;

const rect = (w: number, e: number, n: number, s: number): IslaRect => ({ w, e, n, s });

/**
 * The lots: behind the north downtown row, behind Mercado Isla, beside Isla Mart, at the south-west beach and north of
 * the east flats. Each driveway crosses the sidewalk to its street, clear of the lamps and palms on the curb.
 */
export const ISLA_LOTS: readonly IslaLot[] = [
  {
    ...rect(4709, 4766, -52, -37),
    rows: [
      { axis: 'x', from: 4711, to: 4764, at: -52, dir: 1 },
      { axis: 'x', from: 4711, to: 4764, at: -37, dir: -1 },
    ],
    apron: rect(4766, 4770, -46.5, -42.5),
    islands: [],
  },
  {
    ...rect(4689, 4724, 19, 35),
    rows: [
      { axis: 'x', from: 4692, to: 4722, at: 19, dir: 1 },
      { axis: 'x', from: 4692, to: 4722, at: 35, dir: -1 },
    ],
    apron: rect(4685, 4689, 24.5, 29.5),
    islands: [],
  },
  {
    ...rect(4609, 4636, 9.5, 33),
    rows: [
      { axis: 'x', from: 4611, to: 4634, at: 9.5, dir: 1 },
      { axis: 'x', from: 4611, to: 4634, at: 33, dir: -1 },
    ],
    apron: rect(4613, 4619, 3.1, 9.5),
    islands: [rect(4613, 4632, 20, 22.5)],
  },
  {
    ...rect(4638, 4671, 56, 80),
    rows: [
      { axis: 'z', from: 58, to: 78, at: 4638, dir: 1 },
      { axis: 'z', from: 60, to: 76, at: 4654.5, dir: -1 },
      { axis: 'z', from: 60, to: 76, at: 4654.5, dir: 1 },
      { axis: 'z', from: 58, to: 78, at: 4671, dir: -1 },
    ],
    apron: rect(4671, 4675, 58, 63),
    islands: [],
  },
  {
    ...rect(4786, 4812, -76, -50),
    rows: [
      { axis: 'z', from: -74, to: -52, at: 4786, dir: 1 },
      { axis: 'z', from: -74, to: -52, at: 4812, dir: -1 },
    ],
    apron: rect(4780, 4786, -70.5, -65.5),
    islands: [rect(4797.5, 4800.5, -73, -53)],
  },
];

/** The stalls of a row: each stall's centre and the way its car points (radians about +Y, the stall's depth). */
export function stalls(row: StallRow): { x: number; z: number; yaw: number }[] {
  const n = Math.floor((row.to - row.from) / STALL.width);
  const start = (row.from + row.to) / 2 - (n * STALL.width) / 2 + STALL.width / 2;
  const mid = row.at + (row.dir * STALL.depth) / 2;
  return Array.from({ length: n }, (_, i) => {
    const t = start + i * STALL.width;
    return row.axis === 'x' ? { x: t, z: mid, yaw: row.dir > 0 ? Math.PI : 0 } : { x: mid, z: t, yaw: row.dir > 0 ? -Math.PI / 2 : Math.PI / 2 };
  });
}

/** A walk: a polyline `width` wide, paved, or timber boards (`deck`: a beach access over the dune and the sand). */
export interface IslaWalk {
  points: readonly (readonly [number, number])[];
  width: number;
  deck?: boolean;
}

/** The north park's loop walk round its central lawn: an ellipse, centre and radii. */
export const PARK_LOOP = { x: 4727, z: -114, rx: 39, rz: 17 } as const;
const loopPoints = (): [number, number][] =>
  Array.from({ length: 33 }, (_, i) => {
    const a = (i / 32) * Math.PI * 2;
    return [PARK_LOOP.x + Math.cos(a) * PARK_LOOP.rx, PARK_LOOP.z + Math.sin(a) * PARK_LOOP.rz];
  });

/**
 * Walks and boardwalks: the park's loop and the walks into it from the north street and the avenues' ends; and from
 * every street end that faces the sea a walk to the top of the beach and a boardwalk over the sand.
 */
export const ISLA_WALKS: readonly IslaWalk[] = [
  { points: loopPoints(), width: 2.6 },
  // Into the park from the north street's middle, on to the beach.
  { points: [[4727, -83], [4727, -97]], width: 3.2 },
  { points: [[4727, -131], [4727, -142]], width: 3.2 },
  { points: [[4727, -142], [4727, -158]], width: 2.6, deck: true },
  // From the avenues' north ends.
  { points: [[4680, -83], [4684, -100], [4691, -107]], width: 2.4 },
  { points: [[4775, -83], [4772, -100], [4763, -107]], width: 2.4 },
  { points: [[4775, -83], [4782, -100], [4787, -118], [4789, -128]], width: 2.4 },
  { points: [[4789, -128], [4790, -137]], width: 2.4, deck: true },
  // The boulevard's east end: past the plaza to the east beach.
  { points: [[4802, -9], [4828, -9]], width: 3.2 },
  { points: [[4828, -9], [4839, -9]], width: 3, deck: true },
  // The avenues' south ends, to the south beach.
  { points: [[4680, 68], [4680, 100], [4676, 116], [4677, 125]], width: 2.4 },
  { points: [[4677, 125], [4677, 134]], width: 2.4, deck: true },
  { points: [[4775, 68], [4775, 100], [4779, 120], [4779, 134]], width: 2.4 },
  { points: [[4779, 134], [4779, 145]], width: 2.4, deck: true },
];

/** Paved courts and plazas: the gateway tower's forecourt, the boulevard's east end, the downtown courtyards, patios. */
export const ISLA_PAVING: readonly IslaRect[] = [
  // The tower's forecourt (round the tower, out to the avenue's sidewalk and the boulevard's).
  rect(4636, 4672, -52, -24.1),
  // The boulevard's end on the east beach.
  rect(4780, 4802, -24.1, 6.1),
  // Isla Mart's side court, between the shop and the west avenue.
  rect(4662, 4672, 6.1, 31),
  // The north block's courtyard between the flats and the shops behind.
  rect(4718, 4734, -66.5, -53),
  // The alleys between the north row's buildings.
  rect(4705, 4707, -42, -24.1),
  rect(4727, 4731, -36.5, -24.1),
  rect(4745, 4751, -36.5, -24.1),
  // The south block's garden court behind the flats and shops.
  rect(4742, 4766, 18, 33),
  // The houses' back patios.
  rect(4693, 4707, 87, 92),
  rect(4717.5, 4730.5, 87, 92),
  rect(4741, 4755, 87, 92),
];

/** Concrete: the houses' driveways and front walks, and the pocket park's walks south of the flats. */
export const ISLA_DRIVES: readonly IslaRect[] = [
  rect(4708, 4711.5, 68, 87),
  rect(4731.5, 4735, 68, 87),
  rect(4755.5, 4759, 68, 87),
  rect(4699.25, 4700.75, 68, 75),
  rect(4723.25, 4724.75, 68, 75),
  rect(4747.25, 4748.75, 68, 75),
  // The pocket park between the south flats and the house on the corner: a walk from the street to its seats.
  rect(4728.5, 4730.5, 30, 52),
  rect(4718, 4741, 37, 39),
];

/** A garden wall (stucco, coped) or a timber fence, from (x0, z0) to (x1, z1), `height` tall. */
export interface IslaWall {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  height: number;
  fence?: boolean;
}

/** Wall thickness (m). */
export const WALL_THICK = 0.25;

/**
 * The houses' garden walls: along their property lines from the back of the house to the back wall, the back wall with
 * a gate gap behind each house onto the dune, and round the corner house's yard. Timber fences between neighbours.
 */
export const ISLA_WALLS: readonly IslaWall[] = [
  { x0: 4689, z0: 76, x1: 4689, z1: 112, height: 1.8 },
  { x0: 4712, z0: 87, x1: 4712, z1: 112, height: 1.8, fence: true },
  { x0: 4736, z0: 87, x1: 4736, z1: 112, height: 1.8, fence: true },
  { x0: 4760, z0: 76, x1: 4760, z1: 112, height: 1.8 },
  // The back wall, a gate gap behind each house.
  { x0: 4689, z0: 112, x1: 4699, z1: 112, height: 1.8 },
  { x0: 4701.2, z0: 112, x1: 4723, z1: 112, height: 1.8 },
  { x0: 4725.2, z0: 112, x1: 4747, z1: 112, height: 1.8 },
  { x0: 4749.2, z0: 112, x1: 4760, z1: 112, height: 1.8 },
  // The corner house on the south block: its yard walled behind and beside it.
  { x0: 4743, z0: 34, x1: 4766.5, z1: 34, height: 1.6 },
  { x0: 4743, z0: 34, x1: 4743, z1: 38, height: 1.6 },
];

/** A low hedge (clipped shrubs), planted along a line. */
export interface IslaHedge {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export const ISLA_HEDGES: readonly IslaHedge[] = [
  // Round the lots, between the asphalt and the sidewalk or the buildings.
  { x0: 4709, z0: -36.2, x1: 4730, z1: -36.2 },
  { x0: 4766.5, z0: -52, x1: 4766.5, z1: -47.5 },
  { x0: 4766.5, z0: -41.5, x1: 4766.5, z1: -37 },
  { x0: 4688.4, z0: 19, x1: 4688.4, z1: 23.5 },
  { x0: 4688.4, z0: 30.5, x1: 4688.4, z1: 35 },
  { x0: 4637, z0: 9.5, x1: 4637, z1: 33 },
  { x0: 4609, z0: 34, x1: 4636, z1: 34 },
  { x0: 4620, z0: 7.2, x1: 4636, z1: 7.2 },
  { x0: 4671.5, z0: 64, x1: 4671.5, z1: 80 },
  { x0: 4638, z0: 81, x1: 4671, z1: 81 },
  { x0: 4785, z0: -77, x1: 4812, z1: -77 },
  { x0: 4784.2, z0: -64.5, x1: 4784.2, z1: -50 },
  // The houses' front gardens, along the sidewalk, gaps for the drives and walks.
  { x0: 4690, z0: 69, x1: 4698.8, z1: 69 },
  { x0: 4701.2, z0: 69, x1: 4707.5, z1: 69 },
  { x0: 4712.5, z0: 69, x1: 4722.8, z1: 69 },
  { x0: 4725.2, z0: 69, x1: 4731, z1: 69 },
  { x0: 4736.5, z0: 69, x1: 4746.8, z1: 69 },
  { x0: 4749.2, z0: 69, x1: 4755, z1: 69 },
  // The north row's strips along the avenues and between the flats and the shops.
  { x0: 4689, z0: -66, x1: 4689, z1: -44 },
  { x0: 4766, z0: -66, x1: 4766, z1: -54 },
  { x0: 4708, z0: -34.3, x1: 4726, z1: -34.3 },
  // The courtyards' edges.
  { x0: 4742, z0: 34, x1: 4742, z1: 18 },
  { x0: 4766.2, z0: 35, x1: 4766.2, z1: 51.5 },
  { x0: 4718, z0: 51.5, x1: 4728, z1: 51.5 },
  { x0: 4731, z0: 51.5, x1: 4741, z1: 51.5 },
  // The gateway beds along the boulevard where the highway comes ashore.
  { x0: 4612, z0: -25.5, x1: 4635, z1: -25.5 },
  { x0: 4612, z0: 7.4, x1: 4612.5, z1: 7.4 },
];

/** Lamp posts along the park's walks and at the beach accesses: 4 m, a lantern on top (lit by its own glow, no light). */
export const PARK_LAMP_HEIGHT = 4;
export const ISLA_LAMPS: readonly (readonly [x: number, z: number])[] = [
  ...Array.from({ length: 12 }, (_, i) => {
    const a = ((i + 0.5) / 12) * Math.PI * 2;
    return [PARK_LOOP.x + Math.cos(a) * (PARK_LOOP.rx - 2), PARK_LOOP.z + Math.sin(a) * (PARK_LOOP.rz - 2)] as const;
  }),
  [4729.4, -90], [4729.4, -137], [4686.5, -98], [4770.5, -98], [4785.5, -110], [4778, -88],
  [4808, -11.4], [4822, -11.4], [4682.4, 85], [4682.4, 108], [4777.4, 85], [4781.4, 115],
];

/** A park shelter: a timber-framed roof on four posts over two picnic tables, `w` along its yaw's x. */
export interface IslaShelter {
  x: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
}
export const SHELTER_HEIGHT = 2.7;
export const ISLA_SHELTERS: readonly IslaShelter[] = [
  { x: 4755, z: -114, yaw: 0, w: 7, d: 5 },
  { x: 4672, z: -122, yaw: 0.35, w: 7, d: 5 },
];

/** The park's playground, on a sand pad: a slide tower, a swing frame and a climbing frame. */
export const PLAYGROUND = { x: 4701, z: -114, w: 15, d: 11 } as const;

/** A lifeguard tower: a hut on stilts with a ramp down the back, its front (local +z) facing the sea. */
export interface LifeguardTower {
  x: number;
  z: number;
  yaw: number;
  colour: number;
}
/** The hut's floor height, its plan and the post spread (m). */
export const LIFEGUARD_TOWER = { floor: 2.1, hut: 2.6, hutHeight: 2.3, posts: 2.2 } as const;

/** A beach umbrella with two loungers either side of it, their feet toward the sea. */
export interface IslaSunbed {
  x: number;
  z: number;
  /** Canopy colour index. */
  colour: number;
  /** The loungers' turn: local +x (their feet) toward the sea. */
  yaw: number;
}

/** A palm: leaning `lean` radians toward `leanYaw` (seaward on the beach), scale of the 7 m street palm. */
export interface IslaPalm {
  x: number;
  z: number;
  yaw: number;
  scale: number;
  lean: number;
  leanYaw: number;
}

/** A shade tree (a live oak), scale of the 6.7 m model. */
export interface IslaTree {
  x: number;
  z: number;
  yaw: number;
  scale: number;
}

/** A sea grape thicket (one of the four scrub cards), `tint` 0 green to 1 dry. */
export interface IslaScrub {
  x: number;
  z: number;
  yaw: number;
  scale: number;
  kind: number;
  tint: number;
}

/** A small plant: `kind` names the park model (ixora, hibiscus, sago, bromeliad, elephant-ear). */
export interface IslaPlant {
  kind: PlantKind;
  x: number;
  z: number;
  yaw: number;
  scale: number;
}
export type PlantKind = 'ixora' | 'hibiscus' | 'sago' | 'bromeliad' | 'elephant-ear';

/** A seat or table: a bench (1.8 m), a bin, a picnic table. */
export interface IslaSeat {
  x: number;
  z: number;
  yaw: number;
}

export interface IslaDressing {
  sunbeds: IslaSunbed[];
  towers: LifeguardTower[];
  palms: IslaPalm[];
  trees: IslaTree[];
  scrub: IslaScrub[];
  grass: { x: number; z: number; yaw: number; scale: number }[];
  plants: IslaPlant[];
  benches: IslaSeat[];
  bins: IslaSeat[];
  tables: IslaSeat[];
}

/** Trunk colliders' radius and height at scale 1: the palm's and the oak's (m). */
export const ISLA_PALM_TRUNK = { r: 0.22, h: 6 } as const;
export const ISLA_OAK_TRUNK = { r: 0.32, h: 3 } as const;
/** A bench's and a picnic table's footprint and height (m). */
export const ISLA_BENCH = { length: 1.8, depth: 0.6, height: 0.85 } as const;
export const ISLA_PICNIC = { length: 1.9, depth: 1.6, height: 0.76 } as const;

// ---------------------------------------------------------------------------------------------------------------
// The coast

/** How far inland of the coast (m): negative out over the beach's slope. */
export function islaInland(x: number, z: number): number {
  return -polygonDistance(ISLA_OUTLINE, x, z);
}

interface Station {
  x: number;
  z: number;
  /** Outward normal (to the sea). */
  nx: number;
  nz: number;
  s: number;
}

/** The coast as stations with smoothed outward normals and their distance along it. */
function coastStations(): Station[] {
  const ring = ISLA_OUTLINE;
  const n = ring.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[(i + 1) % n]!;
    area += ax * bz - bx * az;
  }
  const sign = area > 0 ? -1 : 1;
  const edge = ring.map((a, i) => {
    const b = ring[(i + 1) % n]!;
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const len = Math.hypot(dx, dz) || 1;
    return [(sign * -dz) / len, (sign * dx) / len] as const;
  });
  let s = 0;
  return ring.map(([x, z], i) => {
    let [nx, nz] = [0, 0];
    for (let k = -3; k < 3; k++) {
      const e = edge[(i + k + n) % n]!;
      nx += e[0];
      nz += e[1];
    }
    const len = Math.hypot(nx, nz) || 1;
    if (i > 0) s += Math.hypot(x - ring[i - 1]![0], z - ring[i - 1]![1]);
    return { x, z, nx: nx / len, nz: nz / len, s };
  });
}

const STATIONS = coastStations();
const COAST_LENGTH = STATIONS[STATIONS.length - 1]!.s + Math.hypot(STATIONS[0]!.x - STATIONS[STATIONS.length - 1]!.x, STATIONS[0]!.z - STATIONS[STATIONS.length - 1]!.z);

/** The coast at distance `s` along it (wrapping), with its outward normal. */
function coastAt(s: number): { x: number; z: number; nx: number; nz: number } {
  const t = ((s % COAST_LENGTH) + COAST_LENGTH) % COAST_LENGTH;
  let i = 0;
  while (i + 1 < STATIONS.length && STATIONS[i + 1]!.s <= t) i++;
  const a = STATIONS[i]!;
  const b = STATIONS[(i + 1) % STATIONS.length]!;
  const span = (i + 1 < STATIONS.length ? b.s : COAST_LENGTH) - a.s;
  const f = span > 0 ? (t - a.s) / span : 0;
  const nx = a.nx + (b.nx - a.nx) * f;
  const nz = a.nz + (b.nz - a.nz) * f;
  const len = Math.hypot(nx, nz) || 1;
  return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, nx: nx / len, nz: nz / len };
}

/** Distance along the coast of the station nearest (x, z). */
function nearestS(x: number, z: number): number {
  let best = Infinity;
  let at = 0;
  for (const st of STATIONS) {
    const d = (st.x - x) ** 2 + (st.z - z) ** 2;
    if (d < best) {
      best = d;
      at = st.s;
    }
  }
  return at;
}

// ---------------------------------------------------------------------------------------------------------------
// What's kept clear

const ROAD_PAD = 3;
function onRoad(x: number, z: number, pad: number): boolean {
  return ISLA_ROADS.some((r) => {
    const [across, along] = r.axis === 'ns' ? [x - r.at, z] : [z - r.at, x];
    return Math.abs(across) < r.width / 2 + ROAD_PAD + pad && along > r.from - pad && along < r.to + pad;
  });
}
const inRect = (r: IslaRect, x: number, z: number, pad: number): boolean => x > r.w - pad && x < r.e + pad && z > r.n - pad && z < r.s + pad;
function segmentDistance(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const [ex, ez] = [bx - ax, bz - az];
  const len2 = ex * ex + ez * ez;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / len2)) : 0;
  return Math.hypot(x - (ax + ex * t), z - (az + ez * t));
}
function onWalk(x: number, z: number, pad: number): boolean {
  return ISLA_WALKS.some((w) => {
    for (let i = 1; i < w.points.length; i++) {
      const [a, b] = [w.points[i - 1]!, w.points[i]!];
      if (segmentDistance(x, z, a[0], a[1], b[0], b[1]) < w.width / 2 + pad) return true;
    }
    return false;
  });
}

/** The things that stand on the ground as solids (shelters, the playground, towers), as rectangles to keep plants off. */
function solidRects(towers: readonly LifeguardTower[]): IslaRect[] {
  const out: IslaRect[] = ISLA_SHELTERS.map((s) => {
    const r = Math.hypot(s.w, s.d) / 2;
    return rect(s.x - r, s.x + r, s.z - r, s.z + r);
  });
  out.push(rect(PLAYGROUND.x - PLAYGROUND.w / 2, PLAYGROUND.x + PLAYGROUND.w / 2, PLAYGROUND.z - PLAYGROUND.d / 2, PLAYGROUND.z + PLAYGROUND.d / 2));
  for (const t of towers) out.push(rect(t.x - 3.5, t.x + 3.5, t.z - 3.5, t.z + 3.5));
  for (const [x, z] of ISLA_LAMPS) out.push(rect(x - 0.5, x + 0.5, z - 0.5, z + 0.5));
  return out;
}

/** Where the highway comes ashore (its viaduct's foot and the boulevard's first metres): kept bare. */
const LANDING = rect(4590, 4612, -30, 12);

/**
 * Whether (x, z) is clear ground for something `pad` metres round: on the island at least `inland` metres from the
 * coast, and off the buildings, streets and sidewalks, lots, walks, paving, drives, walls and the furniture's solids.
 */
export function islaClear(x: number, z: number, pad: number, inland: number, towers: readonly LifeguardTower[] = TOWERS): boolean {
  if (inRect(LANDING, x, z, pad)) return false;
  if (ISLA_BUILDINGS.some((b) => Math.abs(x - b.x) < b.w / 2 + pad && Math.abs(z - b.z) < b.d / 2 + pad)) return false;
  if (onRoad(x, z, pad)) return false;
  if (ISLA_LOTS.some((l) => inRect(l, x, z, pad) || inRect(l.apron, x, z, pad))) return false;
  if (ISLA_PAVING.some((r) => inRect(r, x, z, pad)) || ISLA_DRIVES.some((r) => inRect(r, x, z, pad))) return false;
  if (onWalk(x, z, pad)) return false;
  if (ISLA_WALLS.some((w) => segmentDistance(x, z, w.x0, w.z0, w.x1, w.z1) < WALL_THICK / 2 + pad)) return false;
  if (islaInland(x, z) < inland) return false;
  return !(towers === TOWERS ? TOWER_SOLIDS : solidRects(towers)).some((r) => inRect(r, x, z, pad));
}

// ---------------------------------------------------------------------------------------------------------------
// The plan

/** The lifeguard towers: one on the north beach below the park, one on the south beach below the houses. */
const TOWER_SITES: readonly (readonly [x: number, z: number, colour: number])[] = [
  [4748, -158, 0],
  [4727, 152, 1],
];
/** Where each tower stands: 4.5 m in from the coast, facing out. */
function towerAt([x, z, colour]: readonly [number, number, number]): LifeguardTower {
  const c = coastAt(nearestS(x, z));
  return { x: c.x - c.nx * 4.5, z: c.z - c.nz * 4.5, yaw: Math.atan2(c.nx, c.nz), colour };
}
const TOWERS: readonly LifeguardTower[] = TOWER_SITES.map(towerAt);
const TOWER_SOLIDS: readonly IslaRect[] = solidRects(TOWERS);

/** Umbrella clusters: near a point on the coast, `sets` of them in up to two rows along the shore. */
const SUNBED_CLUSTERS: readonly (readonly [x: number, z: number, sets: number])[] = [
  [4706, -153, 7],
  [4768, -150, 6],
  [4812, -123, 4],
  [4838, -32, 5],
  [4838, 14, 6],
  [4826, 82, 3],
  [4700, 144, 7],
  [4756, 147, 6],
  [4803, 141, 4],
  [4640, 126, 4],
  [4604, 58, 3],
  [4612, -68, 3],
];
/** Sets along the shore (m) and the two rows' depths in from the coast (m). */
const SET_STEP = 5.4;
const ROW_DEPTH = [2.6, 6.2] as const;

/** Thicket and grove zones behind the beach where sea grape, palms and the odd oak grow wild (density 0..1). */
const GROVES: readonly (IslaRect & { fill: number; open?: number })[] = [
  // North-west of the park, round the tower's flats.
  { ...rect(4610, 4664, -152, -70), fill: 0.95, open: -0.2 },
  { ...rect(4604, 4636, -70, -27), fill: 0.9, open: -0.25 },
  // North-east of the park and round the east lot.
  { ...rect(4792, 4834, -142, -78), fill: 0.85 },
  { ...rect(4812, 4840, -78, -28), fill: 0.6 },
  // The east shore south of the boulevard's end and round the shops.
  { ...rect(4802, 4842, 6, 70), fill: 0.6 },
  { ...rect(4783, 4802, 25, 52), fill: 0.45 },
  // The south-west: behind the beach lot and down to the beach.
  { ...rect(4602, 4637, 35, 126), fill: 0.75 },
  { ...rect(4637, 4690, 82, 140), fill: 0.7 },
  // The south-east, past the houses.
  { ...rect(4760, 4830, 66, 150), fill: 0.75 },
  // Behind the houses' back walls, over the dune.
  { ...rect(4689, 4760, 113, 150), fill: 0.9, open: -0.4 },
];

/** Planted beds on what would be bare lawn between buildings. */
const GARDEN_BEDS: readonly IslaRect[] = [
  rect(4639, 4661, 21, 31),
  rect(4652, 4670, 48, 52),
  rect(4614, 4635, -52, -29),
  rect(4708, 4726, -42, -37),
  rect(4718, 4741, 27, 36),
  rect(4783, 4800, 25, 33),
];

/** Shade trees placed by hand: the park's, the courtyards', the gardens', in the lots' islands and along the avenues. */
const OAKS: readonly (readonly [x: number, z: number, scale: number])[] = [
  // The park: round the lawn, by the playground and the shelters.
  [4712, -100, 1.35], [4744, -99, 1.25], [4705, -128, 1.3], [4752, -131, 1.4], [4728, -122, 1.5], [4690, -96, 1.2],
  [4765, -95, 1.2], [4684, -133, 1.3], [4771, -128, 1.25], [4716, -139, 1.1], [4740, -140, 1.15],
  // The north block: the courtyard, the strips along the avenues.
  [4726, -60, 1.1], [4691.5, -60, 0.9], [4691.5, -48, 0.9], [4762, -60, 0.95],
  // The south block: the garden court, the pocket park, the corner house's yard.
  [4748, 25, 1.05], [4760, 28, 0.95], [4722, 33, 1.0], [4736, 46, 1.05], [4722, 46, 0.9], [4762, 41, 1.0],
  // The west strip: round the flats and the mart.
  [4645, -64, 1.0], [4643, 38, 1.0], [4646, 52, 1.05], [4650, 26, 0.9],
  // The houses' back gardens.
  [4694, 104, 1.15], [4720, 106, 1.1], [4752, 103, 1.2],
];

/** Palms placed by hand: the gateway's, round the plazas, in the lots' islands, in the gardens. */
const PALMS: readonly (readonly [x: number, z: number, scale: number])[] = [
  // The tower's forecourt.
  [4639, -49, 1.35], [4639, -30, 1.3], [4661, -49, 1.4], [4669, -40, 1.25],
  // The boulevard's east end.
  [4785.5, -19, 1.3], [4785.5, 1, 1.35], [4799, -19, 1.45], [4799, 1, 1.4],
  // Isla Mart's side court.
  [4667, 13, 1.3], [4667, 25, 1.45],
  // The lots' islands.
  [4617, 21.25, 1.25], [4624, 21.25, 1.4], [4631, 21.25, 1.3], [4799, -70, 1.3], [4799, -62, 1.45], [4799, -55, 1.35],
  // The houses' gardens, front and back.
  [4705, 72.5, 1.3], [4716, 72.5, 1.2], [4740, 72.5, 1.35], [4708, 108, 1.4], [4733, 108, 1.3], [4741, 106, 1.45],
  // The park, in clumps.
  [4700, -95, 1.5], [4703, -93, 1.3], [4757, -96, 1.45], [4760, -94, 1.6], [4727, -136, 1.4], [4731, -138, 1.55],
  [4724, -137.5, 1.25], [4688, -118, 1.4], [4766, -110, 1.35],
];

/**
 * The whole plan, deterministic: the hand-placed pieces above, then umbrella sets, the dune's scrub and grass and the
 * groves' thickets, palms and oaks from the island's own seeded stream.
 */
export function islaDressing(): IslaDressing {
  const rng = createRng(0x15_1a_d2);
  const towers = [...TOWERS];
  const out: IslaDressing = { sunbeds: [], towers, palms: [], trees: [], scrub: [], grass: [], plants: [], benches: [], bins: [], tables: [] };

  // Umbrella sets along the shore, two rows, gaps here and there.
  for (const [x, z, sets] of SUNBED_CLUSTERS) {
    const s0 = nearestS(x, z) - ((sets - 1) * SET_STEP) / 2;
    for (let i = 0; i < sets; i++) {
      for (let row = 0; row < 2; row++) {
        if (rng.next() < (row ? 0.45 : 0.15)) continue;
        const c = coastAt(s0 + i * SET_STEP + (row ? SET_STEP / 2 : 0) + (rng.next() - 0.5) * 0.8);
        const d = ROW_DEPTH[row]! + (rng.next() - 0.5) * 0.5;
        const p = { x: c.x - c.nx * d, z: c.z - c.nz * d };
        if (towers.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < 7) || onWalk(p.x, p.z, 2.2)) continue;
        out.sunbeds.push({ ...p, colour: rng.int(0, 4), yaw: Math.atan2(-c.nz, c.nx) + (rng.next() - 0.5) * 0.15 });
      }
    }
  }
  const nearSunbed = (x: number, z: number, r: number) => out.sunbeds.some((b) => Math.hypot(b.x - x, b.z - z) < r);

  // Hand-placed trees.
  for (const [x, z, scale] of OAKS) out.trees.push({ x, z, yaw: rng.next() * Math.PI * 2, scale });
  for (const [x, z, scale] of PALMS) out.palms.push({ x, z, yaw: rng.next() * Math.PI * 2, scale, lean: 0.02 + rng.next() * 0.05, leanYaw: rng.next() * Math.PI * 2 });
  const nearTree = (x: number, z: number, r: number) => out.trees.some((t) => Math.hypot(t.x - x, t.z - z) < r * t.scale) || out.palms.some((p) => Math.hypot(p.x - x, p.z - z) < r * 0.6);

  // Round the coast: palms on the back of the beach, leaning out; sea grape along the top of the sand; dune grass on it.
  for (let s = 0; s < COAST_LENGTH; s += 2.2) {
    const c = coastAt(s);
    const seaYaw = Math.atan2(c.nx, c.nz);
    const at = (d: number) => [c.x - c.nx * d, c.z - c.nz * d] as const;
    // Sea grape thickets in runs along the dune line, gaps where the noise opens them.
    const gap = bankNoise(s / 22, 0.5, 71);
    if (gap > -0.25 && rng.next() < 0.75) {
      const [x, z] = at(9.5 + rng.next() * 4.5);
      if (islaClear(x, z, 1.4, 8.5, towers) && !nearSunbed(x, z, 4)) out.scrub.push({ x, z, yaw: rng.next() * Math.PI * 2, scale: 0.42 + rng.next() * 0.28, kind: rng.int(0, 4), tint: rng.next() * 0.35 });
    }
    // Dune grass in patches on the sand in front of it.
    if (gap > -0.45 && rng.next() < 0.7) {
      const n = 2 + rng.int(0, 4);
      for (let k = 0; k < n; k++) {
        const [x, z] = at(6.5 + rng.next() * 3);
        const [gx, gz] = [x + (rng.next() - 0.5) * 2, z + (rng.next() - 0.5) * 2];
        if (islaClear(gx, gz, 0.6, 5, towers) && !nearSunbed(gx, gz, 3.2)) out.grass.push({ x: gx, z: gz, yaw: rng.next() * Math.PI * 2, scale: 0.8 + rng.next() * 0.5 });
      }
    }
    // Coconut palms in loose clumps at the back of the beach, leaning out over the sand.
    if (bankNoise(s / 30, 2.5, 72) > 0.05 && rng.next() < 0.3) {
      const [x, z] = at(6 + rng.next() * 6);
      if (islaClear(x, z, 1.2, 5, towers) && !nearSunbed(x, z, 2.6) && !nearTree(x, z, 3.2)) {
        out.palms.push({ x, z, yaw: rng.next() * Math.PI * 2, scale: 1.1 + rng.next() * 0.55, lean: 0.08 + rng.next() * 0.22, leanYaw: seaYaw + (rng.next() - 0.5) * 0.8 });
      }
    }
  }

  // The groves: thickets with clearings, palms and the odd oak among them.
  for (const g of GROVES) {
    const step = 3.4;
    for (let x = g.w + step / 2; x < g.e; x += step) {
      for (let z = g.n + step / 2; z < g.s; z += step) {
        const [px, pz] = [x + (rng.next() - 0.5) * step * 0.9, z + (rng.next() - 0.5) * step * 0.9];
        const roll = rng.next();
        const open = bankNoise(px / 26, pz / 26, 73) * 0.7 + bankNoise(px / 9, pz / 9, 74) * 0.3;
        // Thickets where the noise is high, open ground with the odd palm or oak between them.
        const thicket = open > (g.open ?? -0.05);
        if (roll > g.fill) continue;
        const kind = thicket ? rng.next() : rng.next() * 0.7;
        if (kind < 0.07) {
          if (islaClear(px, pz, 2.2, 10) && !nearTree(px, pz, 4.5)) out.palms.push({ x: px, z: pz, yaw: rng.next() * Math.PI * 2, scale: 1.0 + rng.next() * 0.6, lean: 0.03 + rng.next() * 0.12, leanYaw: rng.next() * Math.PI * 2 });
        } else if (kind < 0.1) {
          if (islaClear(px, pz, 3, 14) && !nearTree(px, pz, 6)) out.trees.push({ x: px, z: pz, yaw: rng.next() * Math.PI * 2, scale: 0.95 + rng.next() * 0.45 });
        } else if (thicket && islaClear(px, pz, 1.6, 11) && !nearTree(px, pz, 2.4)) {
          out.scrub.push({ x: px, z: pz, yaw: rng.next() * Math.PI * 2, scale: 0.6 + rng.next() * 0.4 + open * 0.3, kind: rng.int(0, 4), tint: rng.next() * 0.25 });
        }
      }
    }
  }

  // Hedges: clipped ixora, about 1.15 m apart (each a big shrub).
  for (const h of ISLA_HEDGES) {
    const len = Math.hypot(h.x1 - h.x0, h.z1 - h.z0);
    const n = Math.max(1, Math.round(len / 1.15));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      out.plants.push({ kind: 'ixora', x: h.x0 + (h.x1 - h.x0) * t + (rng.next() - 0.5) * 0.15, z: h.z0 + (h.z1 - h.z0) * t + (rng.next() - 0.5) * 0.15, yaw: rng.next() * Math.PI * 2, scale: 1.45 + rng.next() * 0.3 });
    }
  }
  // Flower beds: along the garden walls, at the forecourt's palms, round the park's shelters and the courtyards.
  const bed = (kind: PlantKind, x: number, z: number, scale = 1) => out.plants.push({ kind, x, z, yaw: rng.next() * Math.PI * 2, scale: scale * (0.85 + rng.next() * 0.3) });
  for (const w of ISLA_WALLS) {
    if (w.fence) continue;
    const len = Math.hypot(w.x1 - w.x0, w.z1 - w.z0);
    const [ux, uz] = [(w.x1 - w.x0) / len, (w.z1 - w.z0) / len];
    for (let t = 1.2; t < len - 1; t += 2.4) {
      // The bed on the garden's side (inside the houses' lots: toward their middle).
      for (const side of [-1, 1]) {
        const [x, z] = [w.x0 + ux * t - uz * side * 0.9, w.z0 + uz * t + ux * side * 0.9];
        const inYard = (x > 4689 && x < 4760 && z > 87 && z < 112) || (x > 4743 && x < 4766 && z > 34 && z < 52);
        if (!inYard || !islaClear(x, z, 0.4, 10)) continue;
        bed(rng.next() < 0.6 ? 'hibiscus' : 'elephant-ear', x, z, 1.1);
      }
    }
  }
  for (const p of PALMS.slice(0, 8)) for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    bed('bromeliad', p[0] + Math.cos(a) * 1.1, p[1] + Math.sin(a) * 1.1);
  }
  for (const s of ISLA_SHELTERS) for (const [dx, dz] of [[-4.6, -3.2], [4.6, -3.2], [-4.6, 3.2], [4.6, 3.2]] as const) bed('sago', s.x + dx, s.z + dz, 1.1);
  for (const [x, z] of [[4719.5, -65], [4732.5, -65], [4719.5, -54.5], [4732.5, -54.5], [4743.5, 19.5], [4764.5, 19.5], [4743.5, 31.5], [4764.5, 31.5]] as const) {
    bed('sago', x, z, 0.9);
    bed('bromeliad', x + 0.9, z);
    bed('bromeliad', x - 0.9, z);
  }
  // Shrub beds in drifts on the leftover lawns: behind Isla Mart, before the west flats, round the tower's forecourt.
  for (const r of GARDEN_BEDS) {
    for (let x = r.w + 1; x < r.e; x += 2.1) {
      for (let z = r.n + 1; z < r.s; z += 2.1) {
        const [px, pz] = [x + (rng.next() - 0.5) * 1.4, z + (rng.next() - 0.5) * 1.4];
        if (bankNoise(px / 7, pz / 7, 75) < -0.1 || !islaClear(px, pz, 0.6, 10)) continue;
        const roll = rng.next();
        bed(roll < 0.45 ? 'hibiscus' : roll < 0.75 ? 'elephant-ear' : roll < 0.9 ? 'sago' : 'bromeliad', px, pz, 1.15);
      }
    }
  }
  // Hibiscus and elephant ears in the park's beds round the loop's walks.
  for (let i = 0; i < 32; i += 2) {
    const a = (i / 32) * Math.PI * 2 + 0.1;
    for (const r of [0.8, 1.2]) {
      const x = PARK_LOOP.x + Math.cos(a) * (PARK_LOOP.rx * r + (r > 1 ? 1.5 : -1.5));
      const z = PARK_LOOP.z + Math.sin(a) * (PARK_LOOP.rz * r + (r > 1 ? 1.5 : -1.5));
      if (islaClear(x, z, 0.6, 12) && rng.next() < 0.7) bed(rng.next() < 0.65 ? 'hibiscus' : 'elephant-ear', x, z, 1.1);
    }
  }
  out.plants = out.plants.filter((p) => !out.trees.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < ISLA_OAK_TRUNK.r * t.scale + 0.5) && !out.palms.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 0.6));

  // Benches round the park's loop, facing in; at the plazas and in the courtyards.
  for (let i = 1; i < 32; i += 3) {
    const a = (i / 32) * Math.PI * 2;
    const [cx, cz] = [Math.cos(a), Math.sin(a)];
    const x = PARK_LOOP.x + cx * (PARK_LOOP.rx + 2.6);
    const z = PARK_LOOP.z + cz * (PARK_LOOP.rz + 2.6);
    // Facing the loop's middle: the bench's front (+z) toward the centre.
    if (islaClear(x, z, 0.4, 12)) out.benches.push({ x, z, yaw: Math.atan2(-cx * PARK_LOOP.rz, -cz * PARK_LOOP.rx) });
  }
  const fixedBenches: readonly (readonly [number, number, number])[] = [
    // The boulevard's end, facing the sea.
    [4800, -16, Math.PI / 2], [4800, -2, Math.PI / 2],
    // The tower's forecourt, facing the boulevard.
    [4646, -26, 0], [4654, -26, 0],
    // The north courtyard and the south garden court.
    [4721, -59.5, Math.PI / 2], [4731, -59.5, -Math.PI / 2], [4754, 20, 0], [4754, 31, Math.PI],
    // The pocket park.
    [4726, 41, Math.PI], [4733, 41, Math.PI],
    // Isla Mart's side court, facing the shop.
    [4670, 19, -Math.PI / 2],
  ];
  for (const [x, z, yaw] of fixedBenches) out.benches.push({ x, z, yaw });
  for (const b of out.benches.filter((_, i) => i % 3 === 0)) out.bins.push({ x: b.x + Math.cos(b.yaw) * 1.4, z: b.z - Math.sin(b.yaw) * 1.4, yaw: b.yaw });
  // Picnic tables: two under each shelter, more in the groves' clearings behind the south and north beaches.
  for (const s of ISLA_SHELTERS) for (const dx of [-1.6, 1.6]) out.tables.push({ x: s.x + Math.cos(s.yaw) * dx, z: s.z - Math.sin(s.yaw) * dx, yaw: s.yaw });
  for (const [x, z, yaw] of [[4655, 104, 0.3], [4662, 112, -0.2], [4795, 100, 0.5], [4802, 92, 0.1], [4800, -108, 0.2], [4640, -110, -0.4]] as const) {
    if (islaClear(x, z, 1.4, 10)) out.tables.push({ x, z, yaw });
  }
  // Nothing grows through a seat.
  const seats = [...out.benches, ...out.tables];
  const offSeats = <T extends { x: number; z: number }>(list: T[], r: number) => list.filter((p) => !seats.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < r));
  out.scrub = offSeats(out.scrub, 3.4);
  out.plants = offSeats(out.plants, 1.1);
  out.grass = offSeats(out.grass, 1.5);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Colliders

/** A trunk's collider: an upright cylinder from the ground. */
export interface IslaTrunk {
  x: number;
  z: number;
  r: number;
  h: number;
}

/** The palms' and oaks' trunks (the fronds and canopies are drawn only). */
export function islaTrunks(d: IslaDressing = islaDressing()): IslaTrunk[] {
  return [
    ...d.palms.map((p) => ({ x: p.x, z: p.z, r: ISLA_PALM_TRUNK.r * Math.max(1, p.scale * 0.8), h: ISLA_PALM_TRUNK.h * p.scale })),
    ...d.trees.map((t) => ({ x: t.x, z: t.z, r: ISLA_OAK_TRUNK.r * t.scale, h: ISLA_OAK_TRUNK.h * t.scale })),
  ];
}

/** A box turned `ry` about +Y at (x, z), from the ground up to `top` (or from `bottom`). */
const turned = (x: number, z: number, hx: number, hz: number, ry: number, top: number, bottom = 0): StaticBox => ({ x, y: (top + bottom) / 2, z, hx, hy: (top - bottom) / 2, hz, ry });
/** A point `(lx, lz)` in a frame at (x, z) turned `yaw`. */
const local = (x: number, z: number, yaw: number, lx: number, lz: number): [number, number] => [x + lx * Math.cos(yaw) + lz * Math.sin(yaw), z - lx * Math.sin(yaw) + lz * Math.cos(yaw)];

/**
 * Everything solid but the trunks: garden walls and fences, the loungers and umbrella poles, the lifeguard towers'
 * posts and huts, the shelters' posts and tables, the playground's frames, the benches and picnic tables.
 */
export function islaStatics(d: IslaDressing = islaDressing(), town = true): StaticBox[] {
  const out: StaticBox[] = [];
  for (const w of town ? ISLA_WALLS : []) {
    const len = Math.hypot(w.x1 - w.x0, w.z1 - w.z0);
    out.push(turned((w.x0 + w.x1) / 2, (w.z0 + w.z1) / 2, len / 2 + WALL_THICK / 2, WALL_THICK / 2, -Math.atan2(w.z1 - w.z0, w.x1 - w.x0), w.height));
  }
  for (const b of d.sunbeds) {
    out.push(turned(b.x, b.z, 0.04, 0.04, 0, 2.4));
    for (const side of [-1, 1]) {
      const [x, z] = local(b.x, b.z, b.yaw, 0.2, side * 0.85);
      out.push(turned(x, z, 0.975, 0.34, b.yaw, 0.38));
    }
  }
  for (const t of d.towers) {
    const p = LIFEGUARD_TOWER.posts / 2;
    for (const [lx, lz] of [[-p, -p], [p, -p], [-p, p], [p, p]] as const) {
      const [x, z] = local(t.x, t.z, t.yaw, lx, lz);
      out.push(turned(x, z, 0.1, 0.1, t.yaw, LIFEGUARD_TOWER.floor));
    }
    out.push(turned(t.x, t.z, LIFEGUARD_TOWER.hut / 2 + 0.3, LIFEGUARD_TOWER.hut / 2 + 0.3, t.yaw, LIFEGUARD_TOWER.floor + LIFEGUARD_TOWER.hutHeight, LIFEGUARD_TOWER.floor - 0.2));
  }
  for (const b of d.benches) out.push(turned(b.x, b.z, ISLA_BENCH.length / 2, ISLA_BENCH.depth / 2, b.yaw, ISLA_BENCH.height));
  for (const t of d.tables) out.push(turned(t.x, t.z, ISLA_PICNIC.length / 2, ISLA_PICNIC.depth / 2, t.yaw, ISLA_PICNIC.height));
  if (!town) return out;
  for (const s of ISLA_SHELTERS) {
    for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const [x, z] = local(s.x, s.z, s.yaw, lx * (s.w / 2 - 0.4), lz * (s.d / 2 - 0.4));
      out.push(turned(x, z, 0.1, 0.1, s.yaw, SHELTER_HEIGHT));
    }
  }
  // The playground: the slide tower's deck and its slide, the swing frame's legs, the climbing frame.
  const P = PLAYGROUND;
  out.push(turned(P.x - 4, P.z - 1.5, 1, 1, 0, 1.5));
  out.push(turned(P.x - 4, P.z + 1.4, 0.35, 1.6, 0, 0.9));
  for (const lx of [-2.2, 2.2]) for (const lz of [-0.9, 0.9]) out.push(turned(P.x + 2.5 + lx, P.z - 2.5 + lz, 0.08, 0.08, 0, 2.4));
  out.push(turned(P.x + 3, P.z + 3, 1.2, 1.2, 0, 1.8));
  for (const [x, z] of ISLA_LAMPS) out.push(turned(x, z, 0.09, 0.09, 0, PARK_LAMP_HEIGHT));
  return out;
}
