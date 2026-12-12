import { isDead, SHOWROOM_CARS, type Pose, type Simulation } from '@game/shared';

const SECOND = 30;
/** How long a turntable car must be left alone elsewhere before it's back on its table. */
export const SHOWROOM_RETURN_SECONDS = 60;
/** Nobody within this of the car, or of its turntable, for it to go back (no car vanishing or appearing in view). */
const ALONE = 80;
/** Within this of its spot it's home (it turns there, so only distance counts). */
const HOME = 1.5;
const CHECK_TICKS = 30;

/**
 * The casino terrace's turntable supercars: once one has been driven off and left alone (no driver, nobody near it or
 * the table) for SHOWROOM_RETURN_SECONDS, a fresh one is back on the turntable for the next thief. Wrecks go back
 * through the wreck respawn instead.
 *
 * The place links' supercars (`atSpot`) are waited for: someone standing at the spot doesn't hold the car away (the
 * person waiting there is who it comes back for), only someone near the car does; and a place link's join calls
 * recall, so a car left anywhere is back at its spot for whoever arrives by the link.
 */
export class Showroom {
  /** The tick each away car was last seen attended. */
  private attended = new Map<number, number>();

  /** `cars` are the parked cars to look after: the turntables' by default, or the place links' supercars. */
  constructor(
    private readonly sim: Simulation,
    private readonly cars: readonly (Pose & { id: number })[] = SHOWROOM_CARS,
    private readonly atSpot = false,
  ) {}

  /**
   * A place link's start at (x, z): each car parked within ALONE of it that is away, with no driver and nobody near it,
   * is put back at once (the joiner's world is still loading, so nobody sees it appear). Once per join, not in the tick.
   */
  recall(x: number, z: number): void {
    for (const c of this.cars) {
      if (Math.hypot(c.x - x, c.z - z) > ALONE) continue;
      const v = this.sim.vehicles.get(c.id);
      if (!v || v.wrecked || v.driver || !this.sim.spawns.has(c.id)) continue;
      if (Math.hypot(v.x - c.x, v.z - c.z) < HOME || this.near(v.x, v.z) || this.blockedAtSpot(c, v.y)) continue;
      const fresh = this.sim.respawnVehicle(c.id);
      if (!fresh) continue;
      this.sim.replaceVehicle(fresh);
      this.attended.delete(c.id);
    }
  }

  /**
   * Whether something stands in the spot, asked at the spot's own top surface (a spot on a bridge deck), not at the
   * height the away car's box rides wherever it was left (that would ask about the street under the deck, inside the
   * embankment's walls).
   */
  private blockedAtSpot(c: Pose & { id: number }, level: number): boolean {
    const physics = this.sim.physics;
    physics.setBoxLevel(c.id, Infinity);
    const blocked = physics.boxBlocked(c.id, c.x, c.z, c.yaw);
    physics.setBoxLevel(c.id, level);
    return blocked;
  }

  step(tick: number): void {
    if (tick % CHECK_TICKS !== 0) return;
    for (const c of this.cars) {
      const v = this.sim.vehicles.get(c.id);
      if (!v || v.wrecked || !this.sim.spawns.has(c.id)) continue;
      // A car made before its ground existed (a bridge deck in Miami's zone, built when someone arrives) sits at the
      // old ground's height: once someone is near, stand it on the real surface.
      if (!v.driver && this.near(c.x, c.z) && Math.hypot(v.x - c.x, v.z - c.z) < HOME) {
        const ground = this.sim.physics.carGround(c.x, c.z).y;
        const fresh = Math.abs(v.y - ground) > 1 ? this.sim.respawnVehicle(c.id) : undefined;
        if (fresh) this.sim.replaceVehicle({ ...fresh, y: Math.fround(ground) });
      }
      if (Math.hypot(v.x - c.x, v.z - c.z) < HOME) {
        this.attended.delete(c.id);
        continue;
      }
      if (v.driver || this.near(v.x, v.z) || (!this.atSpot && this.near(c.x, c.z))) {
        this.attended.set(c.id, tick);
        continue;
      }
      const since = this.attended.get(c.id) ?? tick;
      this.attended.set(c.id, since);
      if (tick - since < SHOWROOM_RETURN_SECONDS * SECOND || this.sim.physics.boxBlocked(c.id, c.x, c.z, c.yaw)) continue;
      const fresh = this.sim.respawnVehicle(c.id);
      if (!fresh) continue;
      this.sim.replaceVehicle(fresh);
      this.attended.delete(c.id);
    }
  }

  private near(x: number, z: number): boolean {
    for (const p of this.sim.players.values()) if (!isDead(p) && Math.hypot(p.x - x, p.z - z) < ALONE) return true;
    return false;
  }
}
