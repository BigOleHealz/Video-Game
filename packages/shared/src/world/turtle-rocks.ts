import { coastBounds, sampleCoast, type CoastPolygon } from './coast-polygon';
import type { RoutePoint } from './coast-route';
import type { TropicalIslandPlan } from './tropical-island';

/** Local metres. Placement is applied only after the bridge and channel have a committed survey. */
export const TURTLE_COAST: CoastPolygon = { vertices: [
  { x: -32, z: -83, edge: 'limestone' }, { x: -4, z: -85, edge: 'limestone' },
  { x: 24, z: -80, edge: 'limestone' }, { x: 48, z: -68, edge: 'limestone' },
  { x: 61, z: -48, edge: 'limestone' }, { x: 63, z: -28, edge: 'limestone' },
  { x: 47, z: -16, edge: 'limestone' }, { x: 24, z: -10, edge: 'limestone' },
  { x: 16, z: -4, edge: 'limestone' }, { x: 26, z: 3, edge: 'limestone' },
  { x: 44, z: 10, edge: 'limestone' }, { x: 57, z: 27, edge: 'limestone' },
  { x: 62, z: 48, edge: 'limestone' }, { x: 54, z: 64, edge: 'limestone' },
  { x: 36, z: 76, edge: 'limestone' }, { x: 9, z: 82, edge: 'limestone' },
  { x: -17, z: 80, edge: 'sand' }, { x: -43, z: 69, edge: 'sand' },
  { x: -57, z: 52, edge: 'sand' }, { x: -62, z: 33, edge: 'sand' },
  { x: -56, z: 17, edge: 'limestone' }, { x: -36, z: 5, edge: 'limestone' },
  { x: -17, z: -3, edge: 'limestone' }, { x: -20, z: -11, edge: 'limestone' },
  { x: -41, z: -19, edge: 'limestone' }, { x: -55, z: -34, edge: 'limestone' },
  { x: -57, z: -56, edge: 'limestone' }, { x: -45, z: -72, edge: 'limestone' },
] };

export interface TidePool {
  x: number;
  z: number;
  rx: number;
  rz: number;
  /** Maximum depression in metres, shared with the ground query and visual water. */
  depth: number;
}

/** Shallow solution basins in the southern lobe, kept clear of the dry walking circuit. */
export const TURTLE_TIDE_POOLS: readonly TidePool[] = [
  { x: 5, z: 15, rx: 4.5, rz: 3.1, depth: 0.28 },
  { x: -16, z: 22, rx: 3.4, rz: 2.6, depth: 0.22 },
  { x: -36, z: 37, rx: 3.8, rz: 2.8, depth: 0.24 },
];

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const smooth = (v: number): number => { const t = clamp01(v); return t * t * (3 - 2 * t); };
const hill = (x: number, z: number, cx: number, cz: number, sx: number, sz: number): number =>
  Math.exp(-(((x - cx) / sx) ** 2 + ((z - cz) / sz) ** 2));

/** Low coral-limestone relief. The neck remains dry; all coast vertices return exactly zero. */
export function turtleTerrainHeight(x: number, z: number): number {
  const inland = -sampleCoast(TURTLE_COAST, x, z).distance;
  if (inland <= 0) return 0;
  const north = hill(x, z, 12, -48, 39, 42);
  const south = hill(x, z, 4, 44, 43, 46);
  const broad = (0.77 + 1.7 * north + 1.05 * south) * smooth(inland / 14);
  const beds = 0.065 * Math.sin(x * 0.21 + z * 0.08) * smooth(inland / 8);
  let y = broad + beds;
  for (const pool of TURTLE_TIDE_POOLS) {
    const r = Math.hypot((x - pool.x) / pool.rx, (z - pool.z) / pool.rz);
    y -= pool.depth * smooth(1 - r);
  }
  return Math.max(0, Math.min(3.2, y));
}

/** Snorkel patch is on the west lee apron. The return leads to the mapped sand exit. */
export const TURTLE_SNORKEL = {
  center: { x: -76, z: 8 },
  radius: 9,
  returnRoute: [{ x: -76, z: 8 }, { x: -78, z: 18 }, { x: -76, z: 29 }, { x: -56, z: 29 }],
} as const;

/** From southwest sand, through the dry saddle, round the north rock view and back. */
export const TURTLE_WALK_ROUTE: readonly RoutePoint[] = [
  { x: -56, z: 29 }, { x: -40, z: 21 }, { x: -23, z: 12 },
  { x: -6, z: 2 }, { x: 3, z: -8 }, { x: 9, z: -8 },
  { x: 6, z: 1 }, { x: -8, z: 12 }, { x: -25, z: 23 },
  { x: -43, z: 30 }, { x: -56, z: 29 },
];

const b = coastBounds(TURTLE_COAST);

export const TURTLE_ROCKS_LOCAL: TropicalIslandPlan = {
  land: { name: 'Turtle Rocks', kind: 'land', ...b, coast: TURTLE_COAST, terrainHeight: turtleTerrainHeight },
  apronReach: 45,
  landing: {
    approach: [{ x: -127, z: 62 }, { x: -78, z: 36 }],
    turn: { x: -92, z: 45 },
    exit: { x: -56, z: 29 },
  },
  walkRoute: TURTLE_WALK_ROUTE,
  pois: [
    { id: 'turtle-landing', label: 'Turtle Rocks Landing', kind: 'landing', x: -56, z: 29 },
    { id: 'turtle-view', label: 'Turtle Rocks', kind: 'viewpoint', x: 9, z: -8 },
    { id: 'turtle-snorkel', label: 'Turtle Rocks Reef', kind: 'snorkel', x: TURTLE_SNORKEL.center.x, z: TURTLE_SNORKEL.center.z },
  ],
};
