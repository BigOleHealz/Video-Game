import { TICK_DT } from './constants';
import { aircraftSpec, airVelocity, isAircraft, noseVector } from './aircraft';
import { isTank } from './armor';
import { aimRay } from './combat';
import type { VehicleState } from './vehicle';
import { WING } from './wingsuit';
import { MoveMode } from './movement';

/**
 * The F-35's missiles lock on and home. Shared so the server's lock and steering and the pilot's HUD agree.
 *
 * The pilot holds the aim on a vehicle or aircraft: once it stays inside the seeker's cone for LOCK_TICKS the lock
 * is made, and a missile fired then turns after its target (with a lead on where it's going) at up to MISSILE_TURN,
 * bursting on contact or as it passes within MISSILE_FUSE. Fired with no lock, a missile flies straight as before.
 */

/** Furthest a lock reaches (m). */
export const LOCK_RANGE = 1400;
/** A target this far off the aim (rad) can be picked up... */
export const LOCK_CONE = 0.1;
/** ...and the lock holds while it stays inside this. */
export const LOCK_HOLD_CONE = 0.2;
/** The seeker looks no further than this off the nose (rad): nothing behind the jet locks. */
export const SEEKER_GIMBAL = 0.9;
/** Ticks the aim must stay on a target to lock it (about a second). */
export const LOCK_TICKS = Math.round(0.9 / TICK_DT);
/** How fast a homing missile can turn (rad/s): about a 145 m radius at 260 m/s, enough to run down a fighter. */
export const MISSILE_TURN = 1.8;
/** A homing missile bursts when it passes this close to its target (m), inside the blast's reach. */
export const MISSILE_FUSE = 4.5;
/** Police helicopters are lockable too: their ids are moved up past every vehicle id. */
export const HELI_TARGET = 0x10000;
/** Jet wing flyers with their turbines lit (jet-wing.ts): player ids moved up past the helicopters'. */
export const FLYER_TARGET = 0x18000;

/**
 * The shoulder-fired Stinger's seeker (combat.ts Weapon.Stinger). Aimed down (right-click) at an aircraft or a tank, it
 * locks after SHOULDER_LOCK_TICKS inside LOCK_CONE, as long as nothing solid or a smoke screen stands between (the
 * caller's `clear`). Its missile is slower than the jet's and turns tighter.
 */
export const SHOULDER_LOCK_RANGE = 1100;
/** A little longer to lock than the jet's radar-cued seeker (about 1.2 s). */
export const SHOULDER_LOCK_TICKS = Math.round(1.2 / TICK_DT);
/** How fast the Stinger's missile turns (rad/s): about an 80 m radius at 190 m/s, tighter than any aircraft here. */
export const STINGER_TURN = 2.4;

/** How a seeker locks: how far it reaches, how long the aim must hold, and what blocks its view (true = in view). */
export interface SeekerSpec {
  range?: number;
  ticks?: number;
  clear?: (t: LockTarget) => boolean;
}

/** Something a missile can lock: its id, the middle of its body, and its velocity (m/s) for the lead. */
export interface LockTarget {
  id: number;
  x: number;
  y: number;
  z: number;
  vx?: number;
  vy?: number;
  vz?: number;
}

/** A lock in progress or made: on what, and since which tick. */
export interface Lock {
  target: number;
  since: number;
}

interface Vec {
  x: number;
  y: number;
  z: number;
}

/** Angle (rad) between a unit direction and the line from `o` to `p`, and the distance; null at zero range. */
function offAxis(o: Vec, d: Vec, p: Vec): { angle: number; distance: number } | null {
  const x = p.x - o.x;
  const y = p.y - o.y;
  const z = p.z - o.z;
  const distance = Math.hypot(x, y, z);
  if (distance < 1e-6) return null;
  const c = (x * d.x + y * d.y + z * d.z) / distance;
  return { angle: Math.acos(Math.max(-1, Math.min(1, c))), distance };
}

/**
 * The target nearest the aim within `cone` (and the seeker's gimbal off the nose, and LOCK_RANGE), from an origin
 * along the unit aim `aim`, the jet's nose `nose`. Closest to the aim wins; `skip` (the jet itself) never locks.
 */
export function lockCandidate(origin: Vec, aim: Vec, nose: Vec, targets: Iterable<LockTarget>, skip: number, cone = LOCK_CONE, spec: SeekerSpec = {}): LockTarget | null {
  const range = spec.range ?? LOCK_RANGE;
  let best: LockTarget | null = null;
  let bestAngle = Infinity;
  for (const t of targets) {
    if (t.id === skip) continue;
    const a = offAxis(origin, aim, t);
    if (!a || a.distance > range || a.angle > cone || a.angle >= bestAngle) continue;
    const n = offAxis(origin, nose, t);
    if (!n || n.angle > SEEKER_GIMBAL) continue;
    if (spec.clear && !spec.clear(t)) continue;
    best = t;
    bestAngle = a.angle;
  }
  return best;
}

/**
 * The lock after this tick: an existing lock holds while its target stays inside LOCK_HOLD_CONE (and the gimbal and a
 * little past LOCK_RANGE); otherwise the aim picks up a new target inside LOCK_CONE, starting the count again. Pure.
 */
export function updateLock(lock: Lock | null, origin: Vec, aim: Vec, nose: Vec, targets: readonly LockTarget[], skip: number, tick: number, spec: SeekerSpec = {}): Lock | null {
  if (lock) {
    const t = targets.find((c) => c.id === lock.target);
    if (t) {
      const a = offAxis(origin, aim, t);
      const n = offAxis(origin, nose, t);
      if (a && n && a.angle <= LOCK_HOLD_CONE && n.angle <= SEEKER_GIMBAL && a.distance <= (spec.range ?? LOCK_RANGE) * 1.15 && (!spec.clear || spec.clear(t))) return lock;
    }
  }
  const c = lockCandidate(origin, aim, nose, targets, skip, LOCK_CONE, spec);
  return c ? { target: c.id, since: tick } : null;
}

/** Whether a lock has been held long enough to fire on (`ticks`: the seeker's, the jet's by default). */
export const isLocked = (lock: Lock | null, tick: number, ticks = LOCK_TICKS): boolean => !!lock && tick - lock.since >= ticks;

/** Share of the way from acquiring to locked, 0..1 (for the HUD's closing box and the growl's pitch). */
export const lockProgress = (lock: Lock | null, tick: number, ticks = LOCK_TICKS): number => (lock ? Math.max(0, Math.min(1, (tick - lock.since) / ticks)) : 0);

/**
 * A homing missile's direction after one step of `dt` seconds: turned from `dir` toward where the target will be when
 * the missile gets there (its velocity times the time to go, capped), by no more than MISSILE_TURN * dt. Pure.
 */
export function homeDirection(dir: Vec, at: Vec, target: LockTarget, speed: number, dt: number, turn = MISSILE_TURN): Vec {
  const range = Math.hypot(target.x - at.x, target.y - at.y, target.z - at.z);
  const lead = Math.min(3, range / Math.max(1, speed));
  const gx = target.x + (target.vx ?? 0) * lead - at.x;
  const gy = target.y + (target.vy ?? 0) * lead - at.y;
  const gz = target.z + (target.vz ?? 0) * lead - at.z;
  const g = Math.hypot(gx, gy, gz);
  if (g < 1e-6) return { x: dir.x, y: dir.y, z: dir.z };
  const wx = gx / g;
  const wy = gy / g;
  const wz = gz / g;
  const cos = Math.max(-1, Math.min(1, dir.x * wx + dir.y * wy + dir.z * wz));
  const angle = Math.acos(cos);
  const max = turn * dt;
  if (angle <= max) return { x: wx, y: wy, z: wz };
  // Turn by `max` in the plane of dir and the wanted direction (slerp by max / angle).
  const s = Math.sin(angle);
  if (s < 1e-6) {
    // Dead astern: turn about any perpendicular (up, unless flying straight up or down).
    const px = Math.abs(dir.y) < 0.9 ? -dir.z : 1;
    const pz = Math.abs(dir.y) < 0.9 ? dir.x : 0;
    const pl = Math.hypot(px, pz) || 1;
    const c = Math.cos(max);
    const sn = Math.sin(max);
    return normal({ x: dir.x * c + (px / pl) * sn, y: dir.y * c, z: dir.z * c + (pz / pl) * sn });
  }
  const a = Math.sin(angle - max) / s;
  const b = Math.sin(max) / s;
  return normal({ x: dir.x * a + wx * b, y: dir.y * a + wy * b, z: dir.z * a + wz * b });
}

function normal(v: Vec): Vec {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

/** How close a segment from `from` along unit `dir` for `length` passes to `p`, and where along it (m). */
export function closestApproach(from: Vec, dir: Vec, length: number, p: Vec): { distance: number; t: number } {
  const t = Math.max(0, Math.min(length, (p.x - from.x) * dir.x + (p.y - from.y) * dir.y + (p.z - from.z) * dir.z));
  return { distance: Math.hypot(from.x + dir.x * t - p.x, from.y + dir.y * t - p.y, from.z + dir.z * t - p.z), t };
}

/** Where a body's middle is over its origin (m): an aircraft's box centre, a car's or a boat's cabin. */
const BODY_MIDDLE = 1;

/**
 * Everything lockable: the vehicles still in one piece (cars, boats, tanks, aircraft), at their middles and moving
 * as they move, and the police helicopters (ids moved up by HELI_TARGET).
 */
export function lockTargets(vehicles: Iterable<Pick<VehicleState, 'id' | 'x' | 'y' | 'z' | 'yaw' | 'speed' | 'lateral' | 'vy' | 'model' | 'wrecked'>>, helis: Iterable<{ id: number; x: number; y: number; z: number; down?: boolean }> = []): LockTarget[] {
  const out: LockTarget[] = [];
  for (const v of vehicles) {
    if (v.wrecked) continue;
    const vel = airVelocity(v);
    out.push({ id: v.id, x: v.x, y: v.y + (isAircraft(v) ? aircraftSpec(v).centre : BODY_MIDDLE), z: v.z, vx: vel.x, vy: vel.y, vz: vel.z });
  }
  for (const h of helis) if (!h.down) out.push({ id: HELI_TARGET + h.id, x: h.x, y: h.y + 1.2, z: h.z });
  return out;
}

/** The seeker's frame for a pilot: from the jet's middle, along the camera's aim, and the jet's nose. */
export function seekerFrame(v: Pick<VehicleState, 'x' | 'y' | 'z' | 'yaw' | 'pitch' | 'model'>, yaw: number, pitch: number): { origin: Vec; aim: Vec; nose: Vec } {
  return { origin: { x: v.x, y: v.y + aircraftSpec(v).centre, z: v.z }, aim: noseVector(yaw, -pitch), nose: noseVector(v.yaw, v.pitch) };
}

/** What the Stinger can lock: aircraft (flying or parked), tanks, and the police helicopters. */
export const shoulderLockable = (v: Pick<VehicleState, 'model'>): boolean => isAircraft(v) || isTank(v);

/** The Stinger's targets: lockTargets narrowed to aircraft and tanks (and the police helicopters). */
export function shoulderTargets(vehicles: Iterable<Pick<VehicleState, 'id' | 'x' | 'y' | 'z' | 'yaw' | 'speed' | 'lateral' | 'vy' | 'model' | 'wrecked'>>, helis: Iterable<{ id: number; x: number; y: number; z: number; down?: boolean }> = []): LockTarget[] {
  const out: Pick<VehicleState, 'id' | 'x' | 'y' | 'z' | 'yaw' | 'speed' | 'lateral' | 'vy' | 'model' | 'wrecked'>[] = [];
  for (const v of vehicles) if (shoulderLockable(v)) out.push(v);
  return lockTargets(out, helis);
}

/**
 * The Stinger's seeker frame for someone at (x, y, z) aiming along (yaw, pitch): from over their shoulder (aimRay's
 * origin) along the aim. It has no airframe, so its "nose" is the aim itself.
 */
export function shoulderFrame(x: number, y: number, z: number, yaw: number, pitch: number, aimHeight: number): { origin: Vec; aim: Vec; nose: Vec } {
  const r = aimRay(x, y, z, yaw, pitch, aimHeight);
  const aim = { x: r.dx, y: r.dy, z: r.dz };
  return { origin: { x: r.ox, y: r.oy, z: r.oz }, aim, nose: aim };
}

/**
 * The warnings a vehicle's crew get (snapshot `threats`): someone's seeker is on it (Seek), someone has it locked (Lock),
 * or a homing missile is tracking it (Missile, with that missile's rocket id so the HUD can point at it).
 */
export const ThreatLevel = { Seek: 1, Lock: 2, Missile: 3 } as const;
export interface Threat {
  vehicle: number;
  level: number;
  /** The missile tracking it (rocket id), 0 when none. */
  rocket: number;
}
/** Most threats in one snapshot (a vehicle appears once, at its worst). */
export const MAX_THREATS = 32;

/** Adds a threat, keeping the worst one per vehicle (and the nearest missile's id once one is tracking it). */
export function addThreat(out: Threat[], vehicle: number, level: number, rocket = 0): void {
  const at = out.find((t) => t.vehicle === vehicle);
  if (!at) {
    if (out.length < MAX_THREATS) out.push({ vehicle, level, rocket });
    return;
  }
  if (level > at.level) {
    at.level = level;
    at.rocket = rocket;
  }
}

/** Someone who may be flying the jet wing, as the sim or the snapshot has them (keyed by player id). */
interface Flyer {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  vy?: number | undefined;
  mode?: number | undefined;
  side?: number | undefined;
  wingThrottle?: number | undefined;
  wingFuel?: number | undefined;
}

/**
 * Jet wing flyers a heat seeker can lock (the Stinger, the jets' missiles): only while the turbines burn, at the body's
 * middle and moving as it flies. With the turbines at idle or the tanks dry it's a glider, cold to a seeker.
 */
export function flyerTargets(players: Iterable<readonly [number, Flyer]>): LockTarget[] {
  const out: LockTarget[] = [];
  for (const [id, p] of players) {
    if (p.mode !== MoveMode.Fall || p.side !== WING || p.wingFuel === undefined || !(p.wingThrottle ?? 0)) continue;
    out.push({ id: FLYER_TARGET + id, x: p.x, y: p.y + 0.3, z: p.z, vx: p.vx, vy: p.vy ?? 0, vz: p.vz });
  }
  return out;
}
