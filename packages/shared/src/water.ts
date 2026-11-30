import type { Bounds, Land } from './world/block';

/**
 * The bay: one flat water level (the swell is a few centimetres and stays visual), a seawall along
 * every shore, and a seabed that shelves from the foot of each seawall down to the bay floor. The
 * client draws the same numbers (water/water.ts), so what a swimmer touches matches what is drawn.
 */

/** Height of the water's surface (the street is at 0). */
export const WATER_LEVEL = -0.9;
/** The seawall's parapet, above the street: low enough to see over, too high to step over. */
export const SEAWALL_TOP = 0.55;
/** The seawall stands just outside each shore edge, this thick. */
export const SEAWALL_THICKNESS = 0.5;
/** Depth of the shelf at the foot of a seawall, of the bay floor, and how far out the shelf slopes down to it. */
export const SHELF_DEPTH = 2.4;
export const FLOOR_DEPTH = 9;
export const SHELF_REACH = 45;

/**
 * The swimmable, sailable bay. Islands lie north of the mainland, so most of the water is there; the
 * strip south of the mainland stops short of the pocket rooms (casino, bank vault) at z 140 and up.
 */
export const BAY_BOUNDS: Bounds = { west: -260, east: 260, north: -520, south: 125 };

/** Lands further than this (square-cornered, from the land's edge) can't change seabedY: past the shelf the floor is flat. */
export const LAND_REACH = SEAWALL_THICKNESS + SHELF_REACH;
const CELL = 16;
const COLS = Math.ceil((BAY_BOUNDS.east - BAY_BOUNDS.west) / CELL);
const ROWS = Math.ceil((BAY_BOUNDS.south - BAY_BOUNDS.north) / CELL);
const grids = new WeakMap<readonly Land[], (readonly Land[])[]>();

/**
 * The lands within LAND_REACH of (x, z), from a grid over the bay built once per lands array: every land
 * outside the list is further than LAND_REACH, so seabedY and openWater answer exactly as over all of them.
 * Outside the bay it is every land.
 */
export function nearLands(lands: readonly Land[], x: number, z: number): readonly Land[] {
  const col = Math.floor((x - BAY_BOUNDS.west) / CELL);
  const row = Math.floor((z - BAY_BOUNDS.north) / CELL);
  if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return lands;
  let grid = grids.get(lands);
  if (!grid) {
    grid = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const west = BAY_BOUNDS.west + c * CELL;
        const north = BAY_BOUNDS.north + r * CELL;
        // Distance between the cell and the land, both rectangles: no point in the cell is nearer the land than this.
        grid.push(lands.filter((l) => Math.max(l.west - (west + CELL), west - l.east, l.north - (north + CELL), north - l.south, 0) <= LAND_REACH));
      }
    }
    grids.set(lands, grid);
  }
  return grid[row * COLS + col]!;
}

/** Seabed height at (x, z): the shelf slopes from each land's seawall foot to the bay floor. */
export function seabedY(lands: readonly Land[], x: number, z: number): number {
  let d = Infinity;
  for (const l of nearLands(lands, x, z)) {
    // Distance outside the seawall's outer face, in the shelf's own (square-cornered) measure.
    const dx = Math.max(l.west - SEAWALL_THICKNESS - x, 0, x - l.east - SEAWALL_THICKNESS);
    const dz = Math.max(l.north - SEAWALL_THICKNESS - z, 0, z - l.south - SEAWALL_THICKNESS);
    d = Math.min(d, Math.max(dx, dz));
  }
  const t = Math.min(1, d / SHELF_REACH);
  return WATER_LEVEL - SHELF_DEPTH - (FLOOR_DEPTH - SHELF_DEPTH) * t;
}

/** True when (x, z) is inside some land or its seawall (anywhere the bay isn't). */
export function onLandOrWall(lands: readonly Land[], x: number, z: number, pad = SEAWALL_THICKNESS): boolean {
  return lands.some((l) => x >= l.west - pad && x <= l.east + pad && z >= l.north - pad && z <= l.south + pad);
}

/** The nearest shore edge to a point, as the land it bounds, which side, and how far the point is from the edge (+ out to sea). */
export interface ShoreSide {
  land: Land;
  /** 0 north, 1 south, 2 west, 3 east. */
  side: number;
  /** Outward normal (towards the water). */
  nx: number;
  nz: number;
  /** Signed distance from the land's edge along the normal: negative on land, positive over the water. */
  distance: number;
}

const SIDES: readonly { nx: number; nz: number }[] = [
  { nx: 0, nz: -1 },
  { nx: 0, nz: 1 },
  { nx: -1, nz: 0 },
  { nx: 1, nz: 0 },
];

export const sideNormal = (side: number): { nx: number; nz: number } => SIDES[side & 3]!;

/**
 * The shore side of `land` that (x, z) is closest to, counting only sides that face the water at
 * this spot (where another land carries on past the edge, as at the causeway's ends, there's no shore).
 */
export function nearestShore(lands: readonly Land[], x: number, z: number, reach: number): ShoreSide | null {
  let best: ShoreSide | null = null;
  for (const land of lands) {
    // Only lands whose seawall band (plus reach) contains the point along the edge.
    if (x < land.west - reach || x > land.east + reach || z < land.north - reach || z > land.south + reach) continue;
    const distances = [land.north - z, z - land.south, land.west - x, x - land.east];
    for (let side = 0; side < 4; side++) {
      const distance = distances[side]!;
      if (Math.abs(distance) > reach) continue;
      // Along the edge, the point must be beside this side (not past a corner).
      const along = side < 2 ? x >= land.west && x <= land.east : z >= land.north && z <= land.south;
      if (!along) continue;
      const { nx, nz } = SIDES[side]!;
      // Just over the edge, level with the point, must be water, not more land.
      const ex = side === 2 ? land.west - 0.01 : side === 3 ? land.east + 0.01 : x;
      const ez = side === 0 ? land.north - 0.01 : side === 1 ? land.south + 0.01 : z;
      if (lands.some((o) => o !== land && ex >= o.west && ex <= o.east && ez >= o.north && ez <= o.south)) continue;
      if (!best || Math.abs(distance) < Math.abs(best.distance)) best = { land, side, nx, nz, distance };
    }
  }
  return best;
}
