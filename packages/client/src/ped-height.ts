import { beachClubFloor, CAMP_BOUNDS, luceroFloor, type PhysicsWorld } from '@game/shared';

/**
 * Snapshots carry no height for people on foot, so the client stands each one on what's under them, as the
 * server does (pedestrians.ts): the Beach Club's deck, Club Lucero's stage and lounge, a bridge's deck and its ramps, a beach's slope, or the
 * street. Under Cayo Pilar's highway the camp's people stand on the ground, not on the deck above them.
 */
export function pedFloor(physics: Pick<PhysicsWorld, 'roadAt'>, x: number, z: number): number {
  return beachClubFloor(x, z) ?? luceroFloor(x, z) ?? physics.roadAt(x, z, underCamp(x, z) ? CAMP_REF : Infinity);
}

/** A reference height under the highway deck and over the ground, so the road search finds the ground. */
const CAMP_REF = 2;

function underCamp(x: number, z: number): boolean {
  return x >= CAMP_BOUNDS.west && x <= CAMP_BOUNDS.east && z >= CAMP_BOUNDS.north && z <= CAMP_BOUNDS.south;
}
