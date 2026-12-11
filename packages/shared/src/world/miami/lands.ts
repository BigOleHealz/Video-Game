import type { Land } from '../block';

/**
 * Miami's ground for phase MI1 (docs/MIAMI-ISLAND.md): plain slabs to stand on, each the largest box that fits at least
 * 20 m inside NOAA's CUSP shoreline (assets/miami/shoreline.json), so nothing here stands where MI3's real coast will
 * put water. MI3 replaces them with the real land, beach grade, quays and river edges; until then the coasts are
 * straight seawalls and the beach a straight strip (listed in docs/miami/approximations.md).
 *
 * Every one is `far` (city traffic and walkers stay off) and in the Miami zone (`zone`: colliders built only while a
 * player is near, drawn by the client's lazy Miami view).
 */
const slab = (name: string, west: number, east: number, north: number, south: number, kind: Land['kind'] = 'land'): Land => ({ name, kind, west, east, north, south, far: true, zone: 'miami' });

/** Miami Beach from the bay (West Avenue) to Ocean Drive's park, 17th Street's latitude down to 5th. */
export const MIAMI_BEACH: Land = slab('Miami Beach', 3540, 4600, 2100, 4180);
/** The Atlantic beach east of it (straight for now: the real one leans about 9 degrees with the coast). */
export const MIAMI_BEACH_SAND: Land = slab('Miami Beach sand', 4600, 4700, 2100, 4180, 'sand');
/** South of 5th Street: South Pointe, down towards Government Cut. */
export const SOUTH_POINTE: Land = slab('South Pointe', 4050, 4600, 4180, 4960);
/** Downtown, north of the Miami River: the bayfront core and, joined on its west, Overtown's edge. */
export const DOWNTOWN_MIAMI: Land[] = [slab('Downtown Miami', -2260, -1250, 2440, 4520), slab('Downtown Miami west', -3010, -2260, 2720, 3700)];
/** Brickell, south of the river, and the Roads below it. */
export const BRICKELL: Land[] = [slab('Brickell', -3350, -1420, 4870, 6150), slab('Brickell south', -3280, -2440, 6150, 7000)];

/** Every Miami land, in a fixed order (appended after the city's and the base's, so no other land's index moves). */
export const MIAMI_LANDS: readonly Land[] = [MIAMI_BEACH, MIAMI_BEACH_SAND, SOUTH_POINTE, ...DOWNTOWN_MIAMI, ...BRICKELL];

/** True for a land of the Miami zone. */
export const isMiamiLand = (l: Land): boolean => l.zone === 'miami';

/** Metres from (x, z) to the nearest Miami land's box (0 on one): what the zone and the client's lazy view measure. */
export function miamiDistance(x: number, z: number): number {
  let best = Infinity;
  for (const l of MIAMI_LANDS) best = Math.min(best, Math.hypot(Math.max(l.west - x, 0, x - l.east), Math.max(l.north - z, 0, z - l.south)));
  return best;
}
