import { isAircraft } from './aircraft';
import { isArmor } from './armor';
import { carVelocity, CAR_BAIL_DAMAGE_PER_MS, CAR_BAIL_SPEED } from './bail';
import { isBoat } from './boat';
import { carCabin, carSeatHip, fromCarFrame } from './car-glass';
import { TICK_DT } from './constants';
import { isArmoredTruckId, type VehicleState } from './vehicle';

/**
 * Thrown through the windscreen (docs/PLAN.md "Windscreen ejection on hard crashes"). A head-on crash into something
 * solid at EJECT_SPEED or more throws an unbelted driver or front passenger out through the glass, in a low arc that
 * carries most of the car's speed. A belted occupant stays in the seat and takes a smaller injury instead. The belt
 * buckles itself once someone has sat still in the car for BELT_TICKS (there's no button), so only someone who drove
 * off at once goes through the glass. The server decides all of it (server/src/ejections.ts); this is the pure rule.
 */

/** Impact speed into the obstacle (m/s, 45 mph) from which an unbelted front-seat occupant goes through the windscreen. */
export const EJECT_SPEED = 20;
/** Head-on only: the hit must come from within about 40 degrees of the nose (cosine of the angle off it). */
export const EJECT_CONE = 0.77;
/** The share of the impact speed the body carries out, and the fastest it flies (m/s). */
export const EJECT_CARRY = 0.75;
export const EJECT_MAX_SPEED = 32;
/** The rise up the bonnet and windscreen: vertical speed = EJECT_LIFT x horizontal + EJECT_LIFT_BASE (about 15 degrees). */
export const EJECT_LIFT = 0.27;
export const EJECT_LIFT_BASE = 1;
/** Going through the glass: EJECT_DAMAGE plus EJECT_DAMAGE_PER_MS per m/s of impact over EJECT_SPEED. */
export const EJECT_DAMAGE = 35;
export const EJECT_DAMAGE_PER_MS = 3;
/** Ticks sitting in a car moving slower than BELT_STILL_SPEED before the belt goes on (1.5 s). */
export const BELT_TICKS = 45;
export const BELT_STILL_SPEED = 2;
/** A belted occupant's injury per m/s of head-on impact over EJECT_SPEED (lethal at about 70 m/s, 157 mph). */
export const BELT_DAMAGE_PER_MS = 2;
/** How far ahead of the windscreen's foot the body starts (m): just outside the glass, over the bonnet. */
const EJECT_AHEAD = 0.3;

/** What an ejection does: the body's start (feet, world) and its launch velocity. */
export interface Ejection {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

/** Whether a vehicle throws anyone through its windscreen: every car class, taxis and police cars, not armor, the cash van, boats or aircraft. */
export const ejectsOccupants = (v: Pick<VehicleState, 'id' | 'model'>): boolean => !isBoat(v) && !isAircraft(v) && !isArmor(v) && !isArmoredTruckId(v.id);

/** Whether a hit whose contact normal is (nx, nz) (pointing back at the car) came from within EJECT_CONE of the nose. */
export function headOn(v: Pick<VehicleState, 'yaw'>, nx: number, nz: number): boolean {
  // Forward is (-sin yaw, -cos yaw); the hit went into the obstacle along -n.
  const len = Math.hypot(nx, nz);
  if (len < 1e-6) return false;
  return (nx * Math.sin(v.yaw) + nz * Math.cos(v.yaw)) / len >= EJECT_CONE;
}

/** Whether a crash at `incoming` m/s with contact normal (nx, nz) is hard and square enough to throw an unbelted occupant out of `v`. */
export const ejectingCrash = (v: Pick<VehicleState, 'id' | 'model' | 'yaw'>, incoming: number, nx: number, nz: number): boolean =>
  incoming >= EJECT_SPEED && ejectsOccupants(v) && headOn(v, nx, nz);

/** Seats that go through the windscreen: the driver's (0) and the front passenger's (1). */
export const frontSeat = (seat: number): boolean => seat === 0 || seat === 1;

const out: Ejection = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };

/**
 * The launch for whoever sits in `seat` of `v` after a crash at `incoming` m/s with contact normal (nx, nz), or null when
 * it doesn't throw anyone (not head-on, too soft, an exempt vehicle, a rear seat). Belts are the caller's: this is the
 * unbelted case. `v` is the car after the hit (its velocity already stopped against the obstacle); the way it was going
 * is that plus what the hit took out along the normal. Returns a reused object.
 */
export function ejection(v: Pick<VehicleState, 'id' | 'model' | 'police' | 'x' | 'y' | 'z' | 'yaw' | 'speed' | 'lateral'>, incoming: number, nx: number, nz: number, seat: number, struckDv?: number): Ejection | null {
  if (!frontSeat(seat) || !ejectingCrash(v, incoming, nx, nz)) return null;
  const after = carVelocity(v);
  const len = Math.hypot(nx, nz);
  // What the hit changed: the hitter stopped by the impact speed, a struck car shoved back by the impulse it took.
  const dv = struckDv ?? incoming;
  const bx = after.vx - (nx / len) * dv;
  const bz = after.vz - (nz / len) * dv;
  const struck = struckDv !== undefined;
  const before = Math.hypot(bx, bz);
  // The impact speed sets how fast the body goes (against another car it's already weighed by the two masses), along
  // the way the car was going: the damage table in docs/PLAN.md is built on it.
  // A car struck by another (not the one doing the hitting) throws its people on at the speed it was going itself: a
  // parked car rammed head-on only tips its driver out over the bonnet, a car driving into the hit sends them flying.
  const speed = struck ? Math.min(EJECT_MAX_SPEED, Math.max(EJECT_STRUCK_MIN, before * EJECT_CARRY)) : Math.min(EJECT_MAX_SPEED, incoming * EJECT_CARRY);
  // Too slow to have a way of its own: straight out over the bonnet.
  const [dx, dz] = before > 0.5 ? [bx / before, bz / before] : [-Math.sin(v.yaw), -Math.cos(v.yaw)];
  const c = carCabin(v);
  const [hx] = carSeatHip(c.seat, seat, c.rearRow);
  const [x, y, z] = fromCarFrame(v, hx, c.belt, c.frontLow - EJECT_AHEAD);
  out.x = Math.fround(x);
  out.y = Math.fround(y);
  out.z = Math.fround(z);
  out.vx = Math.round(dx * speed * 100) / 100;
  out.vz = Math.round(dz * speed * 100) / 100;
  out.vy = Math.round((speed * EJECT_LIFT + EJECT_LIFT_BASE) * 100) / 100;
  return out;
}

/** Ticks a throw with vertical speed `vy` (m/s) spends in the air from the windscreen back down to that height. */
export const ejectAirTicks = (vy: number): number => Math.ceil((2 * Math.max(0, vy)) / 9.81 / TICK_DT);

/** The slowest a struck car's occupant leaves through the windscreen (m/s): enough to clear the bonnet. */
export const EJECT_STRUCK_MIN = 4;

/** The share of traffic drivers who ride without a belt (docs/PLAN.md: a quarter). Police officers and guards wear theirs. */
export const NPC_UNBELTED_SHARE = 0.25;

/** Whether the traffic driver of car `id` rides unbelted: fixed per car (a hash of its id), so it's the same every crash. */
export function npcUnbelted(id: number): boolean {
  let h = Math.imul(id ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 0x100000000 < NPC_UNBELTED_SHARE;
}

/** Damage from going through the glass at `incoming` m/s of impact. */
export const ejectGlassDamage = (incoming: number): number => EJECT_DAMAGE + Math.max(0, incoming - EJECT_SPEED) * EJECT_DAMAGE_PER_MS;

/** Damage from landing and sliding along the ground at `speed` m/s across (the bail's rate, without its cap). */
export const ejectSlideDamage = (speed: number): number => Math.max(0, speed - CAR_BAIL_SPEED) * CAR_BAIL_DAMAGE_PER_MS;

/** A belted occupant's injury from a head-on crash at `incoming` m/s (none below EJECT_SPEED). */
export const beltDamage = (incoming: number): number => Math.max(0, incoming - EJECT_SPEED) * BELT_DAMAGE_PER_MS;

/**
 * One tick of an occupant's seatbelt: `still` is the ticks they've sat in a car moving under BELT_STILL_SPEED in a row.
 * Returns the new count; the belt is on once it reaches BELT_TICKS, and stays on (the caller keeps it) until they leave.
 * The client runs the same rule over its own predicted car, for the click.
 */
export function beltStep(still: number, v: Pick<VehicleState, 'speed' | 'lateral'>): number {
  return Math.hypot(v.speed, v.lateral) < BELT_STILL_SPEED ? Math.min(BELT_TICKS, still + 1) : 0;
}
