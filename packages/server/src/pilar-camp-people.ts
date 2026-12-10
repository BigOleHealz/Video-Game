import { CAMP_BOUNDS, CAMP_DOGS, CAMP_PEOPLE, CAMP_SEND_RANGE, CAYO_PILAR_NAME, TICK_DT, type Simulation } from '@game/shared';
import { MarkedCrowd, type CrowdHooks } from './marked-crowd';

/** A dead camp dog is replaced this long later, once no player is near its stake (as its people are). */
const DOG_RETURN_TICKS = Math.round(90 / TICK_DT);
const DOG_CLEAR_OF_PLAYERS = 15;
/**
 * The camp's people and dogs are only there while a player is this close to the camp (m, to its nearest edge): past
 * CAMP_SEND_RANGE, so they are at their marks before anyone is sent them, and they go once everyone is further than
 * CAMP_LEAVE_RANGE. Nobody near, they'd cost every tick (about 5% of it: forty people and nine dogs on the ground).
 */
export const CAMP_COME_RANGE = CAMP_SEND_RANGE + 60;
export const CAMP_LEAVE_RANGE = CAMP_COME_RANGE + 60;
/** How often (ticks) the camp looks for players coming or gone. */
const CHECK_EVERY = 15;

/** What the camp needs from the room: its people are held at their marks, its dogs tied up by their tents. */
export interface CampHooks extends CrowdHooks {
  tieDog(x: number, z: number, yaw: number, tick: number, coat: number): number;
  dogAlive(id: number): boolean;
  dismissDog(id: number): void;
}

/** Distance from (x, z) to the camp's nearest edge (0 inside it). */
function fromCamp(x: number, z: number): number {
  const dx = Math.max(CAMP_BOUNDS.west - x, 0, x - CAMP_BOUNDS.east);
  const dz = Math.max(CAMP_BOUNDS.north - z, 0, z - CAMP_BOUNDS.south);
  return Math.hypot(dx, dz);
}

/**
 * The people who live in the camp under the highway on Cayo Pilar (shared/world/pilar-camp-people.ts): sitting round
 * their fires and standing warming their hands at the drums, held at their marks (marked-crowd.ts), and their dogs,
 * tied up by the tents (they bark at trouble and a brave one may bite). None without Cayo Pilar in the layout, and
 * none while no player is near the camp.
 */
export class CampCrowd extends MarkedCrowd {
  private readonly dogs: { id: number; back: number }[];
  private readonly hasCamp: boolean;

  constructor(sim: Simulation, private campHooks: CampHooks) {
    const here = sim.layout.lands.some((l) => l.name === CAYO_PILAR_NAME);
    super(here ? CAMP_PEOPLE : [], campHooks, true);
    this.hasCamp = here;
    this.dogs = here ? CAMP_DOGS.map(() => ({ id: 0, back: 0 })) : [];
  }

  override step(tick: number): void {
    if (this.hasCamp && tick % CHECK_EVERY === 0) {
      let near = Infinity;
      for (const p of this.campHooks.players()) near = Math.min(near, fromCamp(p.x, p.z));
      if (!this.isHere && near < CAMP_COME_RANGE) this.arrive(tick);
      else if (this.isHere && near > CAMP_LEAVE_RANGE) this.depart();
    }
    if (!this.isHere) return;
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

  private arrive(tick: number): void {
    this.come();
    this.dogs.forEach((d, i) => {
      const home = CAMP_DOGS[i]!;
      d.id = this.campHooks.tieDog(home.x, home.z, home.yaw, tick, home.coat);
      d.back = 0;
    });
  }

  private depart(): void {
    this.leave();
    for (const d of this.dogs) {
      if (d.id) this.campHooks.dismissDog(d.id);
      d.id = 0;
      d.back = 0;
    }
  }

  /** The dogs' ids by stake (0 while one is gone or nobody is near), for tests and snapshots. */
  dogIds(): readonly number[] {
    return this.dogs.map((d) => d.id);
  }
}
