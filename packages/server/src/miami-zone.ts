import { BlockoutColliders, decodeBlockout, MIAMI_ZONE_LINGER, MIAMI_ZONE_REACH, miamiDistance, TICK_DT, type PhysicsWorld } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';

/** Where the zone looks for players: anything with a position. */
export interface ZoneWatcher {
  x: number;
  z: number;
}

/** Building tiles added a tick while the zone fills in (median ~0.5 ms here, the biggest ~3 ms; about three times that on the production box). */
const TILES_A_TICK = 1;
/** Tiles within this (m) of a player are added at once, whatever the count: what anyone could reach in a second or two. */
const BUILD_NOW = 160;

/**
 * Real Miami's server zone (docs/MIAMI-ISLAND.md, "Lazy server zone"): the area is bigger than the rest of the world,
 * and every room holds the whole world on a 512 MB box, so nothing of Miami's that costs memory or tick time exists
 * until a player comes within MIAMI_ZONE_REACH of Miami's land, and all of it goes MIAMI_ZONE_LINGER seconds after the
 * last one leaves. Owned by the Room (online-ready rules 1 and 2): disposed with it.
 *
 * It holds the ground's colliders (Physics.buildZone: the coast's ground and its seawalls) and, from MI3, every
 * building's (one triangle mesh a tile, world/miami/blockout-physics.ts, from the blockout data this module imports;
 * made a tile a tick after it wakes, nearest the players first, and at once within BUILD_NOW of one; the
 * meshes aren't kept: Rapier holds its own copy). Later phases hang their Miami-only systems (streets, people,
 * destruction tables) on wake and sleep.
 */
export class MiamiZone {
  /** Adds the buildings' colliders while awake (made at the first wake: the blockout's decode is once a process). */
  private colliders: BlockoutColliders | null = null;
  /** Ticks since a player was last near, while awake. */
  private idle = 0;
  private awake = false;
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
    const near: ZoneWatcher[] = [];
    for (const w of watchers) if (miamiDistance(w.x, w.z, MIAMI_ZONE_REACH + 1) <= MIAMI_ZONE_REACH) near.push(w);
    if (near.length) {
      this.idle = 0;
      if (!this.awake) this.wake();
      this.colliders?.build(this.physics, near, TILES_A_TICK, BUILD_NOW);
      return;
    }
    if (!this.awake) return;
    if (++this.idle >= this.lingerTicks) this.sleep();
  }

  /** A player is about to appear at (x, z) (a place link's start): wakes the zone first if that's near it. */
  wakeFor(x: number, z: number): void {
    if (miamiDistance(x, z, MIAMI_ZONE_REACH + 1) > MIAMI_ZONE_REACH) return;
    this.idle = 0;
    if (!this.awake) this.wake();
    // The buildings round the start, so the spot is checked against them.
    this.colliders?.build(this.physics, [{ x, z }], 0, BUILD_NOW);
  }

  /** Whether every building tile is in (tests). */
  get filled(): boolean {
    return this.colliders?.done(this.physics) ?? false;
  }

  private wake(): void {
    if (!this.present) return;
    this.physics.buildZone('miami');
    this.colliders ??= new BlockoutColliders(decodeBlockout(MIAMI_BLOCKOUT_DATA));
    this.awake = true;
    this.wakes++;
  }

  private sleep(): void {
    this.physics.freeZone('miami');
    this.awake = false;
    this.idle = 0;
  }

  /** Frees everything it holds (the room's dispose). */
  dispose(): void {
    if (this.awake) this.sleep();
  }
}
