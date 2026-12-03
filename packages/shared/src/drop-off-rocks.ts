import { createRng } from './rng';
import { seabedOutcrops } from './seabed-outcrops';
import { archRockAt, nearArches } from './sea-arches';
import { debrisSolids, inDebrisFootprint } from './debris-field';
import { ventSolids } from './vents';
import { deepSeabedY, SHELF_BOUNDS } from './water';
import type { Land } from './world/block';

/** A rock on the drop-off: where it sits (its base on the seabed), how big, and how it's turned. */
export interface WallRock {
  x: number;
  y: number;
  z: number;
  /** Size along x, y and z (m), before the turn. */
  sx: number;
  sy: number;
  sz: number;
  yaw: number;
  tilt: number;
}

/** Metres along the plateau's edge between columns of rocks. */
const COLUMN = 4;

/**
 * Loose rocks on the drop-off past the plateau's edge (the wall itself is the seabed, stepped into strata by
 * deepSeabedY): smaller ones along the lip, and blocks fallen onto the deep floor at its foot. Seeded, so every client places the same rocks. The bigger ones are solid to swimmers
 * (rockTopY); each is bedded well into the slope.
 */
export function wallRocks(seed = 0xd20f): WallRock[] {
  const rng = createRng(seed);
  const { west, east, north, south } = SHELF_BOUNDS;
  const out: WallRock[] = [];
  // Distance out from the edge, size and how deep it's bedded, by band: lip, wall, foot.
  const place = (x: number, z: number, nx: number, nz: number, o: number, big: number, along = 1) => {
    const px = x + nx * o;
    const pz = z + nz * o;
    // Long along the wall (strata ledges), shorter down it.
    const sx = big * (0.8 + rng.next() * 0.7) * along;
    const sy = big * (0.4 + rng.next() * 0.35);
    const sz = big * (0.6 + rng.next() * 0.5);
    // Turned to lie along the wall (its long side across the slope), leaning back into it.
    const yaw = Math.atan2(nx, nz) + (rng.next() - 0.5) * 0.6;
    const tilt = -0.35 + (rng.next() - 0.5) * 0.4;
    const py = deepSeabedY(px, pz) - sy * 0.25;
    // Not inside the Arches' stone (the rolls above are spent either way, so the rest of the wall is unchanged).
    if (nearArches(px, pz, 4) && archRockAt(px, py, pz) < Math.max(sx, sy, sz)) return;
    // Nor in the debris field (the containers lie where they fell, on clear sand).
    if (inDebrisFootprint(px, pz, 2 + Math.max(sx, sz) / 2)) return;
    out.push({ x: px, y: py, z: pz, sx, sy, sz, yaw, tilt });
  };
  const column = (x: number, z: number, nx: number, nz: number) => {
    // Along the lip: a few small rocks.
    if (rng.next() < 0.6) place(x, z, nx, nz, 5 + rng.next() * 8, 1 + rng.next() * 1.4);
    // The wall itself is the seabed's own rock (water.ts strata). At its foot, blocks fallen from it.
    if (rng.next() < 0.55) place(x, z, nx, nz, 40 + rng.next() * 30, 1.8 + rng.next() * 3);
    if (rng.next() < 0.3) place(x, z, nx, nz, 38 + rng.next() * 8, 1 + rng.next() * 1.5);
  };
  // The four straight sides, each with its outward normal.
  const sides: [number, number, number, number, number, number][] = [
    [west, north, east, north, 0, -1],
    [east, north, east, south, 1, 0],
    [east, south, west, south, 0, 1],
    [west, south, west, north, -1, 0],
  ];
  for (const [x0, z0, x1, z1, nx, nz] of sides) {
    const length = Math.hypot(x1 - x0, z1 - z0);
    for (let d = rng.next() * COLUMN; d < length; d += COLUMN * (0.7 + rng.next() * 0.6)) {
      column(x0 + ((x1 - x0) * d) / length, z0 + ((z1 - z0) * d) / length, nx, nz);
    }
  }
  // The rounded corners: columns fanned round each corner, as many as its arc halfway down the wall is long.
  const corners: [number, number, number][] = [
    [east, north, -Math.PI / 2],
    [east, south, 0],
    [west, south, Math.PI / 2],
    [west, north, Math.PI],
  ];
  for (const [cx, cz, a0] of corners) {
    const n = Math.round(((Math.PI / 2) * 35) / COLUMN);
    for (let i = 0; i < n; i++) {
      const a = a0 + ((i + rng.next()) / n) * (Math.PI / 2);
      column(cx, cz, Math.cos(a), Math.sin(a));
    }
  }
  return out;
}

/** Rocks at least this long (m) are solid to swimmers; smaller ones are only drawn. */
export const SOLID_ROCK = 2;

/**
 * A solid rock as swimmers meet it: a flat-topped box inside the drawn lump (centre, turn, half footprint, top). A
 * little smaller than the rock, so a diver settles onto it rather than hovering beside it.
 */
interface RockBox {
  x: number;
  z: number;
  cos: number;
  sin: number;
  hx: number;
  hz: number;
  top: number;
}

const GRID_CELL = 10;
const gridKey = (cx: number, cz: number): number => (cx + 1000) * 4096 + (cz + 1000);

type RockGrid = ReadonlyMap<number, readonly RockBox[]>;

function addRock(grid: Map<number, RockBox[]>, r: WallRock): void {
  if (Math.max(r.sx, r.sz) < SOLID_ROCK) return;
  addBox(grid, { x: r.x, z: r.z, cos: Math.cos(r.yaw), sin: Math.sin(r.yaw), hx: r.sx * 0.36, hz: r.sz * 0.36, top: r.y + r.sy * 0.42 });
}

/** How much bigger (m) than the steel a container or the plane is to a swimmer's middle: about a body's half width. */
const DEBRIS_PAD = 0.3;

function addBox(grid: Map<number, RockBox[]>, box: RockBox): void {
  const r = box;
  const key = gridKey(Math.floor(r.x / GRID_CELL), Math.floor(r.z / GRID_CELL));
  const list = grid.get(key);
  if (list) list.push(box);
  else grid.set(key, [box]);
}

/** The drop-off's solid rocks in a grid of GRID_CELL squares by centre: a pure lookup table, built once at load. */
const WALL_GRID: RockGrid = (() => {
  const grid = new Map<number, RockBox[]>();
  for (const r of wallRocks()) addRock(grid, r);
  return grid;
})();

/** Every solid rock (the drop-off's and the outcrops' on the open floor) by lands array: a lookup table built once each. */
const grids = new WeakMap<readonly Land[], RockGrid>();
function rockGrid(lands: readonly Land[]): RockGrid {
  let grid = grids.get(lands);
  if (!grid) {
    const g = new Map<number, RockBox[]>();
    for (const [k, list] of WALL_GRID) g.set(k, [...list]);
    for (const r of seabedOutcrops(lands).rocks) addRock(g, r);
    // The debris field's containers and plane, a swimmer's width bigger all round (they're drawn to their true size).
    for (const b of debrisSolids(lands)) addBox(g, { x: b.x, z: b.z, cos: Math.cos(b.yaw), sin: Math.sin(b.yaw), hx: b.hx + DEBRIS_PAD, hz: b.hz + DEBRIS_PAD, top: b.top });
    // The vents' chimneys.
    for (const v of ventSolids()) addBox(g, { x: v.x, z: v.z, cos: 1, sin: 0, hx: v.half, hz: v.half, top: v.top });
    grids.set(lands, (grid = g));
  }
  return grid;
}

/** Builds the rock lookup for these lands now (a room does it at start, so the first swimmer's tick doesn't). */
export function warmRocks(lands: readonly Land[]): void {
  rockGrid(lands);
}

/** The top of the solid rock under (x, z), or -Infinity where there is none (most places). */
export function rockTopY(lands: readonly Land[], x: number, z: number): number {
  const grid = rockGrid(lands);
  let top = -Infinity;
  const cx = Math.floor(x / GRID_CELL);
  const cz = Math.floor(z / GRID_CELL);
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      const list = grid.get(gridKey(cx + i, cz + j));
      if (!list) continue;
      for (const b of list) {
        if (b.top <= top) continue;
        // Into the rock's own frame (yaw turns +z toward -x, as Object3D.rotation.y does).
        const dx = x - b.x;
        const dz = z - b.z;
        const u = dx * b.cos - dz * b.sin;
        const v = dx * b.sin + dz * b.cos;
        if (Math.abs(u) <= b.hx && Math.abs(v) <= b.hz) top = b.top;
      }
    }
  }
  return top;
}
