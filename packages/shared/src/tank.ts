import type { PhysicsWorld } from './physics';
import { coastSpeed, collide, settle, settleBody, type VehicleHooks, type VehicleState } from './vehicle';

/**
 * The tank's tracks and turret, ported from the old game's tank.js. The throttle chases a target speed along the
 * hull (ahead or astern) at a fixed rate and the brakes hold harder; the tracks turn the hull at a rate that eases
 * with speed, so it pivots on the spot when stopped. Tracks don't skid: a sideways shove scrubs off at once. It
 * meets the world through the car's sweep (vehicle.ts collide), so walls stop it, cars are pushed aside by its mass,
 * and it settles on ramps, decks and the seabed like a car.
 *
 * The turret turns toward where the driver looks at a slew rate and the gun elevates within its limits. Both are
 * relative to the hull, so they hold their aim through the hull's turns once caught up.
 */

/** The old tank's 7 m/s ahead felt like a crawl on this map's longer roads: 9 m/s (32 km/h). Astern 2.5 m/s as before. */
export const TANK_AHEAD = 9;
export const TANK_ASTERN = 2.5;
/** Throttle rate (m/s²) and the brakes against the direction of travel. */
export const TANK_ACCEL = 2.9;
export const TANK_BRAKE = 6;
/** Hull turn rate at full stick (rad/s) when stopped, the share it loses per m/s, and how fast the tracks respond (1/s). */
export const TANK_TURN = 1;
export const TANK_TURN_FADE = 0.035;
export const TANK_TURN_RESPONSE = 4;
/** Turret traverse (rad/s) and gun elevation rate (rad/s) and limits (rad). */
export const TURRET_RATE = 1.4;
export const GUN_RATE = 0.8;
export const GUN_MIN = -0.15;
export const GUN_MAX = 0.45;
/** A tracked hull scrubs off sideways motion (a blast's shove) this fast (1/s). */
const SCRUB = 8;
/**
 * The turret and gun, measured off the tank model (client armor-view.ts draws it in this frame): the turret ring's
 * centre sits this far behind the hull's centre and this high over the ground; the trunnions are this far ahead of
 * the ring along the turret's heading and this far over it; the barrel reaches this far past them.
 */
export const TURRET_RING_BACK = 0.085;
export const TURRET_RING_HEIGHT = 1.356;
export const TRUNNION_AHEAD = 1.47;
export const TRUNNION_UP = 0.376;
export const BARREL_LENGTH = 3.84;

/** The main gun reloads in this many ticks (2.5 s); the coax machine gun fires a round every this many (450 a minute). */
export const CANNON_RELOAD_TICKS = 75;
export const COAX_INTERVAL = 4;

export interface TankInput {
  throttle: number;
  steer: number;
  /** Where the driver looks: world yaw and pitch (rad). Left out, the turret stays where it is. */
  aimYaw?: number;
  aimPitch?: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** Moves `from` toward `to` by at most `step`. */
const toward = (from: number, to: number, step: number): number => from + clamp(to - from, -step, step);

/** One step of a tank. Mutates and returns `v`. */
export function stepTank(v: VehicleState, input: TankInput, dt: number, physics?: PhysicsWorld, hooks?: VehicleHooks): VehicleState {
  const throttle = clamp(input.throttle, -1, 1);
  const steer = clamp(input.steer, -1, 1);
  const yaw0 = v.yaw;
  const [x0, z0] = [v.x, v.z];
  const wx0 = -Math.sin(yaw0) * v.speed + Math.cos(yaw0) * v.lateral;
  const wz0 = -Math.cos(yaw0) * v.speed - Math.sin(yaw0) * v.lateral;
  const powered = v.fuel !== 0 && v.vy === undefined && !v.sinking;
  const target = throttle * (throttle < 0 ? TANK_ASTERN : TANK_AHEAD);
  if (powered && throttle) {
    const rate = throttle * v.speed >= 0 ? TANK_ACCEL : TANK_BRAKE;
    v.speed = toward(v.speed, target, rate * dt);
  } else if (throttle && throttle * v.speed < 0) v.speed = toward(v.speed, 0, TANK_BRAKE * dt);
  else v.speed = coastSpeed(v.speed, dt * 3);
  if (Math.abs(v.speed) < 0.01 && !throttle) v.speed = 0;
  // The tracks need power to pivot; on cutoff they lock together.
  const want = powered ? steer * (TANK_TURN - TANK_TURN_FADE * Math.abs(v.speed)) : 0;
  v.spin += (want - v.spin) * (1 - Math.exp(-TANK_TURN_RESPONSE * dt));
  if (Math.abs(v.spin) < 1e-3 && !steer) v.spin = 0;
  v.lateral *= Math.exp(-SCRUB * dt);
  if (Math.abs(v.lateral) < 0.01) v.lateral = 0;
  v.steer = steer;
  v.yaw = wrap(v.yaw - v.spin * dt);
  const dx = (-Math.sin(v.yaw) * v.speed + Math.cos(v.yaw) * v.lateral) * dt;
  const dz = (-Math.cos(v.yaw) * v.speed - Math.sin(v.yaw) * v.lateral) * dt;
  if (physics && (v.yaw !== yaw0 || dx * dx + dz * dz > 1e-12)) collide(v, yaw0, dx, dz, dt, physics, hooks);
  else if (!physics) {
    v.x += dx;
    v.z += dz;
  }
  // The turret catches up with the driver's view.
  if (input.aimYaw !== undefined) {
    const turret = v.turret ?? 0;
    const off = wrap(input.aimYaw - v.yaw - turret);
    v.turret = wrap(turret + clamp(off, -TURRET_RATE * dt, TURRET_RATE * dt));
  }
  if (input.aimPitch !== undefined) v.gun = toward(v.gun ?? 0, clamp(input.aimPitch, GUN_MIN, GUN_MAX), GUN_RATE * dt);
  settleBody(v, wx0, wz0, yaw0, dt);
  if (physics) settle(v, physics, dt, x0, z0, hooks);
  return v;
}

/** The gun's world aim: yaw and pitch. */
export function gunAim(v: Pick<VehicleState, 'yaw' | 'turret' | 'gun'>): { yaw: number; pitch: number } {
  return { yaw: wrap(v.yaw + (v.turret ?? 0)), pitch: v.gun ?? 0 };
}

/** The trunnions: the point the barrel turns about (world; `y` is the hull's ground point). They swing round with the turret. */
export function gunPivot(v: Pick<VehicleState, 'x' | 'y' | 'z' | 'yaw' | 'turret'>): { x: number; y: number; z: number } {
  const t = v.yaw + (v.turret ?? 0);
  return {
    x: v.x + Math.sin(v.yaw) * TURRET_RING_BACK - Math.sin(t) * TRUNNION_AHEAD,
    y: v.y + TURRET_RING_HEIGHT + TRUNNION_UP,
    z: v.z + Math.cos(v.yaw) * TURRET_RING_BACK - Math.cos(t) * TRUNNION_AHEAD,
  };
}

/** The muzzle and the barrel's unit direction. */
export function tankMuzzle(v: Pick<VehicleState, 'x' | 'y' | 'z' | 'yaw' | 'turret' | 'gun'>): { x: number; y: number; z: number; dx: number; dy: number; dz: number } {
  const p = gunPivot(v);
  const { yaw, pitch } = gunAim(v);
  const c = Math.cos(pitch);
  const dx = -Math.sin(yaw) * c;
  const dy = Math.sin(pitch);
  const dz = -Math.cos(yaw) * c;
  return { x: p.x + dx * BARREL_LENGTH, y: p.y + dy * BARREL_LENGTH, z: p.z + dz * BARREL_LENGTH, dx, dy, dz };
}

/** Where the coax machine gun's rounds leave: beside the main gun, a little right of it. */
export function coaxMuzzle(v: Pick<VehicleState, 'x' | 'y' | 'z' | 'yaw' | 'turret' | 'gun'>): { x: number; y: number; z: number; dx: number; dy: number; dz: number } {
  const m = tankMuzzle(v);
  const p = gunPivot(v);
  const { yaw } = gunAim(v);
  // Right of the barrel (vehicle.ts: right is (cos, -sin)), 2 m out from the trunnions.
  return { x: p.x + m.dx * 2 + Math.cos(yaw) * 0.45, y: p.y + m.dy * 2 + 0.05, z: p.z + m.dz * 2 - Math.sin(yaw) * 0.45, dx: m.dx, dy: m.dy, dz: m.dz };
}
