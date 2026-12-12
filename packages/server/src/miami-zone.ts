import { BlockoutColliders } from '@game/shared/miami-blockout-physics';
import { LampColliders, TreeColliders } from '@game/shared/miami-lamp-physics';
import { tilesWithin, type MiamiGroundStore, type MiamiLampRecords, type MiamiTreeRecords } from '@game/shared/miami-tables';
import type { MiamiTables } from './miami-tables';
import { tileAt, decodeBlockout, groundFieldOf, MIAMI_SERVER_REACH, MIAMI_TILE_SLACK, MIAMI_ZONE_LINGER, MIAMI_ZONE_REACH, miamiDistance, TICK_DT, type MiamiBlockout, type PhysicsWorld, type ZoneCrossings } from '@game/shared';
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
  /** Its own reaches (residency.ts ResidencyPoint), for a holder. */
  reach?: number;
  free?: number;
}

/**
 * What the zone makes a tick while it fills in, nearest the players first: its ground and seawalls (Physics.fillZone,
 * about a collider a unit) and its buildings (BlockoutColliders, triangles). Fixed counts, never the clock, sized so a
 * tick's share stays well under a millisecond here (perf/miami-zone.ts; about three times that on the production box).
 * Halved by F4 (#1572), which also stopped a big piece overrunning them (a building is now split between its blocks).
 */
const GROUND_A_TICK = 20;
const BUILDING_TRIANGLES_A_TICK = 150;
/**
 * Anything within this (m) of a player is made at once, whatever the budget: a few seconds' running, or a car's second.
 * Capped (NOW_CAP_*) so a jump into unbuilt ground (a jet's dive, a teleport) spreads over a few ticks rather than one.
 */
const BUILD_NOW = 40;
const NOW_CAP_GROUND = GROUND_A_TICK * 2;
const NOW_CAP_TRIANGLES = BUILDING_TRIANGLES_A_TICK * 2;
/**
 * Lamp posts (#1440, world/miami/lamp-physics.ts) made a tick at most, a 64 m cell's at a time: a static cylinder each,
 * a few microseconds apiece, so a tick's share is a small fraction of the buildings' (perf/miami-zone.ts).
 */
const POSTS_A_TICK = 48;
const NOW_CAP_POSTS = POSTS_A_TICK * 2;
/** Solid tree trunks (#1445, the same posts by another source) made a tick at most, as the lamps'. */
const TRUNKS_A_TICK = 48;
const NOW_CAP_TRUNKS = TRUNKS_A_TICK * 2;
/**
 * A vehicle in Miami nobody is in keeps the tiles within this (m): the ground under it and what it could roll into, not
 * a driver's look-ahead (its driver's own reach covers that).
 */
const HOLDER_REACH = 60;
/** Tiles freed a tick at most (each frees a few dozen colliders: spread, so a jet leaving doesn't stall one tick). */
const FREES_A_TICK = 2;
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
 * Per tile (F4 #1572, world/miami/residency.ts): only the 256 m tiles within MIAMI_SERVER_REACH of a player (and a few
 * round each vehicle left in Miami) are made, and a tile is freed once everyone is MIAMI_TILE_SLACK past that, a couple
 * a tick; the zone still wakes and sleeps whole. A player's fill is ~95 ticks of ~26 ground and ~22 building tiles,
 * not 539 of all of Miami (docs/miami/ARCHITECTURE.md section 6 has the production-limit numbers). MI4's crossings
 * (#1570) ride the same fill and residency: openZone gets the baked decks (miamiZoneCrossings, decoded once per
 * process), swaps in a viaduct index with them, and their pieces load and free with their tiles. The street lights'
 * posts (#1440, world/miami/lamp-physics.ts: a static cylinder each, a 64 m cell's under one key) ride the same fill and
 * residency at POSTS_A_TICK, from the `miami/lamps` table loaded at the first wake (MiamiTables.lamps; none without it).
 * Later phases hang their Miami-only systems (streets, people, destruction tables) on wake and sleep.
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
  /** Brings in the blockout (loadMiamiBlockout; tests give a failing one). */
  private readonly load: () => Promise<MiamiBlockout>;
  /** The process's data tables (game-server.ts makes one and passes it to every room), or none (tests, warm-up). */
  private readonly tables: MiamiTables | null;
  /** The real ground's tiles, once its table has loaded (from the first wake): this zone holds those round its players. */
  private ground: MiamiGroundStore | null = null;
  private groundLoad: Promise<void> | null = null;
  /** The tiles the players stood in when the held set was last worked out (it changes only when one crosses a tile). */
  private groundAt = '';
  /** Brings in the street lights' records (MiamiTables.lamps, or a test's), or null for none (no tables: tests, warm-up). */
  private readonly lampSource: (() => Promise<MiamiLampRecords>) | null;
  /** The lamp posts' colliders while awake (made once the lamps' records have loaded, from the first wake). */
  private lamps: LampColliders | null = null;
  private lampLoad: Promise<void> | null = null;
  /** Whether a failed lamps load has been logged (once: a build without the table has no lamp posts). */
  private lampsLogged = false;
  /** The street trees' records (MiamiTables.trees, or a test's), or null for none; their solid trunks while awake (#1445). */
  private readonly treeSource: (() => Promise<MiamiTreeRecords>) | null;
  private trees: TreeColliders | null = null;
  private treeLoad: Promise<void> | null = null;
  private treesLogged = false;

  constructor(
    private readonly physics: PhysicsWorld,
    options: { lingerSeconds?: number; tables?: MiamiTables | null; load?: () => Promise<MiamiBlockout>; lamps?: () => Promise<MiamiLampRecords>; trees?: () => Promise<MiamiTreeRecords> } = {},
  ) {
    this.lingerTicks = Math.round((options.lingerSeconds ?? MIAMI_ZONE_LINGER) / TICK_DT);
    this.tables = options.tables ?? null;
    this.load = options.load ?? loadMiamiBlockout;
    const tables = this.tables;
    this.lampSource = options.lamps ?? (tables ? () => tables.lamps() : null);
    this.treeSource = options.trees ?? (tables ? () => tables.trees() : null);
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

  /**
   * Loads the street lights' records (once a process through the tables, between ticks) the first time this zone wakes,
   * and makes their posts' builder. A build without the table has no lamp posts (logged once); a later wake tries again.
   */
  private loadLamps(): void {
    if (!this.lampSource || this.lampLoad || this.lamps) return;
    this.lampLoad = this.lampSource().then(
      (records) => {
        if (!this.disposed) this.lamps = new LampColliders(records, groundFieldOf(this.physics.lands));
        this.lampLoad = null;
      },
      (error: unknown) => {
        if (!this.lampsLogged) console.error('Miami lamps table (no lamp posts)', error);
        this.lampsLogged = true;
        this.lampLoad = null;
      },
    );
  }

  /** As loadLamps, for the street trees' solid trunks (#1445). */
  private loadTrees(): void {
    if (!this.treeSource || this.treeLoad || this.trees) return;
    this.treeLoad = this.treeSource().then(
      (records) => {
        if (!this.disposed) this.trees = new TreeColliders(records, groundFieldOf(this.physics.lands));
        this.treeLoad = null;
      },
      (error: unknown) => {
        if (!this.treesLogged) console.error('Miami trees table (no solid trunks)', error);
        this.treesLogged = true;
        this.treeLoad = null;
      },
    );
  }

  /** The layout has Miami at all (a test layout may not). */
  get present(): boolean {
    return this.physics.zones.includes('miami');
  }

  get active(): boolean {
    return this.awake;
  }

  /**
   * Once a tick, before anything moves: wakes the zone if any player is near, puts it to sleep once nobody has been for
   * long enough; while awake, loads the tiles round every player and every `holder` (a vehicle in Miami: what stands on
   * the ground must keep it), nearest first, and frees the tiles nobody is near any more.
   */
  update(watchers: Iterable<ZoneWatcher>, holders: Iterable<ZoneWatcher> = []): void {
    const near = this.near;
    near.length = 0;
    for (const w of watchers) if (miamiDistance(w.x, w.z, MIAMI_ZONE_REACH + 1) <= MIAMI_ZONE_REACH) near.push(w);
    if (near.length) {
      this.idle = 0;
      if (!this.awake) this.wake();
      for (const h of holders) near.push({ x: h.x, z: h.z, reach: HOLDER_REACH, free: HOLDER_REACH + MIAMI_TILE_SLACK });
      this.fill(near, GROUND_A_TICK, BUILDING_TRIANGLES_A_TICK, POSTS_A_TICK, BUILD_NOW, true, TRUNKS_A_TICK);
      this.trim(near);
      return;
    }
    if (!this.awake) return;
    if (++this.idle >= this.lingerTicks) this.sleep();
  }

  /** update's list of points, kept between ticks. */
  private readonly near: ZoneWatcher[] = [];

  /** A player is about to appear at (x, z) (a place link's start): wakes the zone first if that's near it. */
  wakeFor(x: number, z: number): void {
    if (miamiDistance(x, z, MIAMI_ZONE_REACH + 1) > MIAMI_ZONE_REACH) return;
    this.idle = 0;
    if (!this.awake) this.wake();
    // The ground, seawalls and buildings round the start, so the spot is checked against them (uncapped: it runs
    // in the join, not the tick).
    this.fill([{ x, z }], 0, 0, 0, START_REACH, false, 0);
  }

  private fill(points: readonly ZoneWatcher[], ground: number, triangles: number, posts: number, now: number, capped = true, trunks = posts): void {
    if (!this.awake) return;
    this.physics.fillZone('miami', points, ground, now, MIAMI_SERVER_REACH, capped ? NOW_CAP_GROUND : Infinity);
    this.colliders?.build(this.physics, points, triangles, now, MIAMI_SERVER_REACH, capped ? NOW_CAP_TRIANGLES : Infinity);
    this.lamps?.build(this.physics, points, posts, now, MIAMI_SERVER_REACH, capped ? NOW_CAP_POSTS : Infinity);
    this.trees?.build(this.physics, points, trunks, now, MIAMI_SERVER_REACH, capped ? NOW_CAP_TRUNKS : Infinity);
    this.holdGround(points);
  }

  private trim(points: readonly ZoneWatcher[]): void {
    this.physics.trimZone('miami', points, MIAMI_SERVER_REACH + MIAMI_TILE_SLACK, FREES_A_TICK);
    this.colliders?.trim(this.physics, points, MIAMI_SERVER_REACH + MIAMI_TILE_SLACK, FREES_A_TICK);
    this.lamps?.trim(this.physics, points, MIAMI_SERVER_REACH + MIAMI_TILE_SLACK, FREES_A_TICK);
    this.trees?.trim(this.physics, points, MIAMI_SERVER_REACH + MIAMI_TILE_SLACK, FREES_A_TICK);
  }

  /**
   * Whether everything round the players is in: the ground, seawalls, buildings and lamp posts of every tile in reach
   * (tests). Without a lamps source (or after a failed load) there are no posts to wait for.
   */
  get filled(): boolean {
    return this.physics.zonePending('miami') === 0 && (this.colliders?.done(this.physics) ?? false) && (this.lamps ? this.lamps.done(this.physics) : !this.lampLoad) && (this.trees ? this.trees.done(this.physics) : !this.treeLoad);
  }

  /** Tiles loaded now (ground and seawalls; buildings), and how many each has (tests, perf and the debug readout). */
  get tiles(): { ground: { loaded: number; total: number }; buildings: { loaded: number; total: number }; lamps: { loaded: number; total: number }; trees: { loaded: number; total: number } } {
    return { ground: this.physics.zoneTiles('miami'), buildings: this.colliders?.tileCounts ?? { loaded: 0, total: 0 }, lamps: this.lamps?.tileCounts ?? { loaded: 0, total: 0 }, trees: this.trees?.tileCounts ?? { loaded: 0, total: 0 } };
  }

  private wake(): void {
    if (!this.present) return;
    this.physics.openZone('miami', miamiZoneCrossings());
    void this.ready();
    this.loadGround();
    this.loadLamps();
    this.loadTrees();
    this.awake = true;
    this.wakes++;
  }

  /**
   * Resolves once the buildings' data is in (loading it the first time): a place link's join waits on it before the
   * start is checked (game-server.ts), so the spot is checked against the buildings too.
   */
  ready(): Promise<void> {
    if (!this.present) return Promise.resolve();
    this.loading ??= this.load().then(
      (d) => {
        if (!this.disposed) this.colliders = new BlockoutColliders(d, groundFieldOf(this.physics.lands));
      },
      (error: unknown) => {
        // A later wake (or join) tries again rather than holding a failed load for good.
        this.loading = null;
        throw error;
      },
    );
    // And the real ground's table and the street lights, where the process has them (neither ever fails a join: without
    // them, the datum ground and no lamp posts).
    this.loadGround();
    this.loadLamps();
    this.loadTrees();
    const extra = [this.groundLoad, this.lampLoad, this.treeLoad].filter((p) => p !== null);
    return extra.length ? Promise.all([this.loading, ...extra]).then(() => undefined) : this.loading;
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
    this.lamps = null;
    this.trees = null;
  }
}
