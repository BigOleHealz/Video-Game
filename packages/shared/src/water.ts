import { basinGround, edgeOf, insideLand, polygonDistance, polygonDistanceWithin, polygonInside, shoreEdges, type Bounds, type Land } from './world/block';
import { COAST_EXACT, coastDistance, coastEdgeNear, coastGrid, coastInside, coastSigned } from './world/coast-grid';
import { CAY_BANK_BOUNDS, cayBankY } from './world/cay-bank';
import { GLADE_BOX, gladesBedY, gladeWadeY } from './world/glades-bank';
import { NORTH_POINT_BANK_BOUNDS, northPointBankY } from './world/north-point-bank';
import { MIAMI_BANK_BOUNDS, miamiBankY } from './world/miami/bank';
import { MIAMI_CHANNEL, MIAMI_SEA } from './world/miami/frame';
import { miamiGroundY } from './world/miami/ground';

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
 * The bay's shallow plateau: the islands, their shelves and the flat bay floor between them, FLOOR_DEPTH deep. Every
 * land is well inside it (more than LAND_REACH from its edge), so past it no shore shapes the seabed. Fine-grained
 * things that only matter near the islands (land lookups, sea grass, the dogs' way out, sea life's home waters) cover
 * just this. It takes in the pocket-room zone (below) so the floor under those rooms stays the plateau's.
 */
export const SHELF_BOUNDS: Bounds = { west: -320, east: 270, north: -580, south: 240 };

/**
 * The swimmable, sailable sea: past the plateau's edge the seabed drops off into deep open water (offshoreDrop), out
 * to these invisible walls. They stand at about the airspace's soft edge (AIRSPACE_MARGIN past the outermost lands),
 * so anywhere an aircraft flies freely it has sea under it to ditch in.
 */
// Pulled in from { west: -850, east: 700, north: -1110, south: 690 } so the far land stands half as far off; the north
// wall still leaves the deep wreck (DEEP_WRECK_SITE) 50 m of open water beyond its rim. Since the Isla Larga crossing
// the sea runs east past Isla Larga, and south past the airport island (docs/PLAN.md). Since North Point (the north tip
// of the Isla Larga barrier island, world/north-point.ts) its east wall stands AIRSPACE_MARGIN past that island's
// Atlantic beach: open ocean east of it, with the North Beach and South Beach backdrops gone.
export const BAY_BOUNDS: Bounds = { west: -536, east: 5360, north: -810, south: 520 };

/**
 * The sea's annex north of the bay (docs/PLAN.md, "Sawgrass Island" and "Isla Larga barrier island"): Sawgrass Island and
 * its flats north of the keys, the cruise channel, the open bay east of it and the barrier island's north end, North
 * Point, out to about 320 m past both islands' north tips. It runs east as far as the bay's east wall (one rectangle from
 * Sawgrass to the Atlantic) and south to the bay's south wall so the union erodes evenly (inBay's pad) across the seam at
 * the bay's north wall.
 */
export const GLADE_ANNEX: Bounds = { west: 560, east: 5360, north: -3300, south: 520 };

/**
 * The swimmable, sailable sea, a union of rectangles: the bay, the glade's annex, and (docs/MIAMI-ISLAND.md) the
 * channel north past Sawgrass Island and North Point and the Miami sea it opens into (north of the original map since
 * 2026-12-11; the bay's south wall is whole again).
 */
export const SEA_BOUNDS: readonly Bounds[] = [BAY_BOUNDS, GLADE_ANNEX, MIAMI_CHANNEL, MIAMI_SEA];

/** A stretch of the sea's invisible wall: from (x0, z0) to (x1, z1), facing out along (nx, nz). */
export interface SeaWall {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  nx: number;
  nz: number;
}

const inAnyRect = (rects: readonly Bounds[], x: number, z: number): boolean => rects.some((b) => x >= b.west && x <= b.east && z >= b.north && z <= b.south);

/**
 * The outline of a union of rectangles as walls facing out: each rectangle's sides, less every stretch with sea on its
 * outer side (inside another rectangle) and less the stretches an earlier rectangle's side already lies along (one
 * wall where two rectangles share a side), with collinear pieces that meet joined into one.
 */
export function rectUnionWalls(rects: readonly Bounds[]): SeaWall[] {
  const walls: SeaWall[] = [];
  rects.forEach((b, i) => {
    const sides = [
      { along: 'x', at: b.south, lo: b.west, hi: b.east, nx: 0, nz: 1 },
      { along: 'x', at: b.north, lo: b.west, hi: b.east, nx: 0, nz: -1 },
      { along: 'z', at: b.east, lo: b.north, hi: b.south, nx: 1, nz: 0 },
      { along: 'z', at: b.west, lo: b.north, hi: b.south, nx: -1, nz: 0 },
    ] as const;
    for (const side of sides) {
      // Every other rectangle's corners along this side split it; each piece is kept or dropped whole.
      const cuts = new Set<number>([side.lo, side.hi]);
      for (const o of rects) for (const v of side.along === 'x' ? [o.west, o.east] : [o.north, o.south]) if (v > side.lo && v < side.hi) cuts.add(v);
      const ts = [...cuts].sort((p, q) => p - q);
      for (let k = 0; k + 1 < ts.length; k++) {
        const [a, c] = [ts[k]!, ts[k + 1]!];
        if (c - a < 1e-6) continue;
        const m = (a + c) / 2;
        const [px, pz] = side.along === 'x' ? [m, side.at] : [side.at, m];
        // Sea a step outside: no wall here.
        if (inAnyRect(rects, px + side.nx * 0.5, pz + side.nz * 0.5)) continue;
        // Already walled by an earlier rectangle's side on the same line, facing the same way.
        const dup = rects.slice(0, i).some((o) => {
          const at = side.nx > 0 ? o.east : side.nx < 0 ? o.west : side.nz > 0 ? o.south : o.north;
          const [lo, hi] = side.along === 'x' ? [o.west, o.east] : [o.north, o.south];
          return Math.abs(at - side.at) < 1e-6 && m > lo && m < hi;
        });
        if (dup) continue;
        walls.push(side.along === 'x' ? { x0: a, z0: side.at, x1: c, z1: side.at, nx: side.nx, nz: side.nz } : { x0: side.at, z0: a, x1: side.at, z1: c, nx: side.nx, nz: side.nz });
      }
    }
  });
  // Join pieces end to end on the same line facing the same way.
  walls.sort((p, q) => p.nx - q.nx || p.nz - q.nz || (p.nz !== 0 ? p.z0 - q.z0 || p.x0 - q.x0 : p.x0 - q.x0 || p.z0 - q.z0));
  const out: SeaWall[] = [];
  for (const w of walls) {
    const last = out[out.length - 1];
    if (last && last.nx === w.nx && last.nz === w.nz && Math.abs(last.x1 - w.x0) < 1e-6 && Math.abs(last.z1 - w.z0) < 1e-6) {
      last.x1 = w.x1;
      last.z1 = w.z1;
    } else out.push({ ...w });
  }
  return out;
}

/** The walls round SEA_BOUNDS' outline (worked out once: a pure function of constants). */
const SEA_WALLS = rectUnionWalls(SEA_BOUNDS);
export function seaWalls(): SeaWall[] {
  return SEA_WALLS.map((w) => ({ ...w }));
}

/** The box round the whole sea. */
export const SEA_EXTENT: Bounds = {
  west: Math.min(...SEA_BOUNDS.map((b) => b.west)),
  east: Math.max(...SEA_BOUNDS.map((b) => b.east)),
  north: Math.min(...SEA_BOUNDS.map((b) => b.north)),
  south: Math.max(...SEA_BOUNDS.map((b) => b.south)),
};

/**
 * Metres (x, z) lies outside a union of rectangles (0 inside one), and the unit direction out from the nearest: the
 * airspace's edge (aircraft.ts) follows the sea's walls (SEA_BOUNDS) this way.
 */
export function pastRects(rects: readonly Bounds[], x: number, z: number): { past: number; nx: number; nz: number } {
  let best = { past: Infinity, nx: 0, nz: 0 };
  for (const b of rects) {
    const dx = Math.max(b.west - x, 0, x - b.east);
    const dz = Math.max(b.north - z, 0, z - b.south);
    const past = Math.hypot(dx, dz);
    if (past === 0) return { past: 0, nx: 0, nz: 0 };
    if (past < best.past) best = { past, nx: (x < b.west ? -dx : dx) / past, nz: (z < b.north ? -dz : dz) / past };
  }
  return best;
}

/**
 * The bay the far land (regions.ts) is drawn round: the sea's walls before it ran east to Isla Larga. The core of the
 * bay's sea life, rocks, grass and smuggling drops stays inside it too: the long crossing beyond is open deep water.
 */
export const BACKDROP_BAY: Bounds = { west: -536, east: 452, north: -810, south: 520 };

/**
 * The pocket rooms south of the mainland (the casino and its wings, the hero towers' floors) stand over the bay here,
 * drawn only from inside. The sea is fenced off round them (invisible walls marked by a line of buoys), so nobody
 * swims or sails into their walls from outside; its north side is where the bay used to end.
 */
export const POCKET_ZONE: Bounds = { west: -112, east: 112, north: 125, south: 212 };

/** True when (x, z) is in the sea's bounds by at least `pad`, and clear of the pocket-room zone by `pad`. */
export function inBay(x: number, z: number, pad = 0): boolean {
  if (!SEA_BOUNDS.some((b) => x >= b.west + pad && x <= b.east - pad && z >= b.north + pad && z <= b.south - pad)) return false;
  const k = POCKET_ZONE;
  return x < k.west - pad || x > k.east + pad || z < k.north - pad || z > k.south + pad;
}

/**
 * The drop-off past the plateau's edge: a lip, then a steep wall down to the deep floor, which keeps on sloping gently
 * out to sea. Extra depth (m, below the bay floor) `o` metres out from the plateau's edge (rounded at its corners).
 */
const LIP = 10;
const WALL_FOOT = 40;
const WALL_DROP = 32;
const SLOPE_END = 420;
const SLOPE_DROP = 18;
/** The deepest the sea gets (m below the surface), out at the far end of the slope. */
export const DEEP_DEPTH = FLOOR_DEPTH + WALL_DROP + SLOPE_DROP;
const smooth = (a: number, b: number, t: number): number => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
export function offshoreDrop(o: number): number {
  if (o <= 0) return 0;
  return WALL_DROP * smooth(LIP, WALL_FOOT, o) + SLOPE_DROP * smooth(WALL_FOOT - 10, SLOPE_END, o);
}

/** The deep floor the Arches' spur stands on (and the seabed under it): the wall's foot. */
export const ARCH_FLOOR = WATER_LEVEL - FLOOR_DEPTH - offshoreDrop(58);

/** Metres from (x, z) out past the plateau's edge (0 on it). */
export function outsideShelf(x: number, z: number): number {
  const b = SHELF_BOUNDS;
  return Math.hypot(Math.max(b.west - x, 0, x - b.east), Math.max(b.north - z, 0, z - b.south));
}

/** The open seabed at (x, z), ignoring shores: the flat bay floor on the plateau, the reef wall and the deep past it. */
export function deepSeabedY(x: number, z: number): number {
  // North of the keys, Sawgrass Island's flats and marsh (world/glades-bank.ts).
  return Math.max(openSeabedY(x, z), gladesBedY(x, z));
}

/**
 * deepSeabedY without Sawgrass Island's bed: the open sea's floor, which the client draws coarsely over the whole sea
 * (the island draws its own bed, in tiles, where it stands higher).
 */
export function openSeabedY(x: number, z: number): number {
  const y = WATER_LEVEL - FLOOR_DEPTH - wallDrop(x, z, outsideShelf(x, z));
  // Under the Arches' spur (sea-arches.ts) the floor is let down to the wall's foot, inside the spur's stone.
  const drop = archFloorDrop(x, z);
  // The tropical keys' shallow bank rises out of the deep north of the highway (world/cay-bank.ts).
  // And North Point's flats and Atlantic shelf (world/north-point-bank.ts).
  return Math.max(drop > 0 ? y + (ARCH_FLOOR - y) * drop : y, cayBankY(x, z), northPointBankY(x, z), miamiBankY(x, z));
}

/** Where the Arches (sea-arches.ts) meet the plateau's edge: their frame's origin (u out to sea, west; v along, north). */
export const ARCH_SITE = { x: SHELF_BOUNDS.west, z: -400, radius: 62 } as const;
/** Site frame to world. */
export function archToWorld(u: number, v: number): { x: number; z: number } {
  return { x: ARCH_SITE.x - u, z: ARCH_SITE.z - v };
}
/** World to the site's frame. */
export function worldToArch(x: number, z: number): { u: number; v: number } {
  return { u: ARCH_SITE.x - x, v: ARCH_SITE.z - z };
}
/** The Arches' spur: a rounded slab out from the wall (centre, half sizes, corner radius, in the site's frame). */
export const SPUR = { u: 27, v: 0, hu: 20, hv: 9.5, round: 6 } as const;

/** Signed distance to a rounded rectangle in the plane (centred, half sizes, corner radius). */
export function roundRect(px: number, py: number, hx: number, hy: number, r: number): number {
  const qx = Math.abs(px) - hx + r;
  const qy = Math.abs(py) - hy + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/**
 * How much the seabed at (x, z) is let down to the deep floor under the Arches' spur (0 outside it, 1 well inside): the
 * spur's stone stands there instead, so its tunnel isn't underground. The change happens inside the rock, out of sight.
 */
export function archFloorDrop(x: number, z: number): number {
  const u = ARCH_SITE.x - x;
  const v = ARCH_SITE.z - z;
  if (u < SPUR.u - SPUR.hu - 1 || u > SPUR.u + SPUR.hu + 1 || Math.abs(v - SPUR.v) > SPUR.hv + 1) return 0;
  const inset = -roundRect(u - SPUR.u, v - SPUR.v, SPUR.hu, SPUR.hv, SPUR.round);
  const t = Math.min(1, Math.max(0, (inset - 1.5) / 1.5));
  return t * t * (3 - 2 * t);
}

/*
 * The reef wall. offshoreDrop is the drop-off's broad profile; down the wall itself (WALL_SHAPED_FROM..WALL_SHAPED_TO
 * out) the rock is shaped into what a diver sees on a real Caribbean wall:
 *
 * - Spurs and grooves: the wall's edge wanders in and out along its length, with buttresses standing out to sea and
 *   narrow gullies cut back into it (the profile is shifted out or in, by noise along the wall).
 * - Strata: the limestone steps down in bands, a flat ledge then a short cliff, each band a few metres high, the bands'
 *   height and level drifting along the wall.
 *
 * Every shape here is a function of the distance along the wall (wallS) and the distance out, so down any line straight
 * out from the plateau the seabed only ever goes down: a swimmer meets each cliff as a wall to rise over (swim.ts),
 * never an overhang. The client draws the overhanging lips on top (reef-wall view). Outside the band it's offshoreDrop.
 */
const WALL_SHAPED_FROM = 4;
export const WALL_SHAPED_TO = 64;
/** Radius (m) the along-the-wall distance is measured at round the plateau's corners. */
const CORNER_ARC = 40;
const SIDE_X = SHELF_BOUNDS.east - SHELF_BOUNDS.west;
const SIDE_Z = SHELF_BOUNDS.south - SHELF_BOUNDS.north;
const CORNER_LENGTH = (Math.PI / 2) * CORNER_ARC;
/** Metres round the whole plateau's edge, as wallS counts them. */
export const WALL_PERIMETER = 2 * SIDE_X + 2 * SIDE_Z + 4 * CORNER_LENGTH;

/**
 * Distance along the plateau's edge (m, 0..WALL_PERIMETER) of the wall at (x, z): from the north-west corner east along
 * the north side, round the north-east corner (counted at CORNER_ARC), south down the east side, and so on clockwise.
 * Every point on a line straight out from the edge (or fanned out from a corner) shares one value.
 */
export function wallS(x: number, z: number): number {
  const { west, east, north, south } = SHELF_BOUNDS;
  const cx = x < west ? west : x > east ? east : x;
  const cz = z < north ? north : z > south ? south : z;
  const ox = x - cx;
  const oz = z - cz;
  const corner = ox !== 0 && oz !== 0;
  if (!corner) {
    // Past a side, or on the plateau (where it's never asked for shape): the nearest side.
    const side = oz < 0 ? 0 : ox > 0 ? 1 : oz > 0 ? 2 : ox < 0 ? 3 : [z - north, east - x, south - z, x - west].reduce((best, d, i, all) => (d < all[best]! ? i : best), 0);
    if (side === 0) return cx - west;
    if (side === 1) return SIDE_X + CORNER_LENGTH + (cz - north);
    if (side === 2) return SIDE_X + SIDE_Z + 2 * CORNER_LENGTH + (east - cx);
    return 2 * SIDE_X + SIDE_Z + 3 * CORNER_LENGTH + (south - cz);
  }
  // Round a corner: by the angle out from it, clockwise.
  const a = Math.atan2(Math.abs(oz), Math.abs(ox)) / (Math.PI / 2);
  if (ox > 0 && oz < 0) return SIDE_X + (1 - a) * CORNER_LENGTH;
  if (ox > 0 && oz > 0) return SIDE_X + SIDE_Z + CORNER_LENGTH + a * CORNER_LENGTH;
  if (ox < 0 && oz > 0) return 2 * SIDE_X + SIDE_Z + 2 * CORNER_LENGTH + (1 - a) * CORNER_LENGTH;
  return 2 * SIDE_X + 2 * SIDE_Z + 3 * CORNER_LENGTH + a * CORNER_LENGTH;
}

/** The world point `o` metres out from the plateau's edge at wall distance `s` (the inverse of wallS and outsideShelf). */
export function wallPoint(s: number, o: number): { x: number; z: number } {
  const { west, east, north, south } = SHELF_BOUNDS;
  let t = ((s % WALL_PERIMETER) + WALL_PERIMETER) % WALL_PERIMETER;
  const arc = (cx: number, cz: number, a0: number, f: number) => {
    const a = a0 + f * (Math.PI / 2);
    return { x: cx + Math.cos(a) * o, z: cz + Math.sin(a) * o };
  };
  if (t < SIDE_X) return { x: west + t, z: north - o };
  t -= SIDE_X;
  if (t < CORNER_LENGTH) return arc(east, north, -Math.PI / 2, t / CORNER_LENGTH);
  t -= CORNER_LENGTH;
  if (t < SIDE_Z) return { x: east + o, z: north + t };
  t -= SIDE_Z;
  if (t < CORNER_LENGTH) return arc(east, south, 0, t / CORNER_LENGTH);
  t -= CORNER_LENGTH;
  if (t < SIDE_X) return { x: east - t, z: south + o };
  t -= SIDE_X;
  if (t < CORNER_LENGTH) return arc(west, south, Math.PI / 2, t / CORNER_LENGTH);
  t -= CORNER_LENGTH;
  if (t < SIDE_Z) return { x: west - o, z: south - t };
  t -= SIDE_Z;
  return arc(west, north, Math.PI, Math.min(1, t / CORNER_LENGTH));
}

/** Smooth seeded noise along the wall (-1..1), repeating exactly once round it, with features about `cell` metres apart. */
function wallNoise(s: number, cell: number, seed: number): number {
  const n = Math.max(1, Math.round(WALL_PERIMETER / cell));
  const u = (s / WALL_PERIMETER) * n;
  const i = Math.floor(u);
  const f = u - i;
  const a = latticeValue((((i % n) + n) % n) + seed * 7919);
  const b = latticeValue(((((i + 1) % n) + n) % n) + seed * 7919);
  return a + (b - a) * f * f * (3 - 2 * f);
}

function latticeValue(k: number): number {
  let h = Math.imul(k ^ 0x5bd1e995, 0x27d4eb2d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  return ((h >>> 0) / 4294967296) * 2 - 1;
}

/** The wall's shape at one place along it: how far its profile is shifted out, and its strata. */
export interface WallShape {
  /** Metres the profile is pushed out to sea here (negative: a buttress), at full strength mid-wall. */
  shift: number;
  /** Height (m) of a stratum, and where the bands fall (fraction of a band). */
  band: number;
  phase: number;
  /** Where along the wall this is (each band comes and goes along it). */
  s: number;
}

/** The wall's shape at distance `s` along it. */
export function wallShape(s: number): WallShape {
  // Broad spurs and bays, and narrow gullies (sharp-bottomed: where the noise crosses zero).
  const broad = wallNoise(s, 34, 1) * 0.7 + wallNoise(s, 13, 2) * 0.3;
  // Gullies come in all depths: some cut deep, some barely mark the face, some aren't there at all.
  const groove = Math.max(0, 1 - Math.abs(wallNoise(s, 14, 3)) * 3.5) ** 2 * smooth(-0.6, 0.5, wallNoise(s, 37, 9));
  return {
    shift: broad * 5 + groove * 6,
    band: 4.2 + wallNoise(s, 70, 4) * 1.1 + wallNoise(s, 17, 6) * 0.5,
    // The bands' level wanders along the wall, slowly and by a metre or so over a few metres.
    phase: wallNoise(s, 55, 5) * 0.45 + wallNoise(s, 8, 7) * 0.22 + 0.5,
    s,
  };
}

/** How strongly the wall is shaped `o` metres out: none on the plateau's floor or out on the deep slope. */
function shapedBy(o: number): number {
  return smooth(WALL_SHAPED_FROM, 16, o) * (1 - smooth(40, WALL_SHAPED_TO, o));
}

/** Where (0..1) a depth below the bay floor falls in its stratum: 0 the top of a ledge, LEDGE..1 the cliff below its lip. */
export const LEDGE = 0.5;
/** The strata's strength at a depth below the bay floor: none at the lip or the foot. */
function strataBy(d: number): number {
  return smooth(1.2, 4.5, d) * (1 - smooth(27, 32.5, d));
}

/** No band reaching deeper than this below the bay floor is stepped: the wall's foot, where it runs out onto the slope. */
const STRATA_FLOOR = 32;

/** How strongly band `i` is stepped: as the wall is at its middle, and not at all for a band reaching above the bay floor or past the foot. */
function bandStrength(i: number, shape: WallShape): number {
  if (i - shape.phase < 0 || (i + 1 - shape.phase) * shape.band > STRATA_FLOOR) return 0;
  // A band's ledge runs a way along the wall, then weathers back into a plain slope, then comes again.
  const runs = smooth(-0.35, 0.35, wallNoise(shape.s + i * 53.7, 15, 8 + i));
  return strataBy((i + 0.5 - shape.phase) * shape.band) * (0.25 + 0.75 * runs);
}

/**
 * The extra depth below the bay floor at (x, z), `o` metres out from the plateau's edge: offshoreDrop, shaped into the
 * reef wall's spurs, gullies and strata down the drop-off.
 */
export function wallDrop(x: number, z: number, o: number): number {
  if (o <= WALL_SHAPED_FROM || o >= WALL_SHAPED_TO) return offshoreDrop(o);
  const shape = wallShape(wallS(x, z));
  return strataDepth(wallProfile(shape, o), shape);
}

/** The wall's depth below the bay floor `o` metres out with this shape's spurs and gullies, before its strata step it. */
export function wallProfile(shape: WallShape, o: number): number {
  return offshoreDrop(o + shapedBy(o) * shape.shift);
}

/** A depth below the bay floor stepped into the shape's strata (flat ledges, steep cliffs between them). */
export function strataDepth(d: number, shape: WallShape): number {
  const u = d / shape.band + shape.phase;
  const i = Math.floor(u);
  // Each band is stepped as strongly as the wall is at its middle: the same whole band, so down the wall the seabed
  // never turns back up where the strata fade in or out.
  const k = bandStrength(i, shape);
  if (k <= 0) return d;
  const f = u - i;
  return (i + f + k * (smooth(LEDGE, 0.94, f) - f) - shape.phase) * shape.band;
}

/** Where (0..1) the seabed at depth `d` below the bay floor falls in its stratum (see LEDGE), and how strongly stepped it is there. */
export function strataAt(d: number, shape: WallShape): { f: number; strength: number } {
  const u = d / shape.band + shape.phase;
  const i = Math.floor(u);
  return { f: u - i, strength: bandStrength(i, shape) };
}

/**
 * The big shipwreck's spot (shipwreck.ts): on the deep floor past the drop-off north of Lantern Point, about 43 m down,
 * with room round it and nothing else placed there.
 */
export const DEEP_WRECK_SITE = { x: -60, z: -680, radius: 40 } as const;

/** Lands further than this (square-cornered, from the land's edge) can't change seabedY: past the shelf the floor is flat. */
export const LAND_REACH = SEAWALL_THICKNESS + SHELF_REACH;
const CELL = 16;
const COLS = Math.ceil((SHELF_BOUNDS.east - SHELF_BOUNDS.west) / CELL);
const ROWS = Math.ceil((SHELF_BOUNDS.south - SHELF_BOUNDS.north) / CELL);
const grids = new WeakMap<readonly Land[], (readonly Land[])[]>();
/** Off the plateau, a coarser grid over the whole sea does the same (the crossing's islands, the keys, Sawgrass Island). */
const FAR_CELL = 128;
const FAR_COLS = Math.ceil((SEA_EXTENT.east - SEA_EXTENT.west) / FAR_CELL);
const FAR_ROWS = Math.ceil((SEA_EXTENT.south - SEA_EXTENT.north) / FAR_CELL);
const farGrids = new WeakMap<readonly Land[], (readonly Land[])[]>();

/**
 * The lands within LAND_REACH of (x, z), from a grid over the plateau built once per lands array: every land
 * outside the list is further than LAND_REACH, so seabedY and openWater answer exactly as over all of them.
 * Off the plateau it is every land.
 */
export function nearLands(lands: readonly Land[], x: number, z: number): readonly Land[] {
  const col = Math.floor((x - SHELF_BOUNDS.west) / CELL);
  const row = Math.floor((z - SHELF_BOUNDS.north) / CELL);
  if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return farLands(lands, x, z);
  let grid = grids.get(lands);
  if (!grid) {
    grid = [];
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const west = SHELF_BOUNDS.west + c * CELL;
        const north = SHELF_BOUNDS.north + r * CELL;
        // Distance between the cell and the land, both rectangles: no point in the cell is nearer the land than this.
        grid.push(lands.filter((l) => Math.max(l.west - (west + CELL), west - l.east, l.north - (north + CELL), north - l.south, 0) <= LAND_REACH));
      }
    }
    grids.set(lands, grid);
  }
  return grid[row * COLS + col]!;
}

/** nearLands off the plateau: the lands within LAND_REACH of the point's far-grid cell (every land past the sea's box). */
function farLands(lands: readonly Land[], x: number, z: number): readonly Land[] {
  const col = Math.floor((x - SEA_EXTENT.west) / FAR_CELL);
  const row = Math.floor((z - SEA_EXTENT.north) / FAR_CELL);
  if (col < 0 || col >= FAR_COLS || row < 0 || row >= FAR_ROWS) return lands;
  let grid = farGrids.get(lands);
  if (!grid) {
    grid = [];
    // Neighbouring cells mostly hold the same lands (real Miami's boxes span hundreds of cells): one list each, shared.
    const lists = new Map<string, readonly Land[]>();
    for (let r = 0; r < FAR_ROWS; r++) {
      for (let c = 0; c < FAR_COLS; c++) {
        const west = SEA_EXTENT.west + c * FAR_CELL;
        const north = SEA_EXTENT.north + r * FAR_CELL;
        const picked: number[] = [];
        lands.forEach((l, i) => {
          if (Math.max(l.west - (west + FAR_CELL), west - l.east, l.north - (north + FAR_CELL), north - l.south, 0) <= LAND_REACH) picked.push(i);
        });
        const key = picked.join();
        let list = lists.get(key);
        if (!list) lists.set(key, (list = picked.map((i) => lands[i]!)));
        grid.push(list);
      }
    }
    farGrids.set(lands, grid);
  }
  return grid[row * FAR_COLS + col]!;
}

const solids = new WeakMap<readonly Land[], (Land | null)[]>();

/**
 * The land that every point of (x, z)'s nearLands cell is inside, when nothing else there could answer first: the
 * first land of the cell's list to touch the cell at all is a flat, plain rectangle (no outline, no relief) that holds the whole cell,
 * with a hair to spare. Null otherwise. Street corners, beaches and the water are left to the full test.
 */
function solidLand(lands: readonly Land[], x: number, z: number): Land | null {
  const col = Math.floor((x - SHELF_BOUNDS.west) / CELL);
  const row = Math.floor((z - SHELF_BOUNDS.north) / CELL);
  if (col < 0 || col >= COLS || row < 0 || row >= ROWS) return null;
  let solid = solids.get(lands);
  if (!solid) {
    solid = [];
    const HAIR = 1e-6;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const west = SHELF_BOUNDS.west + c * CELL;
        const north = SHELF_BOUNDS.north + r * CELL;
        const first = nearLands(lands, west + CELL / 2, north + CELL / 2).find((l) => l.west <= west + CELL + HAIR && l.east >= west - HAIR && l.north <= north + CELL + HAIR && l.south >= north - HAIR);
        const holds = !!first && !first.outline && !first.relief && first.west <= west - HAIR && first.east >= west + CELL + HAIR && first.north <= north - HAIR && first.south >= north + CELL + HAIR;
        solid.push(holds ? first : null);
      }
    }
    solids.set(lands, solid);
  }
  return solid[row * COLS + col]!;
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

/**
 * distanceOut where only distances up to `cap` matter (a beach's profile is the open shelf's floor past LAND_REACH): exact under `cap`,
 * at least `cap` past it, and quicker there on a long coast (polygonDistanceWithin).
 */
function distanceOutWithin(l: Land, x: number, z: number, cap: number): number {
  if (!l.outline) return distanceOut(l, x, z);
  if (l.zone && cap <= COAST_EXACT) return Math.max(0, coastSigned(coastGrid(l.outline), x, z, cap));
  const bx = Math.max(l.west - x, 0, x - l.east);
  const bz = Math.max(l.north - z, 0, z - l.south);
  if (bx > BEACH_REACH + LAND_REACH || bz > BEACH_REACH + LAND_REACH) return Math.hypot(bx, bz);
  const far = farFromCoast(l, x, z);
  if (far > 0) return far;
  if (polygonInside(l.outline, x, z)) return 0;
  return Math.max(0, polygonDistanceWithin(l.outline, x, z, cap));
}

/**
 * An isle's coast distance on a coarse grid over its box and the reach round it (worked out once per isle, a pure
 * lookup): at each cell's centre, the distance out (0 inside). For distanceOut, which is only exact up to the reach
 * anyway (past it, at least the reach): a point whose cell says the coast is further than the reach, by more than the
 * cell's half diagonal, is answered without walking the coast. On a big irregular isle by the city (Cayo Pilar, whose
 * box reaches the mainland's manatees) that walk was most of sea life's tick.
 */
const COAST_CELL = 16;
const COAST_SLACK = COAST_CELL * Math.SQRT1_2;
interface CoastGrid {
  x0: number;
  z0: number;
  cols: number;
  rows: number;
  d: Float32Array;
}
const coastGrids = new WeakMap<Land, CoastGrid>();
function isleCoastGrid(l: Land): CoastGrid {
  let g = coastGrids.get(l);
  if (g) return g;
  const reach = BEACH_REACH + LAND_REACH + COAST_CELL;
  const x0 = l.west - reach;
  const z0 = l.north - reach;
  const cols = Math.ceil((l.east - l.west + 2 * reach) / COAST_CELL);
  const rows = Math.ceil((l.south - l.north + 2 * reach) / COAST_CELL);
  const d = new Float32Array(cols * rows);
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const x = x0 + (i + 0.5) * COAST_CELL;
      const z = z0 + (j + 0.5) * COAST_CELL;
      d[i * rows + j] = polygonInside(l.outline!, x, z) ? 0 : Math.max(0, polygonDistance(l.outline!, x, z));
    }
  g = { x0, z0, cols, rows, d };
  coastGrids.set(l, g);
  return g;
}
/** At least the reach, and a lower bound of the distance out, where the grid can tell (x, z) is past the reach; else 0. */
function farFromCoast(l: Land, x: number, z: number): number {
  const g = isleCoastGrid(l);
  const i = Math.floor((x - g.x0) / COAST_CELL);
  const j = Math.floor((z - g.z0) / COAST_CELL);
  if (i < 0 || j < 0 || i >= g.cols || j >= g.rows) return 0;
  const lower = g.d[i * g.rows + j]! - COAST_SLACK;
  return lower > BEACH_REACH + LAND_REACH ? lower : 0;
}

/** Metres from (x, z) out to the nearest point of `l` (0 inside it). */
export function distanceOut(l: Land, x: number, z: number): number {
  if (l.outline) {
    // Far from the box, the box's distance will do (and saves walking the coast).
    const bx = Math.max(l.west - x, 0, x - l.east);
    const bz = Math.max(l.north - z, 0, z - l.south);
    if (bx > BEACH_REACH + LAND_REACH || bz > BEACH_REACH + LAND_REACH) return Math.hypot(bx, bz);
    // A zone's long coast (real Miami's): its coarse grid.
    if (l.zone) {
      const g = coastGrid(l.outline);
      return coastInside(g, x, z) ? 0 : coastDistance(g, x, z);
    }
    const far = farFromCoast(l, x, z);
    if (far > 0) return far;
    // Inside, the answer is 0 whatever the distance: the inside test alone is far cheaper than finding the nearest edge.
    if (polygonInside(l.outline, x, z)) return 0;
    return Math.max(0, polygonDistance(l.outline, x, z));
  }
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
    if (insideLand(l, x, z)) return undefined;
    // An isle's whole coast is beach.
    if (l.kind !== 'sand' && l.kind !== 'isle') continue;
    const o = distanceOut(l, x, z);
    if (o > BEACH_REACH) continue;
    const y = beachProfile(o);
    if (best === undefined || y > best) best = y;
  }
  // On Sawgrass Island's shallow bed (the marsh, the flats, the mangrove mud) walkers wade, as off a beach.
  if (x >= GLADE_BOX.west && x <= GLADE_BOX.east && z >= GLADE_BOX.north && z <= GLADE_BOX.south) {
    const wade = gladeWadeY(x, z);
    if (wade !== undefined && (best === undefined || wade > best)) best = wade;
  }
  return best;
}

/**
 * Seabed height at (x, z): the shelf slopes from each land's seawall foot to the bay floor, and beaches slope in; past
 * the plateau's edge it drops off into the deep (deepSeabedY).
 */
export function seabedY(lands: readonly Land[], x: number, z: number): number {
  let d = Infinity;
  let beach = -Infinity;
  for (const l of nearLands(lands, x, z)) {
    // A bridge stands over the water on its piers: the bay goes on under it.
    if (l.kind === 'bridge') continue;
    if (l.kind === 'sand' || l.kind === 'isle') {
      beach = Math.max(beach, isleGroundY(l, x, z));
      continue;
    }
    // A zone's outlined land (real Miami's): the shelf from its seawall's outer face, measured from the coast itself.
    if (l.outline && l.zone) {
      d = Math.min(d, Math.max(0, coastSigned(coastGrid(l.outline), x, z, LAND_REACH) - SEAWALL_THICKNESS));
      continue;
    }
    // Distance outside the seawall's outer face, in the shelf's own (square-cornered) measure.
    const dx = Math.max(l.west - SEAWALL_THICKNESS - x, 0, x - l.east - SEAWALL_THICKNESS);
    const dz = Math.max(l.north - SEAWALL_THICKNESS - z, 0, z - l.south - SEAWALL_THICKNESS);
    d = Math.min(d, Math.max(dx, dz));
  }
  const y = Math.max(shelfAt(d), beach);
  // On the bay floor, the open seabed takes over (the same floor on the plateau, deeper past its edge). Where the open
  // seabed stands higher than a shore's shelf (the keys' bank), it wins there too.
  // (A hair's tolerance: the shelf's own sum lands on the floor's height give or take a rounding.)
  // Only the bank can stand above a shelf, so only inside its box is the (costly) open seabed asked for there.
  if (y <= WATER_LEVEL - FLOOR_DEPTH + 1e-9) return deepSeabedY(x, z);
  const b = CAY_BANK_BOUNDS;
  const g = GLADE_BOX;
  const n = NORTH_POINT_BANK_BOUNDS;
  const m = MIAMI_BANK_BOUNDS;
  const raised =
    (x >= b.west && x <= b.east && z >= b.north && z <= b.south) ||
    (x >= g.west && x <= g.east && z >= g.north && z <= g.south) ||
    (x >= n.west && x <= n.east && z >= n.north && z <= n.south) ||
    (x >= m.west && x <= m.east && z >= m.north && z <= m.south);
  return raised ? Math.max(y, deepSeabedY(x, z)) : y;
}

/**
 * A beach's or an isle's ground at (x, z): inside an isle's coast its relief (the keys' low hills; street level
 * without one), outside the beach's profile down into the water.
 */
export function isleGroundY(l: Land, x: number, z: number): number {
  if (l.madeAt?.(x, z)) return l.relief!(x, z);
  // A key's ground and its beach from one measure of the coast (signed: inland is negative), not an inside test, a
  // distance out and then the relief's own distance in.
  if (l.outline && l.reliefIn) {
    const bx = Math.max(l.west - x, 0, x - l.east);
    const bz = Math.max(l.north - z, 0, z - l.south);
    let d = bx > BEACH_REACH + LAND_REACH || bz > BEACH_REACH + LAND_REACH ? Math.hypot(bx, bz) : polygonDistanceWithin(l.outline, x, z, ISLE_INLAND_EXACT);
    // Out over the water past that, the beach's profile wants the distance on to the open shelf (LAND_REACH).
    if (d >= ISLE_INLAND_EXACT && ISLE_INLAND_EXACT < LAND_REACH && bx <= BEACH_REACH + LAND_REACH && bz <= BEACH_REACH + LAND_REACH) d = polygonDistanceWithin(l.outline, x, z, LAND_REACH);
    if (d > 0) return Math.max(beachProfile(d), gladesBedY(x, z), northPointBankY(x, z));
    return l.reliefIn(x, z, -d);
  }
  // A moat cut into the isle's ground (Fort Boomer's on Cayo Pilar): its banks and floor (well inside the coast).
  if (l.basin) {
    const moat = basinGround(l.basin, x, z);
    if (moat !== undefined) return moat;
  }
  const o = distanceOutWithin(l, x, z, LAND_REACH);
  // Round Sawgrass Island's hammocks the beach runs down into the marsh's bed, not under it; round North Point onto its
  // bank (world/north-point-bank.ts).
  if (o > 0 || !l.relief) return Math.max(beachProfile(o), gladesBedY(x, z), northPointBankY(x, z));
  return l.relief(x, z);
}

/** How far inland a key's relief needs the coast's distance exact (cays.ts INLAND_CAP). */
const ISLE_INLAND_EXACT = 32;

/** True when (x, z) is inside some land or its seawall (anywhere the bay isn't). */
export function onLandOrWall(lands: readonly Land[], x: number, z: number, pad = SEAWALL_THICKNESS): boolean {
  return lands.some((l) => x >= l.west - pad && x <= l.east + pad && z >= l.north - pad && z <= l.south + pad && (!l.outline || (l.zone ? coastWithin(l.outline, x, z, pad) : polygonInside(l.outline, x, z) || polygonDistance(l.outline, x, z) <= pad)));
}

/** Inside a zone's coast or within `pad` of it (onLandOrWall). */
function coastWithin(ring: readonly (readonly [number, number])[], x: number, z: number, pad: number): boolean {
  const g = coastGrid(ring);
  if (coastInside(g, x, z)) return true;
  return (pad <= COAST_EXACT ? coastSigned(g, x, z, COAST_EXACT) : coastDistance(g, x, z)) <= pad;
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

/** The side (SIDES) nearest a normal: what a vault or climb over a slanting coast's wall carries on the wire. */
const axisSide = (nx: number, nz: number): number => (Math.abs(nx) > Math.abs(nz) ? (nx < 0 ? 2 : 3) : nz < 0 ? 0 : 1);

const COAST_WALLS = new WeakMap<readonly Land[], Map<Land, { ring: Land['outline']; walls: Uint8Array }>>();

/**
 * Which edges of a zone's outlined land (real Miami's) carry a seawall, by edge (coast-grid.ts numbering: edge i ends at
 * vertex i): 1 where the water is a metre out from its middle, 0 where another land is (a beach, a neighbouring land)
 * or the Miami sea's own wall stands (the land runs on past it), and where a crossing's road lands (Land.seawallGaps:
 * 0, or 2 for the parapet without its rail under a deck). Beaches (sand) have none. Worked out once per lands
 * array and land: physics.ts builds the walls from it and nearestShore climbs and vaults over them. (Again if the land's
 * outline changes: Miami's stand-in hulls give way to their rings all at once, coast-provide.ts provideMiamiCoast.)
 */
export function coastWalls(lands: readonly Land[], land: Land): Uint8Array {
  let byLand = COAST_WALLS.get(lands);
  if (!byLand) COAST_WALLS.set(lands, (byLand = new Map()));
  const known = byLand.get(land);
  if (known && known.ring === land.outline) return known.walls;
  const ring = land.outline ?? [];
  const walls = new Uint8Array(ring.length);
  if (land.kind !== 'sand' && land.outline) {
    const g = coastGrid(land.outline);
    for (let i = 0; i < ring.length; i++) {
      const px = (g.ax[i]! + g.bx[i]!) / 2 + g.nxs[i]!;
      const pz = (g.az[i]! + g.bz[i]!) / 2 + g.nzs[i]!;
      if (!inAnyRect(SEA_BOUNDS, px, pz)) continue;
      if (lands.some((o) => o !== land && insideLand(o, px, pz))) continue;
      // Where a crossing lands (Land.seawallGaps): no wall where its road comes down onto the land, the parapet
      // without its rail where a deck passes over it.
      const gap = land.seawallGaps?.get(i);
      if (gap === 0) continue;
      walls[i] = gap ?? 1;
    }
  }
  byLand.set(land, { ring: land.outline, walls });
  return walls;
}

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
    if (land.kind === 'sand' || land.kind === 'isle') continue;
    // Only lands whose seawall band (plus reach) contains the point along the edge.
    if (x < land.west - reach || x > land.east + reach || z < land.north - reach || z > land.south + reach) continue;
    // A zone's outlined land (real Miami's): the nearest walled edge of its coast, its normal any way round.
    if (land.outline && land.zone) {
      const walls = coastWalls(lands, land);
      const hit = coastEdgeNear(coastGrid(land.outline), x, z, Math.min(reach, COAST_EXACT), (i) => walls[i] !== 0);
      if (hit && (!best || Math.abs(hit.distance) < Math.abs(best.distance))) best = { land, side: axisSide(hit.nx, hit.nz), nx: hit.nx, nz: hit.nz, distance: hit.distance };
      continue;
    }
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
  // Well inside a block's land (most of the street): the answer the loops below would give, without them. Traffic and
  // pedestrians ask this for every one of them every tick.
  const solid = solidLand(lands, x, z);
  if (solid) return { y: 0, sand: solid.kind === 'sand' };
  const slope = beachGround(lands, x, z);
  if (slope !== undefined) return { y: slope, sand: true };
  for (const l of nearLands(lands, x, z)) {
    // An isle's ground drops out of the way under its made lands (cays.ts MADE_VOID, well under the street): the made
    // land standing there (the Strip's blocks on North Point) answers, later in the list.
    if (l.madeAt?.(x, z)) continue;
    if (!insideLand(l, x, z)) continue;
    // Real Miami's land: its one ground (world/miami/ground.ts).
    if (l.zone) return { y: miamiGroundY(x, z, l.groundField), sand: l.kind === 'sand' };
    return { y: l.relief ? l.relief(x, z) : (l.basin && basinGround(l.basin, x, z)) ?? 0, sand: l.kind === 'sand' || !!l.relief };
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
