import { isDead, isSwimming, MAX_TREASURES_PER_SNAPSHOT, SWIM_DRAFT, TREASURE_ACTIVE, TREASURE_ODDS, TREASURE_REACH, TREASURE_RESPAWN_TICKS, TREASURE_VALUES, TREASURE_VIEW, treasureSpots, type Rng, type Simulation, type Treasure } from '@game/shared';

export interface TreasureHooks {
  give(id: number, amount: number, reason: string): void;
}

/**
 * Treasure on the East Quay reef. TREASURE_ACTIVE caches lie at spots drawn from treasureSpots(); a
 * swimming diver who gets within TREASURE_REACH of one takes its cash. A found cache turns up again
 * TREASURE_RESPAWN_TICKS later at a free spot, which may be anywhere on the reef. Layouts without
 * East Quay's water have no reef (and no caches).
 */
export class ReefTreasure {
  private spots: { x: number; y: number; z: number }[];
  private live = new Map<number, Treasure & { spot: number }>();
  /** Ticks at which a found cache comes back. */
  private pending: number[] = [];
  private nextId = 1;

  constructor(
    private sim: Simulation,
    private rng: Rng,
    private hooks: TreasureHooks,
  ) {
    const hasReef = sim.layout.lands.some((l) => l.name === 'East Quay spine');
    this.spots = hasReef ? treasureSpots(sim.layout.lands) : [];
    if (this.spots.length) for (let i = 0; i < TREASURE_ACTIVE; i++) this.place();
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
      if (tick < this.pending[i]!) continue;
      this.pending.splice(i, 1);
      this.place();
    }
    if (!this.live.size) return;
    for (const [pid, p] of this.sim.players) {
      if (isDead(p) || p.vehicle || !isSwimming(p)) continue;
      // Swimmers lie flat: the body is SWIM_DRAFT above the feet.
      const by = p.y + SWIM_DRAFT;
      for (const [id, t] of this.live) {
        if (Math.hypot(p.x - t.x, by - t.y, p.z - t.z) > TREASURE_REACH) continue;
        this.live.delete(id);
        this.hooks.give(pid, TREASURE_VALUES[t.kind]!, 'reef treasure');
        this.pending.push(tick + TREASURE_RESPAWN_TICKS);
      }
    }
  }

  /** Puts a fresh cache at a random free spot. */
  private place(): void {
    const taken = new Set([...this.live.values()].map((t) => t.spot));
    const free = this.spots.map((_, i) => i).filter((i) => !taken.has(i));
    if (!free.length) return;
    const spot = free[this.rng.int(0, free.length)]!;
    let roll = this.rng.int(0, 100);
    let kind = 0;
    while (kind < TREASURE_ODDS.length - 1 && roll >= TREASURE_ODDS[kind]!) roll -= TREASURE_ODDS[kind++]!;
    const at = this.spots[spot]!;
    this.live.set(this.nextId, { id: this.nextId, kind, x: at.x, y: at.y, z: at.z, spot });
    this.nextId = (this.nextId % 0xffff) + 1;
  }
}
