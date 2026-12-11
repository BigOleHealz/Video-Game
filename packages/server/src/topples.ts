import { TICK_HZ, TOPPLE_SOFT, TOPPLE_TYPE, toppleBlockOf, toppleBreaks, toppleLandTicks, toppleObstacles, toppleSpots, toppleStop, toppleUnder, type DestructibleBuilding, type Simulation, type Topple, type ToppleBlock, type ToppleMessage } from '@game/shared';

/** At most this many topples a second break what they land on; past it a falling block just crumbles (a chain's cap). */
export const MAX_CHAIN = 3;

/** A spot a landing block comes down on: whoever is within `r` of it is crushed. */
export interface ToppleSpot {
  x: number;
  y: number;
  z: number;
  r: number;
}

/** Whether a point (with `reach` round it in plan) is under a landed block: who and what it crushes. */
export type ToppleUnder = (x: number, y: number, z: number, reach: number) => boolean;

interface Falling {
  t: Topple;
  /** The tick it lands. */
  lands: number;
  by: number;
  /** Lower buildings it smashes through on the way: when it reaches each (tick), the angle then, and the building's index. */
  through: { tick: number; deg: number; building: number }[];
  /** Whether it may break what it meets (the chain's cap, decided when it starts). */
  breaks: boolean;
  /**
   * A polygon toppler's: the buildings (indices) it comes down on, the ones it smashed through and the one that stopped
   * it, if they can be destroyed. They break where the landed block lies in them (toppleBreaks).
   */
  under: number[];
}

/** A kit tower's crush: within each landing spot's radius in plan, and from 3 m under it to 2 m over (as it always was). */
const underSpots = (spots: readonly ToppleSpot[]): ToppleUnder => (x, y, z, reach) => spots.some((s) => Math.abs(x - s.x) < s.r + reach && Math.abs(z - s.z) < s.r + reach && y < s.y + s.r + 2 && y > s.y - s.r - 3);

/**
 * Towers toppling (DESTRUCTION.md phase 5b), server side. The storey rule (destruction.ts) starts a topple and takes its
 * block's pieces down at once; this works out where it lands (`toppleStop` against the buildings round it), tells
 * everyone, and at the landing tick breaks what it lands on through the normal breakChunks (so a neighbour can come
 * down in turn), crushes whoever and whatever is under it, and lays its debris field. Owned by the room's combat; holds
 * no engine objects (the field's collider is the simulation's), so it needs no disposal beyond being dropped.
 *
 * A kit tower's block breaks and crushes round spots along its middle (toppleLanding). One of real Miami's polygon
 * buildings falls in its own turned frame (toppleBlockOf), and what it breaks and crushes is worked out from the turned
 * block itself across the swath's whole width (toppleBreaks, toppleUnder): only the buildings in its way are cut.
 *
 * Cost: nothing while nothing is falling; a pass over the layout's buildings when one starts.
 */
export class Topples {
  private falling: Falling[] = [];
  private pending: Topple[] = [];
  /** Players who need every standing topple (joined, or reconnected). */
  private joiners = new Set<number>();
  /** Ticks that topples landed and broke what they hit, for the chain's cap. */
  private chain: number[] = [];

  constructor(
    private readonly sim: Simulation,
    /** Crush whoever and whatever is under a landed block, credited to `by`. */
    private readonly crush: (under: ToppleUnder, by: number, tick: number) => void,
  ) {}

  /** Building `index`'s storey rule just started a topple at `tick` (by `by`, or 0): where it lands, and tell everyone. */
  start(index: number, by: number, tick: number): void {
    const d = this.sim.destruction;
    const t = d.topples.get(index);
    const b = d.building(index);
    if (!t || !b) return;
    const block = toppleBlockOf(b, t.storey, t.dir);
    const { obstacles, owners } = toppleObstacles(d, this.sim.layout.buildings, index, block.y0 + TOPPLE_SOFT * block.height);
    const { stop, hit, through } = toppleStop(block, obstacles);
    const topple: Topple = { building: index, storey: t.storey, dir: t.dir, seed: (index * 7919 + tick * 31) & 0xffff, start: tick, stop };
    d.setTopple(topple);
    while (this.chain.length && tick - this.chain[0]! >= TICK_HZ) this.chain.shift();
    const breaks = this.chain.length < MAX_CHAIN;
    if (breaks) this.chain.push(tick);
    this.falling.push({ t: topple, lands: tick + toppleLandTicks(block.height, stop), by, through: through.map((h) => ({ tick: tick + toppleLandTicks(block.height, h.deg), deg: h.deg, building: owners[h.index]! })), breaks, under: b.poly ? [...new Set([...through.map((h) => owners[h.index]!), hit < 0 ? -1 : owners[hit]!])].filter((o) => o >= 0) : [] });
    this.pending.push(topple);
  }

  /** Lands the blocks whose time has come. */
  step(tick: number): void {
    if (!this.falling.length) return;
    const d = this.sim.destruction;
    let i = 0;
    while (i < this.falling.length) {
      const f = this.falling[i]!;
      // Smashing through a lower building on the way: it breaks where the block reaches into it.
      while (f.through.length && tick >= f.through[0]!.tick) this.smash(f, f.through.shift()!);
      if (tick < f.lands) {
        i++;
        continue;
      }
      this.falling.splice(i, 1);
      // Rebuilt (or replaced) while it fell: nothing lands.
      const live = d.topples.get(f.t.building);
      if (!live || live.start !== f.t.start) continue;
      this.land(f, tick);
    }
  }

  private land(f: Falling, tick: number): void {
    const d = this.sim.destruction;
    const b = d.building(f.t.building)!;
    this.sim.landTopple(f.t.building);
    const block = toppleBlockOf(b, f.t.storey, f.t.dir);
    if (b.poly) {
      this.crush(toppleUnder(b, block, f.t.stop), f.by, tick);
      if (f.breaks) this.breakIn(b, block, f.t.stop, f.under, f.by);
      return;
    }
    const spots = toppleSpots(b, block, f.t.stop);
    this.crush(underSpots(spots), f.by, tick);
    // What it comes down on breaks: neighbours' walls and floors (its own stump stays: it fell away from it).
    if (f.breaks) this.breakAt(spots, (index) => index !== b.index, f.by);
  }

  /** The block reaches into a lower building it falls through: that building's pieces in its way break. */
  private smash(f: Falling, h: { deg: number; building: number }): void {
    if (!f.breaks || h.building < 0) return;
    const b = this.sim.destruction.building(f.t.building);
    // (Rebuilt while it fell: nothing is in the air.)
    if (!b) return;
    const block = toppleBlockOf(b, f.t.storey, f.t.dir);
    // A little further on than first contact: the tip's whole depth into it.
    const deg = Math.min(f.t.stop, h.deg + 8);
    if (b.poly) this.breakIn(b, block, deg, [h.building], f.by);
    else this.breakAt(toppleSpots(b, block, deg), (index) => index === h.building, f.by);
  }

  /** A polygon toppler's block at `deg` breaks what of these buildings it has reached, across the swath's whole width. */
  private breakIn(b: DestructibleBuilding, block: ToppleBlock, deg: number, buildings: readonly number[], by: number): void {
    const hit: number[] = [];
    for (const index of buildings) hit.push(...toppleBreaks(this.sim.destruction, b, block, deg, index));
    if (hit.length) this.sim.breakChunks(hit.sort((p, q) => p - q), by);
  }

  private breakAt(spots: readonly ToppleSpot[], whose: (building: number) => boolean, by: number): void {
    const d = this.sim.destruction;
    const hit = new Set<number>();
    for (const s of spots) for (const id of d.near(s.x, s.y, s.z, s.r)) if (whose(d.buildingOf(id).index)) hit.add(id);
    if (hit.size) this.sim.breakChunks([...hit].sort((p, q) => p - q), by);
  }

  /** A building stood up again: its topple is over (the destruction already forgot it). */
  restore(index: number): void {
    this.falling = this.falling.filter((f) => f.t.building !== index);
  }

  /** How many blocks are falling now (debug, tests). */
  get fallingCount(): number {
    return this.falling.length;
  }

  /** A player joined (or reconnected): they get every standing topple at the next flush. */
  join(id: number): void {
    this.joiners.add(id);
  }

  leave(id: number): void {
    this.joiners.delete(id);
  }

  /** New topples to everyone; every standing one to whoever just joined. */
  flush(players: Iterable<number>, send: (id: number, message: ToppleMessage) => void): void {
    if (!this.pending.length && !this.joiners.size) return;
    const fresh: ToppleMessage | null = this.pending.length ? { type: TOPPLE_TYPE, topples: this.pending } : null;
    this.pending = [];
    let all: ToppleMessage | null = null;
    for (const id of players) {
      if (this.joiners.has(id)) {
        all ??= { type: TOPPLE_TYPE, topples: [...this.sim.destruction.topples.values()].map(({ building, storey, dir, seed, start, stop }) => ({ building, storey, dir, seed, start, stop })) };
        if (all.topples.length) send(id, all);
      } else if (fresh) send(id, fresh);
    }
    this.joiners.clear();
  }
}
