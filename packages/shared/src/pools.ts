import type { StaticBox } from './casino/geometry';
import { TERRACE_PIT, TERRACE_POOL, TERRACE_POOL_FLOORS, terracePoolFloor } from './casino/terrace';
import { MARE_PIT, MARE_POOL, MARE_POOL_FLOORS, marePoolFloor } from './estates/palazzo-mare';
import { CASA_PIT, CASA_POOL_FLOORS, CASA_POOL_SURFACE, casaPoolFloor } from './estates/casa-luma';
import { STRIP_POOLS, stripPoolFloor, stripPoolFloors } from './world/strip-pools';
import { CLUB_PIT, CLUB_POOL_FLOORS, CLUB_POOL_SURFACE, clubPoolFloor, type Pit } from './leisure/beach-club';
import { basinBox, basinGround } from './world/block';
import { FORT_MOAT } from './world/fort-boomer';

/**
 * The swimming pools: the Beach Club's on Harbor Key's sand, the casino terrace's in the resort quay, Palazzo Mare's
 * on its terrace and Casa Luma's infinity pool. Each is a pit cut into its land's ground slab (physics.ts), with a
 * water surface, a floor you can stand on (its steps and shallow end) and the floor's colliders, which swimmers float
 * over. In the water you wade, then swim (swim.ts), as in the bay.
 */
export interface SwimPool {
  /** The box its water lies in (for a moat, the box round its ring). */
  pit: Pit;
  /** Where in that box the water is, when not all of it: a moat's ring, less its causeway and its banks above the water. */
  wet?: (x: number, z: number) => boolean;
  surface: number;
  /** The floor's height at (x, z) inside the pit. */
  floor: (x: number, z: number) => number;
  floors: readonly StaticBox[];
}

export const SWIM_POOLS: readonly SwimPool[] = [
  { pit: CLUB_PIT, surface: CLUB_POOL_SURFACE, floor: (_x, z) => clubPoolFloor(z), floors: CLUB_POOL_FLOORS },
  { pit: TERRACE_PIT, surface: TERRACE_POOL.surface, floor: (x) => terracePoolFloor(x), floors: TERRACE_POOL_FLOORS },
  { pit: MARE_PIT, surface: MARE_POOL.surface, floor: (x) => marePoolFloor(x), floors: MARE_POOL_FLOORS },
  { pit: CASA_PIT, surface: CASA_POOL_SURFACE, floor: (x) => casaPoolFloor(x), floors: CASA_POOL_FLOORS },
  // The Strip's hotel and condo pools (world/strip-pools.ts).
  ...STRIP_POOLS.map((p): SwimPool => ({ pit: p.pit, surface: p.surface, floor: (x) => stripPoolFloor(p, x), floors: stripPoolFloors(p) })),
  // Fort Boomer's moat (world/fort-boomer.ts): its floor is the island's own ground (no floor colliders of its own).
  {
    pit: { ...basinBox(FORT_MOAT), floor: FORT_MOAT.floor },
    wet: (x, z) => (basinGround(FORT_MOAT, x, z) ?? 0) < FORT_MOAT.surface,
    surface: FORT_MOAT.surface,
    floor: (x, z) => basinGround(FORT_MOAT, x, z) ?? FORT_MOAT.floor,
    floors: [],
  },
];

/** The pool whose water covers (x, z), if any. */
export function poolAt(x: number, z: number): SwimPool | undefined {
  return SWIM_POOLS.find(({ pit: p, wet }) => x > p.west && x < p.east && z > p.north && z < p.south && (!wet || wet(x, z)));
}

/** The pool's water height at (x, z) when that's in a pool, else undefined (walkers wade there: swim.ts wadeSpeed; swimmers float under it). */
export function poolSurfaceAt(x: number, z: number): number | undefined {
  return poolAt(x, z)?.surface;
}

/** A pool's floor at (x, z), its treads and steps included (only meaningful where poolSurfaceAt isn't undefined). */
export function poolFloorAt(x: number, z: number): number {
  const pool = poolAt(x, z);
  return pool ? pool.floor(x, z) : CLUB_PIT.floor;
}
