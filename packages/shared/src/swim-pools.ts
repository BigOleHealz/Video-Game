import type { StaticBox } from './casino/geometry';
import { CASA_POOL, CASA_POOL_SURFACE, casaPoolBands, casaPoolFloor } from './estates/casa-luma';
import { CLUB_PIT, CLUB_POOL_FLOORS, CLUB_POOL_SURFACE, clubPoolFloor, type Pit } from './leisure/beach-club';
import { TERRACE_PIT, TERRACE_POOL, TERRACE_POOL_FLOORS, terracePoolFloor } from './casino/terrace';
import { PALMA_QUAY } from './world/resort';

/**
 * The swimming pools: the Beach Club's on Harbor Key's sand, the casino terrace's in the resort quay and Casa Luma's
 * infinity pool on Lantern Point. Each is a
 * pit cut out of its land's ground slab (physics.ts), with its water's surface and a floor of steps and bands that
 * walkers stand on and swimmers float over. Swimming in one uses its own surface and floor (swim.ts).
 */
export interface SwimPool {
  /** The land whose slab the pit is cut from: the pool exists only where the layout has it. */
  land: string;
  pit: Pit;
  surface: number;
  /** The floor's height at (x, z) inside the pit. */
  floor(x: number, z: number): number;
  /** The floor and steps as colliders. */
  floors: readonly StaticBox[];
}

const CASA_PIT: Pit = { ...CASA_POOL, floor: -2.2 };

/** Casa Luma's pool floor as colliders: bands along x, from a little under the pit's floor up to each band's top. */
const CASA_POOL_FLOORS: readonly StaticBox[] = casaPoolBands().map((b) => ({
  x: (b.west + b.east) / 2,
  y: (CASA_PIT.floor - 0.5 + b.top) / 2,
  z: (CASA_POOL.north + CASA_POOL.south) / 2,
  hx: (b.east - b.west) / 2,
  hy: (b.top - (CASA_PIT.floor - 0.5)) / 2,
  hz: (CASA_POOL.south - CASA_POOL.north) / 2,
}));

export const SWIM_POOLS: readonly SwimPool[] = [
  { land: 'Harbor Key beach', pit: CLUB_PIT, surface: CLUB_POOL_SURFACE, floor: (_x, z) => clubPoolFloor(z), floors: CLUB_POOL_FLOORS },
  { land: PALMA_QUAY.name, pit: TERRACE_PIT, surface: TERRACE_POOL.surface, floor: (x) => terracePoolFloor(x), floors: TERRACE_POOL_FLOORS },
  { land: 'Lantern Point', pit: CASA_PIT, surface: CASA_POOL_SURFACE, floor: (x) => casaPoolFloor(x), floors: CASA_POOL_FLOORS },
];

const inPit = (p: Pit, x: number, z: number): boolean => x > p.west && x < p.east && z > p.north && z < p.south;

/** The pool at (x, z), if any. */
export function poolAt(x: number, z: number): SwimPool | undefined {
  for (const pool of SWIM_POOLS) if (inPit(pool.pit, x, z)) return pool;
  return undefined;
}

/** A pool's water height at (x, z) when that's in a pool, else undefined (walkers wade there: swim.ts wadeSpeed). */
export function poolSurfaceAt(x: number, z: number): number | undefined {
  return poolAt(x, z)?.surface;
}

/** The floor under the water at (x, z) in a pool (the bay's seabed elsewhere is swim.ts's). */
export function poolFloorAt(x: number, z: number): number {
  const pool = poolAt(x, z);
  return pool ? pool.floor(x, z) : 0;
}
