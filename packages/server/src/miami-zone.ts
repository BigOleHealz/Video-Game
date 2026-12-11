import { tilesWithin, type MiamiGroundStore } from '@game/shared/miami-tables';
import type { MiamiTables } from './miami-tables';
import { tileAt, BlockoutColliders, decodeBlockout, groundFieldOf, MIAMI_ZONE_LINGER, MIAMI_ZONE_REACH, miamiDistance, TICK_DT, type MiamiBlockout, type PhysicsWorld, type ZoneCrossings } from '@game/shared';
import { decodeCrossings, miamiCrossings, zoneCrossings } from '@game/shared/miami-crossings-code';
import { MIAMI_CROSSINGS_DATA } from '@game/shared/miami-crossings';

/**
 * Miami's blockout data (`@game/shared/miami-blockout`, ~670 KB of packed strings, ~2.5 MB of heap decoded), loaded the
 * first time any room's zone wakes, not at boot: a process whose players never go to Miami never holds it. The import is
 * cached by the module system and the decode by decodeBlockout's WeakMap, so every room and wake after shares one.
 * (esbuild keeps it in the one server.mjs, its module run on first import.)
 */
export function loadMiamiBlockout(): Promise<MiamiBlockout> {
  return import('@game/shared/miami-blockout').then((m) => decodeBlockout(m.MIAMI_BLOCKOUT_DATA));
}

/**
 * Miami's causeways and bridges (MI4, world/miami/crossings.ts): the data's string is in the bundle, parsed and worked
 * into viaducts and collider pieces the first time any room's zone wakes (or the warm-up primes it), then shared by every
 * room (each makes only its own Rapier colliders, a share a tick with the ground).
 */
export const miamiZoneCrossings = (): ZoneCrossings => zoneCrossings(miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA)));

/** Where the zone looks for players: anything with a position. */
export interface ZoneWatcher {
  x: number;
  z: number;
}

/**
 * What the zone makes a tick while it fills in, nearest the players first: its ground and seawalls (Physics.fillZone,
 * about a collider a unit) and its buildings (BlockoutColliders, triangles). Fixed counts, never the clock, sized so a
 * tick's share stays near a millisecond here (perf/miami-zone.ts; about three times that on the production box).
 */
const GROUND_A_TICK = 40;
const BUILDING_TRIANGLES_A_TICK = 300;
/** Anything within this (m) of a player is made at once, whatever the budget: a few seconds' running, or a car's second. */
const BUILD_NOW = 40;
/** Round a place link's start, what's made before the spot is checked (Room.startAt looks up to 6 m out). */
const START_REACH = 12;
/**
 * Real ground tiles (#1551/#1338) kept decoded round each player: those whose 256 m tile lies within this of them (the
 * server's collider reach, F4 #1572), so a tile's heights are in before its colliders are made.
 */
const GROUND_TILE_REACH = 600;

/**
 * Real Miami's server zone (docs/MIAMI-ISLAND.md, "Lazy server zone"): the area is bigger than the rest of the world,
 * and every room holds the whole world on a 512 MB box, so nothing of Miami's that costs memory or tick time exists
 * until a player comes within MIAMI_ZONE_REACH of Miami's land, and all of it goes MIAMI_ZONE_LINGER seconds after the
 * last one leaves. Owned by the Room (online-ready rules 1 and 2): disposed with it.
 *
 * It holds the ground's colliders (Physics.openZone and fillZone: the coast's ground and its seawalls) and, from MI3,
 * every building's (a few triangle meshes a tile, world/miami/blockout-physics.ts, from the blockout data this module
 * imports; the meshes aren't kept: Rapier holds its own copy). Waking makes nothing: the ground, seawalls and buildings
 * come a fixed share a tick, nearest the players first, and at once within BUILD_NOW of one; the buildings' data loads
 * at the first wake, between ticks (loadMiamiBlockout). Measured (perf/miami-zone.ts, a 4-core cloud dev box,
 * 2026-12-11, after the warm-up's prime): the wake tick 3.4 to 4 ms, a place link's join 6 to 8 ms, then ~540 ticks
 * (18 s) of fill at a mean 1.1 to 1.3 ms a tick (the room alone: 0.5) and a p99 of 3.4 to 4.9 ms (the room alone: 1 to
 * 1.4). Before: the wake made all ~5,100 ground and seawall colliders in one tick (93 ms cold, 29 ms warm), decoded the
 * blockout in it, and a place link's join made every building within 160 m (161 ms); the fill's p99 was 7.3 ms.
 *
 * MI4's crossings (#1570) ride the same fill: openZone gets the baked decks (miamiZoneCrossings, decoded once per
 * process), swaps in a viaduct index with them and queues their deck, pier and fill pieces, ~4,400 colliders in 48 m
 * bins. Measured the same way: wake tick 4.3 ms, fill p99 4.46 ms (without: 4.25), 9,542 colliders awake. Later
 * phases hang their Miami-only systems (streets, people, destruction tables) on wake and sleep.
 */
export class MiamiZone {
  /** Adds the buildings' colliders while awake (made once the blockout has loaded: loadMiamiBlockout). */
  private colliders: BlockoutColliders | null = null;
  /** The blockout's load, from the first wake (it resolves between ticks; until then the buildings wait). */
  private loading: Promise<void> | null = null;
  private disposed = false;
  /** Ticks since a player was last near, while awake. */
  private idle = 0;
  private awake = false;
  /** Times it has woken (tests and the debug readout). */
  wakes = 0;
  private readonly lingerTicks: number;
  /** The process's data tables (game-server.ts makes one and passes it to every room), or none (tests, warm-up). */
  private readonly tables: MiamiTables | null;
  /** The real ground's tiles, once its table has loaded (from the first wake): this zone holds those round its players. */
  private ground: MiamiGroundStore | null = null;
  private groundLoad: Promise<void> | null = null;
  /** The tiles the players stood in when the held set was last worked out (it changes only when one crosses a tile). */
  private groundAt = '';

  constructor(
    private readonly physics: PhysicsWorld,
    options: { lingerSeconds?: number; tables?: MiamiTables | null } = {},
  ) {
    this.lingerTicks = Math.round((options.lingerSeconds ?? MIAMI_ZONE_LINGER) / TICK_DT);
    this.tables = options.tables ?? null;
  }

  /**
   * The real ground's field (heights of the tiles round this room's players, per process: tables.ts, ground-store.ts),
   * or null before its table has loaded or without one. Nothing reads it yet: the physics and the view take it when
   * the DEM ground goes live (#1338 runtime, after #1341's seawall crests).
   */
  get groundField(): MiamiGroundStore['field'] | null {
    return this.ground?.field ?? null;
  }

  /** Holds the ground tiles within GROUND_TILE_REACH of the points (worked out again only when one changes tile). */
  private holdGround(points: readonly ZoneWatcher[]): void {
    const store = this.ground;
    if (!store) return;
    let at = '';
    for (const p of points) {
      const t = tileAt(p.x, p.z);
      at += `${t.tx},${t.tz};`;
    }
    if (at === this.groundAt) return;
    this.groundAt = at;
    const keys = new Set<number>();
    for (const p of points) for (const k of tilesWithin(p.x, p.z, GROUND_TILE_REACH)) keys.add(k);
    void store.want(this, keys).catch((error: unknown) => console.error('Miami ground tiles', error));
  }

  /** Loads the real ground's table (once a process, between ticks) the first time this zone wakes. */
  private loadGround(): void {
    if (!this.tables || this.groundLoad) return;
    this.groundLoad = this.tables
      .groundStore()
      .then((store) => {
        if (!this.disposed) this.ground = store;
      })
      .catch((error: unknown) => {
        // A build without the table (or a read error): the datum ground, as before. A later wake tries again.
        console.error('Miami ground table', error);
        this.groundLoad = null;
      });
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
      this.fill(near, GROUND_A_TICK, BUILDING_TRIANGLES_A_TICK, BUILD_NOW);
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
    // The ground, seawalls and buildings round the start, so the spot is checked against them.
    this.fill([{ x, z }], 0, 0, START_REACH);
  }

  private fill(points: readonly ZoneWatcher[], ground: number, triangles: number, now: number): void {
    if (!this.awake) return;
    this.physics.fillZone('miami', points, ground, now);
    this.colliders?.build(this.physics, points, triangles, now);
    this.holdGround(points);
  }

  /** Whether everything is in: ground, seawalls and every building (tests). */
  get filled(): boolean {
    return this.physics.zonePending('miami') === 0 && (this.colliders?.done(this.physics) ?? false);
  }

  private wake(): void {
    if (!this.present) return;
    this.physics.openZone('miami', miamiZoneCrossings());
    void this.ready();
    this.loadGround();
    this.awake = true;
    this.wakes++;
  }

  /**
   * Resolves once the buildings' data is in (loading it the first time): a place link's join waits on it before the
   * start is checked (game-server.ts), so the spot is checked against the buildings too.
   */
  ready(): Promise<void> {
    if (!this.present) return Promise.resolve();
    this.loading ??= loadMiamiBlockout().then((d) => {
      if (!this.disposed) this.colliders = new BlockoutColliders(d, groundFieldOf(this.physics.lands));
    });
    // And the real ground's table, where the process has one (it never fails a join: without it, the datum).
    this.loadGround();
    return this.groundLoad ? Promise.all([this.loading, this.groundLoad]).then(() => undefined) : this.loading;
  }

  /** Whether a place link's start at (x, z) needs ready() first: it's in reach and the buildings aren't loaded. */
  needsLoad(x: number, z: number): boolean {
    return this.present && !this.colliders && miamiDistance(x, z, MIAMI_ZONE_REACH + 1) <= MIAMI_ZONE_REACH;
  }

  private sleep(): void {
    this.ground?.release(this);
    this.groundAt = '';
    this.physics.freeZone('miami');
    this.awake = false;
    this.idle = 0;
  }

  /**
   * Works out the zone's ground and seawall pieces (Physics zonePieces: triangulations, wall boxes, trimesh arrays, once
   * a process) and makes and frees them once, so V8 has compiled that code: the server's warm-up calls it before anyone
   * joins (warmup.ts), and the first wake then costs a tick what any wake does (~50 ms cold otherwise). The buildings'
   * data stays unloaded. Leaves the zone asleep.
   */
  prime(): void {
    if (!this.present || this.awake) return;
    this.physics.buildZone('miami', miamiZoneCrossings());
    this.physics.freeZone('miami');
  }

  /** Frees everything it holds (the room's dispose). */
  dispose(): void {
    this.disposed = true;
    if (this.awake) this.sleep();
    this.ground?.release(this);
    this.ground = null;
  }
}
