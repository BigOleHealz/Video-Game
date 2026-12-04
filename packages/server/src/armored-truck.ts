import {
  ARMORED_TRUCK_ID_BASE,
  ARMORED_TRUCK_IDS,
  atTruckBack,
  breaches,
  CHEETAH,
  isDead,
  MessageType,
  GUARD_LOOK,
  SECOND_TICKS,
  TICK_DT,
  TRUCK_BAG_VALUE,
  TRUCK_BAGS,
  TRUCK_FIRST_SECONDS,
  TRUCK_GAP_MAX_SECONDS,
  TRUCK_GAP_MIN_SECONDS,
  TRUCK_GRAB_SECONDS,
  TRUCK_GUARDS,
  TRUCK_OPEN_SECONDS,
  TRUCK_RUN_SECONDS,
  TRUCK_STOP_FLATS,
  TRUCK_STOP_HEALTH,
  TRUCK_STOP_REACH,
  TRUCK_STOPS,
  TRUCK_TYRE_HITS,
  TruckActionCode,
  truckArmor,
  TruckPhase,
  flatCount,
  GUARD_AGGRO,
  GUARD_LEASH,
  VEHICLE_HEALTH,
  type Crime,
  type DamageKind,
  type Rng,
  type Simulation,
  type TruckStateMessage,
  type VehicleState,
} from '@game/shared';
import type { Traffic } from './traffic';

export interface TruckHooks {
  record(id: number, crime: Crime, tick: number): void;
  /** Pays a player (a grabbed bag is cash in hand at once: no drop-off). */
  give(id: number, amount: number, reason: string): void;
  /** Puts a guard on foot at (x, z), posted there; returns their id. */
  guard(x: number, z: number, yaw: number, tick: number, look: number): number;
  /** Moves the living guards' post. */
  repost(ids: readonly number[], x: number, z: number): void;
  /** Takes a guard off the street (the run is over); a dead one is left to the police's own clean-up. */
  removeGuard(id: number): void;
}

export interface TruckOptions {
  /** Seconds before the room's first truck (TRUCK_FIRST_SECONDS); a test server sets it short. */
  firstSeconds?: number;
  /** e2e: each truck stops with its doors open as soon as it leaves (the grab without a fight). */
  openAtStart?: boolean;
}

/** Players within this far keep a finished truck from vanishing in front of them (m). */
const SEEN_RANGE = 60;
/** A tow waits for an empty street at most this many times (TRUCK_OPEN_SECONDS / 4 each) before taking the truck anyway. */
const MAX_TOW_WAITS = 4;
/** Nobody spawns a truck on top of a car: the bay must be this clear (m). */
const SPAWN_CLEAR = 8;
/** How hard the crew brake when they pull over (m/s²). */
const TRUCK_BRAKE = 6;

/**
 * The cash truck (docs/PLAN.md "Armored truck heists"). One per room at a time: it leaves the bank on a schedule, is
 * driven by the traffic code toward each stop in turn, and stops when two run-flat tyres are gone or it's badly hurt.
 * Its crew of two get out as guards. Explosives at its back doors blow them open (and only them: the blast that breaches
 * doesn't hurt the truck); players grab the bags one at a time, each paid out the moment it's grabbed. Server-
 * authoritative: clients only ask to grab.
 */
export class ArmoredTruck {
  phase: TruckPhase = TruckPhase.Idle;
  vehicle = 0;
  stop = 1;
  bags = 0;
  deadline: number;
  /** Players who attacked this run's truck: the guards' foes. */
  readonly attackers = new Set<number>();
  private guards: number[] = [];
  private grabs = new Map<number, number>();
  /** The lane passing each stop (TRUCK_STOPS order), worked out on the first run. */
  private stopLanes: number[] = [];
  private tyreHits = new Map<number, number>();
  private departedAt = 0;
  private tows = 0;
  private run = 0;
  private revision = 0;
  private sentRevision = -1;
  private readonly joined = new Set<number>();
  private readonly fresh = new Set<number>();
  private readonly openAtStart: boolean;

  constructor(
    private readonly sim: Simulation,
    private readonly traffic: Traffic,
    private readonly rng: Rng,
    private readonly hooks: TruckHooks,
    options: TruckOptions = {},
  ) {
    this.deadline = Math.round((options.firstSeconds ?? TRUCK_FIRST_SECONDS) * SECOND_TICKS);
    this.openAtStart = !!options.openAtStart;
  }

  /** The truck's vehicle while it's out. */
  truck(): VehicleState | undefined {
    return this.vehicle ? this.sim.vehicles.get(this.vehicle) : undefined;
  }

  join(id: number): void {
    this.joined.add(id);
    this.fresh.add(id);
  }

  remove(id: number): void {
    this.joined.delete(id);
    this.fresh.delete(id);
    this.attackers.delete(id);
    if (this.grabs.delete(id)) this.revision++;
  }

  playerDied(id: number): void {
    if (this.grabs.delete(id)) this.revision++;
  }

  /** Everything this run made goes (the room is closing). */
  dispose(): void {
    this.endRun(0);
  }

  // ---- Combat's hooks ----

  /** The share of a hit on vehicle `id` that gets through: the truck's armour, else all of it. */
  armor(id: number, kind: DamageKind): number {
    return id === this.vehicle ? truckArmor(kind) : 1;
  }

  /** Someone damaged vehicle `id` (shot, rammed, blasted): an attack on the truck is a crime, and its guards' business. */
  hit(id: number, attacker: number, tick: number): void {
    if (id !== this.vehicle || !attacker || !this.sim.players.has(attacker)) return;
    if (this.attackers.has(attacker)) return;
    this.attackers.add(attacker);
    this.hooks.record(attacker, 'truckHit', tick);
  }

  /** A round hit vehicle `id`'s tyre: the truck's run-flats take TRUCK_TYRE_HITS before they go. True when it goes flat. */
  tyre(id: number, wheel: number): boolean {
    if (id !== this.vehicle) return true;
    const hits = (this.tyreHits.get(wheel) ?? 0) + 1;
    this.tyreHits.set(wheel, hits);
    return hits >= TRUCK_TYRE_HITS;
  }

  /**
   * Whether a blast at (x, y, z) is spent on vehicle `id`'s rear doors: the truck's, at its doors. Combat spares the truck
   * that blast's damage, dents and shove, so a charge on the doors opens them and leaves the truck (and the cash) whole.
   */
  shields(id: number, x: number, y: number, z: number): boolean {
    const v = id === this.vehicle ? this.truck() : undefined;
    return !!v && breaches(v, x, y, z);
  }

  /** An explosion at (x, y, z): at the back doors, it blows them. */
  blast(x: number, y: number, z: number, attacker: number, tick: number): void {
    const v = this.truck();
    if (!v || (this.phase !== TruckPhase.Driving && this.phase !== TruckPhase.Stopped)) return;
    if (!breaches(v, x, y, z)) return;
    if (attacker && this.sim.players.has(attacker)) {
      this.hit(v.id, attacker, tick);
      this.hooks.record(attacker, 'truckBreach', tick);
    }
    this.open(v, tick);
  }

  // ---- Players ----

  /** A player's TruckAction. */
  action(id: number, action: number, tick: number): void {
    if (action !== TruckActionCode.Grab || this.phase !== TruckPhase.Open || !this.bags) return;
    const p = this.sim.players.get(id);
    const v = this.truck();
    if (!p || !v || p.vehicle || isDead(p) || this.grabs.has(id)) return;
    if (!atTruckBack(v, p.x, p.z)) return;
    this.grabs.set(id, tick + Math.round(TRUCK_GRAB_SECONDS * SECOND_TICKS));
    this.revision++;
  }

  /** The player a guard posted at (x, z) should fight: the nearest attacker in reach, alive. */
  foe(x: number, z: number): number {
    let best = 0;
    let bd = GUARD_AGGRO;
    for (const id of this.attackers) {
      const p = this.sim.players.get(id);
      if (!p || isDead(p)) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bd && d < GUARD_LEASH) {
        bd = d;
        best = id;
      }
    }
    return best;
  }

  // ---- The run ----

  step(tick: number): void {
    this.brake();
    this.stepGrabs(tick);
    if (tick % 10 !== 0) return;
    switch (this.phase) {
      case TruckPhase.Idle:
        if (tick >= this.deadline) this.depart(tick);
        return;
      case TruckPhase.Driving:
        return this.drive(tick);
      case TruckPhase.Stopped:
      case TruckPhase.Open:
        return this.parked(tick);
    }
  }

  private depart(tick: number): void {
    const from = TRUCK_STOPS[0]!;
    const lane = this.traffic.laneNear(from.x, from.z);
    // Each stop's lane: the nearest one the truck can actually drive to from the bank.
    if (lane && !this.stopLanes.length) for (const st of TRUCK_STOPS) this.stopLanes.push(this.traffic.laneNear(st.x, st.z, lane.id)?.id ?? -1);
    const goal = this.stopLanes[1] ?? -1;
    if (!lane || goal < 0) {
      this.deadline = tick + this.gap();
      return;
    }
    const s = Math.max(4, Math.min(lane.length - 4, (from.x - lane.ax) * lane.dx + (from.z - lane.az) * lane.dz));
    const x = lane.ax + lane.dx * s;
    const z = lane.az + lane.dz * s;
    for (const o of this.sim.vehicles.values()) {
      if (Math.hypot(o.x - x, o.z - z) < SPAWN_CLEAR) {
        // The loading bay's blocked: try again in a couple of seconds.
        this.deadline = tick + 2 * SECOND_TICKS;
        return;
      }
    }
    const id = ARMORED_TRUCK_ID_BASE + (this.run++ % ARMORED_TRUCK_IDS);
    this.sim.vehicles.delete(id);
    // The driver's one of the firm's guards (an officer in its uniform).
    this.traffic.spawnOwned(id, lane, s, goal, 1 + GUARD_LOOK);
    this.sim.locked.add(id);
    this.vehicle = id;
    this.phase = TruckPhase.Driving;
    this.stop = 1;
    this.bags = TRUCK_BAGS;
    this.departedAt = tick;
    this.tows = 0;
    this.attackers.clear();
    this.tyreHits.clear();
    this.revision++;
    const v = this.truck();
    if (this.openAtStart && v) this.open(v, tick);
  }

  private drive(tick: number): void {
    const v = this.truck();
    if (!v) return this.endRun(tick);
    const hurt = v.wrecked || (v.health ?? VEHICLE_HEALTH) <= VEHICLE_HEALTH * TRUCK_STOP_HEALTH;
    // Two tyres gone, badly hurt, or (rammed hard) no longer driven: the crew pull over and get out.
    if (hurt || flatCount(v.flats) >= TRUCK_STOP_FLATS || this.traffic.laneOf(v.id) < 0) return this.halt(v, tick);
    const at = TRUCK_STOPS[this.stop]!;
    // Made the stop: on the lane that passes it (some stops sit back from the road), or close by.
    if (this.traffic.laneOf(v.id) === this.stopLanes[this.stop] || Math.hypot(v.x - at.x, v.z - at.z) <= TRUCK_STOP_REACH) {
      // Home again: the run's over, unless someone's watching (it drives another round rather than vanish).
      if (this.stop === 0 && !this.seen(v.x, v.z)) return this.endRun(tick);
      this.stop = (this.stop + 1) % TRUCK_STOPS.length;
      const lane = this.stopLanes[this.stop] ?? -1;
      if (lane >= 0) this.traffic.setGoal(v.id, lane);
      this.revision++;
    }
    // A run that never gets home (stuck somewhere) ends once nobody is near it.
    if (tick - this.departedAt > TRUCK_RUN_SECONDS * SECOND_TICKS && !this.seen(v.x, v.z)) this.endRun(tick);
  }

  /** The crew stop the truck and get out to fight. */
  private halt(v: VehicleState, tick: number): void {
    this.traffic.release(v.id);
    v.ai = false;
    v.occupant = 0;
    v.horn = false;
    this.phase = TruckPhase.Stopped;
    // Out of both front doors, beside the cab. The car's left is (fz, -fx).
    const fx = -Math.sin(v.yaw);
    const fz = -Math.cos(v.yaw);
    for (let i = 0; i < TRUCK_GUARDS; i++) {
      const side = i === 0 ? 1 : -1;
      const x = v.x + fz * side * (CHEETAH.halfWidth + 0.7) + fx * 0.6;
      const z = v.z - fx * side * (CHEETAH.halfWidth + 0.7) + fz * 0.6;
      // One of each of the firm's two uniforms (police.ts POLICE_LOOKS bodies), so the pair aren't twins.
      this.guards.push(this.hooks.guard(x, z, v.yaw, tick, i));
    }
    // A wreck's back is open already.
    if (v.wrecked) this.open(v, tick);
    this.revision++;
  }

  private open(v: VehicleState, tick: number): void {
    if (this.phase === TruckPhase.Driving) this.halt(v, tick);
    this.phase = TruckPhase.Open;
    this.deadline = tick + TRUCK_OPEN_SECONDS * SECOND_TICKS;
    this.revision++;
  }

  private parked(tick: number): void {
    const v = this.truck();
    if (!v) return this.endRun(tick);
    if (this.phase === TruckPhase.Stopped && v.wrecked) this.open(v, tick);
    if (tick % 30 === 0) this.hooks.repost(this.guards, v.x, v.z);
    // Stopped but never opened: the crew give up waiting after the run's time, once nobody's near.
    const over = this.phase === TruckPhase.Open ? tick >= this.deadline : tick - this.departedAt > TRUCK_RUN_SECONDS * SECOND_TICKS * 1.5;
    if (!over) return;
    if (this.seen(v.x, v.z) && this.tows < MAX_TOW_WAITS) {
      this.tows++;
      this.deadline = tick + (TRUCK_OPEN_SECONDS / 4) * SECOND_TICKS;
      this.revision++;
      return;
    }
    this.endRun(tick);
  }

  /** Pulled over: the crew stand on the brakes (an unoccupied car would coast on for a block). */
  private brake(): void {
    if (this.phase !== TruckPhase.Stopped && this.phase !== TruckPhase.Open) return;
    const v = this.truck();
    if (!v || v.driver || !v.speed) return;
    const slow = TRUCK_BRAKE * TICK_DT;
    v.speed = Math.abs(v.speed) <= slow ? 0 : v.speed - Math.sign(v.speed) * slow;
  }

  private stepGrabs(tick: number): void {
    if (!this.grabs.size) return;
    const v = this.truck();
    for (const [id, done] of this.grabs) {
      const p = this.sim.players.get(id);
      if (!v || !p || isDead(p) || p.vehicle || this.phase !== TruckPhase.Open || !this.bags || !atTruckBack(v, p.x, p.z)) {
        this.grabs.delete(id);
        this.revision++;
        continue;
      }
      if (tick < done) continue;
      this.grabs.delete(id);
      this.bags--;
      this.hooks.give(id, TRUCK_BAG_VALUE, 'Armored truck');
      this.revision++;
    }
  }

  private endRun(tick: number): void {
    for (const id of this.guards) this.hooks.removeGuard(id);
    this.guards = [];
    if (this.vehicle) {
      this.sim.locked.delete(this.vehicle);
      this.traffic.drop(this.vehicle);
    }
    this.vehicle = 0;
    this.phase = TruckPhase.Idle;
    this.bags = 0;
    this.grabs.clear();
    this.attackers.clear();
    this.deadline = tick + this.gap();
    this.revision++;
  }

  private gap(): number {
    return Math.round((TRUCK_GAP_MIN_SECONDS + this.rng.next() * (TRUCK_GAP_MAX_SECONDS - TRUCK_GAP_MIN_SECONDS)) * SECOND_TICKS);
  }

  private seen(x: number, z: number): boolean {
    for (const p of this.sim.players.values()) if (Math.hypot(p.x - x, p.z - z) < SEEN_RANGE) return true;
    return false;
  }

  // ---- Network ----

  /** Sends everyone the state when anything changed, and newcomers theirs. */
  flush(send: (id: number, message: TruckStateMessage) => void): void {
    const changed = this.revision !== this.sentRevision;
    this.sentRevision = this.revision;
    for (const id of this.joined) {
      if (!changed && !this.fresh.has(id)) continue;
      send(id, this.stateFor(id));
    }
    this.fresh.clear();
  }

  stateFor(id: number): TruckStateMessage {
    return {
      type: MessageType.TruckState,
      phase: this.phase,
      vehicle: this.vehicle,
      stop: this.stop,
      bags: this.bags,
      deadline: this.deadline,
      // Nobody carries the truck's bags any more (each is paid as it's grabbed); the fields stay for the wire's sake.
      carriers: [],
      loose: [],
      you: { carrying: 0, grabbing: this.grabs.get(id) ?? 0 },
    };
  }
}
