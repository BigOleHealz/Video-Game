import {
  beltDamage,
  beltStep,
  BELT_TICKS,
  ejectAirTicks,
  ejectGlassDamage,
  ejectingCrash,
  ejection,
  ejectSlideDamage,
  frontSeat,
  inWater,
  isDead,
  isFalling,
  KNOCKDOWN_TICKS,
  npcUnbelted,
  POLICE_LOOK,
  Pane,
  SHATTERED,
  TICK_DT,
  withPane,
  type Ejection,
  type Simulation,
  type VehicleState,
} from '@game/shared';

/** What the ejections need from the rest of the room. */
export interface EjectionHooks {
  /** Hurts someone in the crash (a belted or rear-seat occupant, or a thrown one on landing). */
  hurt: (id: number, amount: number, tick: number) => void;
  /** Holds a thrown body down for at least `ticks` from `tick` (the knockdown, and the get-up after it). */
  hold: (id: number, ticks: number, tick: number) => void;
  /** Throws car `v`'s traffic driver out through the windscreen with `launch`, and hurts them by `damage` (on a player's scale). */
  throwDriver?: (v: VehicleState, launch: Ejection, damage: number, tick: number) => void;
  /** Hurts car `v`'s belted traffic or police driver by `amount` (on a player's scale) where they sit. */
  hurtDriver?: (v: VehicleState, amount: number, tick: number) => void;
}

interface Belt {
  vehicle: number;
  seat: number;
  /** Ticks in a row sat in a car moving under BELT_STILL_SPEED (eject.ts beltStep). */
  still: number;
  belted: boolean;
}

/** An ejection decided in a crash and done once the step that crashed is over (the driving step puts the driver back on the car's position). */
interface Pending {
  /** The player, or minus the car's id for its traffic or police driver. */
  id: number;
  vehicle: number;
  /** Through the windscreen with this launch, or null to stay in the seat and only be hurt. */
  launch: Ejection | null;
  /** The glass's injury for a throw (taken on landing), or the in-seat injury. */
  damage: number;
}

/** Someone thrown and still in the air: hurt when they come down. */
interface Flying {
  glass: number;
  slide: number;
  since: number;
}

/** A throw that never lands (stuck on something) is settled after this long. */
const FLYING_TIMEOUT_TICKS = Math.round(8 / TICK_DT);

/**
 * Seatbelts and windscreen ejections (docs/PLAN.md "Windscreen ejection on hard crashes", shared eject.ts). The belt
 * is server state, kept per occupant: it buckles once they've sat BELT_TICKS in a car that's (nearly) still, and is
 * off again the moment they leave the seat. A hard head-on crash throws unbelted front-seat occupants out through the
 * windscreen; belted ones and the back seat take an injury and stay in. The throw itself is a fall with a vertical
 * speed (fall.ts isThrown), so the snapshot carries it and every client follows the server's arc.
 *
 * Nothing here runs per tick beyond a look at who's seated (a few players): the rule runs only on a crash.
 */
export class Ejections {
  private readonly belts = new Map<number, Belt>();
  private readonly pending: Pending[] = [];
  private readonly flying = new Map<number, Flying>();

  constructor(
    private readonly sim: Simulation,
    private readonly hooks: EjectionHooks,
  ) {}

  /** Whether a player's belt is on. */
  belted(id: number): boolean {
    return this.belts.get(id)?.belted ?? false;
  }

  /** Whether a player is in the air after a throw through the windscreen. */
  thrown(id: number): boolean {
    return this.flying.has(id);
  }

  /** A test knob: buckle (or unbuckle) someone seated now. */
  setBelt(id: number, on: boolean): void {
    const p = this.sim.players.get(id);
    if (!p?.vehicle) return;
    this.belts.set(id, { vehicle: p.vehicle, seat: p.seat ?? 0, still: on ? BELT_TICKS : 0, belted: on });
  }

  /**
   * A vehicle hit something (sim.onCrash) at `incoming` m/s with contact normal (nx, nz). For a hard head-on hit, works
   * out what happens to everyone inside; the throws themselves wait for flush(), after the step.
   */
  crash(v: VehicleState, incoming: number, nx: number, nz: number, struckDv?: number): void {
    if (!ejectingCrash(v, incoming, nx, nz)) return;
    this.crashDriver(v, incoming, nx, nz, struckDv);
    for (const [id, p] of this.sim.players) {
      if (p.vehicle !== v.id || isDead(p)) continue;
      const seat = p.seat ?? 0;
      // One crash per occupant per step (a car can report a hit on each of its moves).
      if (this.pending.some((e) => e.id === id)) continue;
      // Thrown into the belt: hurt, and still in the seat.
      if (this.belted(id)) {
        const amount = beltDamage(incoming);
        if (amount > 0) this.pending.push({ id, vehicle: v.id, launch: null, damage: amount });
        continue;
      }
      // The back seat goes into the seats in front: the windscreen's injury, but they stay in the car.
      const launch = frontSeat(seat) ? ejection(v, incoming, nx, nz, seat, struckDv) : null;
      this.pending.push({ id, vehicle: v.id, launch: launch && { ...launch }, damage: ejectGlassDamage(incoming) });
    }
  }

  /**
   * The driver of a traffic car or a police car (an NPC at the wheel, VehicleState.occupant): a quarter of traffic
   * drivers ride unbelted (npcUnbelted, fixed per car) and go through the glass; the rest, and every officer, are hurt in
   * the seat. A dead driver slumped at the wheel stays there.
   */
  private crashDriver(v: VehicleState, incoming: number, nx: number, nz: number, struckDv: number | undefined): void {
    if (!v.occupant || v.slumped || v.driver || this.pending.some((e) => e.id === -v.id)) return;
    const officer = v.occupant - 1 >= POLICE_LOOK;
    if (officer || !npcUnbelted(v.id)) {
      const amount = beltDamage(incoming);
      if (amount > 0) this.pending.push({ id: -v.id, vehicle: v.id, launch: null, damage: amount });
      return;
    }
    const launch = ejection(v, incoming, nx, nz, 0, struckDv);
    if (launch) this.pending.push({ id: -v.id, vehicle: v.id, launch: { ...launch }, damage: ejectGlassDamage(incoming) + ejectSlideDamage(Math.hypot(launch.vx, launch.vz)) });
  }

  /** Throws out everyone a crash in the step just run decided on. Call after each step that can crash a car. */
  flush(tick: number): void {
    if (!this.pending.length) return;
    for (const e of this.pending) {
      if (e.id < 0) {
        const v = this.sim.vehicles.get(e.vehicle);
        if (!v?.occupant || v.slumped || v.driver) continue;
        if (!e.launch) {
          this.hooks.hurtDriver?.(v, e.damage, tick);
          continue;
        }
        v.glass = withPane(v.glass, Pane.Windscreen, SHATTERED);
        this.hooks.throwDriver?.(v, e.launch, e.damage, tick);
        continue;
      }
      const p = this.sim.players.get(e.id);
      if (!p || p.vehicle !== e.vehicle || isDead(p)) continue;
      if (!e.launch) {
        this.hooks.hurt(e.id, e.damage, tick);
        continue;
      }
      const v = this.sim.vehicles.get(e.vehicle);
      this.sim.throwOut(e.id, e.launch);
      this.belts.delete(e.id);
      // Out through the glass: the windscreen's gone.
      if (v) v.glass = withPane(v.glass, Pane.Windscreen, SHATTERED);
      const across = Math.hypot(e.launch.vx, e.launch.vz);
      this.flying.set(e.id, { glass: e.damage, slide: ejectSlideDamage(across), since: tick });
      // Down for the flight (up and back down) and the knockdown after it; a hard landing holds them again from there.
      const air = ejectAirTicks(e.launch.vy) + 15;
      this.hooks.hold(e.id, air + KNOCKDOWN_TICKS, tick);
    }
    this.pending.length = 0;
  }

  /** After the room's step: belts for everyone seated, and the thrown who've come down are hurt. */
  step(tick: number): void {
    for (const [id, p] of this.sim.players) {
      const v = p.vehicle ? this.sim.vehicles.get(p.vehicle) : undefined;
      if (!v || isDead(p)) {
        if (this.belts.has(id)) this.belts.delete(id);
        continue;
      }
      const seat = p.seat ?? 0;
      let belt = this.belts.get(id);
      if (!belt || belt.vehicle !== v.id || belt.seat !== seat) {
        belt = { vehicle: v.id, seat, still: 0, belted: false };
        this.belts.set(id, belt);
      }
      if (belt.belted) continue;
      belt.still = beltStep(belt.still, v);
      if (belt.still >= BELT_TICKS) belt.belted = true;
    }
    if (!this.flying.size) return;
    for (const [id, f] of this.flying) {
      const p = this.sim.players.get(id);
      if (!p || isDead(p)) {
        this.flying.delete(id);
        continue;
      }
      // Still in the air (and not stuck there): nothing yet.
      if (isFalling(p) && tick - f.since < FLYING_TIMEOUT_TICKS) continue;
      this.flying.delete(id);
      // The glass, then the ground (unless the water took the landing).
      this.hooks.hurt(id, f.glass + (inWater(p) ? 0 : f.slide), tick);
    }
  }

  remove(id: number): void {
    this.belts.delete(id);
    this.flying.delete(id);
    const i = this.pending.findIndex((e) => e.id === id);
    if (i >= 0) this.pending.splice(i, 1);
  }

  dispose(): void {
    this.belts.clear();
    this.flying.clear();
    this.pending.length = 0;
  }
}
