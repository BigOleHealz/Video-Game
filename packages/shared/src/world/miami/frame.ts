import type { Bounds } from '../block';

/**
 * Real Miami at 1:1 (docs/MIAMI-ISLAND.md): the frame every Miami coordinate lives in. The research packet's local
 * frame has its origin at Ocean Drive and 5th Street (UTM 17N, x east, z south, metres, y up: the game's own
 * handedness), and the world is that frame moved by MIAMI_ORIGIN, never rotated or scaled. Pure data: no imports
 * beyond types, so water.ts and the seabed can read it.
 */

/** Ocean Drive and 5th Street in the world (x, z). */
export const MIAMI_ORIGIN = { x: 4500, z: 4100 } as const;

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
 * The Miami sea: Biscayne Bay from Brickell to the Atlantic past South Beach, inside the world's walls. Everything inside
 * it is a real Land (never a far region), and nothing of it goes through regions.ts moveIn.
 */
export const MIAMI_SEA: Bounds = { west: -3600, east: 5360, north: 1900, south: 7500 };

/**
 * The channel joining the Miami sea to the rest (the bay's south wall at z 520): open water between Isla Larga and the
 * north tip of Miami Beach, starting east of the airport island (x 160..750 stays untouched; its water is the bay's).
 */
export const MIAMI_CHANNEL: Bounds = { west: 600, east: 5360, north: 520, south: 1900 };

/** The two detail areas (docs/MIAMI-ISLAND.md section 3), world metres. */
export const SOUTH_BEACH_AREA: Bounds = { west: 3441, east: 5000, north: 2145, south: 4118 };
export const BRICKELL_AREA: Bounds = { west: -3024, east: -450, north: 2188, south: 7045 };

/**
 * The server's Miami zone (its colliders, later its streets, people and destruction) is built once a player comes this
 * close (m) to Miami's land (lands.ts miamiDistance: its real coast), and freed MIAMI_ZONE_LINGER seconds after the last
 * one leaves. (Measured to the land, not the Miami sea, whose north wall is only 1.5 km past the airport island.)
 */
export const MIAMI_ZONE_REACH = 1500;
export const MIAMI_ZONE_LINGER = 60;

/**
 * The client builds Miami's geometry once the camera is this close (m) to its coast, and drops it MIAMI_RANGE_SLACK
 * further out. Their sum stays under the mainland spawn's distance (2,067 m, to Downtown's north-east corner) and every
 * perf view's (a test checks), so a session at the spawn never builds or draws Miami; past 1.8 km the haze has it anyway.
 */
export const MIAMI_RANGE = 1800;
export const MIAMI_RANGE_SLACK = 200;
