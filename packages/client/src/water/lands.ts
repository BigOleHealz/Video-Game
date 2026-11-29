import type { Bounds } from '@game/shared';
import type { LandRect } from './shore';

/**
 * Everything standing in the bay that the water should foam against, and the land whose seabed
 * shelf shows through the water: the mainland inside its seawall, plus structures such as the
 * causeway's piers. New islands add their outlines here.
 */
export function bayLands(mainland: Bounds, seawall: number, structures: readonly LandRect[] = []): { lands: LandRect[]; shelf: LandRect } {
  const shelf = { x0: mainland.west - seawall, x1: mainland.east + seawall, z0: mainland.north - seawall, z1: mainland.south + seawall };
  return { lands: [shelf, ...structures], shelf };
}
