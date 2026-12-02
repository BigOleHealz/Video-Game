import { TICK_DT } from './constants';
import { BODY_PIVOT } from './tumble';
import { aimRay } from './combat';

/**
 * Placed explosives: C4 and landmines.
 *
 * C4 is thrown (an underarm lob from the hand) and sticks to the first thing it meets: the ground, a wall, a car (it
 * rides along on the body) or a person (on their chest). Its owner sets off every charge they have out with the
 * detonator (G, or the touch BOOM button), from anywhere, whatever is in their hands, even from behind the wheel.
 *
 * A landmine is laid on the ground in front of you. It arms after MINE_ARM_TICKS and then goes off under the first
 * thing to step or drive onto it: a player, a pedestrian, an officer, an infected, or a vehicle's footprint, its owner
 * included. Under a car it throws the car up in the air.
 *
 * Both burst as an ordinary explosion (server combat.ts blast), so everything a rocket does to people, cars, glass and
 * walls a charge does too. The server owns them all; the snapshot carries each one (`charges`).
 */

export const ChargeKind = { C4: 0, Mine: 1 } as const;
export type ChargeKind = (typeof ChargeKind)[keyof typeof ChargeKind];

/** What a charge is on: in the air, the world (ground, wall), a vehicle's body or a person. */
export const ChargeHold = { Flying: 0, World: 1, Vehicle: 2, Person: 3 } as const;
export type ChargeHold = (typeof ChargeHold)[keyof typeof ChargeHold];

/**
 * A charge. `x, y, z` is always where it is in the world this tick (for a flying one: where it was thrown from).
 * `lx, ly, lz` and `nx, ny, nz` are its place and its face's outward normal: in the world for World, in the car's frame
 * (vehicleToWorld) for Vehicle, in the person's yaw frame for Person. A flying one carries its throw velocity in
 * `vx, vy, vz` instead. `tick` is when it was thrown (flying) or stuck (otherwise).
 */
export interface Charge {
  id: number;
  owner: number;
  kind: ChargeKind;
  hold: ChargeHold;
  x: number;
  y: number;
  z: number;
  lx: number;
  ly: number;
  lz: number;
  nx: number;
  ny: number;
  nz: number;
  vx: number;
  vy: number;
  vz: number;
  tick: number;
  /** The vehicle or person it's stuck to (0 for none). */
  target: number;
  /** A mine that is live (MINE_ARM_TICKS after it was laid). */
  armed: boolean;
}

/** Charges one player can have out at once, of each kind. */
export const MAX_C4 = 5;
export const MAX_MINES = 5;
/** Most charges in a room at once (the snapshot's cap). A new one past it takes the place of the oldest, which fizzles. */
export const MAX_CHARGES = 48;

/** The throw: this fast (m/s) out of the hand, aimed a little above the crosshair so it carries. */
export const C4_THROW_SPEED = 13;
export const C4_THROW_LIFT = 0.18;
/** Gravity on a thrown charge (m/s²). */
export const C4_GRAVITY = 9.81;
/** It leaves the hand this far ahead of the aim point over the shoulder (m), and this far below it. */
export const C4_THROW_START = 0.45;
export const C4_THROW_DROP = 0.35;
/** A charge thrown into nothing (off the map) stops after this long. */
export const C4_FLIGHT_TICKS = Math.round(5 / TICK_DT);
/** A thrown charge meets a person within this of their body's axis (their radius plus the brick's). */
export const C4_PERSON_RADIUS = 0.4;
/** The brick's half-thickness (m): it sits this far off the face it's stuck to. */
export const C4_THICKNESS = 0.03;

/** A mine is laid this far in front of the feet (m). */
export const MINE_REACH = 0.7;
/** Ticks from laying a mine to it going live: time for its owner to walk off it. */
export const MINE_ARM_TICKS = Math.round(2.5 / TICK_DT);
/** A foot within this distance (m) of a live mine's middle sets it off. */
export const MINE_TRIGGER_RADIUS = 0.55;
/** A body or a wheel this far above (or below) the mine still counts as on it (m). */
export const MINE_TRIGGER_HEIGHT = 0.9;
/** A car's footprint reaches this far past its box (m): a tyre's bulge. */
export const MINE_CAR_MARGIN = 0.15;
/** The extra upward kick (m/s) a mine gives the car on top of it, on top of the blast's own throw (about 8 m/s from right under it): some 7 m up all told. */
export const MINE_CAR_LIFT = 4;
/** The blast is this far above the mine (m): the charge is just under the surface. */
export const MINE_BLAST_HEIGHT = 0.2;

/** Charges caught in another's blast within this distance (m) go off too, CHARGE_CHAIN_TICKS later. */
export const CHARGE_CHAIN_RADIUS = 4;
export const CHARGE_CHAIN_TICKS = 3;

/** Where a thrown charge leaves the hand and its velocity, for a view yaw and pitch from a body at (x, y, z). */
export function c4Throw(x: number, y: number, z: number, yaw: number, pitch: number, height: number): { x: number; y: number; z: number; vx: number; vy: number; vz: number } {
  const ray = aimRay(x, y, z, yaw, pitch, height);
  const p = Math.min(1.3, pitch + C4_THROW_LIFT);
  const cp = Math.cos(p);
  return {
    x: ray.ox + ray.dx * C4_THROW_START,
    y: ray.oy + ray.dy * C4_THROW_START - C4_THROW_DROP,
    z: ray.oz + ray.dz * C4_THROW_START,
    vx: -Math.sin(yaw) * cp * C4_THROW_SPEED,
    vy: Math.sin(p) * C4_THROW_SPEED,
    vz: -Math.cos(yaw) * cp * C4_THROW_SPEED,
  };
}

/** Where a thrown charge is `tick` (fractional for drawing) along its flight. */
export function chargeFlight(c: Pick<Charge, 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz' | 'tick'>, tick: number, out = { x: 0, y: 0, z: 0 }): { x: number; y: number; z: number } {
  const t = Math.max(0, tick - c.tick) * TICK_DT;
  out.x = c.x + c.vx * t;
  out.y = c.y + c.vy * t - 0.5 * C4_GRAVITY * t * t;
  out.z = c.z + c.vz * t;
  return out;
}

/** A pose a charge can ride on: a car body (pitch positive nose down, roll positive roof to the right). */
export interface BodyPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
}

/**
 * Turns a point in a car body's frame (x right, y up, z back, about the body's pivot BODY_PIVOT over its origin) into
 * the world, the way the client draws the body (Euler YXZ of -pitch, yaw, -roll). `direction` leaves out the pivot
 * (for normals).
 */
export function vehicleToWorld(v: BodyPose, lx: number, ly: number, lz: number, out = { x: 0, y: 0, z: 0 }, direction = false): { x: number; y: number; z: number } {
  // Rz(-roll), then Rx(-pitch), then Ry(yaw).
  const cr = Math.cos(-v.roll);
  const sr = Math.sin(-v.roll);
  const x1 = cr * lx - sr * ly;
  const y1 = sr * lx + cr * ly;
  const z1 = lz;
  const cp = Math.cos(-v.pitch);
  const sp = Math.sin(-v.pitch);
  const y2 = cp * y1 - sp * z1;
  const z2 = sp * y1 + cp * z1;
  const cy = Math.cos(v.yaw);
  const sy = Math.sin(v.yaw);
  out.x = cy * x1 + sy * z2 + (direction ? 0 : v.x);
  out.y = y2 + (direction ? 0 : v.y + BODY_PIVOT);
  out.z = -sy * x1 + cy * z2 + (direction ? 0 : v.z);
  return out;
}

/** The inverse of vehicleToWorld: a world point (or direction) into the car body's frame. */
export function worldToVehicle(v: BodyPose, x: number, y: number, z: number, out = { x: 0, y: 0, z: 0 }, direction = false): { x: number; y: number; z: number } {
  const dx = x - (direction ? 0 : v.x);
  const dy = y - (direction ? 0 : v.y + BODY_PIVOT);
  const dz = z - (direction ? 0 : v.z);
  const cy = Math.cos(v.yaw);
  const sy = Math.sin(v.yaw);
  const x1 = cy * dx - sy * dz;
  const z1 = sy * dx + cy * dz;
  const cp = Math.cos(v.pitch);
  const sp = Math.sin(v.pitch);
  const y2 = cp * dy - sp * z1;
  const z2 = sp * dy + cp * z1;
  const cr = Math.cos(v.roll);
  const sr = Math.sin(v.roll);
  out.x = cr * x1 - sr * y2;
  out.y = sr * x1 + cr * y2;
  out.z = z2;
  return out;
}

/** A point in a person's frame (x right, y up, z back, turned by their yaw about their feet) into the world. */
export function personToWorld(x: number, y: number, z: number, yaw: number, lx: number, ly: number, lz: number, out = { x: 0, y: 0, z: 0 }): { x: number; y: number; z: number } {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  out.x = x + c * lx + s * lz;
  out.y = y + ly;
  out.z = z - s * lx + c * lz;
  return out;
}

/** The inverse of personToWorld. */
export function worldToPerson(x: number, y: number, z: number, yaw: number, wx: number, wy: number, wz: number, out = { x: 0, y: 0, z: 0 }): { x: number; y: number; z: number } {
  const dx = wx - x;
  const dz = wz - z;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  out.x = c * dx - s * dz;
  out.y = wy - y;
  out.z = s * dx + c * dz;
  return out;
}

/** Someone who can step on a mine: where their feet are. */
export interface Stepper {
  id: number;
  x: number;
  y: number;
  z: number;
}

/** Whether a foot at (x, y, z) is on a mine at (mx, my, mz). */
export function onMine(mx: number, my: number, mz: number, x: number, y: number, z: number): boolean {
  if (Math.abs(y - my) > MINE_TRIGGER_HEIGHT) return false;
  const dx = x - mx;
  const dz = z - mz;
  return dx * dx + dz * dz <= MINE_TRIGGER_RADIUS * MINE_TRIGGER_RADIUS;
}

/**
 * Whether a mine at (mx, my, mz) is under a vehicle's footprint: a box `halfWidth` by `halfLength` about its origin,
 * turned by its yaw, with its underside `bottom` metres over the mine at most.
 */
export function underVehicle(mx: number, my: number, mz: number, v: { x: number; y: number; z: number; yaw: number }, halfWidth: number, halfLength: number): boolean {
  if (v.y - my > MINE_TRIGGER_HEIGHT || my - v.y > MINE_TRIGGER_HEIGHT) return false;
  const dx = mx - v.x;
  const dz = mz - v.z;
  const c = Math.cos(v.yaw);
  const s = Math.sin(v.yaw);
  const across = c * dx - s * dz;
  const along = s * dx + c * dz;
  return Math.abs(across) <= halfWidth + MINE_CAR_MARGIN && Math.abs(along) <= halfLength + MINE_CAR_MARGIN;
}
