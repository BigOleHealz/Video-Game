import { isDead, isSwimming, MAX_TREASURES_PER_SNAPSHOT, SWIM_DRAFT, TREASURE_ACTIVE, TREASURE_ODDS, TREASURE_REACH, TREASURE_RESPAWN_TICKS, TREASURE_VALUES, TREASURE_VIEW, treasureSpots, TreasureKind, WRECK_GOLD_ODDS, WRECK_TREASURE_ACTIVE, WRECK_TREASURE_SPOTS, type Rng, type Simulation, type Treasure } from '@game/shared';

type CacheArea = 'reef' | 'wreck' | 'dry';

export interface TreasureHooks {
  give(id: number, amount: number, reason: string): void;
}

/**
 * Treasure on the East Quay reef. TREASURE_ACTIVE caches lie at spots drawn from treasureSpots(); a
 * swimming diver who gets within TREASURE_REACH of one takes its cash. A found cache turns up again
 * TREASURE_RESPAWN_TICKS later at a free spot, which may be anywhere on the reef. Layouts without
 * East Quay's water have no reef (and no caches).
 *
 * The shipwreck on the deep floor (shared shipwreck.ts) hides one more, always jewels or gold, at one of its
 * WRECK_TREASURE_SPOTS deep inside: found, it turns up again later in another of them. A layout may also declare
 * fixed dry cave caches. They reuse the same nearby snapshot, cash award and respawn timer without a new game system.
 */
export class ReefTreasure {
  private spots: { x: number; y: number; z: number }[];
  private live = new Map<number, Treasure & { spot: number; area: CacheArea }>();
  /** Ticks at which a found cache comes back, in its original area. */
  private pending: { tick: number; area: CacheArea }[] = [];
  private nextId = 1;

  constructor(
    private sim: Simulation,
    private rng: Rng,
    private hooks: TreasureHooks,
  ) {
    const hasReef = sim.layout.lands.some((l) => l.name === 'East Quay spine');
    this.spots = hasReef ? treasureSpots(sim.layout.lands) : [];
    if (this.spots.length) for (let i = 0; i < TREASURE_ACTIVE; i++) this.place('reef');
    for (let i = 0; i < WRECK_TREASURE_ACTIVE; i++) this.place('wreck');
    for (let i = 0; i < (sim.layout.dryCaches?.length ?? 0); i++) this.place('dry');
  }

  /** The caches on the bottom now. */
  list(): Treasure[] {
    return [...this.live.values()].map(({ id, kind, x, y, z }) => ({ id, kind, x, y, z }));
  }

  /** The caches a client at (x, z) is sent. */
  near(x: number, z: number): Treasure[] {
    return this.list()
      .filter((t) => Math.hypot(t.x - x, t.z - z) < TREASURE_VIEW)
      .slice(0, MAX_TREASURES_PER_SNAPSHOT);
  }

  step(tick: number): void {
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const due = this.pending[i]!;
      if (tick < due.tick) continue;
      this.pending.splice(i, 1);
      this.place(due.area);
    }
    if (!this.live.size) return;
    for (const [pid, p] of this.sim.players) {
      const swimming = isSwimming(p);
      if (isDead(p) || p.vehicle || (!swimming && !this.sim.layout.dryCaches?.length)) continue;
      for (const [id, t] of this.live) {
        if (t.area === 'dry' ? p.mode !== undefined : !swimming) continue;
        // Swimmers lie flat; walkers reach a cache with their hand above their feet.
        const by = p.y + (t.area === 'dry' ? 0.7 : SWIM_DRAFT);
        if (Math.hypot(p.x - t.x, by - t.y, p.z - t.z) > TREASURE_REACH) continue;
        this.live.delete(id);
        this.hooks.give(pid, TREASURE_VALUES[t.kind]!, t.area === 'dry' ? 'cave treasure' : t.area === 'wreck' ? 'wreck treasure' : 'reef treasure');
        this.pending.push({ tick: tick + TREASURE_RESPAWN_TICKS, area: t.area });
      }
    }
  }

  /** Puts a fresh cache at a random free spot in its area. */
  private place(area: CacheArea): void {
    const spots = area === 'wreck' ? WRECK_TREASURE_SPOTS : area === 'dry' ? this.sim.layout.dryCaches ?? [] : this.spots;
    const taken = new Set([...this.live.values()].filter((t) => t.area === area).map((t) => t.spot));
    const free = spots.map((_, i) => i).filter((i) => !taken.has(i));
    if (!free.length) return;
    const spot = free[this.rng.int(0, free.length)]!;
    let kind: number;
    if (area === 'dry') kind = this.sim.layout.dryCaches![spot]!.kind;
    else {
      let roll = this.rng.int(0, 100);
      if (area === 'wreck') kind = roll < WRECK_GOLD_ODDS ? TreasureKind.Gold : TreasureKind.Jewels;
      else {
        kind = 0;
        while (kind < TREASURE_ODDS.length - 1 && roll >= TREASURE_ODDS[kind]!) roll -= TREASURE_ODDS[kind++]!;
      }
    }
    const at = spots[spot]!;
    this.live.set(this.nextId, { id: this.nextId, kind, x: at.x, y: at.y, z: at.z, spot, area });
    this.nextId = (this.nextId % 0xffff) + 1;
  }
}
