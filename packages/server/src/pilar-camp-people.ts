import { CAMP_DOGS, CAMP_PEOPLE, CAYO_PILAR_NAME, TICK_DT, type Simulation } from '@game/shared';
import { MarkedCrowd, type CrowdHooks } from './marked-crowd';

/** A dead camp dog is replaced this long later, once no player is near its stake (as its people are). */
const DOG_RETURN_TICKS = Math.round(90 / TICK_DT);
const DOG_CLEAR_OF_PLAYERS = 15;

/** What the camp needs from the room: its people are held at their marks, its dogs tied up by their tents. */
export interface CampHooks extends CrowdHooks {
  tieDog(x: number, z: number, yaw: number, tick: number, coat: number): number;
  dogAlive(id: number): boolean;
}

/**
 * The people who live in the camp under the highway on Cayo Pilar (shared/world/pilar-camp-people.ts): sitting round
 * their fires and standing warming their hands at the drums, held at their marks (marked-crowd.ts), and their dogs,
 * tied up by the tents (they bark at trouble and a brave one may bite). None without Cayo Pilar in the layout.
 */
export class CampCrowd extends MarkedCrowd {
  private readonly dogs: { id: number; back: number }[];

  constructor(sim: Simulation, private campHooks: CampHooks) {
    const here = sim.layout.lands.some((l) => l.name === CAYO_PILAR_NAME);
    super(here ? CAMP_PEOPLE : [], campHooks);
    this.dogs = here ? CAMP_DOGS.map((d) => ({ id: campHooks.tieDog(d.x, d.z, d.yaw, 0, d.coat), back: 0 })) : [];
  }

  override step(tick: number): void {
    super.step(tick);
    // The dogs, every second: one killed comes back a while later, when nobody is watching its stake.
    if (tick % 30 !== 7) return;
    for (let i = 0; i < this.dogs.length; i++) {
      const d = this.dogs[i]!;
      const home = CAMP_DOGS[i]!;
      if (d.id && this.campHooks.dogAlive(d.id)) continue;
      if (d.id) {
        d.id = 0;
        d.back = tick + DOG_RETURN_TICKS;
      }
      if (tick < d.back) continue;
      let watched = false;
      for (const p of this.campHooks.players()) if (Math.hypot(p.x - home.x, p.z - home.z) < DOG_CLEAR_OF_PLAYERS) watched = true;
      if (!watched) d.id = this.campHooks.tieDog(home.x, home.z, home.yaw, tick, home.coat);
    }
  }

  /** The dogs' ids by stake (0 while one is gone), for tests. */
  dogIds(): readonly number[] {
    return this.dogs.map((d) => d.id);
  }
}
