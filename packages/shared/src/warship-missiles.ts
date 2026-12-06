import { TICK_DT } from './constants';
import { WATER_LEVEL } from './water';
import { homeDirection } from './homing';
import type { VehicleState } from './vehicle';
import { VehicleModel } from './boat';
import { LAND_MISSILE_SPEED, TORPEDO_SPEED } from './warship-guns';

/**
 * The destroyer's missile station (docs/PLAN.md "Warship", phase 4): the combat information centre, under armour.
 *
 * One station fires three things, switched with the reload control (R, or RELOAD on a phone; Q moves between stations):
 * - the land attack missile: aimed at a point on the ground or the sea (where the view's line meets it, out to 2.5 km).
 *   It boosts straight up out of its vertical launch cell, turns over, cruises 30 m over the ground and dives onto the
 *   point. It hits like a HIMARS rocket (a big hole, never a whole building) and the Phalanx or a Stinger can stop it.
 * - the anti-air missile: locks the way the jet's seeker does (hold the aim on an aircraft) and homes on it. Flares
 *   decoy it.
 * - the torpedo: dropped from the triple tube on the side facing the aim, it runs 4 m under at 20 m/s and homes on the
 *   nearest hull in a 40-degree cone once within 300 m. It goes off under a hull or on the seabed.
 *
 * Missiles and torpedoes come back at her anchorage: stopped within REARM_RADIUS of it for REARM_TICKS.
 */

/** A point or a direction in the world. */
export interface MissileVec {
  x: number;
  y: number;
  z: number;
}

/** The missile station's seat (after the wings, so the other stations keep their numbers: key 8 on a keyboard). */
export const MISSILE_SEAT = 7;
export const isMissileStation = (v: Pick<VehicleState, 'model'> | undefined, seat: number | undefined): boolean => v?.model === VehicleModel.Destroyer && seat === MISSILE_SEAT;

/** What the missile station has up: land attack, anti-air or torpedo. */
export const MissileMode = { Land: 0, Air: 1, Torpedo: 2 } as const;
export type MissileMode = (typeof MissileMode)[keyof typeof MissileMode];
export const MISSILE_MODES = 3;

/** Rounds per sortie and the shortest gap between two (ticks), by mode. */
export const MAGAZINE: readonly { rounds: number; interval: number }[] = [
  { rounds: 4, interval: Math.round(20 / TICK_DT) },
  { rounds: 8, interval: Math.round(4 / TICK_DT) },
  { rounds: 6, interval: Math.round(10 / TICK_DT) },
];

/** The land attack missile reaches 2.5 km; the anti-air missile locks out to 3 km; a torpedo is aimed out to 1.5 km. */
export const LAND_MISSILE_RANGE = 2500;
export const AIR_MISSILE_LOCK_RANGE = 3000;
/** Stopped within this of her anchorage (m) for REARM_TICKS, she takes on missiles and torpedoes again. */
export const REARM_RADIUS = 100;
export const REARM_TICKS = Math.round(60 / TICK_DT);
/** "Stopped": slower than this (m/s). */
export const REARM_SPEED = 0.6;

/** The forward and aft vertical launch cells and the torpedo tubes (hull frame: x right, y up from the waterline, z aft). */
export const FORWARD_CELLS: readonly [number, number, number] = [0, 8.4, -40];
export const AFT_CELLS: readonly [number, number, number] = [0, 9.2, 40];
export const TORPEDO_TUBE: readonly [number, number, number] = [6.2, 7.6, 14];

/** The land attack missile: straight up out of the cell this long, then turning (rad/s) to cruise this high (m) over what's under it. */
export const BOOST_TICKS = Math.round(1.4 / TICK_DT);
export const LAND_MISSILE_TURN = 1.1;
export const CRUISE_HEIGHT = 30;
/** Within this (m, level distance) of the target it pushes over into the dive. */
export const DIVE_DISTANCE = 140;
/** The torpedo runs this far under the surface (m), turns this fast (rad/s), and homes in this cone (half angle) inside this range (m). */
export const TORPEDO_DEPTH = 4;
export const TORPEDO_TURN = 0.7;
export const TORPEDO_CONE = (20 * Math.PI) / 180;
export const TORPEDO_SEEK = 300;
/** A torpedo goes off when it passes under a hull with this much to spare either side (m). */
export const TORPEDO_FUSE = 1.5;
/** A torpedo hit on the destroyer counts as this many rocket hits (BLAST_VEHICLE_DAMAGE each). */
export const TORPEDO_SHIP_HITS = 3;

/** A ship's missile magazine: rounds left by mode, the tick each mode can next fire, and how long she's been stopped at her buoy. */
export interface Magazine {
  rounds: number[];
  next: number[];
  rearm: number;
}
export const newMagazine = (): Magazine => ({ rounds: MAGAZINE.map((m) => m.rounds), next: MAGAZINE.map(() => 0), rearm: 0 });

/** Whether the mode can fire at `tick`: a round left and its gap since the last passed. */
export const magazineReady = (m: Magazine, mode: number, tick: number): boolean => (m.rounds[mode] ?? 0) > 0 && tick >= (m.next[mode] ?? 0);

/** Takes one round of `mode` out at `tick`. */
export function magazineFire(m: Magazine, mode: number, tick: number): void {
  m.rounds[mode] = Math.max(0, (m.rounds[mode] ?? 0) - 1);
  m.next[mode] = tick + MAGAZINE[mode]!.interval;
}

/**
 * One tick of re-arming: stopped within REARM_RADIUS of `anchorage`, the count goes up, and at REARM_TICKS the magazine
 * is full again. Moving off or away starts it over. Returns whether it just filled.
 */
export function stepRearm(m: Magazine, v: Pick<VehicleState, 'x' | 'z' | 'speed'>, anchorage: { x: number; z: number }): boolean {
  const full = m.rounds.every((r, i) => r >= MAGAZINE[i]!.rounds);
  if (full || Math.hypot(v.x - anchorage.x, v.z - anchorage.z) > REARM_RADIUS || Math.abs(v.speed) > REARM_SPEED) {
    m.rearm = 0;
    return false;
  }
  if (++m.rearm < REARM_TICKS) return false;
  m.rounds = MAGAZINE.map((k) => k.rounds);
  m.rearm = 0;
  return true;
}

/** A point on the ship (hull frame) in the world. */
export function shipPoint(v: Pick<VehicleState, 'x' | 'y' | 'z' | 'yaw'>, p: readonly [number, number, number]): MissileVec {
  const c = Math.cos(v.yaw);
  const s = Math.sin(v.yaw);
  return { x: v.x + p[0] * c + p[2] * s, y: (v.y ?? WATER_LEVEL) + p[1], z: v.z - p[0] * s + p[2] * c };
}

/** The station's eye: high over her mast (its top is about 48 m up) so it never fills the view, where its view and its land attack aim ray start. */
export const STATION_EYE: readonly [number, number, number] = [0, 54, -10];

/**
 * Where the view's line from `eye` along `dir` first meets the world: whatever `cast` hits (buildings, hulls; a distance
 * or null) or the ground or sea (`ground`, the surface height at x, z, never under the water), out to `max`. Null if it
 * meets nothing (up into the sky, or past the range).
 */
export function aimPoint(eye: MissileVec, dir: MissileVec, ground: (x: number, z: number) => number, max: number, cast?: (o: MissileVec, d: MissileVec, max: number) => number | null): MissileVec | null {
  let reach = max;
  const hit = cast?.(eye, dir, max);
  if (hit !== null && hit !== undefined) reach = hit;
  const surface = (t: number): number => {
    const x = eye.x + dir.x * t;
    const z = eye.z + dir.z * t;
    return eye.y + dir.y * t - Math.max(WATER_LEVEL, ground(x, z));
  };
  // Marched in 8 m steps, then halved down to a few centimetres where it crosses the surface.
  let prev = 0;
  for (let t = 8; t <= reach + 8; t += 8) {
    const at = Math.min(t, reach);
    if (surface(at) <= 0) {
      let lo = prev;
      let hi = at;
      for (let k = 0; k < 10; k++) {
        const mid = (lo + hi) / 2;
        if (surface(mid) <= 0) hi = mid;
        else lo = mid;
      }
      return { x: eye.x + dir.x * hi, y: eye.y + dir.y * hi, z: eye.z + dir.z * hi };
    }
    prev = at;
    if (at >= reach) break;
  }
  return hit !== null && hit !== undefined ? { x: eye.x + dir.x * reach, y: eye.y + dir.y * reach, z: eye.z + dir.z * reach } : null;
}

/**
 * The land attack missile's direction after one more tick, `elapsed` ticks after launch: straight up out of the cell
 * for BOOST_TICKS, then turning toward a line CRUISE_HEIGHT over the ground 80 m ahead and on to the target, and inside
 * DIVE_DISTANCE straight down onto it. `ground` gives the surface height (the sea's over water).
 */
export function cruiseDirection(dir: MissileVec, at: MissileVec, goal: MissileVec, elapsed: number, ground: (x: number, z: number) => number): MissileVec {
  if (elapsed < BOOST_TICKS) return dir;
  const gx = goal.x - at.x;
  const gz = goal.z - at.z;
  const level = Math.hypot(gx, gz);
  let want: MissileVec;
  if (level < DIVE_DISTANCE) want = { x: goal.x, y: goal.y, z: goal.z };
  else {
    const ux = gx / level;
    const uz = gz / level;
    const aheadX = at.x + ux * 80;
    const aheadZ = at.z + uz * 80;
    const cruise = Math.max(WATER_LEVEL, ground(aheadX, aheadZ), ground(at.x, at.z)) + CRUISE_HEIGHT;
    want = { x: aheadX, y: cruise, z: aheadZ };
  }
  return homeDirection(dir, at, { id: 0, ...want }, LAND_MISSILE_SPEED, TICK_DT, LAND_MISSILE_TURN);
}

/** A hull a torpedo can go for: its id, middle, heading, half sizes and how deep it sits (its y). */
export interface TorpedoTarget {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  halfWidth: number;
  halfLength: number;
}

/** The nearest hull inside the torpedo's cone ahead (level), within TORPEDO_SEEK, or null. */
export function torpedoSeek(at: MissileVec, dir: MissileVec, hulls: Iterable<TorpedoTarget>): TorpedoTarget | null {
  const h = Math.hypot(dir.x, dir.z) || 1;
  const fx = dir.x / h;
  const fz = dir.z / h;
  let best: TorpedoTarget | null = null;
  let bestD = TORPEDO_SEEK;
  for (const t of hulls) {
    const dx = t.x - at.x;
    const dz = t.z - at.z;
    const d = Math.hypot(dx, dz);
    if (d > bestD || d < 1e-6) continue;
    if ((dx * fx + dz * fz) / d < Math.cos(TORPEDO_CONE)) continue;
    best = t;
    bestD = d;
  }
  return best;
}

/**
 * The torpedo's direction after one more tick: turning (TORPEDO_TURN) to run level at TORPEDO_DEPTH under the surface (or
 * at a submerged target's depth), on its heading, or after `target` once it has one.
 */
export function torpedoDirection(dir: MissileVec, at: MissileVec, target: TorpedoTarget | null): MissileVec {
  const h = Math.hypot(dir.x, dir.z) || 1;
  const depth = target && target.y < WATER_LEVEL - TORPEDO_DEPTH ? target.y : WATER_LEVEL - TORPEDO_DEPTH;
  const want = target ? { x: target.x, y: depth, z: target.z } : { x: at.x + (dir.x / h) * 40, y: depth, z: at.z + (dir.z / h) * 40 };
  // Level ahead of where it means to be: it closes the depth over 40 m rather than diving at the hull.
  const lx = want.x - at.x;
  const lz = want.z - at.z;
  const l = Math.hypot(lx, lz) || 1;
  const lead = Math.min(l, 40);
  return homeDirection(dir, at, { id: 0, x: at.x + (lx / l) * lead, y: depth, z: at.z + (lz / l) * lead }, TORPEDO_SPEED, TICK_DT, TORPEDO_TURN);
}

/** Whether a torpedo at `at` is under (or in) a hull: inside its footprint, with TORPEDO_FUSE to spare. */
export function underHull(at: MissileVec, t: TorpedoTarget): boolean {
  const dx = at.x - t.x;
  const dz = at.z - t.z;
  const c = Math.cos(t.yaw);
  const s = Math.sin(t.yaw);
  // Into the hull frame (x right, z aft).
  const across = dx * c - dz * s;
  const along = dx * s + dz * c;
  return Math.abs(across) <= t.halfWidth + TORPEDO_FUSE && Math.abs(along) <= t.halfLength + TORPEDO_FUSE && at.y > t.y - 8;
}

/** Which tube a torpedo leaves (+1 starboard, -1 port): the side facing the aim's world yaw. */
export function tubeSide(shipYaw: number, aimYaw: number): number {
  return Math.sin(aimYaw - shipYaw) > 0 ? -1 : 1;
}

/** The launch of each mode's round: where it leaves the ship and its first direction. */
export function missileLaunch(v: Pick<VehicleState, 'x' | 'y' | 'z' | 'yaw'>, mode: number, aimYaw: number): { at: MissileVec; dir: MissileVec } {
  if (mode === MissileMode.Torpedo) {
    const side = tubeSide(v.yaw, aimYaw);
    const at = shipPoint(v, [TORPEDO_TUBE[0] * side, TORPEDO_TUBE[1], TORPEDO_TUBE[2]]);
    // Out over the side and down into the water, toward the aim.
    const dx = -Math.sin(aimYaw);
    const dz = -Math.cos(aimYaw);
    const l = Math.hypot(dx, 0.6, dz);
    return { at, dir: { x: dx / l, y: -0.6 / l, z: dz / l } };
  }
  return { at: shipPoint(v, mode === MissileMode.Land ? FORWARD_CELLS : AFT_CELLS), dir: { x: 0, y: 1, z: 0 } };
}

/** The anti-air missile leaves its cell straight up too, but turns after its target at once (homing.ts MISSILE_TURN). */
export const AIR_MISSILE_TURN = 2.2;
/** For the HUD: the mode's short name. */
export const MISSILE_MODE_NAMES = ['LAND ATTACK', 'ANTI-AIR', 'TORPEDO'] as const;
