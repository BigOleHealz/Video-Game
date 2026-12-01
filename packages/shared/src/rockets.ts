import { TICK_DT } from './constants';
import { BODY_RADIUS, HEAD_Y, type Target } from './combat';

/**
 * Rockets, shared so the server's flight and the client's drawing of it agree.
 *
 * A rocket flies dead straight at ROCKET_SPEED from where it was fired (no gravity, like the RPG it is). Its whole
 * path is a pure function of the launch (origin, direction, tick), so the wire carries only the launch and every
 * client places the rocket wherever its clock says without interpolating. The server sweeps each tick's segment
 * against the world, people and aircraft, and the first thing it meets sets it off.
 */

/** Metres a second: quick, but slow enough to see it go and to dodge one fired from far off. */
export const ROCKET_SPEED = 45;
/** A rocket that meets nothing bursts in the air after this long (300 m). */
export const ROCKET_LIFE_TICKS = Math.round(300 / ROCKET_SPEED / TICK_DT);

/** What fired it: the launcher's RPG, the Apache's rockets, or the F-35's missiles (unguided, fired along the nose). */
export const RocketKind = { Rpg: 0, Hydra: 1, Missile: 2 } as const;
/** Each kind's speed (m/s) and how far it flies before bursting in the air (m). Aircraft rockets outrun the aircraft. */
const KINDS: readonly { speed: number; range: number }[] = [
  { speed: ROCKET_SPEED, range: 300 },
  { speed: 160, range: 700 },
  { speed: 260, range: 1000 },
];
const kindOf = (r: Pick<Rocket, 'kind'>) => KINDS[r.kind ?? 0] ?? KINDS[0]!;
/** A rocket's speed (m/s). */
export const rocketSpeed = (r: Pick<Rocket, 'kind'>): number => kindOf(r).speed;
/** Ticks a rocket flies before it bursts in the air. */
export const rocketLifeTicks = (r: Pick<Rocket, 'kind'>): number => Math.round(kindOf(r).range / kindOf(r).speed / TICK_DT);
/** Most rockets in the air in one room at once: the oldest bursts early to make room. */
export const MAX_ROCKETS = 16;
/** A rocket leaves the tube this far ahead of the aim point over the shoulder (m). */
export const ROCKET_START = 0.7;
/** A rocket meets a person within this of its line (their body radius plus the warhead's). */
export const ROCKET_HIT_RADIUS = BODY_RADIUS + 0.1;

/** A rocket in the air: who fired it, where from, its unit direction, and the tick it left the tube. */
export interface Rocket {
  id: number;
  shooter: number;
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  tick: number;
  /** RocketKind; left out is the RPG. */
  kind?: number;
  /** Server only: the aircraft it was fired from, which its path doesn't meet. */
  vehicle?: number;
  /**
   * Server only: a homing missile's target (homing.ts lockTargets ids) and the tick it was fired. Each tick it turns,
   * its launch is moved up to where it is (origin, direction and tick), so the wire's launch always places it.
   */
  target?: number;
  born?: number;
}

/** The unit direction for a view yaw and pitch (forward is -Z at yaw 0, as aimRay). */
export function rocketDirection(yaw: number, pitch: number): { dx: number; dy: number; dz: number } {
  const cp = Math.cos(pitch);
  return { dx: -Math.sin(yaw) * cp, dy: Math.sin(pitch), dz: -Math.cos(yaw) * cp };
}

/** Distance flown `ticks` after launch (fractional ticks for drawing between them). */
export const rocketDistance = (ticks: number, kind = 0): number => Math.max(0, ticks) * TICK_DT * rocketSpeed({ kind });

/** Where a rocket is at `tick` (fractional for drawing). */
export function rocketAt(r: Rocket, tick: number, out: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 }): { x: number; y: number; z: number } {
  const d = rocketDistance(tick - r.tick, r.kind ?? 0);
  out.x = r.x + r.dx * d;
  out.y = r.y + r.dy * d;
  out.z = r.z + r.dz * d;
  return out;
}

/**
 * The nearest person whose body a segment of a rocket's path passes through: from `from` along the rocket's
 * direction for `length` metres. Bodies are upright segments from the feet to head height, fattened by
 * ROCKET_HIT_RADIUS. Returns the distance along the segment, or null.
 */
export function rocketMeetsPerson(r: Rocket, from: { x: number; y: number; z: number }, length: number, targets: Iterable<Target>, skip: number): { id: number; t: number } | null {
  let best: { id: number; t: number } | null = null;
  const h = Math.hypot(r.dx, r.dz);
  for (const p of targets) {
    if (p.id === skip) continue;
    // Closest approach of the path to the body's vertical axis, on the ground plane.
    const ox = p.x - from.x;
    const oz = p.z - from.z;
    let t = h > 1e-6 ? (ox * r.dx + oz * r.dz) / (h * h) : 0;
    t = Math.max(0, Math.min(length, t));
    const cx = from.x + r.dx * t - p.x;
    const cz = from.z + r.dz * t - p.z;
    if (cx * cx + cz * cz > ROCKET_HIT_RADIUS * ROCKET_HIT_RADIUS) continue;
    const y = from.y + r.dy * t;
    if (y < p.y - 0.1 || y > p.y + HEAD_Y + 0.2) continue;
    if (!best || t < best.t) best = { id: p.id, t };
  }
  return best;
}

