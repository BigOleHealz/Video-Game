import { crossingBoxes, MIAMI_ZONE_LINGER, MIAMI_ZONE_REACH, miamiCrossings, miamiDistance, TICK_DT, type CrossingsData, type PhysicsWorld } from '@game/shared';
import CROSSINGS from '../../../assets/miami/crossings.json';

/** Where the zone looks for players: anything with a position. */
export interface ZoneWatcher {
  x: number;
  z: number;
}

/**
 * Real Miami's server zone (docs/MIAMI-ISLAND.md, "Lazy server zone"): the area is bigger than the rest of the world,
 * and every room holds the whole world on a 512 MB box, so nothing of Miami's that costs memory or tick time exists
 * until a player comes within MIAMI_ZONE_REACH of Miami's land, and all of it goes MIAMI_ZONE_LINGER seconds after the
 * last one leaves. Owned by the Room (online-ready rules 1 and 2): disposed with it.
 *
 * MI1 holds the ground's colliders (Physics.buildZone: the slabs and their seawalls), MI4 the crossings' roads, piers
 * and fill (world/miami/crossings.ts, from assets/miami/crossings.json). Later phases hang their
 * Miami-only systems (streets, people, destruction tables) on wake and sleep.
 */
export class MiamiZone {
  /** Ticks since a player was last near, while awake. */
  private idle = 0;
  private awake = false;
  private crossingsSet = false;
  /** Times it has woken (tests and the debug readout). */
  wakes = 0;
  private readonly lingerTicks: number;

  constructor(
    private readonly physics: PhysicsWorld,
    options: { lingerSeconds?: number } = {},
  ) {
    this.lingerTicks = Math.round((options.lingerSeconds ?? MIAMI_ZONE_LINGER) / TICK_DT);
  }

  /** The layout has Miami at all (a test layout may not). */
  get present(): boolean {
    return this.physics.zones.includes('miami');
  }

  get active(): boolean {
    return this.awake;
  }

  /** Once a tick, before anything moves: wakes the zone if anyone is near, puts it to sleep once nobody has been for long enough. */
  update(watchers: Iterable<ZoneWatcher>): void {
    let near = false;
    for (const w of watchers) {
      if (miamiDistance(w.x, w.z) <= MIAMI_ZONE_REACH) {
        near = true;
        break;
      }
    }
    if (near) {
      this.idle = 0;
      if (!this.awake) this.wake();
      return;
    }
    if (!this.awake) return;
    if (++this.idle >= this.lingerTicks) this.sleep();
  }

  /** A player is about to appear at (x, z) (a place link's start): wakes the zone first if that's near it. */
  wakeFor(x: number, z: number): void {
    if (miamiDistance(x, z) > MIAMI_ZONE_REACH) return;
    this.idle = 0;
    if (!this.awake) this.wake();
  }

  private wake(): void {
    if (!this.present) return;
    if (!this.crossingsSet) {
      // The causeways and bridges (MI4): data read into viaducts on the first wake, built and freed with the zone.
      const crossings = miamiCrossings(CROSSINGS as unknown as CrossingsData, this.physics.lands);
      this.physics.setZoneCrossings('miami', crossings.map((c) => c.viaduct), crossings.flatMap((c) => crossingBoxes(c, this.physics.lands)));
      this.crossingsSet = true;
    }
    this.physics.buildZone('miami');
    this.awake = true;
    this.wakes++;
  }

  private sleep(): void {
    this.physics.freeZone('miami');
    // Their data too (a few MB of points and boxes): read again on the next wake.
    this.physics.forgetZoneCrossings('miami');
    this.crossingsSet = false;
    this.awake = false;
    this.idle = 0;
  }

  /** Frees everything it holds (the room's dispose). */
  dispose(): void {
    if (this.awake) this.sleep();
  }
}
