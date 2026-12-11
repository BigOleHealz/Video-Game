import { DISTRICT_LINGER, DISTRICT_REACH, districtDistance, TICK_DT, type Simulation } from '@game/shared';

/** Where the districts look for players: anything with a position. */
export interface DistrictWatcher {
  x: number;
  z: number;
}

/**
 * The room's lazy destruction districts (destruction.ts, docs/MIAMI-ISLAND.md MI2): a district's chunk table and its
 * collision are built the first time a player comes within DISTRICT_REACH of its buildings (or a blast reaches into it:
 * Destruction.near builds it then), and freed DISTRICT_LINGER seconds after the last one leaves, its damaged buildings
 * stood up first (`restore`, the room's rebuild, which tells everyone). Owned by the Room: disposed with it.
 *
 * Cost per tick: one distance test per district per player, nothing while the layout has no districts.
 */
export class Districts {
  /** Ticks since a player was last near, per district slot, while built. */
  private readonly idle = new Map<number, number>();
  private readonly lingerTicks: number;
  /** Times a district was freed (tests and the debug readout). */
  frees = 0;

  constructor(
    private readonly sim: Simulation,
    /** Stands a district's damaged buildings up (Rebuilds.restoreDistrict): false while it can't yet. */
    private readonly restore: (name: string) => boolean,
    options: { lingerSeconds?: number; reach?: number } = {},
  ) {
    this.lingerTicks = Math.round((options.lingerSeconds ?? DISTRICT_LINGER) / TICK_DT);
    this.reach = options.reach ?? DISTRICT_REACH;
  }

  private readonly reach: number;

  /** Once a tick: builds the districts players are near, frees the ones nobody has been near for long enough. */
  update(watchers: Iterable<DistrictWatcher>): void {
    const d = this.sim.destruction;
    if (!d.districts.length) return;
    const list = [...watchers];
    for (const district of d.districts) {
      const near = list.some((w) => districtDistance(district, w.x, w.z) <= this.reach);
      const built = d.built(district.name);
      if (near) {
        this.idle.set(district.slot, 0);
        if (!built) this.sim.wakeDistrict(district.name);
        continue;
      }
      if (!built) {
        this.idle.delete(district.slot);
        continue;
      }
      // Built by a blast with nobody near counts from then.
      const idle = (this.idle.get(district.slot) ?? 0) + 1;
      this.idle.set(district.slot, idle);
      if (idle < this.lingerTicks) continue;
      if (!this.restore(district.name)) continue;
      if (this.sim.freeDistrict(district.name)) {
        this.idle.delete(district.slot);
        this.frees++;
      }
    }
  }

  /** A player is about to appear at (x, z) (a place link's start): builds a district there first. */
  wakeFor(x: number, z: number): void {
    const d = this.sim.destruction;
    for (const district of d.districts) {
      if (districtDistance(district, x, z) > this.reach) continue;
      this.idle.set(district.slot, 0);
      this.sim.wakeDistrict(district.name);
    }
  }

  /** Frees every district (the room's dispose: the simulation goes with it, so nothing to restore). */
  dispose(): void {
    this.idle.clear();
  }
}
