import { beachClubFloor, luceroFloor, type PhysicsWorld } from '@game/shared';

/**
 * Snapshots carry no height for people on foot, so the client stands each one on what's under them, as the
 * server does (pedestrians.ts): the Beach Club's deck, Club Lucero's stage and lounge, a bridge's deck and its ramps, a beach's slope, or the
 * street.
 */
export function pedFloor(physics: Pick<PhysicsWorld, 'roadAt'>, x: number, z: number): number {
  return beachClubFloor(x, z) ?? luceroFloor(x, z) ?? physics.roadAt(x, z);
}
