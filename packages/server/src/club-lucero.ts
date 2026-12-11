import { LUCERO, LUCERO_PEOPLE, type Simulation } from '@game/shared';
import { MarkedCrowd, type CrowdHooks } from './marked-crowd';

/** Players this close to the club are sent its people; the rest get the snapshot without them (m). */
export const LUCERO_SEND_RANGE = 120;

/** What the club needs from the room (marked-crowd.ts). */
export type LuceroHooks = CrowdHooks;

/**
 * Club Lucero's people (shared/world/club-lucero-people.ts): the bouncer, the valet and the queue on the street, the
 * dancers, the bartender and the patrons inside, held at their marks (marked-crowd.ts). None without the club in the
 * layout.
 */
export class LuceroCrowd extends MarkedCrowd {
  constructor(sim: Simulation, hooks: LuceroHooks) {
    super(sim.layout.buildings.some((b) => b.id === LUCERO.id) ? LUCERO_PEOPLE : [], hooks);
  }

  /** Whether a player at (x, z) is near enough to the club to be sent its people. */
  static sees(x: number, z: number): boolean {
    return Math.hypot(x - LUCERO.x, z - LUCERO.z) < LUCERO_SEND_RANGE;
  }
}
