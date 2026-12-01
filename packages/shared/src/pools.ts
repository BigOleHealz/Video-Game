import { CLUB_PIT, CLUB_POOL_SURFACE, poolFloor, type Pit } from './leisure/beach-club';
import { TERRACE_PIT, TERRACE_POOL, terracePoolFloor } from './casino/terrace';

const inPit = (p: Pit, x: number, z: number): boolean => x > p.west && x < p.east && z > p.north && z < p.south;

/**
 * The swimming pools: the Beach Club's and the casino terrace's. The water's height at (x, z) when that's in a pool, else
 * undefined (walkers wade there: swim.ts wadeSpeed; swimmers float under it).
 */
export function poolSurfaceAt(x: number, z: number): number | undefined {
  if (inPit(CLUB_PIT, x, z)) return CLUB_POOL_SURFACE;
  if (inPit(TERRACE_PIT, x, z)) return TERRACE_POOL.surface;
  return undefined;
}

/** A pool's floor at (x, z), its treads and steps included (only meaningful where poolSurfaceAt isn't undefined). */
export function poolFloorAt(x: number, z: number): number {
  return inPit(TERRACE_PIT, x, z) ? terracePoolFloor(x) : poolFloor(z);
}
