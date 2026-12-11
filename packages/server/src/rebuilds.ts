import { REBUILD_TYPE, TICK_HZ, type DestructibleBuilding, type RebuildMessage, type Simulation } from '@game/shared';

/** A destructible building stands up again this long after its last damage (ticks): ten minutes. */
export const BUILDING_REBUILD_TICKS = 600 * TICK_HZ;
/** ...once nobody is within this many metres of it to watch it come back. */
export const BUILDING_REBUILD_CLEAR = 150;
/** How often (ticks) the room looks for buildings it can stand up again. */
const CHECK_TICKS = TICK_HZ;

/**
 * Server side of the destructible buildings' rebuild. Watches the destruction log for each building's last damage and,
 * BUILDING_REBUILD_TICKS later, once no player is within BUILDING_REBUILD_CLEAR of it and nobody and nothing stands in
 * its footprint, restores it whole: chunks, furniture and collision back, rubble gone. Everyone in the room is told in
 * one Rebuild event; the building's ids leave the destroyed log, so newcomers never hear of them.
 *
 * Cost: nothing per tick beyond reading new log entries; once a second a pass over the damaged buildings only.
 */
export class Rebuilds {
  /** The tick each damaged building was last hit, by building index (core or a lazy district's). */
  private readonly lastHit = new Map<number, number>();
  private seen = 0;
  private pending: number[] = [];
  /** Holds a building's rebuild while it says so (a building still on fire). */
  holdIf?: (b: DestructibleBuilding) => boolean;

  /** `onRestore` moves every reader of the destruction log to the same place in the shortened log (and mends the building's glass). */
  constructor(
    private readonly sim: Simulation,
    private readonly onRestore: (remap: (cursor: number) => number, building: DestructibleBuilding) => void,
    private readonly after = BUILDING_REBUILD_TICKS,
  ) {}

  /** The tick a building was last damaged, or -1 when it stands whole. */
  lastDamage(index: number): number {
    return this.lastHit.get(index) ?? -1;
  }

  /** Something happened to a building that counts as damage (a fire in it): its timer starts again. */
  touch(index: number, tick: number): void {
    if (this.sim.destruction.building(index)) this.lastHit.set(index, tick);
  }

  step(tick: number): void {
    const d = this.sim.destruction;
    for (; this.seen < d.order.length; this.seen++) this.lastHit.set(d.buildingOf(d.order[this.seen]!).index, tick);
    if (tick % CHECK_TICKS !== 0 || !this.lastHit.size) return;
    // In index order, as when every building was looked at in turn.
    for (const index of [...this.lastHit.keys()].sort((a, b) => a - b)) {
      const b = d.building(index);
      const hit = this.lastHit.get(index)!;
      if (!b || tick - hit < this.after || this.watched(b) || this.occupied(b) || this.holdIf?.(b)) continue;
      this.restore(b);
    }
  }

  private restore(b: DestructibleBuilding): void {
    const { remap } = this.sim.restoreBuilding(b.index);
    this.seen = remap(this.seen);
    this.onRestore(remap, b);
    this.lastHit.delete(b.index);
    this.pending.push(b.index);
  }

  /**
   * A lazy district everyone has left (districts.ts): its damaged buildings stand up now, whatever their timers (nobody
   * is near to watch), and everyone is told as for any rebuild. False, and nothing restored, while a person or a vehicle
   * stands in one of them (or one is still burning): the district waits.
   */
  restoreDistrict(name: string): boolean {
    const d = this.sim.destruction;
    const damaged = [...this.lastHit.keys()].sort((a, b) => a - b).flatMap((index) => {
      const b = d.building(index);
      return b && b.district === name ? [b] : [];
    });
    if (damaged.some((b) => this.occupied(b) || this.holdIf?.(b))) return false;
    for (const b of damaged) this.restore(b);
    return true;
  }

  private watched(b: DestructibleBuilding): boolean {
    const f = b.footprint;
    for (const p of this.sim.players.values()) {
      const dx = Math.max(0, Math.abs(p.x - f.x) - f.w / 2);
      const dz = Math.max(0, Math.abs(p.z - f.z) - f.d / 2);
      if (Math.hypot(dx, dz) < BUILDING_REBUILD_CLEAR) return true;
    }
    return false;
  }

  /** A person or a vehicle in the footprint, where a wall or a shelf would rise round them. */
  private occupied(b: DestructibleBuilding): boolean {
    const f = b.footprint;
    const inside = (x: number, y: number, z: number, reach: number) => y > -2 && Math.abs(x - f.x) < f.w / 2 + reach && Math.abs(z - f.z) < f.d / 2 + reach;
    for (const p of this.sim.players.values()) if (inside(p.x, p.y, p.z, 1)) return true;
    for (const v of this.sim.vehicles.values()) if (inside(v.x, v.y, v.z, 3)) return true;
    return false;
  }

  /** Tells everyone which buildings stood up since the last flush. */
  flush(players: Iterable<number>, send: (id: number, message: RebuildMessage) => void): void {
    if (!this.pending.length) return;
    const message: RebuildMessage = { type: REBUILD_TYPE, buildings: this.pending };
    this.pending = [];
    for (const id of players) send(id, message);
  }
}
