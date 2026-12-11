import { BLAST_CHUNK_RADIUS, BlockoutColliders, decodeBlockout, HIMARS_REACH, isMiamiDistrict, MIAMI_ZONE_LINGER, MIAMI_ZONE_REACH, miamiDistance, TICK_DT, TICK_HZ, type MiamiBlockout, type PhysicsWorld, type Simulation } from '@game/shared';
import type { PolySource } from '@game/shared/miami-poly';
import { Districts } from './districts';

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
 * The polygon source of Miami's buildings (`@game/shared/miami-poly`: the fracture's code and a view of the blockout,
 * docs/miami/ARCHITECTURE.md §9), loaded with the blockout at the first wake of a room that can destroy them.
 */
export function loadMiamiPoly(d: MiamiBlockout): Promise<PolySource> {
  return import('@game/shared/miami-poly').then((m) => m.polySource(d));
}

/** The polygon module (`@game/shared/miami-poly`: code only, none of Miami's data), as the warm-up loads it. */
export type MiamiPolyModule = typeof import('@game/shared/miami-poly');

/** How many times the warm-up cuts, breaks and rebuilds its two made-up buildings (primePoly). */
const PRIME_ROUNDS = 6;
/** Where they stand (m): open sea far south-west of everything, in a room nobody is in. */
const PRIME_AT = { x: -20_000, z: 20_000 };

/**
 * Runs a polygon building's first hit on a throwaway simulation, so V8 has compiled it before anyone plays: two
 * made-up buildings (`primeSource`: a turned block with a diagonal wall, a 60 m tower) are cut by rockets round
 * their walls, broken until storeys come down, handed over to their chunks' colliders and rebuilt, PRIME_ROUNDS times.
 * None of Miami's data is loaded. The simulation is left as it was: no source, no table, no collider. Measured
 * (perf/miami-first-hit.ts): the process's first real hit costs about what any does instead of four to seven times it.
 */
export function primePoly(sim: Simulation, poly: MiamiPolyModule): void {
  if (!sim.miamiDestruction || sim.miamiPolyOn) return;
  const source = poly.primeSource(PRIME_AT.x, PRIME_AT.z);
  // (No shared collider part stands behind them: taking one out of it, and putting it back, is nothing.)
  sim.setMiamiPoly({ source, colliders: { exclude: () => false, include: () => false } });
  const d = sim.destruction;
  const reach = BLAST_CHUNK_RADIUS * HIMARS_REACH;
  for (let round = 0; round < PRIME_ROUNDS; round++) {
    for (let b = 0; b < source.count; b++) {
      const cx = (source.bounds[b * 4]! + source.bounds[b * 4 + 2]!) / 2;
      const cz = (source.bounds[b * 4 + 1]! + source.bounds[b * 4 + 3]!) / 2;
      const far = Math.hypot(source.bounds[b * 4 + 2]! - cx, source.bounds[b * 4 + 3]! - cz) + 2;
      // Rockets round it, a different way each round: each from outside in to its wall, low and then a storey up.
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4 + round * 0.37;
        let r = far;
        for (let i = 0; i < 12; i++) {
          const gap = source.distance(b, cx + Math.cos(a) * r, cz + Math.sin(a) * r);
          if (gap < 0.3) break;
          r -= gap - 0.2;
        }
        sim.breakChunks(d.near(cx + Math.cos(a) * r, 1.5 + (k % 3) * 3.5, cz + Math.sin(a) * r, reach));
        // (The hand-over's slices, as the zone's ticks would make them.)
        sim.stepPolyHandover(k % 2 === 1);
      }
    }
    sim.stepPolyHandover(true);
    for (const built of d.polyBuilt()) sim.restoreBuilding(built.index);
  }
  sim.setMiamiPoly(null);
}

/** What the zone asks of the room's rebuild (rebuilds.ts) for Miami's polygon buildings. */
export interface ZoneRebuilds {
  /** The tick a building was last damaged, or -1 when it stands whole. */
  lastDamage(index: number): number;
  /** Every cut polygon building back to its prism, everyone told of the damaged ones. */
  restorePoly(): void;
  /** A kit district's damaged buildings stood up, everyone told: false while it can't (someone in a ruin), unless `force`. */
  restoreDistrict(name: string, force?: boolean): boolean;
}

/** How often (ticks) the zone frees polygon buildings something cut but didn't break (a blast that only reached them). */
export const POLY_SWEEP_TICKS = 5 * TICK_HZ;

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
 * blockout in it, and a place link's join made every building within 160 m (161 ms); the fill's p99 was 7.3 ms. Later
 * phases hang their Miami-only systems (streets, people) on wake and sleep.
 *
 * Destruction (F6, docs/miami/ARCHITECTURE.md §9): awake with the blockout loaded, the zone gives the simulation the
 * polygon source and its BlockoutColliders (Simulation.setMiamiPoly), so a blast or a car cuts a building at its first
 * hit. Every POLY_SWEEP_TICKS it frees the ones something cut but left whole. Going to sleep (and on dispose) it takes
 * everything down in this order: the physics zone freed (so no shared part is made again for nothing), every cut
 * building stood up and freed through the room's rebuild (clients told in one Rebuild message, every reader of the
 * destruction log moved), then the source taken away. Asleep, `Destruction.polyCounts` is all zeros and the colliders'
 * exclusion set is empty (test).
 *
 * MI2's kit districts in Miami (a `Footprint.district` naming one of the grid's canonical districts; today only the
 * development test block) are the zone's too (`districts`): built when a player comes within DISTRICT_REACH of their
 * buildings or a blast reaches them, but only while the zone is awake (`Destruction.districtOpen`), freed after their
 * own linger, and all of them stood up and freed when the zone sleeps.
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
  private readonly physics: PhysicsWorld;
  /** The polygon source, loaded with the blockout when the room's Miami buildings can be destroyed. */
  private source: PolySource | null = null;
  /** Ticks until the next sweep of cut-but-whole polygon buildings. */
  private sweepIn = POLY_SWEEP_TICKS;
  /** Polygon buildings the sweep has freed (tests and the debug readout). */
  swept = 0;
  /** MI2's kit districts inside Miami (the grid's canonical districts): theirs to build and free while the zone is awake. */
  readonly districts: Districts;

  constructor(
    private readonly sim: Simulation,
    /** The room's rebuild, which stands polygon buildings up and tells everyone (null: a zone with no destruction, tests). */
    private readonly rebuilds: ZoneRebuilds | null = null,
    options: { lingerSeconds?: number; districtLingerSeconds?: number } = {},
  ) {
    this.physics = sim.physics;
    this.lingerTicks = Math.round((options.lingerSeconds ?? MIAMI_ZONE_LINGER) / TICK_DT);
    this.districts = new Districts(sim, (name, force) => rebuilds?.restoreDistrict(name, force) ?? true, { only: (d) => isMiamiDistrict(d.name), ...(options.districtLingerSeconds === undefined ? {} : { lingerSeconds: options.districtLingerSeconds }) });
    // A Miami district's table exists only while the zone is awake: a blast into sleeping Miami builds nothing.
    sim.destruction.districtOpen = (d) => this.awake || !isMiamiDistrict(d.name);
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
      // Cut buildings' chunk colliders still going in: this tick's slice (Simulation's hand-over).
      this.sim.stepPolyHandover();
      this.sweep();
      if (this.awake) this.districts.update(near);
      return;
    }
    if (!this.awake) return;
    if (++this.idle >= this.lingerTicks) this.sleep();
    else {
      this.sim.stepPolyHandover();
      this.districts.update(near);
    }
  }

  /** A player is about to appear at (x, z) (a place link's start): wakes the zone first if that's near it. */
  wakeFor(x: number, z: number): void {
    if (miamiDistance(x, z, MIAMI_ZONE_REACH + 1) > MIAMI_ZONE_REACH) return;
    this.idle = 0;
    if (!this.awake) this.wake();
    // The ground, seawalls and buildings round the start, so the spot is checked against them.
    this.fill([{ x, z }], 0, 0, START_REACH);
    if (this.awake) this.districts.wakeFor(x, z);
  }

  private fill(points: readonly ZoneWatcher[], ground: number, triangles: number, now: number): void {
    if (!this.awake) return;
    this.physics.fillZone('miami', points, ground, now);
    this.colliders?.build(this.physics, points, triangles, now);
    // The buildings can be destroyed from the first tick their data is in.
    if (this.colliders && this.source && !this.sim.miamiPolyOn) this.sim.setMiamiPoly({ source: this.source, colliders: this.colliders });
  }

  /**
   * Frees the polygon buildings that are cut but stand whole (a blast reached their footprint and broke nothing, a
   * topple passed beside them): back to their prisms. Every POLY_SWEEP_TICKS, a pass over the cut buildings only.
   */
  private sweep(): void {
    if (--this.sweepIn > 0) return;
    this.sweepIn = POLY_SWEEP_TICKS;
    if (!this.sim.miamiPolyOn) return;
    for (const b of this.sim.destruction.polyBuilt()) {
      if ((this.rebuilds?.lastDamage(b.index) ?? -1) >= 0) continue;
      if (this.sim.freePolyBuilding(b.index)) this.swept++;
    }
  }

  /** What is held for polygon destruction now (tests and the debug readout). */
  get polyState(): { given: boolean; excluded: number } {
    return { given: this.sim.miamiPolyOn, excluded: this.colliders?.excludedCount ?? 0 };
  }

  /** Whether everything is in: ground, seawalls and every building (tests). */
  get filled(): boolean {
    return this.physics.zonePending('miami') === 0 && (this.colliders?.done(this.physics) ?? false);
  }

  private wake(): void {
    if (!this.present) return;
    this.physics.openZone('miami');
    void this.ready();
    this.awake = true;
    this.wakes++;
  }

  /**
   * Resolves once the buildings' data is in (loading it the first time): a place link's join waits on it before the
   * start is checked (game-server.ts), so the spot is checked against the buildings too.
   */
  ready(): Promise<void> {
    if (!this.present) return Promise.resolve();
    this.loading ??= loadMiamiBlockout().then(async (d) => {
      const source = this.sim.miamiDestruction ? await loadMiamiPoly(d) : null;
      if (this.disposed) return;
      this.colliders = new BlockoutColliders(d);
      this.source = source;
    });
    return this.loading;
  }

  /** Whether a place link's start at (x, z) needs ready() first: it's in reach and the buildings aren't loaded. */
  needsLoad(x: number, z: number): boolean {
    return this.present && !this.colliders && miamiDistance(x, z, MIAMI_ZONE_REACH + 1) <= MIAMI_ZONE_REACH;
  }

  private sleep(): void {
    // The zone's colliders first: a building put back in its shared part then makes no mesh.
    this.physics.freeZone('miami');
    if (this.sim.miamiPolyOn) {
      if (this.rebuilds) this.rebuilds.restorePoly();
      else this.sim.freeAllPoly();
      this.sim.setMiamiPoly(null);
    }
    // MI2's kit districts in Miami: stood up (everyone told) and freed.
    this.districts.freeAll();
    this.sweepIn = POLY_SWEEP_TICKS;
    this.awake = false;
    this.idle = 0;
  }

  /**
   * Works out the zone's ground and seawall pieces (Physics zonePieces: triangulations, wall boxes, trimesh arrays, once
   * a process) and makes and frees them once, so V8 has compiled that code: the server's warm-up calls it before anyone
   * joins (warmup.ts), and the first wake then costs a tick what any wake does (~50 ms cold otherwise). With `poly`
   * (the polygon module, loaded by the caller) it also runs a polygon building's first hit on two made-up buildings
   * (primePoly). The buildings' data stays unloaded. Leaves the zone asleep and the simulation as it was.
   */
  prime(poly?: MiamiPolyModule): void {
    if (!this.present || this.awake) return;
    this.physics.buildZone('miami');
    this.physics.freeZone('miami');
    if (poly) primePoly(this.sim, poly);
  }

  /** Frees everything it holds (the room's dispose). */
  dispose(): void {
    this.disposed = true;
    if (this.awake) this.sleep();
    this.districts.dispose();
  }
}
