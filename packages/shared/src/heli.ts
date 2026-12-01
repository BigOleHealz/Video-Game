/**
 * The police helicopter: an MH-6 that comes out for suspects at HELI_STARS or more, circles them
 * with a searchlight, keeps the police in contact while it can see them, and carries a marksman.
 * It flies a simple kinematic model (no aerodynamics): velocity eases towards a wanted velocity at a
 * capped acceleration, and the body pitches into its acceleration and banks into its turns, so the
 * same few numbers on the wire draw a convincing machine. Deterministic for a given input.
 */
import type { Footprint } from './world/block';

/** Stars at which a helicopter is sent after a suspect. */
export const HELI_STARS = 4;
/** Helicopters in the air at once, city-wide. */
export const MAX_HELIS = 2;
/** Helicopter ids: clear of patrol boats (0xE800..0xE810) and officers (0xF000 up). */
export const HELI_ID_BASE = 0xe900;
export const HELI_ID_END = 0xe908;
/** Hit points. A carbine magazine (30 x 22) brings one down with some to spare; a sidearm takes three. */
export const HELI_HEALTH = 500;
/** Height it holds above the ground, and above any roof within ROOF_CLEARANCE_RADIUS (m). */
export const HELI_CRUISE_ALT = 34;
export const HELI_ROOF_CLEARANCE = 14;
const ROOF_CLEARANCE_RADIUS = 30;
/** Circles a suspect it can see at this radius (m), at this speed (m/s). */
export const HELI_ORBIT_RADIUS = 24;
export const HELI_ORBIT_SPEED = 9;
/** Top speed in transit (m/s), and the acceleration limit (m/s²) horizontally and vertically. */
export const HELI_SPEED = 30;
const ACCEL = 7;
const CLIMB_ACCEL = 4;
const CLIMB_SPEED = 8;
/** How hard the orbit pulls back onto its circle (m/s per metre off it). */
const ORBIT_PULL = 0.5;
/** Turn rate limit for the nose (rad/s). */
const YAW_RATE = 1.4;
/** Body attitude per m/s² of acceleration (rad), capped, and how fast it eases there (1/s). */
const TILT_PER_ACCEL = 0.06;
const MAX_TILT = 0.35;
const TILT_EASE = 4;
/** It sees a suspect within this range (m) with a clear line. */
export const HELI_SIGHT = 150;
/** The marksman fires within this range (m), first after this long in sight (ticks), then on a cooldown by stars. */
export const HELI_FIRE_RANGE = 70;
export const HELI_FIRST_SHOT_TICKS = 90;
export const heliShotCooldown = (stars: number): number => (stars >= 5 ? 55 : 75);
/** The marksman is good but shooting from a moving aircraft: this much damage a hit. */
export const heliShotDamage = (stars: number): number => 4 + stars;
/** The fuselage as a hit sphere: centre this far above the origin (the skids), this radius. */
export const HELI_HIT_Y = 1.3;
export const HELI_HIT_RADIUS = 2.2;
/** A downed helicopter falls (spinning) until it hits the ground, then burns this long before it's cleared (ticks). */
export const HELI_WRECK_TICKS = 20 * 30;
export const HELI_FALL_SPIN = 2.6;
const GRAVITY = 9.8;

export interface HeliSnapshot {
  id: number;
  x: number;
  y: number;
  z: number;
  /** 0 faces -Z; positive turns toward -X (as vehicles). */
  yaw: number;
  /** Nose down positive, roof to the right positive (rad). */
  pitch: number;
  roll: number;
  /** 0..HELI_HEALTH. */
  health: number;
  /** The suspect the searchlight is on, 0 for none. */
  light: number;
  /** Shot down: falling or burning on the ground. */
  down: boolean;
}

export interface HeliState extends HeliSnapshot {
  vx: number;
  vy: number;
  vz: number;
}

export const isHeli = (id: number): boolean => id >= HELI_ID_BASE && id < HELI_ID_END;

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** The yaw that faces from (x, z) towards (tx, tz). */
export const yawTowards = (x: number, z: number, tx: number, tz: number): number => Math.atan2(-(tx - x), -(tz - z));

/** Height to fly at over (x, z): the cruise height, or higher over tall roofs nearby. */
export function heliAltitude(buildings: readonly Footprint[], x: number, z: number): number {
  let roof = 0;
  for (const b of buildings) {
    const dx = Math.max(0, Math.abs(x - b.x) - b.w / 2);
    const dz = Math.max(0, Math.abs(z - b.z) - b.d / 2);
    if (dx * dx + dz * dz < ROOF_CLEARANCE_RADIUS * ROOF_CLEARANCE_RADIUS && b.h > roof) roof = b.h;
  }
  return Math.max(HELI_CRUISE_ALT, roof + HELI_ROOF_CLEARANCE);
}

/**
 * The velocity (m/s) that circles (cx, cz) at `radius`: `speed` along the circle plus a pull onto it
 * that grows with the distance off it, so the path settles onto the circle from anywhere (far out,
 * the pull dominates and it flies straight in). `cvx, cvz` is the centre's own velocity (a car
 * being followed), added so the circle moves with it. Capped at HELI_SPEED.
 */
export function orbitVelocity(x: number, z: number, cx: number, cz: number, radius: number, speed: number, cvx = 0, cvz = 0): { vx: number; vz: number } {
  const dx = x - cx;
  const dz = z - cz;
  const d = Math.hypot(dx, dz);
  const rx = d > 1e-3 ? dx / d : 1;
  const rz = d > 1e-3 ? dz / d : 0;
  // Tangent (anticlockwise seen from above with +X east and +Z south), faded in near the circle.
  const off = d - radius;
  const along = speed * clamp(1 - Math.abs(off) / (radius * 2), 0, 1);
  const pull = -clamp(off * ORBIT_PULL, -HELI_SPEED, HELI_SPEED);
  let vx = -rz * along + rx * pull + cvx;
  let vz = rx * along + rz * pull + cvz;
  const v = Math.hypot(vx, vz);
  if (v > HELI_SPEED) {
    vx *= HELI_SPEED / v;
    vz *= HELI_SPEED / v;
  }
  return { vx, vz };
}

/**
 * One tick of flight at the wanted horizontal velocity (wvx, wvz), climbing or descending to `gy`.
 * Acceleration is capped, so changes of course take time. The nose turns to `face` when given (the
 * searchlight towards a suspect), else along the way it is going.
 */
export function flyVelocity(h: HeliState, wvx: number, wvz: number, gy: number, dt: number, face?: number): void {
  let ax = (wvx - h.vx) / dt;
  let az = (wvz - h.vz) / dt;
  const a = Math.hypot(ax, az);
  if (a > ACCEL) {
    ax *= ACCEL / a;
    az *= ACCEL / a;
  }
  h.vx += ax * dt;
  h.vz += az * dt;
  const wy = clamp((gy - h.y) * 0.8, -CLIMB_SPEED, CLIMB_SPEED);
  h.vy += clamp((wy - h.vy) / dt, -CLIMB_ACCEL, CLIMB_ACCEL) * dt;
  h.x += h.vx * dt;
  h.y += h.vy * dt;
  h.z += h.vz * dt;

  const moving = Math.hypot(h.vx, h.vz);
  const heading = face ?? (moving > 2 ? Math.atan2(-h.vx, -h.vz) : h.yaw);
  h.yaw = wrap(h.yaw + clamp(wrap(heading - h.yaw), -YAW_RATE * dt, YAW_RATE * dt));
  // Attitude from acceleration in the body frame: forward acceleration dips the nose, sideways banks.
  const fx = -Math.sin(h.yaw);
  const fz = -Math.cos(h.yaw);
  const along = ax * fx + az * fz;
  const across = ax * -fz + az * fx;
  const pitchTo = clamp(along * TILT_PER_ACCEL, -MAX_TILT, MAX_TILT);
  const rollTo = clamp(across * TILT_PER_ACCEL, -MAX_TILT, MAX_TILT);
  const k = Math.min(1, TILT_EASE * dt);
  h.pitch += (pitchTo - h.pitch) * k;
  h.roll += (rollTo - h.roll) * k;
}

/** One tick of flight to (gx, gy, gz) at up to `speed` (m/s), slowing to arrive. */
export function flyTowards(h: HeliState, gx: number, gy: number, gz: number, speed: number, dt: number, face?: number): void {
  const dx = gx - h.x;
  const dz = gz - h.z;
  const d = Math.hypot(dx, dz);
  // Slow down to arrive: v² = 2 a s.
  const want = Math.min(speed, Math.sqrt(2 * ACCEL * 0.8 * d));
  flyVelocity(h, d > 1e-3 ? (dx / d) * want : 0, d > 1e-3 ? (dz / d) * want : 0, gy, dt, face);
}

/**
 * One tick of a shot-down helicopter's fall: it keeps some way on, spins, and drops. True once down on `floor` (the
 * ground, or the sea's surface).
 */
export function fall(h: HeliState, dt: number, floor = 0): boolean {
  if (h.y <= floor) return true;
  h.vx *= 1 - 0.3 * dt;
  h.vz *= 1 - 0.3 * dt;
  h.vy -= GRAVITY * 0.6 * dt;
  h.x += h.vx * dt;
  h.y = Math.max(floor, h.y + h.vy * dt);
  h.z += h.vz * dt;
  h.yaw = wrap(h.yaw + HELI_FALL_SPIN * dt);
  h.roll += (0.3 - h.roll) * Math.min(1, dt);
  return h.y <= floor;
}

/** A downed helicopter in the sea: it wallows while it fills (m/s, to this far under), then goes down nose first. */
const HELI_SETTLE_RATE = 0.2;
const HELI_SETTLE_DEPTH = 0.6;
const HELI_SINK_RATE = 0.7;
/** How far under the surface (m) it sinks to, short of a shallower seabed. */
export const HELI_SINK_DEPTH = 10;

/** One tick of a downed helicopter sinking from `surface` to `floor` (the seabed under it), leaning over as it goes. */
export function sinkHeli(h: HeliState, dt: number, surface: number, floor: number): void {
  const bottom = Math.max(floor, surface - HELI_SINK_DEPTH);
  const rate = h.y > surface - HELI_SETTLE_DEPTH ? HELI_SETTLE_RATE : HELI_SINK_RATE;
  h.y = Math.max(bottom, h.y - rate * dt);
  h.vx = h.vz = 0;
  h.vy = h.y > bottom ? -rate : 0;
  h.pitch += (0.35 - h.pitch) * Math.min(1, 0.25 * dt);
  h.roll += (0.55 - h.roll) * Math.min(1, 0.25 * dt);
}

export function createHeli(id: number, x: number, y: number, z: number, yaw: number): HeliState {
  return { id, x, y, z, yaw, pitch: 0, roll: 0, health: HELI_HEALTH, light: 0, down: false, vx: 0, vy: 0, vz: 0 };
}

export function heliSnapshot(h: HeliState): HeliSnapshot {
  return { id: h.id, x: h.x, y: h.y, z: h.z, yaw: h.yaw, pitch: h.pitch, roll: h.roll, health: h.health, light: h.light, down: h.down };
}
