import { createBoat, isDead, type Simulation } from '@game/shared';
import { marinaLayout, type MarinaBerth } from '@game/shared/miami-crossings-code';

/** A boat left out while the zone sleeps stays while anyone is this close to it (m): it never vanishes in front of them. */
const WATCHED = 150;

/**
 * Miami Beach Marina's two boats players can take (#1510 AC4, world/miami/marina.ts MarinaLayout.berths): a cabin cruiser
 * and a speedboat at their slips. Owned by the Room (online-ready rules 1 and 2) and stepped with its Miami zone: they're
 * made at their berths when the zone wakes and taken away when it sleeps, so a room nobody brings near Miami never holds
 * them, sends them or steps them. While they exist they're ordinary vehicles with a spawn: the marina's return
 * (marina.ts RETURN_SECONDS) brings one left out back to its slip, and a wreck is replaced there like any boat's.
 *
 * A boat someone is aboard, or anyone is near, when the zone sleeps (driven out far past Miami's reach) stays until
 * it's left alone, then goes too.
 */
export class MiamiBoats {
  private present = false;

  constructor(
    private readonly sim: Simulation,
    /** The berths (marinaLayout's, by default; once the coast's rings are in, which the Room provides first). */
    private readonly berths: () => readonly MarinaBerth[] = () => marinaLayout().berths,
  ) {}

  /** Once a tick, after the zone's update: `awake` is whether the Miami zone is. */
  step(awake: boolean): void {
    if (awake && !this.present) this.spawn();
    else if (!awake && this.present) this.clear();
  }

  /** The boats' vehicle ids while they exist (tests, the debug readout). */
  get ids(): number[] {
    return this.berths()
      .map((b) => b.id)
      .filter((id) => this.sim.vehicles.has(id));
  }

  private spawn(): void {
    for (const b of this.berths()) {
      // Still out from the last time (someone kept it past a sleep): it stays as it is.
      if (this.sim.vehicles.has(b.id)) continue;
      this.sim.spawns.set(b.id, { x: b.x, z: b.z, yaw: b.yaw, model: b.model });
      this.sim.setVehicle(createBoat(b.id, b.x, b.z, b.yaw, b.model));
    }
    this.present = true;
  }

  /** Takes away each boat nobody is aboard or near; `present` stays until they're all gone. */
  private clear(): void {
    let left = 0;
    for (const b of this.berths()) {
      const v = this.sim.vehicles.get(b.id);
      if (!v) continue;
      if (v.driver || !this.sim.passengers(b.id).next().done || this.watched(v.x, v.z)) {
        left++;
        continue;
      }
      this.sim.removeVehicle(b.id);
      this.sim.spawns.delete(b.id);
    }
    if (!left) this.present = false;
  }

  private watched(x: number, z: number): boolean {
    for (const p of this.sim.players.values()) if (!isDead(p) && Math.hypot(p.x - x, p.z - z) < WATCHED) return true;
    return false;
  }

  /** Takes every boat away (the room's dispose). */
  dispose(): void {
    for (const b of this.berths()) {
      this.sim.removeVehicle(b.id);
      this.sim.spawns.delete(b.id);
    }
    this.present = false;
  }
}
