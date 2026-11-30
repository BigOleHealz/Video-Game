import { PLAYER_RADIUS } from './physics';
import { TICK_HZ } from './constants';

/** Weapons a player carries. Damage is per hit; headshots multiply it. Times are in ticks. */
export interface WeaponDef {
  name: string;
  damage: number;
  headshot: number;
  /** Ticks between shots while the trigger is held. */
  interval: number;
  magazine: number;
  reloadTicks: number;
  range: number;
}

export const WEAPONS: readonly WeaponDef[] = [
  // Field carbine: 10 rounds a second, 5 body hits or 2 headshots to kill.
  { name: 'carbine', damage: 22, headshot: 2.5, interval: 3, magazine: 30, reloadTicks: Math.round(2.2 * TICK_HZ), range: 250 },
  // Police sidearm: slower and shorter, a little harder hitting.
  { name: 'sidearm', damage: 28, headshot: 2.2, interval: 7, magazine: 12, reloadTicks: Math.round(1.5 * TICK_HZ), range: 120 },
];

export const MAX_HEALTH = 100;
/** Health comes back after this long without being hit, at REGEN_PER_SECOND. */
export const REGEN_DELAY_TICKS = 5 * TICK_HZ;
export const REGEN_PER_SECOND = 12;
export const RESPAWN_TICKS = 4 * TICK_HZ;
/**
 * The server rewinds other players at most this far to match what a shooter saw (lag compensation): one second,
 * like Source's sv_maxunlag. A shot's view tick is the shooter's round trip, the client's interpolation delay and
 * however long the input waited in the server's queue; a slow client that sends inputs in bursts measured 15 to
 * 22 ticks on CI, and at 12 a fleeing pedestrian aimed at dead on was traced half a metre to a metre ahead.
 */
export const MAX_REWIND_TICKS = 30;
/** Damage that breaks a destructible wall chunk (about 14 carbine hits). */
export const CHUNK_HEALTH = 300;

/** Ticks a person hit by a car or blast (and surviving) stays on the ground before getting up. */
export const KNOCKDOWN_TICKS = Math.round(2.6 * TICK_HZ);
/** Deceleration (m/s^2) of a knocked-down body sliding along the ground. */
export const KNOCKBACK_DECEL = 7;
/** Share of a car's velocity a run-over survivor is thrown with. */
export const KNOCKBACK_CAR_FRACTION = 0.7;
/** Knockback speed (m/s) right at a blast's centre; it falls off linearly to the edge of BLAST_RADIUS. */
export const KNOCKBACK_BLAST_SPEED = 7;

/** A survivor within BLAST_RADIUS times this of a blast is knocked down. */
export const KNOCKDOWN_BLAST_FRACTION = 0.6;

/** Explosions: damage falls off linearly to zero at BLAST_RADIUS from the centre. */
export const BLAST_RADIUS = 9;
/** Damage to a person at the centre. Lethal within about 3.5 m. */
export const BLAST_PLAYER_DAMAGE = 165;
/** Damage to a vehicle at the centre, enough to set a neighbouring car alight. */
export const BLAST_VEHICLE_DAMAGE = 330;
/** Wall chunks within this distance of the centre are blown out. */
export const BLAST_CHUNK_RADIUS = 3.2;
/** A burning car caught in a blast goes up this many ticks later, so a row of cars ripples. */
export const CHAIN_DELAY_TICKS = 8;

/** The camera orbits a point over the right shoulder on foot, so the crosshair isn't hidden behind the head. */
export const AIM_HEIGHT = 1.5;
export const SHOULDER_OFFSET = 0.55;
export const CAMERA_DISTANCE = 5;

/** Body capsule (feet to neck) and head sphere, relative to the feet. Slightly generous, so you hit what you see. */
export const BODY_RADIUS = PLAYER_RADIUS + 0.05;
export const BODY_BOTTOM = BODY_RADIUS;
/** Top of the body segment: with the radius the body reaches the neck (about 1.45 m), below the head. */
export const BODY_TOP = 1.1;
export const HEAD_Y = 1.62;
export const HEAD_RADIUS = 0.14;

export interface Ray {
  ox: number;
  oy: number;
  oz: number;
  dx: number;
  dy: number;
  dz: number;
}

/**
 * The ray through the crosshair: it starts at the point the camera looks at (over the shoulder)
 * and runs along the camera's forward vector, so shots land where the crosshair is.
 */
export function aimRay(x: number, y: number, z: number, yaw: number, pitch: number): Ray {
  const cp = Math.cos(pitch);
  return {
    ox: x + Math.cos(yaw) * SHOULDER_OFFSET,
    oy: y + AIM_HEIGHT,
    oz: z - Math.sin(yaw) * SHOULDER_OFFSET,
    dx: -Math.sin(yaw) * cp,
    dy: Math.sin(pitch),
    dz: -Math.cos(yaw) * cp,
  };
}

/** Distance along a unit ray to a sphere, or null. */
export function raySphere(r: Ray, cx: number, cy: number, cz: number, radius: number): number | null {
  const lx = r.ox - cx;
  const ly = r.oy - cy;
  const lz = r.oz - cz;
  const b = lx * r.dx + ly * r.dy + lz * r.dz;
  const c = lx * lx + ly * ly + lz * lz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t >= 0) return t;
  return c <= 0 ? 0 : null;
}

/** Distance along a unit ray to an upright capsule (segment y0..y1 at x, z), or null. */
export function rayCapsule(r: Ray, x: number, y0: number, y1: number, z: number, radius: number): number | null {
  // Infinite cylinder first, then clamp to the segment and test the end caps.
  const ox = r.ox - x;
  const oz = r.oz - z;
  const a = r.dx * r.dx + r.dz * r.dz;
  let best: number | null = null;
  if (a > 1e-9) {
    const b = ox * r.dx + oz * r.dz;
    const c = ox * ox + oz * oz - radius * radius;
    const disc = b * b - a * c;
    if (disc >= 0) {
      const t = (-b - Math.sqrt(disc)) / a;
      const y = r.oy + r.dy * t;
      if (t >= 0 && y >= y0 && y <= y1) best = t;
      else if (c <= 0 && r.oy >= y0 && r.oy <= y1) best = 0;
    }
  }
  for (const cy of [y0, y1]) {
    const t = raySphere(r, x, cy, z, radius);
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best;
}

export interface Target {
  id: number;
  x: number;
  y: number;
  z: number;
}

export interface TargetHit {
  id: number;
  t: number;
  head: boolean;
}

/** The nearest player the ray hits within `max`, head before body when both are hit at once. */
export function traceTargets(r: Ray, targets: Iterable<Target>, max: number): TargetHit | null {
  let best: TargetHit | null = null;
  for (const p of targets) {
    const head = raySphere(r, p.x, p.y + HEAD_Y, p.z, HEAD_RADIUS);
    const body = rayCapsule(r, p.x, p.y + BODY_BOTTOM, p.y + BODY_TOP, p.z, BODY_RADIUS);
    const t = head !== null && (body === null || head <= body + 0.05) ? head : body;
    if (t === null || t > max) continue;
    if (!best || t < best.t) best = { id: p.id, t, head: t === head };
  }
  return best;
}
