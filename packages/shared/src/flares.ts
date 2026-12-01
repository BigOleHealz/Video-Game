import { TICK_DT } from './constants';
import { VehicleModel } from './boat';
import type { LockTarget } from './homing';
import type { VehicleState } from './vehicle';

/**
 * Countermeasure flares: military aircraft dispense salvos of magnesium flares (X, or the touch FLARE button) that burn
 * white-hot for a few seconds as they fall away, and a homing missile that sees one may turn after it instead of the
 * aircraft.
 *
 * A salvo's flares follow a pure function of its launch (`flareAt`), like a rocket's path, so the server sends only
 * the launch (snapshot `flares`) and every client draws the same arcs. The server keeps the room's salvos and offers the
 * burning flares as heat sources (`heatSources`, ids from FLARE_TARGET up); `decoy` is the one rule a homing missile
 * follows to be pulled off its target, so any seeker added later (a shoulder-fired one, an air-to-air one) gets the same
 * behaviour by calling it.
 *
 * Each aircraft carries a load of flares (`flareLoad`), counted on its VehicleState `flares` (sent, for the HUD) and
 * filled again once it's back on the ground.
 */

/** A salvo: where and when it left the aircraft, the aircraft's velocity then (m/s) and its heading. */
export interface FlareSalvo {
  id: number;
  /** The aircraft that dispensed it. */
  vehicle: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  tick: number;
}

/** Flares in a salvo, rippled out one after another, alternating sides. */
export const FLARES_PER_SALVO = 4;
/** Ticks between one flare of a salvo and the next (0.1 s). */
export const FLARE_RIPPLE_TICKS = 3;
/** How long a flare burns (s, then ticks). */
export const FLARE_BURN = 3.5;
export const FLARE_BURN_TICKS = Math.round(FLARE_BURN / TICK_DT);
/** A salvo is gone once its last flare has burnt out. */
export const SALVO_LIFE_TICKS = FLARE_BURN_TICKS + FLARE_RIPPLE_TICKS * (FLARES_PER_SALVO - 1);
/** Shortest gap between two salvos from one aircraft (ticks). */
export const SALVO_INTERVAL_TICKS = 20;
/** Most salvos burning in a room at once (the snapshot's cap); the oldest goes when a new one needs the room. */
export const MAX_SALVOS = 32;
/** How fast the cartridge throws a flare clear (m/s), and the air's drag on it (1/s): it falls behind fast. */
const EJECT_SPEED = 24;
const FLARE_DRAG = 1.1;
const G = 9.8;
/** Flares as heat sources and missile targets: ids from here up (past HELI_TARGET's police helicopters). */
export const FLARE_TARGET = 0x20000;
/** A homing missile's seeker sees flares this far off its nose (rad)... */
export const DECOY_CONE = 0.6;
/** ...within this range (m)... */
export const DECOY_RANGE = 900;
/** ...and a salvo it sees pulls it off its target with this chance (one roll per missile and salvo). */
export const DECOY_CHANCE = 0.8;
/** A salvo only fools a seeker while it's young and at its brightest (ticks, about 1.5 s). */
export const DECOY_FRESH_TICKS = 45;

/** How many flares an aircraft carries (and gets back on landing): eight salvos for the jet, six for the helicopters. */
export function flareLoad(v: Pick<VehicleState, 'model'>): number {
  if (v.model === VehicleModel.F35B) return 8 * FLARES_PER_SALVO;
  if (v.model === VehicleModel.Apache || v.model === VehicleModel.BlackHawk) return 6 * FLARES_PER_SALVO;
  return 0;
}

/** Where the dispensers sit in the body frame (m): behind and under the middle, as on the F-35's aft fuselage. */
const DISPENSER = { up: 0.9, back: 4 };

/** A salvo leaving an aircraft at `tick` from its dispensers, carried along at its velocity `vel` (m/s, world). */
export function flareSalvo(id: number, v: Pick<VehicleState, 'id' | 'x' | 'y' | 'z' | 'yaw'>, vel: { x: number; y: number; z: number }, tick: number): FlareSalvo {
  const fx = -Math.sin(v.yaw);
  const fz = -Math.cos(v.yaw);
  return { id, vehicle: v.id, x: v.x - fx * DISPENSER.back, y: v.y + DISPENSER.up, z: v.z - fz * DISPENSER.back, vx: vel.x, vy: vel.y, vz: vel.z, yaw: v.yaw, tick };
}

/** Flare `i`'s throw out of its cartridge (unit, world): out to its side, down, a little back, fanning wider down the salvo. */
function ejectDir(s: Pick<FlareSalvo, 'yaw'>, i: number): { x: number; y: number; z: number } {
  const side = i % 2 === 0 ? -1 : 1;
  const rank = i >> 1;
  const out = side * (0.75 + 0.3 * rank);
  const down = -(0.6 + 0.15 * rank);
  const back = -0.35;
  const rx = Math.cos(s.yaw);
  const rz = -Math.sin(s.yaw);
  const fx = -Math.sin(s.yaw);
  const fz = -Math.cos(s.yaw);
  const x = rx * out + fx * back;
  const z = rz * out + fz * back;
  const l = Math.hypot(x, down, z);
  return { x: x / l, y: down / l, z: z / l };
}

/** A flare's position and velocity. */
export interface FlarePoint {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Seconds it has burnt. */
  age: number;
}

/**
 * Flare `i` of a salvo at `tick` (fractional ticks are fine, for drawing), or null before it's out or after it's burnt
 * out. Its own velocity is the aircraft's plus the throw; drag bleeds that off towards a slow fall. Pure.
 */
export function flareAt(s: FlareSalvo, i: number, tick: number): FlarePoint | null {
  const delay = i * FLARE_RIPPLE_TICKS;
  const ticks = tick - s.tick - delay;
  if (ticks < 0 || ticks > FLARE_BURN_TICKS) return null;
  const t = ticks * TICK_DT;
  // Out of the cartridge where the aircraft had got to by then (it flew on at its velocity).
  const lag = delay * TICK_DT;
  const px = s.x + s.vx * lag;
  const py = s.y + s.vy * lag;
  const pz = s.z + s.vz * lag;
  const d = ejectDir(s, i);
  const v0x = s.vx + d.x * EJECT_SPEED;
  const v0y = s.vy + d.y * EJECT_SPEED;
  const v0z = s.vz + d.z * EJECT_SPEED;
  // v(t) = vt + (v0 - vt) e^(-kt), with vt the terminal fall; p is its integral.
  const vt = -G / FLARE_DRAG;
  const e = Math.exp(-FLARE_DRAG * t);
  const k = (1 - e) / FLARE_DRAG;
  return {
    x: px + v0x * k,
    y: py + vt * t + (v0y - vt) * k,
    z: pz + v0z * k,
    vx: v0x * e,
    vy: vt + (v0y - vt) * e,
    vz: v0z * e,
    age: t,
  };
}

/** Whether every flare of a salvo has burnt out by `tick`. */
export const salvoDone = (s: Pick<FlareSalvo, 'tick'>, tick: number): boolean => tick - s.tick > SALVO_LIFE_TICKS;

/** The heat-source id of flare `i` of salvo `id`. */
export const flareTargetId = (salvo: number, i: number): number => FLARE_TARGET + (salvo & 0xffff) * FLARES_PER_SALVO + i;

/** Every burning flare as a heat source a seeker can chase (LockTarget ids from FLARE_TARGET up). */
export function heatSources(salvos: Iterable<FlareSalvo>, tick: number): LockTarget[] {
  const out: LockTarget[] = [];
  for (const s of salvos) {
    for (let i = 0; i < FLARES_PER_SALVO; i++) {
      const f = flareAt(s, i, tick);
      if (f) out.push({ id: flareTargetId(s.id, i), x: f.x, y: f.y, z: f.z, vx: f.vx, vy: f.vy, vz: f.vz });
    }
  }
  return out;
}

/** A seeded roll in 0..1 for one missile against one salvo, the same on every run. */
export function decoyRoll(missile: number, salvo: number): number {
  let h = Math.imul(missile ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salvo + 0x632be5ab, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 0x100000000;
}

/** A homing missile as its seeker sees: where it is, which way it flies (unit), and the salvos it has already judged. */
export interface Seeker {
  id: number;
  x: number;
  y: number;
  z: number;
  dx: number;
  dy: number;
  dz: number;
  /** Salvo ids it has rolled against (each gets one chance); `decoy` adds to it. */
  seen: Set<number>;
}

/**
 * The flare a homing missile turns after this tick (its heat-source id), or null to stay on its target. A young salvo
 * with a flare inside the seeker's cone and range gets one roll (DECOY_CHANCE); the nearest flare of a salvo that wins
 * it is the new target. Already chasing a flare, it stays on that one. Deterministic for a given missile and salvo.
 */
export function decoy(m: Seeker, target: number | undefined, salvos: Iterable<FlareSalvo>, tick: number): number | null {
  if (target !== undefined && target >= FLARE_TARGET) return null;
  const cos = Math.cos(DECOY_CONE);
  for (const s of salvos) {
    if (m.seen.has(s.id) || tick - s.tick > DECOY_FRESH_TICKS) continue;
    let best = -1;
    let bestRange = Infinity;
    for (let i = 0; i < FLARES_PER_SALVO; i++) {
      const f = flareAt(s, i, tick);
      if (!f) continue;
      const x = f.x - m.x;
      const y = f.y - m.y;
      const z = f.z - m.z;
      const range = Math.hypot(x, y, z);
      if (range < 1e-3 || range > DECOY_RANGE) continue;
      if ((x * m.dx + y * m.dy + z * m.dz) / range < cos) continue;
      if (range < bestRange) {
        best = i;
        bestRange = range;
      }
    }
    if (best < 0) continue;
    m.seen.add(s.id);
    if (decoyRoll(m.id, s.id) < DECOY_CHANCE) return flareTargetId(s.id, best);
  }
  return null;
}
