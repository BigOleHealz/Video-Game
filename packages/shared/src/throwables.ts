import { TICK_DT, TICK_HZ } from './constants';
import { aimRay } from './combat';
import { WATER_LEVEL } from './water';
import { tunnelDryAt } from './world/mudshark-tunnel';
import { unset } from './shape';

/**
 * Thrown weapons, shared so the server's flight and the client's arc preview and drawing agree.
 *
 * Hold Fire to get ready (a grenade's pin comes out and its fuse starts: that's cooking it), release to throw. What's
 * thrown flies as a small ball under gravity from over the right shoulder along the aim, lofted a little, and bounces
 * off whatever it meets (stepThrown). The server flies it tick by tick against the world and sends each one's state;
 * a client runs the same step from the last state it was sent, so bounces off walls and kerbs draw where they happen.
 *
 * The step itself knows nothing about grenades: anything thrown later (a dog, a brick) flies through it with its own
 * ThrowSpec.
 */

/** What's in the air. One byte on the wire. */
export const ThrownKind = { Grenade: 0, Molotov: 1 } as const;
export type ThrownKind = (typeof ThrownKind)[keyof typeof ThrownKind];

/** How one kind of thing flies and lands. */
export interface ThrowSpec {
  /** Throwing speed (m/s) along the lofted aim. */
  speed: number;
  /** Radius of the ball it flies as (m). */
  radius: number;
  /** Share of the speed into a surface it bounces back with. */
  bounce: number;
  /** Share of the speed along a surface it loses at each bounce. */
  friction: number;
  /** Shatters at the first impact at least this fast (m/s); Infinity bounces until it stops. */
  shatter: number;
}

/** A frag grenade and a Molotov cocktail. Grenades skip and roll; a bottle breaks on anything it hits hard. */
export const THROW_SPECS: Readonly<Record<ThrownKind, ThrowSpec>> = {
  [ThrownKind.Grenade]: { speed: 17, radius: 0.045, bounce: 0.38, friction: 0.32, shatter: Infinity },
  [ThrownKind.Molotov]: { speed: 15, radius: 0.06, bounce: 0.25, friction: 0.5, shatter: 2.2 },
};

/** Thrown things fall at this (m/s²). */
export const THROW_GRAVITY = 9.81;
/** The throw leaves this much above the aim (rad), so a level crosshair still lobs it; it fades as the aim rises. */
export const THROW_LOFT = 0.2;
/** How far ahead of the aim point over the shoulder the hand lets go (m). */
export const THROW_FORWARD = 0.35;
/** A frag grenade's fuse from the pin coming out (4 s, like an M67's 4 to 5): cook it too long and it goes off in the hand. */
export const GRENADE_FUSE_TICKS = 4 * TICK_HZ;
/** A grenade's blast is this share of a rocket's (shared combat.ts BLAST_*): lethal within about 3 m. */
export const GRENADE_POWER = 0.9;
/** A Molotov that somehow never hits anything hard breaks where it lies after this long. */
export const MOLOTOV_LIFE_TICKS = 6 * TICK_HZ;
/** Most thrown things in the air in one room at once: the oldest goes off (or breaks) early to make room. */
export const MAX_THROWN = 24;
/** Below this speed (m/s) on a floor, a bouncing thing comes to rest. */
const REST_SPEED = 0.6;
/** Steps per tick: at 17 m/s each moves under 30 cm, so nothing slips through a wall or a kerb. */
const SUBSTEPS = 2;

/** Something in the air (or rolling, or lying where it stopped). */
export interface Thrown {
  id: number;
  kind: ThrownKind;
  thrower: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Server only: the tick a grenade goes off (its fuse ran from the pin, cooking included), or a Molotov breaks regardless. */
  fuse?: number;
  /** Lying still on a floor: no more steps until something moves it. */
  rest?: boolean;
  /** Under the bay's surface: sinking slowly. */
  wet?: boolean;
  /** Thrown out of a car window: that car (by id) is passed through for its first CLEAR_TICKS ticks, so it can't catch its own throw. */
  clear?: number;
  clearTicks?: number;
}

/** How long a throw out of a car passes through that car: it has left the window and the car has moved on. */
export const CLEAR_TICKS = 8;

/** The queries a flight needs from the world (shared physics.ts PhysicsWorld has them all). */
export interface ThrowWorld {
  /** First thing along a unit ray within `max`: the world, rubble and cars (with the car's id). */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, skip?: number): { t: number; vehicle?: number } | null;
  /** First fixed surface along a unit ray, with its outward normal (cars are left out). */
  surfaceRay(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): { t: number; nx: number; ny: number; nz: number } | null;
  /** The bay's floor at (x, z), for something sinking. */
  seabed(x: number, z: number): number;
}

/** What a step met first: a fixed surface or a car (where, the surface's normal, and how fast it came in), or the water. */
export type ThrownHit =
  | { kind: 'surface' | 'vehicle'; x: number; y: number; z: number; nx: number; ny: number; nz: number; speed: number; vehicle?: number }
  | { kind: 'water'; x: number; y: number; z: number; speed: number };

/** Where the hand lets go for someone at (x, y, z) aiming along (yaw, pitch): over the right shoulder, a little ahead. */
export function throwOrigin(x: number, y: number, z: number, yaw: number, pitch: number, aimHeight: number): { x: number; y: number; z: number } {
  const r = aimRay(x, y, z, yaw, pitch, aimHeight);
  return { x: r.ox + r.dx * THROW_FORWARD, y: r.oy + r.dy * THROW_FORWARD, z: r.oz + r.dz * THROW_FORWARD };
}

/**
 * The velocity a throw leaves the hand with: the kind's speed along the aim lofted by THROW_LOFT (less as the aim
 * rises, none straight up), plus the thrower's own run (`carryX`, `carryZ`).
 */
export function throwVelocity(kind: ThrownKind, yaw: number, pitch: number, carryX = 0, carryZ = 0): { vx: number; vy: number; vz: number } {
  const up = Math.min(1.45, pitch + THROW_LOFT * Math.max(0, Math.cos(pitch)));
  const s = THROW_SPECS[kind].speed;
  const cp = Math.cos(up);
  return { vx: -Math.sin(yaw) * cp * s + carryX, vy: Math.sin(up) * s, vz: -Math.cos(yaw) * cp * s + carryZ };
}

/**
 * Flies something one tick (or `dt`): gravity, then a sweep of its ball along the move against the world. Off a surface
 * it bounces (losing THROW_SPECS bounce into the surface and friction along it) and comes to rest on a floor once slow.
 * Into the bay it slows and sinks to the seabed. Returns the first contact this step (null for none), so the caller can
 * shatter a bottle, play a clink or a splash. Moves `t` in place.
 */
export function stepThrown(t: Thrown, w: ThrowWorld, dt = TICK_DT): ThrownHit | null {
  const spec = THROW_SPECS[t.kind];
  let first: ThrownHit | null = null;
  if (t.rest) {
    // Still lying there unless the floor went (a car drove off, a wall came down).
    if (w.raycast(t.x, t.y, t.z, 0, -1, 0, spec.radius + 0.06)) return null;
    t.rest = false;
  }
  const h = dt / SUBSTEPS;
  if (t.clear !== undefined && (t.clearTicks = (t.clearTicks ?? CLEAR_TICKS) - 1) <= 0) unset(t, 'clear');
  for (let i = 0; i < SUBSTEPS; i++) {
    if (t.wet) {
      // Water: heavy drag, a slow sink, and it settles on the bottom.
      const k = Math.exp(-3 * h);
      t.vx *= k;
      t.vz *= k;
      t.vy = t.vy * k - THROW_GRAVITY * 0.25 * h;
      t.x += t.vx * h;
      t.y += t.vy * h;
      t.z += t.vz * h;
      const floor = w.seabed(t.x, t.z) + spec.radius;
      if (t.y <= floor) {
        t.y = floor;
        t.vx = t.vy = t.vz = 0;
        t.rest = true;
        return first;
      }
      continue;
    }
    t.vy -= THROW_GRAVITY * h;
    const mx = t.vx * h;
    const my = t.vy * h;
    const mz = t.vz * h;
    const len = Math.hypot(mx, my, mz);
    if (len < 1e-6) continue;
    const dx = mx / len;
    const dy = my / len;
    const dz = mz / len;
    const hit = w.raycast(t.x, t.y, t.z, dx, dy, dz, len + spec.radius, t.clear);
    if (hit) {
      let nx = 0;
      let ny = 1;
      let nz = 0;
      if (hit.vehicle !== undefined) {
        // A car's panels: off the roof or bonnet when coming down onto it, else back off its side.
        if (dy < -0.5) ny = 1;
        else {
          const l = Math.hypot(dx, dz) || 1;
          nx = -dx / l;
          ny = 0;
          nz = -dz / l;
        }
      } else {
        const s = w.surfaceRay(t.x, t.y, t.z, dx, dy, dz, len + spec.radius + 0.05);
        if (s && s.t > 0) {
          nx = s.nx;
          ny = s.ny;
          nz = s.nz;
        }
      }
      // To the contact point, then out from the surface by the ball's radius (never back past where it started).
      const back = Math.min(spec.radius, hit.t);
      t.x += dx * hit.t + nx * back;
      t.y += dy * hit.t + ny * back;
      t.z += dz * hit.t + nz * back;
      const vn = t.vx * nx + t.vy * ny + t.vz * nz;
      if (vn < 0) {
        // Normal part reversed and cut down, the rest scuffed by friction.
        const tx = t.vx - vn * nx;
        const ty = t.vy - vn * ny;
        const tz = t.vz - vn * nz;
        const keep = 1 - spec.friction;
        t.vx = tx * keep - vn * spec.bounce * nx;
        t.vy = ty * keep - vn * spec.bounce * ny;
        t.vz = tz * keep - vn * spec.bounce * nz;
      }
      if (!first) first = { kind: hit.vehicle !== undefined ? 'vehicle' : 'surface', x: t.x, y: t.y, z: t.z, nx, ny, nz, speed: Math.max(0, -vn), ...(hit.vehicle !== undefined ? { vehicle: hit.vehicle } : {}) };
      if (ny > 0.7 && Math.hypot(t.vx, t.vy, t.vz) < REST_SPEED) {
        t.vx = t.vy = t.vz = 0;
        t.rest = true;
        return first;
      }
      // A bottle that broke stops here: the caller takes it out.
      if (first.speed >= spec.shatter) return first;
      continue;
    }
    t.x += mx;
    t.y += my;
    t.z += mz;
    // Skimming along a floor the sweep sees it only far ahead: keep the ball's radius off whatever is under it.
    if (t.vy <= 0) {
      const under = w.raycast(t.x, t.y, t.z, 0, -1, 0, spec.radius);
      if (under && under.vehicle === undefined) t.y += spec.radius - under.t;
    }
    if (t.y < WATER_LEVEL && w.seabed(t.x, t.z) < WATER_LEVEL - 0.05 && !tunnelDryAt(t.x, t.y, t.z)) {
      t.wet = true;
      if (!first) first = { kind: 'water', x: t.x, y: WATER_LEVEL, z: t.z, speed: Math.hypot(t.vx, t.vy, t.vz) };
      if (t.kind === ThrownKind.Molotov) return first;
    }
  }
  return first;
}

/**
 * The path a throw would take, for the aim preview: points every tick from the hand until it stops, breaks, goes into
 * the water or `maxTicks` pass. `land` is where it first touches anything (the marker), or null.
 */
export function throwArc(kind: ThrownKind, from: { x: number; y: number; z: number }, v: { vx: number; vy: number; vz: number }, w: ThrowWorld, maxTicks: number): { points: { x: number; y: number; z: number }[]; land: { x: number; y: number; z: number; nx: number; ny: number; nz: number } | null } {
  const t: Thrown = { id: 0, kind, thrower: 0, ...from, ...v };
  const points = [{ x: t.x, y: t.y, z: t.z }];
  let land: { x: number; y: number; z: number; nx: number; ny: number; nz: number } | null = null;
  for (let i = 0; i < maxTicks; i++) {
    const hit = stepThrown(t, w);
    points.push({ x: t.x, y: t.y, z: t.z });
    if (hit && !land) {
      land = hit.kind === 'water' ? { x: hit.x, y: hit.y, z: hit.z, nx: 0, ny: 1, nz: 0 } : { x: hit.x, y: hit.y, z: hit.z, nx: hit.nx, ny: hit.ny, nz: hit.nz };
      // The preview stops at the first landing: where it skips on to after that is the grenade's business.
      break;
    }
    if (t.rest) break;
  }
  return { points, land };
}

/* ---------------------------------------------------------------- Fire ---------------------------------------------------------------- */

/** A patch of burning fuel on the ground (a Molotov's splash). */
export interface FirePool {
  id: number;
  x: number;
  y: number;
  z: number;
  /** Full radius once spread (m). */
  radius: number;
  /** The tick it caught: before this it isn't burning yet (a splash running on from the first pool). */
  tick: number;
  /** Server only: who threw it (their kills). */
  thrower?: number;
}

/** A pool burns this long (12 s), then gutters out. */
export const FIRE_LIFE_TICKS = 12 * TICK_HZ;
/** It spreads to its full size over this long, and shrinks away over FIRE_GUTTER_TICKS at the end. */
export const FIRE_SPREAD_TICKS = Math.round(0.7 * TICK_HZ);
export const FIRE_GUTTER_TICKS = 2 * TICK_HZ;
/** Fire hurts what's in it every this many ticks: a person takes FIRE_DAMAGE and catches alight, a car FIRE_VEHICLE_BURN. */
export const FIRE_PERIOD = 10;
export const FIRE_DAMAGE = 4;
/** A car parked in the fire catches alight in about three seconds (VEHICLE_HEALTH 250). */
export const FIRE_VEHICLE_BURN = 25;
/** People this far above or below a pool's surface (m) are out of it (on a balcony over it, under a bridge). */
export const FIRE_REACH_Y = 1.2;
/** Most pools burning in a room at once: the oldest gutters out early. */
export const MAX_FIRES = 32;
/** The main splash's radius (m) where a Molotov breaks. */
export const MOLOTOV_RADIUS = 2.1;

/** How far a pool has spread at `tick` (fractional for drawing): 0 before it catches and after it's out. */
export function fireRadius(f: Pick<FirePool, 'radius' | 'tick'>, tick: number): number {
  const age = tick - f.tick;
  if (age < 0 || age >= FIRE_LIFE_TICKS) return 0;
  const grow = Math.min(1, age / FIRE_SPREAD_TICKS);
  const eased = 1 - (1 - grow) * (1 - grow);
  const gutter = Math.min(1, (FIRE_LIFE_TICKS - age) / FIRE_GUTTER_TICKS);
  return f.radius * eased * (0.35 + 0.65 * gutter);
}

/** How fiercely a pool burns at `tick`, 0..1: flaring as it catches, steady, then dying down. */
export function fireHeat(f: Pick<FirePool, 'tick'>, tick: number): number {
  const age = tick - f.tick;
  if (age < 0 || age >= FIRE_LIFE_TICKS) return 0;
  const flare = age < 15 ? 1.3 - (0.3 * age) / 15 : 1;
  return Math.min(1.3, flare * Math.min(1, (FIRE_LIFE_TICKS - age) / FIRE_GUTTER_TICKS));
}

/**
 * Where a Molotov's fuel goes when it breaks, travelling along (vx, vz): the main pool where it hit, and tongues of fuel
 * thrown on ahead of it that catch a moment later, so the fire runs on across the ground. Offsets from the break (m),
 * each pool's radius and how many ticks after the break it catches. Picked from the bottle's id so every client agrees.
 */
export function molotovSpill(id: number, vx: number, vz: number): { dx: number; dz: number; radius: number; delay: number }[] {
  const speed = Math.hypot(vx, vz);
  const fx = speed > 0.5 ? vx / speed : 0;
  const fz = speed > 0.5 ? vz / speed : 0;
  const out = [{ dx: 0, dz: 0, radius: MOLOTOV_RADIUS, delay: 0 }];
  let h = (Math.imul(id + 1, 2654435761) >>> 0) / 4294967296;
  const next = () => {
    h = (h * 9301 + 0.49297) % 1;
    return h;
  };
  // Thrown flat and fast the fuel runs further; dropped straight down it makes a rounder splash.
  const run = speed > 0.5 ? Math.min(1.6, 0.6 + speed / 12) : 0;
  for (let i = 0; i < 3; i++) {
    const side = (next() - 0.5) * 1.6;
    // Ahead along the throw (or round about, dropped straight down), spreading out sideways.
    const along = run ? run * (1.4 + i * 1.2) * (0.8 + 0.4 * next()) : 1.6;
    const ang = run ? 0 : (i / 3) * Math.PI * 2 + next();
    const ax = run ? fx : Math.cos(ang);
    const az = run ? fz : Math.sin(ang);
    // Sideways: across the travel (a right angle to it).
    out.push({ dx: ax * along - az * side, dz: az * along + ax * side, radius: 1.1 + 0.5 * next() - i * 0.12, delay: 3 + i * 4 });
  }
  return out;
}

/** Whether a point (feet at y) stands in a pool at `tick`, allowing `pad` for its size. */
export function inFire(f: FirePool, x: number, y: number, z: number, tick: number, pad = 0): boolean {
  const r = fireRadius(f, tick);
  if (r <= 0 || Math.abs(y - f.y) > FIRE_REACH_Y) return false;
  const dx = x - f.x;
  const dz = z - f.z;
  return dx * dx + dz * dz < (r + pad) * (r + pad);
}
