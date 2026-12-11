import * as THREE from 'three/webgpu';
import { BAY_BOUNDS, SEA_EXTENT, createRng, FAR_BRIDGES, FAR_REGIONS, insidePolygon, regionCoast, regionIntensity, type FarRegion, type Rng } from '@game/shared';
import { activityFor, assignTowerTypes, packUse, towerType, TowerUse, type TowerSite } from './skyline-towers';

/**
 * The land across the water (FAR_REGIONS in shared): a downtown mainland west, a midtown mainland north, a barrier
 * island chain east, a key south, small isles and mangrove keys between, each with a wandering natural coast, beaches
 * or seawalls, and towns and cities on it laid out on their own street grids. Every building keeps its place, so they
 * come closer as you sail or fly towards them.
 *
 * Plans only (numbers and triangles); skyline.ts draws it.
 */

/** Facade kinds; the shader paints each its own way (skyline.ts). */
export const SkyStyle = {
  Ground: 0,
  Promenade: 1,
  Sand: 2,
  Glass: 3,
  Condo: 4,
  Stucco: 5,
  LowRise: 6,
  Plant: 7,
  Beacon: 8,
  Crown: 9,
  Seawall: 10,
  Mangrove: 11,
  Lamp: 12,
} as const;
export type SkyStyle = (typeof SkyStyle)[keyof typeof SkyStyle];

/**
 * A box (turned by yaw about its centre), an upright cylinder, or a prism (an outline in the part's own frame, turned by
 * yaw, its top scaled by taper) in world space; y0 is its foot, base the building's ground.
 */
export interface SkyPart {
  shape: 'box' | 'cylinder' | 'prism';
  /** Prism only: the outline round (x, z) in the part's frame (m), and its top's scale (default 1). */
  outline?: readonly (readonly [number, number])[];
  taper?: number;
  /** Shade the outline's walls smooth (curves) rather than flat. */
  smooth?: boolean;
  /** Who uses it and how lit it is tonight (skyline-towers.ts packUse); left out, the seed decides. */
  use?: number;
  x: number;
  z: number;
  /** Size along its own x and z (a cylinder's diameter is sx). */
  sx: number;
  sz: number;
  yaw: number;
  y0: number;
  h: number;
  base: number;
  style: SkyStyle;
  /** Per building, 0..1: picks the hash of its lit windows. */
  seed: number;
  /** Per building, 0..1: picks its colour from the style's palette. */
  tint: number;
  /** Which way is away from the bay, (x, z) unit: faces turned that way are never seen and are left out. */
  away: { x: number; z: number } | null;
}

/** Land, shore and sea as plain triangles: three vertices each, a style per vertex and a tint (land: how built-up). */
export interface SkyMeshData {
  positions: number[];
  styles: number[];
  tints: number[];
}

export interface SkylinePlan {
  parts: SkyPart[];
  land: SkyMeshData;
  sea: SkyMeshData;
  /** Low only: the waterfront blocks under the towers (see planWaterfront), drawn only from far off. */
  waterfront: SkyPart[];
  /** Every tower and the type it was given (skyline-towers.ts). */
  towers: { x: number; z: number; h: number; id: string }[];
}

/** Ground level of the far shore (m); the bay's water stands at -0.9. */
export const SHORE_Y = 0.4;
const SEA_Y = -0.9;
const BLOCK_DEPTH = 52;
const STREET = 16;
const PITCH = BLOCK_DEPTH + STREET;
/** Buildings keep this far back from the waterline (m), behind the beach. */
const SETBACK = 34;
/** Further than this past the bay's walls (m), no aircraft gets behind a building (the airspace stops 250 m past them). */
const UNSEEN = 270;
/** The land and sea are cut on nested grids: fine near the bay, coarse far off (see cellsOf). Low uses only the coarsest. */
const CELL_LEVELS = [
  { size: 900, reach: Infinity },
  { size: 300, reach: 3300 },
  { size: 100, reach: 1800 },
];
/** How far the sea runs (m, each way from the bay's middle). */
const SEA_REACH = 6300;
/** Low's sea stops sooner: its haze has swallowed everything by then, and every triangle counts. */
const SEA_REACH_LOW = 4500;
/** How far past the Miami sea's walls (m) the far sea runs on north and east of it (and south, were the sea ever to reach there). */
const MIAMI_SEA_MARGIN = 2600;
const BAY_MID = { x: (BAY_BOUNDS.west + BAY_BOUNDS.east) / 2, z: (BAY_BOUNDS.north + BAY_BOUNDS.south) / 2 };

/**
 * Plans the far land. `rows` is how many rows of blocks back from the shore are built up (quality); towers stand a few
 * rows further in the busy districts. `fill` (Medium and High) adds the fabric between the towers (podiums, mid-rises,
 * shops, rooftop plant, spires, bridges), beaches and hills, and fine land cells. Without it (Low, whose triangle budget
 * is spent) only towers stand, on coarse flat land with no shore skirts, and every face turned from the bay is left out.
 */
export function planSkyline(options: { rows: number; fill?: boolean; seed?: number }): SkylinePlan {
  const fill = options.fill ?? true;
  const rng = createRng(options.seed ?? 0x5ca1e);
  const parts: SkyPart[] = [];
  const land: SkyMeshData = { positions: [], styles: [], tints: [] };
  const levels = fill ? CELL_LEVELS : CELL_LEVELS.slice(0, 1);
  const waterfront: SkyPart[] = [];
  const towers: TowerPlan[] = [];
  const regions = FAR_REGIONS.filter((r) => !r.playable);
  for (const r of regions) {
    const coast = regionCoast(r, fill ? 30 : 320);
    planLand(r, coast, levels, fill, land);
    if (fill) planShore(r, coast, land);
    planTown(r, regionCoast(r, 60), options.rows, fill, rng, parts, towers);
  }
  const built = buildTowers(towers, fill, createRng((options.seed ?? 0x5ca1e) ^ 0x70e5));
  const towerParts = built.parts;
  parts.push(...towerParts.flat());
  if (!fill) {
    for (const r of regions) {
      const own = towers.flatMap((t, i) => (t.region === r ? towerParts[i]! : []));
      planWaterfront(r, regionCoast(r, 320), own, waterfront);
    }
  }
  if (fill) for (const b of FAR_BRIDGES) planBridge(b, parts);
  const sea: SkyMeshData = { positions: [], styles: [], tints: [] };
  const reach = fill ? SEA_REACH : SEA_REACH_LOW;
  // Round the bay's middle, and (Medium and High) on north over the Miami sea and past it (docs/MIAMI-ISLAND.md). Low's
  // haze has swallowed it all by its reach, and the water's own surface (water.ts) runs out round the camera there.
  // The box grows north by whole coarse cells, so the cells round the bay stay exactly where they were.
  const top = CELL_LEVELS[0]!.size;
  const sx0 = BAY_MID.x - reach;
  const sz0 = fill ? BAY_MID.z - reach - top * Math.max(0, Math.ceil((BAY_MID.z - reach - (SEA_EXTENT.north - MIAMI_SEA_MARGIN)) / top)) : BAY_MID.z - reach;
  const sx1 = fill ? Math.max(BAY_MID.x + reach, SEA_EXTENT.east + MIAMI_SEA_MARGIN) : BAY_MID.x + reach;
  const sz1 = fill ? Math.max(BAY_MID.z + reach, SEA_EXTENT.south + MIAMI_SEA_MARGIN) : BAY_MID.z + reach;
  for (const cell of cellsOf(levels, sx0, sz0, sx1 - sx0, sz1 - sz0)) pushRect(sea, cell, SEA_Y, SkyStyle.Ground, 0);
  return { parts, land, sea, waterfront, towers: towers.map((t, i) => ({ x: t.x, z: t.z, h: t.h, id: built.types[i]! })) };
}

/** The far sea's box on Low (it stops at Low's reach round the bay's middle). */
export const LOW_SEA_BOX = { west: BAY_MID.x - SEA_REACH_LOW, east: BAY_MID.x + SEA_REACH_LOW, north: BAY_MID.z - SEA_REACH_LOW, south: BAY_MID.z + SEA_REACH_LOW } as const;

/**
 * Far sea in Low's coarsest cells over a box, leaving out cells inside `skip` (the plan's own sea): real Miami's lazy
 * view adds this on Low near Miami, where the plan's sea stops short (docs/MIAMI-ISLAND.md), so nothing of it is drawn
 * from the city.
 */
export function apronCells(box: { west: number; east: number; north: number; south: number }, skip: { west: number; east: number; north: number; south: number }): SkyMeshData {
  const sea: SkyMeshData = { positions: [], styles: [], tints: [] };
  for (const c of cellsOf(CELL_LEVELS.slice(0, 1), box.west, box.north, box.east - box.west, box.south - box.north)) {
    const [cx, cz] = [(c.x0 + c.x1) / 2, (c.z0 + c.z1) / 2];
    if (cx > skip.west && cx < skip.east && cz > skip.north && cz < skip.south) continue;
    pushRect(sea, c, SEA_Y, SkyStyle.Ground, 0);
  }
  return sea;
}

interface Cell {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** The square cells of the nested grids over an area: a cell within a finer level's reach of the bay is split up. */
function cellsOf(levels: typeof CELL_LEVELS, x0: number, z0: number, size: number, sizeZ = size): Cell[] {
  const out: Cell[] = [];
  const top = levels[0]!.size;
  const visit = (cx: number, cz: number, s: number, level: number) => {
    const next = levels[level + 1];
    if (next) {
      const dx = Math.max(BAY_BOUNDS.west - (cx + s), cx - BAY_BOUNDS.east, 0);
      const dz = Math.max(BAY_BOUNDS.north - (cz + s), cz - BAY_BOUNDS.south, 0);
      if (Math.max(dx, dz) < next.reach - 1000) {
        const n = Math.round(s / next.size);
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) visit(cx + i * next.size, cz + j * next.size, next.size, level + 1);
        return;
      }
    }
    out.push({ x0: cx, z0: cz, x1: cx + s, z1: cz + s });
  };
  const a = Math.floor(x0 / top) * top;
  const b = Math.floor(z0 / top) * top;
  for (let x = a; x < x0 + size; x += top) for (let z = b; z < z0 + sizeZ; z += top) visit(x, z, top, 0);
  return out;
}

function pushRect(m: SkyMeshData, c: Cell, y: number, style: number, tint: number): void {
  // The same diagonal as the land's full cells, so land and sea bend alike where they're squeezed.
  m.positions.push(c.x0, y, c.z0, c.x0, y, c.z1, c.x1, y, c.z1, c.x0, y, c.z0, c.x1, y, c.z1, c.x1, y, c.z0);
  for (let k = 0; k < 6; k++) {
    m.styles.push(style);
    m.tints.push(tint);
  }
}

/** Sutherland-Hodgman: the part of a polygon on one side of an axis line. */
function clipAxis(poly: [number, number][], axis: 0 | 1, at: number, keepBelow: boolean): [number, number][] {
  const out: [number, number][] = [];
  const inside = (p: [number, number]) => (keepBelow ? p[axis] <= at : p[axis] >= at);
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    const ia = inside(a);
    const ib = inside(b);
    if (ia) out.push(a);
    if (ia !== ib) {
      const t = (at - a[axis]) / (b[axis] - a[axis]);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

function clipRect(poly: [number, number][], c: Cell): [number, number][] {
  let p = clipAxis(poly, 0, c.x0, false);
  if (p.length) p = clipAxis(p, 0, c.x1, true);
  if (p.length) p = clipAxis(p, 1, c.z0, false);
  if (p.length) p = clipAxis(p, 1, c.z1, true);
  return p;
}

function area(p: readonly (readonly [number, number])[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) a += p[i]![0] * p[(i + 1) % p.length]![1] - p[(i + 1) % p.length]![0] * p[i]![1];
  return a / 2;
}

/** The region's land, cut by the grid cells so no triangle spans far and near (skyline.ts squeezes far vertices). */
function planLand(r: FarRegion, coast: [number, number][], levels: typeof CELL_LEVELS, fill: boolean, m: SkyMeshData): void {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const [x, z] of coast) {
    x0 = Math.min(x0, x);
    z0 = Math.min(z0, z);
    x1 = Math.max(x1, x);
    z1 = Math.max(z1, z);
  }
  const hilly = fill && r.hills > 0;
  const vert = (x: number, z: number) => {
    m.positions.push(x, hilly ? SHORE_Y + hillAt(r, coast, x, z) : SHORE_Y, z);
    m.styles.push(SkyStyle.Ground);
    m.tints.push(Math.min(1, regionIntensity(r, x, z) + r.urban * 0.6));
  };
  const top = levels[0]!.size;
  for (const cell of cellsOf(levels, x0, z0, Math.max(x1 - x0, z1 - z0) + top)) {
    if (cell.x1 < x0 || cell.x0 > x1 || cell.z1 < z0 || cell.z0 > z1) continue;
    const piece = clipRect(coast, cell);
    if (piece.length < 3) continue;
    const full = piece.length === 4 && Math.abs(Math.abs(area(piece)) - (cell.x1 - cell.x0) * (cell.z1 - cell.z0)) < 1;
    if (full && !hilly) {
      for (const [x, z] of [[cell.x0, cell.z0], [cell.x0, cell.z1], [cell.x1, cell.z1], [cell.x0, cell.z0], [cell.x1, cell.z1], [cell.x1, cell.z0]] as const) vert(x, z);
      continue;
    }
    const contour = piece.map(([x, z]) => new THREE.Vector2(x, z));
    for (const tri of THREE.ShapeUtils.triangulateShape(contour, [])) for (const k of tri) vert(piece[k]![0], piece[k]![1]);
  }
}

/** Rolling hills on wild ground, flat at the shore. */
function hillAt(r: FarRegion, coast: readonly (readonly [number, number])[], x: number, z: number): number {
  let d = Infinity;
  for (let i = 0; i < coast.length; i++) {
    const a = coast[i]!;
    const b = coast[(i + 1) % coast.length]!;
    const ex = b[0] - a[0];
    const ez = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1)));
    d = Math.min(d, Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t));
  }
  const ramp = Math.min(1, Math.max(0, (d - 25) / 120));
  const n = 0.55 + 0.25 * Math.sin(x * 0.013 + r.seed) + 0.2 * Math.sin(z * 0.021 - x * 0.007);
  return r.hills * ramp * ramp * n;
}

/** The shore all round: a beach sloping into the water, a seawall, or a mangrove fringe, as a skirt outside the coast. */
function planShore(r: FarRegion, coast: [number, number][], m: SkyMeshData): void {
  const n = coast.length;
  // Which side of the walk round the coast is the sea: decided once, from the polygon's winding. (dz, -dx) is the
  // walk's right-hand side, which is outward for a polygon wound counter-clockwise (positive area in x, z).
  const outwardSign = area(coast) > 0 ? 1 : -1;
  const out = coast.map((p, i) => {
    const a = coast[(i - 1 + n) % n]!;
    const b = coast[(i + 1) % n]!;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    return [p[0], p[1], (dz / len) * outwardSign, (-dx / len) * outwardSign] as const;
  });
  const shape = r.shore === 'seawall' ? { width: 1.2, foot: -3, style: SkyStyle.Seawall } : r.shore === 'mangrove' ? { width: 14, foot: -1.3, style: SkyStyle.Mangrove } : { width: 24, foot: -1.7, style: SkyStyle.Sand };
  const push = (q: readonly number[]) => {
    m.positions.push(q[0]!, q[1]!, q[2]!);
    m.styles.push(shape.style);
    m.tints.push(0);
  };
  for (let i = 0; i < n; i++) {
    const a = out[i]!;
    const b = out[(i + 1) % n]!;
    const A = [a[0], SHORE_Y, a[1]];
    const B = [b[0], SHORE_Y, b[1]];
    const AO = [a[0] + a[2] * shape.width, shape.foot, a[1] + a[3] * shape.width];
    const BO = [b[0] + b[2] * shape.width, shape.foot, b[1] + b[3] * shape.width];
    for (const q of [A, AO, BO, A, BO, B]) push(q);
  }
}

/** Distance to a polygon's edges, through a bucket grid so a town's lots don't each walk the whole coast. */
class CoastIndex {
  private buckets = new Map<number, number[]>();
  constructor(
    private coast: readonly (readonly [number, number])[],
    private cell = 80,
  ) {
    for (let i = 0; i < coast.length; i++) {
      const a = coast[i]!;
      const b = coast[(i + 1) % coast.length]!;
      for (let x = Math.floor(Math.min(a[0], b[0]) / cell); x <= Math.floor(Math.max(a[0], b[0]) / cell); x++) {
        for (let z = Math.floor(Math.min(a[1], b[1]) / cell); z <= Math.floor(Math.max(a[1], b[1]) / cell); z++) {
          const k = key(x, z);
          let list = this.buckets.get(k);
          if (!list) this.buckets.set(k, (list = []));
          list.push(i);
        }
      }
    }
  }

  /** Distance to the nearest edge, or `limit` if none is nearer. */
  distance(x: number, z: number, limit: number): number {
    let best = limit;
    const r = Math.ceil(limit / this.cell);
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    for (let i = -r; i <= r; i++) {
      for (let j = -r; j <= r; j++) {
        const list = this.buckets.get(key(cx + i, cz + j));
        if (!list) continue;
        for (const e of list) {
          const a = this.coast[e]!;
          const b = this.coast[(e + 1) % this.coast.length]!;
          const ex = b[0] - a[0];
          const ez = b[1] - a[1];
          const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1)));
          best = Math.min(best, Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t));
        }
      }
    }
    return best;
  }
}

const key = (x: number, z: number) => (x + 512) * 1024 + (z + 512);

/** How far past the bay's walls a point is (0 inside). */
const pastWalls = (x: number, z: number) => Math.max(BAY_BOUNDS.west - x, x - BAY_BOUNDS.east, BAY_BOUNDS.north - z, z - BAY_BOUNDS.south, 0);
/** Nothing is built further than this past the walls (m): the haze has it by then. */
const BUILD_REACH = 2600;

/** Lays a region's streets on its grid and fills lots near the shore (and towers deeper in its districts). */
function planTown(r: FarRegion, coast: [number, number][], rows: number, fill: boolean, rng: Rng, parts: SkyPart[], towers: TowerPlan[]): void {
  for (const l of r.landmarks ?? []) {
    if (fill) parts.push({ shape: 'cylinder', x: l.x, z: l.z, sx: 7, sz: 7, yaw: 0, y0: SHORE_Y, h: l.h, base: SHORE_Y, style: SkyStyle.Stucco, seed: 0.5, tint: 0.95, away: null });
    parts.push({ shape: 'cylinder', x: l.x, z: l.z, sx: 4, sz: 4, yaw: 0, y0: SHORE_Y + l.h, h: 4, base: SHORE_Y, style: SkyStyle.Lamp, seed: 0.2, tint: 0, away: null });
  }
  if (r.urban <= 0 && r.districts.length === 0) return;
  const index = new CoastIndex(coast);
  const c = Math.cos(r.grid);
  const s = Math.sin(r.grid);
  // Into the grid's frame (u along the streets, v across) and back.
  const toU = (x: number, z: number) => x * c + z * s;
  const toV = (x: number, z: number) => -x * s + z * c;
  const toWorld = (u: number, v: number): [number, number] => [u * c - v * s, u * s + v * c];
  let u0 = Infinity;
  let u1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;
  for (const [x, z] of coast) {
    const px = Math.max(BAY_BOUNDS.west - BUILD_REACH, Math.min(BAY_BOUNDS.east + BUILD_REACH, x));
    const pz = Math.max(BAY_BOUNDS.north - BUILD_REACH, Math.min(BAY_BOUNDS.south + BUILD_REACH, z));
    u0 = Math.min(u0, toU(px, pz));
    u1 = Math.max(u1, toU(px, pz));
    v0 = Math.min(v0, toV(px, pz));
    v1 = Math.max(v1, toV(px, pz));
  }
  const filled = rows * PITCH + SETBACK;
  const towersTo = filled + 3 * PITCH;
  // A block row runs down the middle of the land, so a narrow island gets its one street of buildings.
  const vMid = (v0 + v1) / 2 - BLOCK_DEPTH / 2;
  for (let v = vMid - Math.ceil((vMid - v0) / PITCH) * PITCH; v < v1; v += PITCH) {
    let bu = u0 + rng.next() * 30;
    while (bu < u1) {
      const len = 70 + rng.next() * 60;
      const lots = len > 110 ? 3 : len > 85 ? 2 : 1;
      const lotLen = len / lots;
      for (let l = 0; l < lots; l++) {
        const lu = bu + l * lotLen + lotLen / 2;
        const lv = v + BLOCK_DEPTH / 2;
        const [x, z] = toWorld(lu, lv);
        // Rolled whether or not a lot is built, so Low (fewer lots) keeps Medium's towers where it has them.
        const roll = [rng.next(), rng.next(), rng.next()] as const;
        if (pastWalls(x, z) > BUILD_REACH || !insidePolygon(coast, x, z)) continue;
        const d = index.distance(x, z, towersTo + 1);
        if (d < SETBACK + 4 || d > towersTo) continue;
        planLot(r, createRng(Math.floor(roll[0] * 2 ** 31)), parts, towers, toWorld, lu, lv, lotLen, Math.floor((d - SETBACK) / PITCH), d > filled, fill, regionIntensity(r, x, z), roll);
      }
      bu += len + STREET;
    }
  }
}

function planLot(
  r: FarRegion,
  rng: Rng,
  parts: SkyPart[],
  towers: TowerPlan[],
  toWorld: (u: number, v: number) => [number, number],
  u: number,
  v: number,
  lotLen: number,
  row: number,
  back: boolean,
  fill: boolean,
  I: number,
  [, tint, roll]: readonly [number, number, number],
): void {
  const seed = rng.next();
  const beachIsland = r.kind === 'island' && r.stucco;
  const towerOdds = 0.04 + 0.6 * I * I + (beachIsland && row === 0 ? 0.12 : 0);
  if (back && roll > towerOdds * 0.6) return;
  // Low keeps only towers; the rest of the fabric needs the extra triangles of Medium and High.
  if (!fill && roll >= towerOdds * 0.37) return;
  const [cx, cz] = toWorld(u, v);
  const awayLen = Math.hypot(cx - BAY_MID.x, cz - BAY_MID.z) || 1;
  const away = !fill || pastWalls(cx, cz) > UNSEEN ? { x: (cx - BAY_MID.x) / awayLen, z: (cz - BAY_MID.z) / awayLen } : null;
  const box = (du: number, lu: number, lv: number, y0: number, h: number, style: SkyStyle, shape: 'box' | 'cylinder' = 'box') => {
    if (!fill && (style === SkyStyle.LowRise || style === SkyStyle.Plant)) return;
    const [x, z] = toWorld(u + du, v);
    parts.push({ shape, x, z, sx: lu, sz: lv, yaw: -r.grid, y0, h, base: SHORE_Y, style, seed, tint, away, use: midUse(style, seed, tint) });
  };
  const lotW = lotLen - 6;
  const lotD = BLOCK_DEPTH - 6;
  if (roll < towerOdds) {
    const h = 55 + I * 200 * (0.35 + 0.65 * rng.next()) + rng.next() * 25;
    const glass = rng.next() < r.glass;
    const slab = beachIsland || (!glass && rng.next() < 0.5);
    let y = SHORE_Y;
    if (!back && row <= 2 && rng.next() < 0.55) {
      const ph = 9 + rng.next() * 7;
      box(0, lotW, lotD, y, ph, SkyStyle.LowRise);
      y += ph;
    }
    // Towards the bay, in the lot's frame: which quarter turn of +v faces it (skyline-towers.ts place).
    const [tx, tz] = [BAY_MID.x - cx, BAY_MID.z - cz];
    const yaw = -r.grid;
    const lu = tx * Math.cos(yaw) - tz * Math.sin(yaw);
    const lv = tx * Math.sin(yaw) + tz * Math.cos(yaw);
    const front = Math.abs(lv) >= Math.abs(lu) ? (lv > 0 ? 0 : 2) : lu > 0 ? 1 : 3;
    towers.push({ region: r, x: cx, z: cz, yaw, w: lotW, d: lotD, h, y0: y, office: glass && !slab, front, seed, tint, away, rng: createRng(Math.floor(rng.next() * 2 ** 31)) });
    return;
  }
  if (back) return;
  if (roll < towerOdds + 0.45) {
    const h = 14 + rng.next() * 30 * (0.5 + I);
    const style = r.stucco ? (rng.next() < 0.75 ? SkyStyle.Stucco : SkyStyle.Condo) : rng.next() < 0.45 ? SkyStyle.Glass : rng.next() < 0.5 ? SkyStyle.Condo : SkyStyle.Stucco;
    const w = lotW * (0.7 + rng.next() * 0.3);
    const d = lotD * (0.6 + rng.next() * 0.4);
    box(0, w, d, SHORE_Y, h, style);
    if (rng.next() < 0.5) box((rng.next() - 0.5) * w * 0.3, w * 0.3, d * 0.3, SHORE_Y + h, 3 + rng.next() * 2, SkyStyle.Plant);
    return;
  }
  const h = 5 + rng.next() * 9;
  box(0, lotW * (0.75 + rng.next() * 0.25), lotD * (0.7 + rng.next() * 0.3), SHORE_Y, h, SkyStyle.LowRise);
}

/** A mid-rise's use: glass ones are offices, condos homes (stucco and shops light their own way). */
function midUse(style: SkyStyle, seed: number, tint: number): number {
  const use = style === SkyStyle.Glass ? TowerUse.Office : TowerUse.Residential;
  return packUse(use, activityFor(use, seed, tint));
}

/** A tower placed on its lot, waiting for its type (buildTowers). */
interface TowerPlan {
  region: FarRegion;
  x: number;
  z: number;
  yaw: number;
  /** Room on the lot (m). */
  w: number;
  d: number;
  h: number;
  /** The shaft's foot (on its podium, if it has one). */
  y0: number;
  office: boolean;
  front: number;
  seed: number;
  tint: number;
  away: { x: number; z: number } | null;
  rng: Rng;
}

/**
 * Gives every tower its type (skyline-towers.ts: no type twice side by side) and draws it: the tallest tower downtown is
 * the one landmark with a lit crown; the others' tops stay dark but for the aviation beacons on the tall ones.
 */
function buildTowers(towers: readonly TowerPlan[], fill: boolean, rng: Rng): { parts: SkyPart[][]; types: string[] } {
  let landmark = -1;
  towers.forEach((t, i) => {
    if (t.region.id === 'westshore' && t.h >= 150 && (landmark < 0 || t.h > towers[landmark]!.h)) landmark = i;
  });
  const sites: TowerSite[] = towers.map((t, i) => ({ x: t.x, z: t.z, h: t.h, office: t.office, landmark: i === landmark }));
  const types = assignTowerTypes(sites, rng);
  const styles = { glass: SkyStyle.Glass, condo: SkyStyle.Condo, crown: SkyStyle.Crown, plant: SkyStyle.Plant, beacon: SkyStyle.Beacon };
  const parts = towers.map((t, i) => {
    const type = towerType(types[i]!);
    const pieces = type.build({ w: t.w, d: t.d, h: t.h, y0: t.y0, front: t.front, rng: t.rng, coarse: !fill, styles });
    const use = packUse(type.use, activityFor(type.use, t.rng.next(), t.rng.next()));
    const out: SkyPart[] = [];
    let top = 0;
    for (const p of pieces) {
      top = Math.max(top, p.y0 + p.h);
      // Low draws no rooftop plant or masts (as before the types): its triangles go on the towers themselves.
      if (!fill && p.style === SkyStyle.Plant) continue;
      out.push({ shape: 'prism', outline: p.outline, taper: p.taper ?? 1, smooth: p.smooth ?? false, x: t.x, z: t.z, sx: 0, sz: 0, yaw: t.yaw, y0: p.y0, h: p.h, base: SHORE_Y, style: p.style as SkyStyle, seed: t.seed, tint: p.tint ?? t.tint, away: t.away, use });
    }
    if (fill && t.h > 150) out.push({ shape: 'box', x: t.x, z: t.z, sx: 3, sz: 3, yaw: t.yaw, y0: top, h: 3, base: SHORE_Y, style: SkyStyle.Beacon, seed: t.seed, tint: 0, away: null });
    return out;
  });
  return { parts, types };
}

/** Low draws its waterfront only with the camera further than this from the world's origin, out of town (m): Skyline.update. */
export const WATERFRONT_FROM = 750;
/** Over this much further (m) it rises to its full height. */
export const WATERFRONT_RISE = 300;
/** Waterfront blocks stand along a coast edge with a tower within this far inland of it (m). */
const WATERFRONT_REACH = 650;
/** Their fronts stand this far in from Low's coarse coast (m), and they are this deep. */
const WATERFRONT_SETBACK = 45;
const WATERFRONT_DEPTH = 40;

/**
 * Low's stand-in for the fabric Medium builds between its towers (podiums, mid-rises and shops): without it Low's
 * towers rise straight out of the sea from far off, since its flat land, 1.3 m above the water, is under a pixel tall
 * kilometres away (#935). Two rows of mid-rise blocks follow each stretch of coast with towers behind it, a few per
 * edge of Low's coarse coast at stepped heights, painted as stucco, condo and glass like Medium's mid-rises: a few
 * pixels of town along the shore that the towers stand on. Faces turned inland are left out, as for Low's towers.
 */
function planWaterfront(r: FarRegion, coast: [number, number][], towers: readonly SkyPart[], out: SkyPart[]): void {
  if (towers.length === 0) return;
  const rng = createRng(r.seed ^ 0x3a7f);
  const n = coast.length;
  // regionCoast winds counter-clockwise in x/z (positive area), so the land is on the left of each edge: (-z, x).
  const inSign = area(coast) > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const a = coast[i]!;
    const b = coast[(i + 1) % n]!;
    const ex = b[0] - a[0];
    const ez = b[1] - a[1];
    const len = Math.hypot(ex, ez);
    if (len < 40) continue;
    const tx = ex / len;
    const tz = ez / len;
    // Inland, square to the edge.
    const ix = -tz * inSign;
    const iz = tx * inSign;
    // A shore turned from the bay is never seen from it (nor from the airspace, which ends 250 m past the walls).
    const mx = a[0] + ex / 2;
    const mz = a[1] + ez / 2;
    if (pastWalls(mx, mz) > UNSEEN && ix * (mx - BAY_MID.x) + iz * (mz - BAY_MID.z) > 0.3 * Math.hypot(mx - BAY_MID.x, mz - BAY_MID.z)) continue;
    const backed = towers.some((t) => {
      const along = (t.x - a[0]) * tx + (t.z - a[1]) * tz;
      const inland = (t.x - a[0]) * ix + (t.z - a[1]) * iz;
      return along > -150 && along < len + 150 && inland > 0 && inland < WATERFRONT_REACH;
    });
    if (!backed) continue;
    const blocks = Math.max(1, Math.round(len / 110));
    const w = len / blocks;
    const yaw = -Math.atan2(tz, tx);
    // Two rows: mid-rises on the waterfront, and taller ones a block behind, half a lot along, rising over them.
    for (const row of [0, 1]) {
      const inset = WATERFRONT_SETBACK + WATERFRONT_DEPTH / 2 + row * PITCH;
      for (let k = 0; k < blocks; k++) {
        const roll = [rng.next(), rng.next(), rng.next(), rng.next()] as const;
        const s = (k + 0.5 + row * 0.5) * w;
        if (s > len) continue;
        const x = a[0] + tx * s + ix * inset;
        const z = a[1] + tz * s + iz * inset;
        // A little narrower than its share of the edge, so neighbours step apart instead of running as one wall.
        const bw = w * (0.8 + roll[2] * 0.2);
        // All of it on the land (a concave bend of the coast can put a corner in the sea).
        const corner = (u: number, v: number) => insidePolygon(coast, x + (tx * u * bw + ix * v * WATERFRONT_DEPTH) / 2, z + (tz * u * bw + iz * v * WATERFRONT_DEPTH) / 2);
        if (pastWalls(x, z) > BUILD_REACH || !corner(-1, -1) || !corner(1, -1) || !corner(1, 1) || !corner(-1, 1)) continue;
        const I = regionIntensity(r, x, z);
        // Medium's mid-rises' heights, the back row's a third taller (but no tower: under 58 m).
        const h = Math.min(58, (14 + roll[0] * 30 * (0.5 + I)) * (row ? 1.35 : 1));
        const style = r.stucco ? (roll[1] < 0.75 ? SkyStyle.Stucco : SkyStyle.Condo) : roll[1] < 0.4 ? SkyStyle.Stucco : roll[1] < 0.75 ? SkyStyle.Condo : SkyStyle.Glass;
        out.push({ shape: 'box', x, z, sx: bw, sz: WATERFRONT_DEPTH, yaw, y0: SHORE_Y, h, base: SHORE_Y, style, seed: roll[3], tint: roll[2], away: { x: ix, z: iz } });
      }
    }
  }
}

/** A bridge: a deck on piers every 60 m. */
function planBridge(b: (typeof FAR_BRIDGES)[number], parts: SkyPart[]): void {
  const dx = b.to[0] - b.from[0];
  const dz = b.to[1] - b.from[1];
  const len = Math.hypot(dx, dz);
  const yaw = -Math.atan2(dz, dx);
  parts.push({ shape: 'box', x: (b.from[0] + b.to[0]) / 2, z: (b.from[1] + b.to[1]) / 2, sx: len, sz: b.width, yaw, y0: b.clearance, h: 1.6, base: b.clearance, style: SkyStyle.Plant, seed: 0, tint: 0, away: null });
  const piers = Math.max(1, Math.floor(len / 60));
  for (let i = 1; i < piers; i++) {
    const t = i / piers;
    parts.push({ shape: 'box', x: b.from[0] + dx * t, z: b.from[1] + dz * t, sx: 3, sz: b.width * 0.7, yaw, y0: SEA_Y - 1, h: b.clearance - SEA_Y + 1, base: SEA_Y, style: SkyStyle.Plant, seed: 0, tint: 0, away: null });
  }
}
