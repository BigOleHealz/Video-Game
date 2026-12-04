import { BOAT_ID_BASE, DOCKMASTER, isBoat, isDead, isSub, SUB_BERTHS, SUB_DEPOSIT, SUB_FEE, MARINA_BERTHS, RENTAL_BERTHS, RENTAL_DEPOSIT, RENTAL_DESK, RENTAL_FEE, RENTAL_RETURN_RADIUS, SHACK_COUNTER, WATER_LEVEL, type Crime, type Pose, type Simulation } from '@game/shared';

/** Ticks per second (the room's 30 Hz). */
const SECOND = 30;
/** The dockmaster sees a boat taken from this far, with a clear line, and comes back this long after being killed. */
export const DOCKMASTER_SIGHT = 70;
const DOCKMASTER_RETURN_SECONDS = 120;
/** Their bodies from the street cast (pedestrian look indices). */
const DOCKMASTER_LOOK = 3;
const ATTENDANT_LOOK = 5;
/** A boat brought in to its berth (within RENTAL_RETURN_RADIUS) must be this slow to count. */
const RETURN_SPEED = 1;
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
  /** Takes `amount` from a player's wallet; false (and nothing taken) when they can't cover it. */
  pay(id: number, amount: number, reason: string): boolean;
  give(id: number, amount: number, reason: string): void;
}

/** A standing post (the dockmaster, the rental attendant): back on duty a while after being killed. */
class Post {
  private id = -1;
  private returnAt = 0;

  constructor(
    private hooks: MarinaHooks,
    private pose: Pose,
    private look: number,
  ) {
    this.id = hooks.post(pose.x, pose.z, pose.yaw, look);
  }

  /** The ped's id while they're alive and on post, else -1. */
  get alive(): number {
    return this.id >= 0 && this.hooks.isAlive(this.id) ? this.id : -1;
  }

  step(tick: number): void {
    if (this.id >= 0 && !this.hooks.isAlive(this.id)) {
      this.id = -1;
      this.returnAt = tick + DOCKMASTER_RETURN_SECONDS * SECOND;
    } else if (this.id < 0 && this.returnAt && tick >= this.returnAt) {
      this.returnAt = 0;
      this.id = this.hooks.post(this.pose.x, this.pose.z, this.pose.yaw, this.look);
    }
  }
}

/**
 * The East Quay marina and the moorings. The yacht club's cruisers lie at the finger piers
 * (MARINA_BERTHS); taking one while the dockmaster can see it is theft, reported to the police.
 * The rental dock's boats (RENTAL_BERTHS) are for hire: boarding one pays RENTAL_FEE plus
 * RENTAL_DEPOSIT, and stepping off it back at its berth returns the deposit. Someone who can't pay
 * (or takes another player's hire) is stealing it, reported if the attendant sees.
 * A boat already taken stays the thief's until it's back at its berth, so stepping off and on again
 * isn't a second crime. Any boat (the mainland's moored cruisers too) left with nobody aboard and
 * nobody within ALONE of it or its berth for RETURN_SECONDS is put back there unseen, so the
 * moorings don't empty over a long session.
 */
export class Marina {
  /** Boat ids moored at the marina proper (yacht-club boats), as against the free moorings elsewhere. */
  readonly clubBoats: ReadonlySet<number>;
  /** Boat ids at the rental dock. */
  readonly rentalBoats: ReadonlySet<number>;
  private dockmaster: Post | null = null;
  private attendant: Post | null = null;
  /** Rental boat id → the player who has it on hire (deposit held). */
  private hires = new Map<number, number>();
  /** Boat id → the player who took it (no second report for them). */
  private taken = new Map<number, number>();
  /** Boat id → the tick it was last seen manned or near someone. */
  private attended = new Map<number, number>();

  constructor(
    private sim: Simulation,
    private hooks: MarinaHooks,
  ) {
    const boats = sim.layout.boats ?? [];
    const at = (berths: readonly Pose[]): Set<number> => {
      const ids = new Set<number>();
      boats.forEach((pose, i) => {
        if (berths.some((b) => b.x === pose.x && b.z === pose.z)) ids.add(BOAT_ID_BASE + i);
      });
      return ids;
    };
    this.clubBoats = at(MARINA_BERTHS);
    this.rentalBoats = at([...RENTAL_BERTHS, ...SUB_BERTHS]);
    if (this.clubBoats.size) this.dockmaster = new Post(hooks, DOCKMASTER, DOCKMASTER_LOOK);
    if (this.rentalBoats.size) this.attendant = new Post(hooks, RENTAL_DESK, ATTENDANT_LOOK);
  }

  /** The dockmaster's ped id, or -1 while there is none (no marina in this layout, or killed and not yet back). */
  get dockmasterId(): number {
    return this.dockmaster?.alive ?? -1;
  }

  /** The rental attendant's ped id, or -1 while there is none. */
  get attendantId(): number {
    return this.attendant?.alive ?? -1;
  }

  /** Who has rental boat `id` on hire, or 0. */
  hirer(id: number): number {
    return this.hires.get(id) ?? 0;
  }

  /**
   * A player just took the helm of `vehicle`. A club boat taken in the dockmaster's view is theft. A
   * rental boat is hired if it's free and they can pay; otherwise it's theft in the attendant's view.
   */
  boarded(player: number, vehicle: number, tick: number): void {
    const rental = this.rentalBoats.has(vehicle);
    if (!rental && !this.clubBoats.has(vehicle)) return;
    if (this.taken.get(vehicle) === player) return;
    if (rental) {
      const hirer = this.hires.get(vehicle);
      if (hirer === player) return;
      // Someone else's hire is being taken from them: that hire ends (the deposit with it).
      const terms = this.terms(vehicle);
      if (hirer === undefined && this.hooks.pay(player, terms.fee + terms.deposit, isSub(this.sim.vehicles.get(vehicle) ?? {}) ? 'submarine hire and deposit' : 'boat hire and deposit')) {
        this.hires.set(vehicle, player);
        return;
      }
      this.hires.delete(vehicle);
    }
    this.taken.set(vehicle, player);
    if (this.witnessed(vehicle)) this.hooks.record(player, 'theft', tick);
  }

  /** A player just stepped off `vehicle`: a hired boat brought in to its berth returns the deposit. */
  leftHelm(player: number, vehicle: number): void {
    if (this.hires.get(vehicle) !== player) return;
    const v = this.sim.vehicles.get(vehicle);
    const berth = this.sim.spawns.get(vehicle);
    if (!v || !berth || v.wrecked) return;
    if (Math.hypot(v.x - berth.x, v.z - berth.z) > RENTAL_RETURN_RADIUS || Math.abs(v.speed) > RETURN_SPEED) return;
    this.hires.delete(vehicle);
    this.hooks.give(player, this.terms(vehicle).deposit, 'boat deposit returned');
  }

  /** What hiring boat `id` costs: the jet skis' fee and deposit, or the submarine's. */
  terms(id: number): { fee: number; deposit: number } {
    return isSub(this.sim.vehicles.get(id) ?? {}) ? { fee: SUB_FEE, deposit: SUB_DEPOSIT } : { fee: RENTAL_FEE, deposit: RENTAL_DEPOSIT };
  }

  /** A player left the game: their hires end, deposits forfeit. */
  remove(player: number): void {
    for (const [id, hirer] of this.hires) if (hirer === player) this.hires.delete(id);
  }

  /** Whether whoever watches boat `id` (the dockmaster for club boats, the attendant for rentals), alive and on post, can see it. */
  witnessed(id: number): boolean {
    const v = this.sim.vehicles.get(id);
    const watcher = this.rentalBoats.has(id) ? this.attendantId : this.dockmasterId;
    const post = watcher >= 0 ? this.hooks.where(watcher) : null;
    if (!v || !post) return false;
    // The attendant leans out over the counter ledge (the shack's walls would otherwise hide the skis moored beside it).
    const at = this.rentalBoats.has(id) ? { ...post, x: Math.min(post.x, SHACK_COUNTER.x0 - 0.1) } : post;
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
    this.dockmaster?.step(tick);
    this.attendant?.step(tick);
    if (tick % CHECK_TICKS === 0) this.moorings(tick);
  }

  /** Puts abandoned boats back at their berths once nobody has been aboard or near for RETURN_SECONDS. */
  private moorings(tick: number): void {
    for (const [id, pose] of this.sim.spawns) {
      if (!pose.model) continue;
      const v = this.sim.vehicles.get(id);
      // Wrecks go back through the wreck respawn instead; a wrecked hire is over (deposit lost).
      if (v?.wrecked) this.hires.delete(id);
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
      this.sim.replaceVehicle({ ...fresh, ...(v.health !== undefined ? { health: v.health } : {}) });
      this.attended.delete(id);
      this.taken.delete(id);
      // Left out on the water: the dock fetches it and keeps the deposit.
      this.hires.delete(id);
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
