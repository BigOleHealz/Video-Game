import { BIRD_RESTOCK_TICKS, BIRD_STATE_TYPE, birdContact, birdKey, BirdKind, birdPose, FLOCKS, flockReach, isWader, liveScare, SCARE_RADIUS, TICK_HZ, type BirdPose, type BirdStateMessage, type Ray, type Scare } from '@game/shared';

/** How close someone comes before a wader flies (m): on foot, and in a boat or anything else with an engine. A heron is warier. */
const FLUSH_ON_FOOT: Readonly<Record<number, number>> = { [BirdKind.Egret]: 13, [BirdKind.Heron]: 18 };
const FLUSH_ENGINE = 32;
/** How often (ticks) the waders look round for anyone coming. */
const DISTURB_EVERY = 6;

/**
 * Server side of the birds (shared/birds.ts). No bird is simulated: the flocks are posed from the tick, so the
 * server keeps only each flock's last scare and which birds are down. A shot is traced against the birds as the
 * shooter's client drew them (rewound to its view tick, like everything else a gun can hit); a hit bird is down
 * until the flock restocks it. Any gunfire near a flock scares it.
 *
 * Cost: nothing per tick but a sweep of the downed list. A shot costs one cheap reject per flock and a sphere
 * test per bird only in the flocks its ray passes near.
 */
export class Birds {
  private readonly scares: (Scare | null)[] = FLOCKS.map(() => null);
  /** Downed birds by key: the tick each was hit and the tick it comes back. */
  private readonly down = new Map<number, { at: number; until: number }>();
  private revision = 0;
  private sentRevision = -1;
  private readonly joined = new Set<number>();
  private readonly pose: BirdPose = { x: 0, y: 0, z: 0, yaw: 0, bank: 0, flap: 0, perched: false };

  /** The nearest live bird along `ray` within `reach`, as the shooter saw them at tick `view`. */
  trace(ray: Ray, reach: number, view: number): { key: number; t: number } | null {
    const seconds = view / TICK_HZ;
    let best: { key: number; t: number } | null = null;
    for (let f = 0; f < FLOCKS.length; f++) {
      const flock = FLOCKS[f]!;
      // Cheap reject: the ray's closest approach to the flock's home, in 3D, against how far its birds can range.
      const ex = flock.x - ray.ox;
      const ez = flock.z - ray.oz;
      const along = Math.max(0, Math.min(reach, ex * ray.dx + ez * ray.dz));
      if (Math.hypot(ray.ox + ray.dx * along - flock.x, ray.oz + ray.dz * along - flock.z) > flockReach(flock)) continue;
      const scare = liveScare(this.scares[f], view, flock);
      for (let i = 0; i < flock.count; i++) {
        const key = birdKey(f, i);
        if (this.isDown(key, view)) continue;
        birdPose(flock, i, seconds, scare, this.pose);
        const t = birdContact(ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, this.pose, flock.kind);
        if (t < reach && (!best || t < best.t)) best = { key, t };
      }
    }
    return best;
  }

  /** A bird was shot: it bursts and is gone until the restock. Its flock scatters. */
  hit(key: number, tick: number): void {
    if (this.down.has(key)) return;
    this.down.set(key, { at: tick, until: tick + BIRD_RESTOCK_TICKS });
    this.revision++;
  }

  /** Gunfire at (x, z): every flock whose home or perches are within earshot scatters (a flock already scattering keeps its scare). */
  alarm(x: number, z: number, tick: number): void {
    for (let f = 0; f < FLOCKS.length; f++) {
      const flock = FLOCKS[f]!;
      if (liveScare(this.scares[f], tick, flock)) continue;
      const near = Math.hypot(x - flock.x, z - flock.z) < SCARE_RADIUS || flock.perches.some((p) => Math.hypot(x - p.x, z - p.z) < SCARE_RADIUS);
      if (!near) continue;
      // Tick 0 means "none" on the wire; nothing fires on the first tick anyway.
      this.scares[f] = { tick: Math.max(1, tick), x, z };
      this.revision++;
    }
  }

  step(tick: number): void {
    for (const [key, d] of this.down) {
      if (tick < d.until) continue;
      this.down.delete(key);
      this.revision++;
    }
    for (let f = 0; f < this.scares.length; f++) {
      // Settled: forget it quietly (clients drop it by the same rule).
      if (this.scares[f] && !liveScare(this.scares[f], tick, FLOCKS[f])) this.scares[f] = null;
    }
  }

  /**
   * Sawgrass Island's waders flush when anyone comes near: a walker or wader within a few strides, a boat (any engine)
   * from farther off. Looked at every DISTURB_EVERY ticks, and only for flocks someone is within reach of (one distance
   * per flock and player, then a pose per bird).
   */
  disturb(people: Iterable<{ x: number; z: number; vehicle: number }>, tick: number): void {
    if (tick % DISTURB_EVERY !== 0) return;
    // Read once: an iterator (the room's players) would be spent on the first flock.
    const all = [...people];
    if (!all.length) return;
    const near: { x: number; z: number; vehicle: number }[] = [];
    for (let f = 0; f < FLOCKS.length; f++) {
      const flock = FLOCKS[f]!;
      if (!isWader(flock.kind) || liveScare(this.scares[f], tick, flock)) continue;
      near.length = 0;
      const reach = flockReach(flock) + FLUSH_ENGINE;
      for (const p of all) if (Math.abs(p.x - flock.x) < reach && Math.abs(p.z - flock.z) < reach) near.push(p);
      if (!near.length) continue;
      const seconds = tick / TICK_HZ;
      for (let i = 0; i < flock.count && !this.scares[f]; i++) {
        if (this.isDown(birdKey(f, i), tick)) continue;
        birdPose(flock, i, seconds, null, this.pose);
        for (const p of near) {
          const limit = p.vehicle ? FLUSH_ENGINE : FLUSH_ON_FOOT[flock.kind]!;
          if (Math.hypot(p.x - this.pose.x, p.z - this.pose.z) > limit) continue;
          this.scares[f] = { tick: Math.max(1, tick), x: p.x, z: p.z };
          this.revision++;
          break;
        }
      }
    }
  }

  join(id: number): void {
    this.joined.add(id);
  }

  remove(id: number): void {
    this.joined.delete(id);
  }

  /** Whether a bird is down at `tick` (shot at or before it, and not yet back). */
  isDown(key: number, tick: number): boolean {
    const d = this.down.get(key);
    return !!d && tick >= d.at && tick < d.until;
  }

  state(): BirdStateMessage {
    return { type: BIRD_STATE_TYPE, revision: this.revision, scares: this.scares.slice(), down: [...this.down].map(([key, d]) => ({ key, at: d.at, until: d.until })) };
  }

  /** Sends everyone the birds when they changed, and a newcomer their first copy. */
  flush(players: Iterable<number>, send: (id: number, message: BirdStateMessage) => void): void {
    const all = this.revision !== this.sentRevision;
    this.sentRevision = this.revision;
    if (!all && !this.joined.size) return;
    const message = this.state();
    if (all) for (const id of players) send(id, message);
    else for (const id of this.joined) send(id, message);
    this.joined.clear();
  }
}
