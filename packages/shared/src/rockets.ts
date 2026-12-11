import { TICK_DT } from './constants';
import { aimRay, BODY_RADIUS, HEAD_Y, type Target } from './combat';
import { ballisticAt, isMortar, MORTAR_CHARGES, MORTAR_KIND, MORTAR_LIFE_TICKS } from './mortar';
import { HIMARS_KIND, HIMARS_LIFE_TICKS, HIMARS_SPEEDS, isHimarsRocket } from './himars';
import { AIR_MISSILE_KIND, AIR_MISSILE_LIFE_TICKS, AIR_MISSILE_SPEED, isNavalShell, LAND_MISSILE_KIND, LAND_MISSILE_LIFE_TICKS, LAND_MISSILE_SPEED, NAVAL_SHELL_KIND, NAVAL_SHELL_LIFE_TICKS, NAVAL_SHELL_SPEED, TORPEDO_KIND, TORPEDO_LIFE_TICKS, TORPEDO_SPEED } from './warship-guns';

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
/** Most rockets in the air in one room at once: the oldest bursts early to make room. */
export const MAX_ROCKETS = 16;
/** A rocket leaves the tube this far ahead of the aim point over the shoulder (m). */
export const ROCKET_START = 0.7;
/** A rocket meets a person within this of its line (their body radius plus the warhead's). */
export const ROCKET_HIT_RADIUS = BODY_RADIUS + 0.1;

/**
 * What flew: an RPG rocket, a tank's main-gun shell (tank.ts), the Apache's Hydra rockets, the F-35's missiles
 * (aircraft.ts; homing when locked), the shoulder-fired Stinger's missile (homing.ts) or a mortar shell (mortar.ts: Mortar
 * is its lightest charge, and the heavier charges take the next kinds; a shell falls on a ballistic arc), or a HIMARS
 * rocket (himars.ts: Himars is its short motor, the long motor the next kind; it falls on the same arc), or a
 * cannonball from one of Fort Boomer's guns (world/fort-guns.ts: on the same arc). One byte on the wire.
 */
/** A fort gun's cannonball (Fort Boomer, world/fort-guns.ts): the kind after the torpedo's. */
const CANNONBALL_KIND = TORPEDO_KIND + 1;
export const RocketKind = { Rpg: 0, Shell: 1, Hydra: 2, Missile: 3, Stinger: 4, Mortar: MORTAR_KIND, Himars: HIMARS_KIND, NavalShell: NAVAL_SHELL_KIND, LandMissile: LAND_MISSILE_KIND, AirMissile: AIR_MISSILE_KIND, Torpedo: TORPEDO_KIND, Cannonball: CANNONBALL_KIND } as const;
/**
 * A cannonball's muzzle speed (m/s): on the shells' arc (mortar.ts gravity) about 600 m at a fort gun's highest
 * elevation (the brother's fork had 85, about 400 m; real smoothbore fort guns reached well over a kilometre).
 */
export const CANNONBALL_SPEED = 105;
/** A cannonball that hasn't come down after this long bursts anyway (it fell off the world). */
const CANNONBALL_LIFE_TICKS = Math.round(20 / TICK_DT);
/** The Stinger's missile (m/s): well over the F-35's top speed (125), so a jet can't simply outrun one. */
export const STINGER_SPEED = 190;
/** A tank shell's speed (m/s): far quicker than a rocket (a real one does 1,700), slow enough to see the tracer go. */
export const SHELL_SPEED = 160;
/** A shell that meets nothing bursts in the air after this long (600 m). */
export const SHELL_LIFE_TICKS = Math.round(600 / SHELL_SPEED / TICK_DT);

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
  /** RocketKind; left out for an RPG rocket. */
  kind?: number;
  /** Server only: the aircraft it was fired from, which its path doesn't meet. */
  vehicle?: number;
  /**
   * Server only: a homing missile's target (homing.ts lockTargets ids) and the tick it was fired. Each tick it turns,
   * its launch is moved up to where it is (origin, direction and tick), so the wire's launch always places it.
   */
  target?: number;
  born?: number;
  /** Server only: the flare salvos a homing missile's seeker has already judged (flares.ts decoy). */
  seen?: Set<number>;
  /** Server only: metres flown under water so far (it plunges in and goes off after a short run). */
  wet?: number;
  /** Server only: a land attack missile's aim point (warship-missiles.ts cruiseDirection). */
  goal?: { x: number; y: number; z: number };
}

/** A rocket's speed (m/s) and how many ticks it flies before it bursts in the air. */
/** Each kind's speed (m/s) and life in ticks, by RocketKind. Aircraft rockets outrun the aircraft. */
const KINDS: readonly { speed: number; life: number }[] = [
  { speed: ROCKET_SPEED, life: ROCKET_LIFE_TICKS },
  { speed: SHELL_SPEED, life: SHELL_LIFE_TICKS },
  { speed: 160, life: Math.round(700 / 160 / TICK_DT) },
  { speed: 260, life: Math.round(1000 / 260 / TICK_DT) },
  // The Stinger's missile: about 8 s of motor, 1,500 m.
  { speed: STINGER_SPEED, life: Math.round(1500 / STINGER_SPEED / TICK_DT) },
  // Mortar shells, one per charge: their muzzle speed (they fall on an arc, mortarAt).
  ...MORTAR_CHARGES.map((speed) => ({ speed, life: MORTAR_LIFE_TICKS })),
  // The HIMARS's rockets, short motor then long (himars.ts): they fly the same plain arc.
  ...HIMARS_SPEEDS.map((speed) => ({ speed, life: HIMARS_LIFE_TICKS })),
  // The destroyer's 5-inch shell (warship-guns.ts): flat and fast, a slight lob at long range.
  { speed: NAVAL_SHELL_SPEED, life: NAVAL_SHELL_LIFE_TICKS },
  // Her missiles and torpedoes (warship-missiles.ts): steered each tick, their launch moved up as a homing missile's is.
  { speed: LAND_MISSILE_SPEED, life: LAND_MISSILE_LIFE_TICKS },
  { speed: AIR_MISSILE_SPEED, life: AIR_MISSILE_LIFE_TICKS },
  { speed: TORPEDO_SPEED, life: TORPEDO_LIFE_TICKS },
  // A fort gun's cannonball (it falls on the same arc).
  { speed: CANNONBALL_SPEED, life: CANNONBALL_LIFE_TICKS },
];

/** Whether a rocket kind falls on a ballistic arc (a mortar shell, a HIMARS rocket, a warship's shell or a cannonball) rather than flying straight. */
export const isBallistic = (kind: number | undefined): boolean => isMortar(kind) || isHimarsRocket(kind) || isNavalShell(kind) || kind === RocketKind.Cannonball;
const kindOf = (r: Pick<Rocket, 'kind'>) => KINDS[r.kind ?? 0] ?? KINDS[0]!;
export const rocketSpeed = (r: Pick<Rocket, 'kind'>): number => kindOf(r).speed;
export const rocketLife = (r: Pick<Rocket, 'kind'>): number => kindOf(r).life;

/** The unit direction for a view yaw and pitch (forward is -Z at yaw 0, as aimRay). */
export function rocketDirection(yaw: number, pitch: number): { dx: number; dy: number; dz: number } {
  const cp = Math.cos(pitch);
  return { dx: -Math.sin(yaw) * cp, dy: Math.sin(pitch), dz: -Math.cos(yaw) * cp };
}

/** Distance flown `ticks` after launch (fractional ticks for drawing between them), at a kind's speed (an RPG's by default). */
export const rocketDistance = (ticks: number, speed = ROCKET_SPEED): number => Math.max(0, ticks) * TICK_DT * speed;

/** Where a rocket is at `tick` (fractional for drawing). */
export function rocketAt(r: Rocket, tick: number, out: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 }): { x: number; y: number; z: number } {
  // A mortar shell or a HIMARS rocket falls as it goes.
  if (isBallistic(r.kind)) return ballisticAt(r.x, r.y, r.z, r.dx, r.dy, r.dz, rocketSpeed(r), (tick - r.tick) * TICK_DT, out);
  const d = rocketDistance(tick - r.tick, rocketSpeed(r));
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


/**
 * The flamethrower's fire runs down the crosshair's line: its cone starts FLAME_FORWARD out along the aim ray (from
 * over the shoulder, aimRay), so whatever the crosshair is on, close in or out at the end of the stream, is in it.
 * The client draws the stream from the nozzle at the hip into that line.
 */
export const FLAME_FORWARD = 0.9;

/** Where the flamethrower's cone starts for someone at (x, y, z) aiming along (yaw, pitch) with this aim height. */
export function flameOrigin(x: number, y: number, z: number, yaw: number, pitch: number, aimHeight: number): { x: number; y: number; z: number } {
  const r = aimRay(x, y, z, yaw, pitch, aimHeight);
  return { x: r.ox + r.dx * FLAME_FORWARD, y: r.oy + r.dy * FLAME_FORWARD, z: r.oz + r.dz * FLAME_FORWARD };
}

/**
 * Everyone inside a cone of fire from (x, y, z) along (yaw, pitch): within `range` of the apex (to the body's
 * surface) and within `cone` radians of the axis (widened by the body's own angular size). Sorted nearest first.
 * Walls are the caller's: it rays to each one it burns.
 */
export function flameTargets(x: number, y: number, z: number, yaw: number, pitch: number, range: number, cone: number, targets: Iterable<Target>, skip: number): { id: number; distance: number }[] {
  const { dx, dy, dz } = rocketDirection(yaw, pitch);
  const out: { id: number; distance: number }[] = [];
  for (const p of targets) {
    if (p.id === skip) continue;
    const tx = p.x - x;
    const tz = p.z - z;
    const along = tx * dx + tz * dz;
    if (along <= 0) continue;
    // The body's nearest height to the cone's axis at that distance (a body is about a metre and a half tall).
    const axisY = y + dy * along - p.y;
    const ty = Math.max(0.2, Math.min(1.5, axisY)) + p.y - y;
    const distance = Math.hypot(tx, ty, tz);
    if (distance - BODY_RADIUS > range) continue;
    const dot = (tx * dx + ty * dy + tz * dz) / (distance || 1);
    const angle = Math.acos(Math.max(-1, Math.min(1, dot)));
    if (distance > BODY_RADIUS && angle > cone + Math.atan(BODY_RADIUS / distance)) continue;
    out.push({ id: p.id, distance });
  }
  return out.sort((a, b) => a.distance - b.distance);
}

/** Whether a point (a car's centre) is in the cone, allowing for its size `radius`. */
export function inFlame(x: number, y: number, z: number, yaw: number, pitch: number, range: number, cone: number, px: number, py: number, pz: number, radius: number): boolean {
  const { dx, dy, dz } = rocketDirection(yaw, pitch);
  const tx = px - x;
  const ty = py - y;
  const tz = pz - z;
  const distance = Math.hypot(tx, ty, tz);
  if (distance - radius > range) return false;
  if (distance <= radius) return true;
  const angle = Math.acos(Math.max(-1, Math.min(1, (tx * dx + ty * dy + tz * dz) / distance)));
  return angle <= cone + Math.atan(radius / distance);
}
