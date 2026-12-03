import { TICK_HZ, TOPPLE_SOFT, TOPPLE_TYPE, toppleBlock, toppleLandTicks, toppleLanding, toppleObstacles, toppleStop, type Simulation, type Topple, type ToppleMessage } from '@game/shared';

/** At most this many topples a second break what they land on; past it a falling block just crumbles (a chain's cap). */
export const MAX_CHAIN = 3;

/** A spot a landing block comes down on: whoever is within `r` of it is crushed. */
export interface ToppleSpot {
  x: number;
  y: number;
  z: number;
  r: number;
}

interface Falling {
  t: Topple;
  /** The tick it lands. */
  lands: number;
  by: number;
  /** Lower buildings it smashes through on the way: when it reaches each (tick), the angle then, and the building's index. */
  through: { tick: number; deg: number; building: number }[];
  /** Whether it may break what it meets (the chain's cap, decided when it starts). */
  breaks: boolean;
}

/**
 * Towers toppling (DESTRUCTION.md phase 5b), server side. The storey rule (destruction.ts) starts a topple and takes its
 * block's pieces down at once; this works out where it lands (`toppleStop` against the buildings round it), tells
 * everyone, and at the landing tick breaks what it lands on through the normal breakChunks (so a neighbour can come
 * down in turn), crushes whoever and whatever is under it, and lays its debris field. Owned by the room's combat; holds
 * no engine objects (the field's collider is the simulation's), so it needs no disposal beyond being dropped.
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
    /** Crush whoever and whatever is at these spots (a landing block), credited to `by`. */
    private readonly crush: (spots: readonly ToppleSpot[], by: number, tick: number) => void,
  ) {}

  /** Building `index`'s storey rule just started a topple at `tick` (by `by`, or 0): where it lands, and tell everyone. */
  start(index: number, by: number, tick: number): void {
    const d = this.sim.destruction;
    const t = d.topples.get(index);
    const b = d.buildings[index];
    if (!t || !b) return;
    const block = toppleBlock(b.footprint, b.plan.storeys, t.storey, t.dir);
    const { obstacles, owners } = toppleObstacles(d, this.sim.layout.buildings, index, block.y0 + TOPPLE_SOFT * block.height);
    const { stop, through } = toppleStop(block, obstacles);
    const topple: Topple = { building: index, storey: t.storey, dir: t.dir, seed: (index * 7919 + tick * 31) & 0xffff, start: tick, stop };
    d.setTopple(topple);
    while (this.chain.length && tick - this.chain[0]! >= TICK_HZ) this.chain.shift();
    const breaks = this.chain.length < MAX_CHAIN;
    if (breaks) this.chain.push(tick);
    this.falling.push({ t: topple, lands: tick + toppleLandTicks(block.height, stop), by, through: through.map((h) => ({ tick: tick + toppleLandTicks(block.height, h.deg), deg: h.deg, building: owners[h.index]! })), breaks });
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
    const b = d.buildings[f.t.building]!;
    this.sim.landTopple(f.t.building);
    const spots = toppleLanding(toppleBlock(b.footprint, b.plan.storeys, f.t.storey, f.t.dir), f.t.stop);
    this.crush(spots, f.by, tick);
    // What it comes down on breaks: neighbours' walls and floors (its own stump stays: it fell away from it).
    if (f.breaks) this.breakAt(spots, (index) => index !== b.index, f.by);
  }

  /** The block reaches into a lower building it falls through: that building's pieces in its way break. */
  private smash(f: Falling, h: { deg: number; building: number }): void {
    if (!f.breaks || h.building < 0) return;
    const b = this.sim.destruction.buildings[f.t.building]!;
    // A little further on than first contact: the tip's whole depth into it.
    const spots = toppleLanding(toppleBlock(b.footprint, b.plan.storeys, f.t.storey, f.t.dir), Math.min(f.t.stop, h.deg + 8));
    this.breakAt(spots, (index) => index === h.building, f.by);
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
