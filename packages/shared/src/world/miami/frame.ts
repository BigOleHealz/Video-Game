import type { Bounds } from '../block';

/**
 * Real Miami at 1:1 (docs/MIAMI-ISLAND.md): the frame every Miami coordinate lives in. The research packet's local
 * frame has its origin at Ocean Drive and 5th Street (UTM 17N, x east, z south, metres, y up: the game's own
 * handedness), and the world is that frame moved by MIAMI_ORIGIN, never rotated or scaled. Pure data: no imports
 * beyond types, so water.ts and the seabed can read it.
 */

/**
 * Ocean Drive and 5th Street in the world (x, z): NORTH of the original map since 2026-12-11 (it stood south of it, at
 * z 4100), so Miami can keep growing north (Wynwood, the Design District, on towards Fort Lauderdale) with nothing
 * in its way (docs/miami/ARCHITECTURE.md section 3). x is unchanged: Miami Beach's Atlantic shore carries on the line
 * of Isla Larga's barrier island, and the Miami sea shares the bay's east wall.
 *
 * Every Miami bound below is its packet-local box moved by this, so a move is this constant (repeated in
 * tools/miami/py/frame.py and tools/miami/src/data.ts; a test ties the three) plus tools/miami/py/reframe.py, which
 * moves the baked data. A move is a translation by whole Miami tiles (256 m) each way, so no building changes cell or
 * tile.
 */
export const MIAMI_ORIGIN = { x: 4500, z: -8188 } as const;

/**
 * Where the origin stood until 2026-12-11 (south of the original map). Tickets, PRs and saved links written before the
 * move quote world coordinates in that frame; `fromFirstMiamiFrame` reads them. Nothing else may use it.
 */
export const MIAMI_FIRST_ORIGIN = { x: 4500, z: 4100 } as const;

/** A packet-local box (metres from Ocean Drive and 5th: west, east, north, south) in the world. */
const placed = (west: number, east: number, north: number, south: number): Bounds => ({ west: west + MIAMI_ORIGIN.x, east: east + MIAMI_ORIGIN.x, north: north + MIAMI_ORIGIN.z, south: south + MIAMI_ORIGIN.z });

/** Packet local (metres from Ocean Drive and 5th) to world. */
export function miamiToWorld(x: number, z: number): { x: number; z: number } {
  return { x: x + MIAMI_ORIGIN.x, z: z + MIAMI_ORIGIN.z };
}

/** World to packet local. */
export function miamiToLocal(x: number, z: number): { x: number; z: number } {
  return { x: x - MIAMI_ORIGIN.x, z: z - MIAMI_ORIGIN.z };
}

/**
 * Local mean sea level above NAVD88 (m) at NOAA's Virginia Key station (8723214): a NAVD88 height is `navd88 - MSL_NAVD88`
 * above mean sea level (navd88ToGameY). ESTIMATE (docs/miami/approximations.md): NOAA's 1960-1978 datum
 * sheet gives MSL 0.352 m and NAVD88 0.683 m over MLLW (MSL 0.33 m below NAVD88); about 0.08 m of rise since puts
 * today's near -0.25 m. tidesandcurrents.noaa.gov is blocked from cloud sessions, so the current sheet is unread.
 */
export const MSL_NAVD88 = -0.25;

/** The game's sea surface (water.ts WATER_LEVEL, repeated so this module stays import-free; a test ties them). */
const SEA_Y = -0.9;

/** Game y for a NAVD88 elevation: mean sea level sits at the game's water surface. */
export function navd88ToGameY(navd88: number): number {
  return SEA_Y + navd88 - MSL_NAVD88;
}

/**
 * The Miami sea: Biscayne Bay from Brickell to the Atlantic past South Beach, inside the world's walls (world x
 * -3600..5360, z -10388..-4788). Everything inside it is a real Land (never a far region), and nothing of it goes through
 * regions.ts moveIn.
 */
export const MIAMI_SEA: Bounds = placed(-8100, 860, -2200, 3400);

/**
 * The channel joining the Miami sea to the rest: open water from the sea's north wall past Sawgrass Island and North
 * Point (water.ts GLADE_ANNEX's, z -3300, and its west and east walls, x 560 and 5360; a test ties them) north to the
 * Miami sea's south wall, about 1.5 km on. Nothing of the original map is in it or changed by it: the Northgate backdrop
 * ends at x 452, west of it.
 */
export const MIAMI_CHANNEL: Bounds = { west: 560, east: MIAMI_SEA.east, north: MIAMI_SEA.south, south: -3300 };

/** The two detail areas (docs/MIAMI-ISLAND.md section 3), world metres. */
export const SOUTH_BEACH_AREA: Bounds = placed(-1059, 500, -1955, 18);
export const BRICKELL_AREA: Bounds = placed(-7524, -4950, -1912, 2945);

/**
 * The server's Miami zone (its colliders, later its streets, people and destruction) is built once a player comes this
 * close (m) to Miami's land (lands.ts miamiDistance: its real coast), and freed MIAMI_ZONE_LINGER seconds after the last
 * one leaves. (Measured to the land, not the Miami sea: Miami's nearest land, an islet by its south wall, is 2.1 km
 * north of Sawgrass Island's last hammock and Fisher Island 3 km north of North Point, so nobody on the original map
 * wakes it.)
 */
export const MIAMI_ZONE_REACH = 1500;
export const MIAMI_ZONE_LINGER = 60;

/**
 * The client builds Miami's geometry once the camera is this close (m) to its coast, and drops it MIAMI_RANGE_SLACK
 * further out. Their sum stays under the distance from Miami's coast to every land of the original map (2.1 km at the
 * nearest, Sawgrass Island's north hammock; a test checks) and every perf view's, so a session anywhere on the original
 * map never builds or draws Miami; past 1.8 km the haze has it anyway.
 */
export const MIAMI_RANGE = 1800;
export const MIAMI_RANGE_SLACK = 200;

/**
 * A world point written in Miami's first frame (before the move north), as today's world point, or null when it was
 * not inside the first Miami sea. For old `?at=x,z` links only (`resolvePlace`).
 */
export function fromFirstMiamiFrame(x: number, z: number): { x: number; z: number } | null {
  const nx = x - MIAMI_FIRST_ORIGIN.x + MIAMI_ORIGIN.x;
  const nz = z - MIAMI_FIRST_ORIGIN.z + MIAMI_ORIGIN.z;
  const inside = nx >= MIAMI_SEA.west && nx <= MIAMI_SEA.east && nz >= MIAMI_SEA.north && nz <= MIAMI_SEA.south;
  return inside ? { x: nx, z: nz } : null;
}
