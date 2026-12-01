import { unset } from './shape';
import type { InputCommand } from './input';
import { Buttons, type PlayerState } from './movement';
import type { PhysicsWorld } from './physics';
import { quantVel, quantYaw, yawFrom } from './net/codec';
import { inSkatePark, PARK_RAILS, RIDE_SPOTS, RideKind, skateParkFloor } from './leisure/skate-park';

/**
 * Skateboards and bicycles, ported from the old game's street-rides.js, skate-park.js and skate-jam.js. A ride is a
 * thing that stands somewhere (`Ride`) until someone gets on; the rider then carries it, and their PlayerState holds
 * the rolling state (speed, the air, a grind, a trick). Push with forward, brake with back, steer with the sides,
 * pop an ollie (or a bunny hop) with Space. On a board in the air, Fire is a kickflip and C a shove-it. Land a board
 * at an angle to its travel at speed and you bail; ride into a wall at speed and you bail.
 *
 * Deterministic, on the wire's grids (speeds in 1/100 m/s, the bars in 1/127, yaws in 2π/65536): the server runs it
 * and the rider's client replays it exactly.
 */

/** A skateboard or bicycle where it stands. `rider` is the player on it, 0 for nobody. */
export interface Ride {
  id: number;
  kind: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  rider: number;
}

export interface RideSpec {
  /** Push and brake (m/s² at full input), and rolling drag when coasting. */
  accel: number;
  brake: number;
  drag: number;
  top: number;
  /** Vertical speed of an ollie or bunny hop, m/s. */
  hop: number;
  /** How close to a rail's line (m) the trucks or pegs must come down to lock on. */
  railReach: number;
}

export const RIDE_SPECS: Record<number, RideSpec> = {
  [RideKind.Board]: { accel: 4.6, brake: 10, drag: 0.85, top: 8.4, hop: 5.4, railReach: 0.29 },
  [RideKind.Bike]: { accel: 3.7, brake: 12, drag: 0.43, top: 11.5, hop: 4.7, railReach: 0.24 },
};

export const Trick = { None: 0, Ollie: 1, Kickflip: 2, Shove: 3 } as const;
/** Ticks (30 Hz) each trick needs in the air to come round, and its points. From the old skate-jam.js. */
export const TRICKS: Record<number, { ticks: number; points: number; label: string }> = {
  [Trick.Ollie]: { ticks: 5, points: 35, label: 'Ollie' },
  [Trick.Kickflip]: { ticks: 14, points: 110, label: 'Kickflip' },
  [Trick.Shove]: { ticks: 12, points: 85, label: 'Shove-it' },
};

/** The old game's character gravity (snappier than 9.8, so hops feel like hops). */
export const RIDE_GRAVITY = 19;
/** Getting on: how close to the ride (m, flat) and how far above or below it. */
export const RIDE_REACH = 1.3;
/** Hitting a wall faster than this (m/s) throws the rider off. So does landing a board crooked faster than BAIL_LANDING. */
export const BAIL_SPEED = 4.2;
const BAIL_LANDING = 2.6;
/** The board comes down cleanly within 30° of its travel. */
const CLEAN = Math.cos(Math.PI / 6);
/** A half-turn in 12 ticks after an ollie; a little slower dropping off an edge without popping. */
const OLLIE_TURN = (Math.PI * 30) / 12;
const DROP_TURN = (Math.PI * 30) / 14;
/** A drop deeper than this rolls off into the air; a rise higher than this is a wall. */
const DROP = 0.28;
const STEP = 0.3;
/** Speed on the ground slope's account (m/s² per unit grade). */
const SLOPE_GRAVITY = 9.8;

/** What a step did, for the server's scoring and bails. */
export type RideEvent =
  | { kind: 'land'; trick: number; ticks: number; impact: number }
  | { kind: 'grind'; rail: number }
  | { kind: 'grindEnd'; rail: number }
  | { kind: 'bail'; damage: number };

export interface RideWorld {
  physics: PhysicsWorld;
  rides: ReadonlyMap<number, Ride>;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const speedGrid = (v: number): number => quantVel(v) / 100;
const axisGrid = (v: number): number => Math.round(clamp(v, -1, 1) * 127) / 127;
const yawGrid = (v: number): number => yawFrom(quantYaw(v));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export const isRiding = (p: Pick<PlayerState, 'ride'>): boolean => !!p.ride;
export const rideKindOf = (world: RideWorld, p: Pick<PlayerState, 'ride'>): number => world.rides.get(p.ride ?? 0)?.kind ?? RideKind.Board;
/** The way a rider is rolling: their facing, or behind them rolling fakie. */
export const travelYaw = (p: { yaw: number; fakie?: boolean | undefined }): number => p.yaw + (p.fakie ? Math.PI : 0);

/** The park's rides on their racks (RIDE_SPOTS), ids from 1. */
export function rackedRides(): Ride[] {
  return RIDE_SPOTS.map((s, i) => ({ id: i + 1, kind: s.kind, x: s.x, y: skateParkFloor(s.x, s.z) ?? 0, z: s.z, yaw: s.yaw, rider: 0 }));
}

/** Clears the rolling state (getting off, a bail, a respawn, a snapshot on foot). */
export function resetRide(p: PlayerState): void {
  unset(p, 'ride');
  unset(p, 'speed');
  unset(p, 'steer');
  unset(p, 'airborne');
  unset(p, 'vy');
  unset(p, 'fakie');
  unset(p, 'grind');
  unset(p, 'trick');
  unset(p, 'trickTicks');
  unset(p, 'takeoff');
}

/** The surface under a rider at (x, z) no higher than a step above `y`: the park's, or whatever the world has there. */
export function rideFloor(physics: PhysicsWorld, x: number, y: number, z: number): number {
  const park = skateParkFloor(x, z);
  if (park !== undefined) return park;
  const reach = STEP + 0.05;
  const hit = physics.raycast(x, y + reach, z, 0, -1, 0, reach + 4);
  // On a 0.1 mm grid: the ray's rounding shouldn't leave a rider a hair under the ground.
  return hit ? Math.round((y + reach - hit.t) * 1e4) / 1e4 || 0 : y - 4;
}

/** The nearest ride nobody else is on within reach of (x, y, z), or undefined. */
export function rideInReach(rides: ReadonlyMap<number, Ride>, id: number, x: number, y: number, z: number): Ride | undefined {
  let best: Ride | undefined;
  let bestDistance = RIDE_REACH;
  for (const r of rides.values()) {
    if (r.rider !== 0 && r.rider !== id) continue;
    const d = Math.hypot(r.x - x, r.z - z);
    if (d <= bestDistance && Math.abs(r.y - y) < 1) {
      best = r;
      bestDistance = d;
    }
  }
  return best;
}

/** Steps onto `ride`: the rider stands where it stands, facing its way, at rest. */
export function mountRide(id: number, p: PlayerState, ride: Ride): void {
  ride.rider = id;
  p.ride = ride.id;
  p.x = ride.x;
  p.y = ride.y;
  p.z = ride.z;
  p.yaw = ride.yaw;
  p.vx = p.vz = 0;
  p.speed = 0;
  p.steer = 0;
}

/** Steps off (or is thrown off): the ride stays where it was, the rider beside it. */
export function dismountRide(p: PlayerState, rides: ReadonlyMap<number, Ride>): void {
  const ride = rides.get(p.ride ?? 0);
  if (ride) {
    ride.rider = 0;
    ride.x = p.x;
    ride.y = p.y;
    ride.z = p.z;
    ride.yaw = p.yaw;
  }
  resetRide(p);
  p.vx = p.vz = 0;
}

/**
 * One tick on a ride. Mutates `p` (the rider) and moves their capsule. Returns what happened worth scoring, or a
 * bail (the caller puts the rider off).
 */
export function stepRide(id: number, p: PlayerState, input: InputCommand, world: RideWorld, dt: number): RideEvent | undefined {
  const kind = rideKindOf(world, p);
  const spec = RIDE_SPECS[kind]!;
  const board = kind === RideKind.Board;
  const physics = world.physics;
  const throttle = clamp(-input.moveZ, -1, 1);
  const steer = axisGrid(input.moveX);
  const jump = (input.buttons & Buttons.Rise) !== 0;
  const wasGrounded = !p.airborne;
  const oldYaw = p.yaw;
  const oldY = p.y;
  const oldVy = p.vy ?? 0;
  const wasTrick = p.trick ?? Trick.None;

  if (p.grind) return grindStep(id, p, spec, throttle, steer, jump, world, dt);

  // Rolling: push, brake or coast (only with the wheels down), and the slope ahead.
  let speed = p.speed ?? 0;
  if (wasGrounded) {
    const ahead = 0.4;
    const t = travelYaw(p);
    const rise = rideFloor(physics, p.x - Math.sin(t) * ahead, p.y, p.z - Math.cos(t) * ahead) - p.y;
    const grade = Math.abs(rise) < 0.14 ? rise / ahead : 0;
    const drive = throttle > 0 ? spec.accel * throttle : throttle < 0 ? spec.brake * throttle : -spec.drag;
    speed = clamp(speed + (drive - SLOPE_GRAVITY * Math.sin(Math.atan(grade))) * dt, 0, spec.top);
  }
  speed = speedGrid(speed);

  // Turning: a bike's wheelbase sets its arc; a board leans. Popped, a board spins up to a half-turn either way.
  const boardAir = board && (!wasGrounded || jump);
  const ollie = boardAir && (wasGrounded || p.takeoff !== undefined);
  const bikeTurn = Math.min((speed * Math.tan(0.59)) / 1.07, 7 / Math.max(1, speed));
  const boardTurn = Math.min(speed / 2.2, 1) * 1.85;
  const rate = ollie ? OLLIE_TURN : boardAir ? DROP_TURN : wasGrounded ? (board ? boardTurn : bikeTurn) : 0.32;
  const delta = steer * dt * rate;
  let yaw: number;
  if (ollie) {
    const takeoff = wasGrounded ? oldYaw : p.takeoff!;
    const turned = clamp(wrap(takeoff - oldYaw) + delta, -Math.PI, Math.PI);
    yaw = takeoff - turned;
    p.takeoff = takeoff;
  } else yaw = oldYaw - delta;
  p.yaw = yawGrid(yaw);
  p.steer = steer;

  // Where it's heading: in a board's flight, the line it left the ground on; otherwise the way it rolls.
  let vx: number;
  let vz: number;
  if (boardAir && !wasGrounded) {
    vx = p.vx;
    vz = p.vz;
  } else {
    const heading = travelYaw({ yaw: boardAir ? oldYaw : p.yaw, fakie: p.fakie });
    vx = -Math.sin(heading) * speed;
    vz = -Math.cos(heading) * speed;
  }

  let airborne = !wasGrounded;
  let vy = oldVy;
  if (jump && wasGrounded) {
    airborne = true;
    vy = spec.hop;
    if (board) {
      p.trick = Trick.Ollie;
      p.trickTicks = 0;
    }
  }

  // Across: slide along whatever's in the way at the rider's height. A hard hit throws them.
  const startX = p.x;
  const startZ = p.z;
  const moved = physics.moveRider(id, vx * dt, vz * dt, p.y);
  const intended = Math.hypot(vx, vz);
  if (intended > BAIL_SPEED && Math.hypot(moved.x - startX, moved.z - startZ) < intended * dt * 0.5) {
    physics.placeCharacter(id, startX, p.y, startZ);
    return { kind: 'bail', damage: Math.round(4 + intended) };
  }
  let x = moved.x;
  let z = moved.z;

  // Up and down: on the ground it follows the floor (a drop rolls off into the air); in the air it falls.
  let y = p.y;
  let floor = rideFloor(physics, x, y, z);
  if (!airborne && floor - y > STEP + 1e-3) {
    // A wall of concrete (a fun box's side, a step): stop against it.
    if (speed > BAIL_SPEED) {
      physics.placeCharacter(id, startX, y, startZ);
      return { kind: 'bail', damage: Math.round(4 + speed) };
    }
    x = startX;
    z = startZ;
    floor = rideFloor(physics, x, y, z);
  }
  if (!airborne && y - floor <= DROP) {
    y = floor;
    vy = 0;
  } else {
    airborne = true;
    vy -= RIDE_GRAVITY * dt;
    y += vy * dt;
    if (y < floor) {
      if (vy <= 0 || floor - y <= STEP) {
        y = floor;
        vy = 0;
        airborne = false;
      } else {
        // Rising into the side of something taller: stop against it and keep rising.
        x = startX;
        z = startZ;
      }
    }
  }

  // Velocity is what actually happened; ground speed is what the rider covered along their travel (a wall they
  // slide along slows them).
  p.x = Math.fround(x);
  p.z = Math.fround(z);
  p.y = Math.fround(y);
  const dx = p.x - startX;
  const dz = p.z - startZ;
  p.vx = speedGrid(dx / dt);
  p.vz = speedGrid(dz / dt);
  p.vy = speedGrid(vy);
  if (!(boardAir && airborne)) {
    const t = travelYaw(p);
    speed = Math.min(speed, Math.max(0, (-Math.sin(t) * dx - Math.cos(t) * dz) / dt));
  } else speed = Math.min(speed, Math.hypot(dx, dz) / dt);
  p.speed = speedGrid(speed);
  if (airborne) p.airborne = true;
  else unset(p, 'airborne');

  // Tricks: in a board's flight, Fire flips it and C shoves it round (over a plain ollie, never over each other).
  if (board && airborne && !wasGrounded) {
    const flip = (input.buttons & Buttons.Fire) !== 0;
    const shove = (input.buttons & Buttons.Dive) !== 0;
    if ((flip || shove) && (wasTrick === Trick.None || wasTrick === Trick.Ollie)) {
      p.trick = flip ? Trick.Kickflip : Trick.Shove;
      p.trickTicks = 0;
    }
  }
  if (airborne && p.trick) p.trickTicks = Math.min(255, (p.trickTicks ?? 0) + 1);

  // Onto a rail from above.
  const rail = inSkatePark(x, z) ? railLock(p, spec, oldY, oldVy, board) : -1;
  if (rail >= 0) {
    const event: RideEvent = { kind: 'grind', rail };
    lockRail(id, p, rail, board, physics);
    return event;
  }

  let event: RideEvent | undefined;
  if (!wasGrounded && !airborne) {
    event = { kind: 'land', trick: p.trick ?? Trick.None, ticks: p.trickTicks ?? 0, impact: Math.min(1, -oldVy / 4.5) };
    if (board) {
      const bail = landBoard(p);
      if (bail) return bail;
    }
    unset(p, 'trick');
    unset(p, 'trickTicks');
    unset(p, 'takeoff');
  }
  if (!airborne) unset(p, 'takeoff');
  if (!p.trick) unset(p, 'trickTicks');
  physics.placeCharacter(id, p.x, p.y, p.z);
  return event;
}

/** A board coming down: crooked to its travel at speed is a bail; slower, it scrubs to the board's line. */
function landBoard(p: PlayerState): RideEvent | undefined {
  const speed = Math.hypot(p.vx, p.vz);
  if (speed < 0.05) return undefined;
  const fx = -Math.sin(p.yaw);
  const fz = -Math.cos(p.yaw);
  const along = fx * p.vx + fz * p.vz;
  if (Math.abs(along) < speed * CLEAN) {
    if (speed >= BAIL_LANDING) return { kind: 'bail', damage: Math.round(4 + 3 * Math.abs(fz * p.vx - fx * p.vz)) };
  }
  p.speed = speedGrid(Math.abs(along));
  p.vx = speedGrid(fx * along);
  p.vz = speedGrid(fz * along);
  if (along < 0) p.fakie = true;
  else unset(p, 'fakie');
  return undefined;
}

/** The rail a rider in the air is coming down onto (its index), or -1. */
function railLock(p: PlayerState, spec: RideSpec, oldY: number, oldVy: number, board: boolean): number {
  const speed = Math.hypot(p.vx, p.vz);
  for (const [i, r] of PARK_RAILS.entries()) {
    if (Math.abs(p.x - r.x) >= spec.railReach || p.z < r.north || p.z > r.south) continue;
    if (oldY < r.y - 0.12 || p.y > r.y + 0.14 || oldVy > 0.12) continue;
    if (speed <= 1.45 || Math.abs(Math.cos(p.yaw)) <= 0.88) continue;
    if (board && Math.abs(p.vz) <= 0.88 * speed) continue;
    return i;
  }
  return -1;
}

function lockRail(id: number, p: PlayerState, rail: number, board: boolean, physics: PhysicsWorld): void {
  const r = PARK_RAILS[rail]!;
  const speed = Math.hypot(p.vx, p.vz);
  // Which way along the bar: north (-z) is +1. A board may be on it backwards (fakie); a bike never is.
  const sign = board ? Math.sign(-p.vz) || 1 : Math.sign(Math.cos(p.yaw)) || 1;
  const fakie = board && sign * Math.cos(p.yaw) < 0;
  if (fakie) p.fakie = true;
  else unset(p, 'fakie');
  p.yaw = (fakie ? -sign : sign) > 0 ? 0 : yawGrid(Math.PI);
  p.grind = rail + 1;
  p.x = Math.fround(r.x);
  p.y = Math.fround(r.y);
  p.vx = 0;
  p.vz = speedGrid(-sign * speed);
  p.vy = 0;
  p.speed = speedGrid(speed);
  unset(p, 'airborne');
  unset(p, 'takeoff');
  unset(p, 'trick');
  unset(p, 'trickTicks');
  physics.placeCharacter(id, p.x, p.y, p.z);
}

/** Along a rail: the bar carries the rider at speed, bleeding a little, until they pop off, slow down or run out of bar. */
function grindStep(id: number, p: PlayerState, spec: RideSpec, throttle: number, steer: number, jump: boolean, world: RideWorld, dt: number): RideEvent | undefined {
  const rail = p.grind! - 1;
  const r = PARK_RAILS[rail]!;
  const sign = Math.sign(Math.cos(travelYaw(p))) || 1;
  const drive = throttle < 0 ? spec.brake * throttle : -spec.drag;
  const speed = speedGrid(clamp((p.speed ?? 0) + drive * dt, 0, spec.top));
  const z = Math.fround(p.z - sign * speed * dt);
  p.steer = steer;
  if (jump || speed < 0.55 || z < r.north || z > r.south) {
    unset(p, 'grind');
    p.airborne = true;
    p.vy = jump ? spec.hop : 0;
    p.speed = speed;
    p.vx = 0;
    p.vz = speedGrid(-sign * speed);
    p.z = clamp(z, r.north, r.south);
    world.physics.placeCharacter(id, p.x, p.y, p.z);
    return { kind: 'grindEnd', rail };
  }
  p.z = z;
  p.speed = speed;
  p.vz = speedGrid(-sign * speed);
  world.physics.placeCharacter(id, p.x, p.y, p.z);
  return undefined;
}
