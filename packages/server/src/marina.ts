import { BOAT_ID_BASE, DOCKMASTER, isBoat, isDead, MARINA_BERTHS, WATER_LEVEL, type Crime, type Simulation } from '@game/shared';

/** Ticks per second (the room's 30 Hz). */
const SECOND = 30;
/** The dockmaster sees a boat taken from this far, with a clear line, and comes back this long after being killed. */
export const DOCKMASTER_SIGHT = 70;
const DOCKMASTER_RETURN_SECONDS = 120;
/** Their body in the street cast: a man in shirtsleeves. */
const DOCKMASTER_LOOK = 3;
/** Eye height on the pier, and the height of a cruiser's cockpit. */
const EYE = 1.6;
const COCKPIT = WATER_LEVEL + 1.4;
/** A boat left this long with nobody aboard, and nobody near or in view, goes back to its berth (or mooring). */
export const RETURN_SECONDS = 180;
/** Nobody within this of the boat or of its berth for it to be put back. */
const ALONE = 70;
/** Already this close to its berth counts as moored. */
const MOORED = 2;
/** The check runs this often (ticks). */
const CHECK_TICKS = 30;

export interface MarinaHooks {
  /** Posts a standing person (a ped who stays put) and returns their id. */
  post(x: number, z: number, yaw: number, look: number): number;
  isAlive(id: number): boolean;
  /** Where a ped stands, or null when they are gone. */
  where(id: number): { x: number; z: number } | null;
  record(id: number, crime: Crime, tick: number): void;
}

/**
 * The East Quay marina and the moorings. The yacht club's cruisers lie at the finger piers
 * (MARINA_BERTHS); taking one while the dockmaster can see it is theft, reported to the police.
 * A boat already taken stays the thief's until it's back at its berth, so stepping off and on again
 * isn't a second crime. Any boat (the mainland's moored cruisers too) left with nobody aboard and
 * nobody within ALONE of it or its berth for RETURN_SECONDS is put back there unseen, so the
 * moorings don't empty over a long session.
 */
export class Marina {
  /** Boat ids moored at the marina proper (yacht-club boats), as against the free moorings elsewhere. */
  readonly clubBoats: ReadonlySet<number>;
  private dockmaster = -1;
  private returnAt = 0;
  /** Boat id → the player who took it (no second report for them). */
  private taken = new Map<number, number>();
  /** Boat id → the tick it was last seen manned or near someone. */
  private attended = new Map<number, number>();

  constructor(
    private sim: Simulation,
    private hooks: MarinaHooks,
  ) {
    const boats = sim.layout.boats ?? [];
    const club = new Set<number>();
    boats.forEach((pose, i) => {
      if (MARINA_BERTHS.some((b) => b.x === pose.x && b.z === pose.z)) club.add(BOAT_ID_BASE + i);
    });
    this.clubBoats = club;
    if (club.size) this.dockmaster = hooks.post(DOCKMASTER.x, DOCKMASTER.z, DOCKMASTER.yaw, DOCKMASTER_LOOK);
  }

  /** The dockmaster's ped id, or -1 while there is none (no marina in this layout, or killed and not yet back). */
  get dockmasterId(): number {
    return this.dockmaster >= 0 && this.hooks.isAlive(this.dockmaster) ? this.dockmaster : -1;
  }

  /** A player just took the helm of `vehicle`: a club boat taken in the dockmaster's view is reported as theft. */
  boarded(player: number, vehicle: number, tick: number): void {
    if (!this.clubBoats.has(vehicle)) return;
    const owner = this.taken.get(vehicle);
    if (owner === player) return;
    this.taken.set(vehicle, player);
    if (this.witnessed(vehicle)) this.hooks.record(player, 'theft', tick);
  }

  /** Whether the dockmaster, alive and on post, can see boat `id` from the pier. */
  witnessed(id: number): boolean {
    const v = this.sim.vehicles.get(id);
    const at = this.dockmasterId >= 0 ? this.hooks.where(this.dockmaster) : null;
    if (!v || !at) return false;
    const dx = v.x - at.x;
    const dz = v.z - at.z;
    const dy = COCKPIT - EYE;
    const len = Math.hypot(dx, dy, dz);
    if (len > DOCKMASTER_SIGHT) return false;
    // Stop short of the boat's own hull, which the line ends in.
    const reach = len - 4;
    if (reach <= 0.5) return true;
    return !this.sim.physics.raycast(at.x, EYE, at.z, dx / len, dy / len, dz / len, reach);
  }

  step(tick: number): void {
    if (this.dockmaster >= 0 && !this.hooks.isAlive(this.dockmaster)) {
      this.dockmaster = -1;
      this.returnAt = tick + DOCKMASTER_RETURN_SECONDS * SECOND;
    } else if (this.dockmaster < 0 && this.returnAt && tick >= this.returnAt) {
      this.returnAt = 0;
      this.dockmaster = this.hooks.post(DOCKMASTER.x, DOCKMASTER.z, DOCKMASTER.yaw, DOCKMASTER_LOOK);
    }
    if (tick % CHECK_TICKS === 0) this.moorings(tick);
  }

  /** Puts abandoned boats back at their berths once nobody has been aboard or near for RETURN_SECONDS. */
  private moorings(tick: number): void {
    for (const [id, pose] of this.sim.spawns) {
      if (!pose.model) continue;
      const v = this.sim.vehicles.get(id);
      // Wrecks go back through the wreck respawn instead.
      if (!v || !isBoat(v) || v.wrecked) continue;
      const moored = Math.hypot(v.x - pose.x, v.z - pose.z) < MOORED;
      if (moored) {
        this.attended.delete(id);
        if (!v.driver) this.taken.delete(id);
        continue;
      }
      if (v.driver || this.near(v.x, v.z) || this.near(pose.x, pose.z)) {
        this.attended.set(id, tick);
        continue;
      }
      const since = this.attended.get(id) ?? tick;
      this.attended.set(id, since);
      if (tick - since < RETURN_SECONDS * SECOND || !this.berthFree(id, pose.x, pose.z, pose.yaw)) continue;
      const fresh = this.sim.respawnVehicle(id);
      if (!fresh) continue;
      this.sim.setVehicle({ ...fresh, ...(v.health !== undefined ? { health: v.health } : {}) });
      this.attended.delete(id);
      this.taken.delete(id);
    }
  }

  private near(x: number, z: number): boolean {
    for (const p of this.sim.players.values()) if (!isDead(p) && Math.hypot(p.x - x, p.z - z) < ALONE) return true;
    return false;
  }

  /** Nothing (another hull drifted in, a swimmer's no matter) in the way of the boat's box at its berth. */
  private berthFree(id: number, x: number, z: number, yaw: number): boolean {
    return !this.sim.physics.boxBlocked(id, x, z, yaw);
  }
}
