import { isDead, isSwimming, MAX_TREASURES_PER_SNAPSHOT, SWIM_DRAFT, TREASURE_ACTIVE, TREASURE_ODDS, TREASURE_REACH, TREASURE_RESPAWN_TICKS, TREASURE_VALUES, TREASURE_VIEW, treasureSpots, TreasureKind, WRECK_GOLD_ODDS, WRECK_TREASURE_ACTIVE, WRECK_TREASURE_SPOTS, type Rng, type Simulation, type Treasure } from '@game/shared';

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
 * WRECK_TREASURE_SPOTS deep inside: found, it turns up again later in another of them.
 */
export class ReefTreasure {
  private spots: { x: number; y: number; z: number }[];
  private live = new Map<number, Treasure & { spot: number; wreck: boolean }>();
  /** Ticks at which a found cache comes back, and whether it was the wreck's. */
  private pending: { tick: number; wreck: boolean }[] = [];
  private nextId = 1;

  constructor(
    private sim: Simulation,
    private rng: Rng,
    private hooks: TreasureHooks,
  ) {
    const hasReef = sim.layout.lands.some((l) => l.name === 'East Quay spine');
    this.spots = hasReef ? treasureSpots(sim.layout.lands) : [];
    if (this.spots.length) for (let i = 0; i < TREASURE_ACTIVE; i++) this.place(false);
    for (let i = 0; i < WRECK_TREASURE_ACTIVE; i++) this.place(true);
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
      this.place(due.wreck);
    }
    if (!this.live.size) return;
    for (const [pid, p] of this.sim.players) {
      if (isDead(p) || p.vehicle || !isSwimming(p)) continue;
      // Swimmers lie flat: the body is SWIM_DRAFT above the feet.
      const by = p.y + SWIM_DRAFT;
      for (const [id, t] of this.live) {
        if (Math.hypot(p.x - t.x, by - t.y, p.z - t.z) > TREASURE_REACH) continue;
        this.live.delete(id);
        this.hooks.give(pid, TREASURE_VALUES[t.kind]!, t.wreck ? 'wreck treasure' : 'reef treasure');
        this.pending.push({ tick: tick + TREASURE_RESPAWN_TICKS, wreck: t.wreck });
      }
    }
  }

  /** Puts a fresh cache at a random free spot on the reef, or in the wreck. */
  private place(wreck: boolean): void {
    const spots = wreck ? WRECK_TREASURE_SPOTS : this.spots;
    const taken = new Set([...this.live.values()].filter((t) => t.wreck === wreck).map((t) => t.spot));
    const free = spots.map((_, i) => i).filter((i) => !taken.has(i));
    if (!free.length) return;
    const spot = free[this.rng.int(0, free.length)]!;
    let roll = this.rng.int(0, 100);
    let kind = 0;
    if (wreck) kind = roll < WRECK_GOLD_ODDS ? TreasureKind.Gold : TreasureKind.Jewels;
    else while (kind < TREASURE_ODDS.length - 1 && roll >= TREASURE_ODDS[kind]!) roll -= TREASURE_ODDS[kind++]!;
    const at = spots[spot]!;
    this.live.set(this.nextId, { id: this.nextId, kind, x: at.x, y: at.y, z: at.z, spot, wreck });
    // Ids stay under the cave loot's (cave-loot.ts).
    this.nextId = (this.nextId % 0xff00) + 1;
  }
}
