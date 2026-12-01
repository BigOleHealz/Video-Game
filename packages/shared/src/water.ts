import { edgeOf, shoreEdges, type Bounds, type Land } from './world/block';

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

/**
 * Sandy shores (lands of kind 'sand') have no seawall: the beach runs out into the bay at BEACH_SLOPE, so
 * people walk in and wade until it's deep enough to swim. Past the shelf's depth it drops off steeply onto
 * the ordinary shelf. Distances are from the sand's edge, rounded at the corners (Euclidean), so the slope
 * also wraps round onto a neighbouring land's seawall where the beach meets it.
 */
export const BEACH_SLOPE = 1 / 8;
/** Where the gentle slope ends (as deep as the shelf at a seawall's foot), and the drop-off's grade past it. */
const BEACH_TOE_Y = WATER_LEVEL - SHELF_DEPTH;
export const BEACH_TOE = -BEACH_TOE_Y / BEACH_SLOPE;
const BEACH_DROP = 1 / 2;
/** Metres out from the sand's edge where the beach meets the water. */
export const BEACH_WATERLINE = -WATER_LEVEL / BEACH_SLOPE;

/** How far out a beach reaches: where its drop-off meets the ordinary shelf (past it the seabed is the shelf's). */
export const BEACH_REACH = (BEACH_TOE_Y + BEACH_TOE * BEACH_DROP - (WATER_LEVEL - SHELF_DEPTH) - ((FLOOR_DEPTH - SHELF_DEPTH) * SEAWALL_THICKNESS) / SHELF_REACH) / (BEACH_DROP - (FLOOR_DEPTH - SHELF_DEPTH) / SHELF_REACH);

/** The ordinary shelf `d` metres out from a seawall's outer face. */
const shelfAt = (d: number): number => WATER_LEVEL - SHELF_DEPTH - (FLOOR_DEPTH - SHELF_DEPTH) * Math.min(1, Math.max(0, d) / SHELF_REACH);

/** Height of a beach `o` metres out from its sand's edge (0 at the edge, the street's level). */
export function beachProfile(o: number): number {
  if (o <= 0) return 0;
  const beach = o <= BEACH_TOE ? -o * BEACH_SLOPE : BEACH_TOE_Y - (o - BEACH_TOE) * BEACH_DROP;
  return Math.max(beach, shelfAt(o - SEAWALL_THICKNESS));
}

/** Metres from (x, z) out to the nearest point of `l` (0 inside it). */
export function distanceOut(l: Land, x: number, z: number): number {
  const dx = Math.max(l.west - x, 0, x - l.east);
  const dz = Math.max(l.north - z, 0, z - l.south);
  return Math.hypot(dx, dz);
}

/**
 * The ground under a walker off the edge of the land, on a beach's slope: the beach's height at (x, z), or
 * undefined where it isn't beach (on land, or out of reach of any sand). Walkers and waders stand on it.
 */
export function beachGround(lands: readonly Land[], x: number, z: number): number | undefined {
  let best: number | undefined;
  for (const l of nearLands(lands, x, z)) {
    if (x >= l.west && x <= l.east && z >= l.north && z <= l.south) return undefined;
    if (l.kind !== 'sand') continue;
    const o = distanceOut(l, x, z);
    if (o > BEACH_REACH) continue;
    const y = beachProfile(o);
    if (best === undefined || y > best) best = y;
  }
  return best;
}

/** Seabed height at (x, z): the shelf slopes from each land's seawall foot to the bay floor, and beaches slope in. */
export function seabedY(lands: readonly Land[], x: number, z: number): number {
  let d = Infinity;
  let beach = -Infinity;
  for (const l of nearLands(lands, x, z)) {
    // A bridge stands over the water on its piers: the bay goes on under it.
    if (l.kind === 'bridge') continue;
    if (l.kind === 'sand') {
      beach = Math.max(beach, beachProfile(distanceOut(l, x, z)));
      continue;
    }
    // Distance outside the seawall's outer face, in the shelf's own (square-cornered) measure.
    const dx = Math.max(l.west - SEAWALL_THICKNESS - x, 0, x - l.east - SEAWALL_THICKNESS);
    const dz = Math.max(l.north - SEAWALL_THICKNESS - z, 0, z - l.south - SEAWALL_THICKNESS);
    d = Math.min(d, Math.max(dx, dz));
  }
  return Math.max(shelfAt(d), beach);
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
 * The seawalled shore side of `land` that (x, z) is closest to, counting only sides that face the water at
 * this spot (where another land carries on past the edge, as at the causeway's ends, there's no shore).
 * Beaches have no seawall, so sand lands are left out: nobody vaults or climbs there, they walk.
 */
export function nearestShore(lands: readonly Land[], x: number, z: number, reach: number): ShoreSide | null {
  let best: ShoreSide | null = null;
  // A land in reach of the point is in reach of its grid cell, so the cell's short list (in the same order) will do.
  const candidates = reach <= LAND_REACH ? nearLands(lands, x, z) : lands;
  for (const land of candidates) {
    if (land.kind === 'sand') continue;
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

/** A tilted box lying under a beach's slope: centre, half extents, and rotation (a quaternion). */
export interface BeachSlab {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  q: { x: number; y: number; z: number; w: number };
}

/**
 * Boxes whose tops lie on each beach side's gentle slope (to BEACH_TOE), for physics that needs a real surface
 * there: the client's ragdolls (people walking it stand on beachGround, which needs none). Corners are left out.
 */
export function beachSlabs(lands: readonly Land[]): BeachSlab[] {
  const out: BeachSlab[] = [];
  const half = 0.25;
  const angle = Math.atan(BEACH_SLOPE);
  const along = (BEACH_TOE * Math.hypot(1, BEACH_SLOPE)) / 2;
  // Surface midpoint, then down along the slab's normal by its half thickness.
  const [ny, no] = [Math.cos(angle), Math.sin(angle)];
  const midO = BEACH_TOE / 2;
  const y = -midO * BEACH_SLOPE - half * ny;
  for (const l of lands.filter((k) => k.kind === 'sand')) {
    for (const e of shoreEdges(lands).filter((k) => edgeOf(k, l))) {
      const mid = (e.from + e.to) / 2;
      const length = (e.to - e.from) / 2;
      const o = e.at + e.out * (midO - half * no);
      if (e.axis === 'x') {
        const phi = e.out * angle;
        out.push({ x: mid, y, z: o, hx: length, hy: half, hz: along, q: { x: Math.sin(phi / 2), y: 0, z: 0, w: Math.cos(phi / 2) } });
      } else {
        const psi = -e.out * angle;
        out.push({ x: o, y, z: mid, hx: along, hy: half, hz: length, q: { x: 0, y: 0, z: Math.sin(psi / 2), w: Math.cos(psi / 2) } });
      }
    }
  }
  return out;
}

/** What a car's wheels are on at (x, z): its height, sand (a beach, flat or sloping into the bay) or the street. */
export interface CarGround {
  y: number;
  sand: boolean;
}

/** The ground under a car: a beach's slope (below the sand, into the water), a beach's flat sand, the street at 0, or the seabed out in the bay. */
export function carGround(lands: readonly Land[], x: number, z: number): CarGround {
  const slope = beachGround(lands, x, z);
  if (slope !== undefined) return { y: slope, sand: true };
  for (const l of nearLands(lands, x, z)) {
    if (x >= l.west && x <= l.east && z >= l.north && z <= l.south) return { y: 0, sand: l.kind === 'sand' };
  }
  // Out in the bay (driven off a beach): the seabed.
  return { y: seabedY(lands, x, z), sand: true };
}

/**
 * The ground's tilt under a car at (x, z) heading `yaw`: nose-up pitch and right-side-up roll (rad), measured
 * across the car's own footprint so it eases over the sand's edge. 0, 0 on the flat.
 */
export function carTilt(lands: readonly Land[], x: number, z: number, yaw: number, halfLength: number, halfWidth: number): { pitch: number; roll: number } {
  const [fx, fz] = [-Math.sin(yaw), -Math.cos(yaw)];
  const [rx, rz] = [Math.cos(yaw), -Math.sin(yaw)];
  const h = (a: number, b: number) => carGround(lands, x + fx * a + rx * b, z + fz * a + rz * b).y;
  return {
    pitch: Math.atan2(h(halfLength, 0) - h(-halfLength, 0), 2 * halfLength),
    roll: Math.atan2(h(0, halfWidth) - h(0, -halfWidth), 2 * halfWidth),
  };
}
