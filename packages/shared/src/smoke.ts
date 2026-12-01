import { TICK_DT } from './constants';
import { VehicleModel } from './boat';
import type { LockTarget } from './homing';

/**
 * The tank's smoke dischargers: X (the touch SMOKE button) fires a salvo of grenades from the turret, which arc out in a
 * fan ahead of the gun and burst into a wall of thick white smoke. A seeker can't see through it: nobody can lock what
 * is behind it, and a homing missile whose view of its target passes through it loses the target and steers into the
 * hot, dense cloud instead, bursting harmlessly inside it (combat.ts). That is the tank's countermeasure, the way flares
 * are the aircraft's.
 *
 * Like flares, a salvo is a pure function of its launch (`smokeClouds`), so the server sends only the launch (snapshot
 * `smoke`) and every client draws the same wall. A tank carries SMOKE_LOAD salvos (counted on its VehicleState
 * `flares`, sent for the HUD) and the dischargers reload one salvo every SMOKE_RELOAD_TICKS.
 */

/** A salvo: where the tank was, the turret's world heading, and the tick it fired. */
export interface SmokeSalvo {
  id: number;
  /** The tank that fired it. */
  vehicle: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  tick: number;
}

/** Grenades in a salvo, fanned evenly across SMOKE_FAN either side of the gun. */
export const SMOKE_GRENADES = 8;
export const SMOKE_FAN = 0.6;
/** How far out the grenades land (m) and how long they fly (s) before bursting. */
export const SMOKE_THROW = 24;
export const SMOKE_FLIGHT = 0.7;
/** The clouds' height over the ground the tank stood on (m): a wall as tall as the tank and then some. */
export const SMOKE_HEIGHT = 2;
/** Each cloud grows to this radius (m) over SMOKE_BLOOM seconds after its grenade bursts. */
export const SMOKE_RADIUS = 6.5;
export const SMOKE_BLOOM = 1;
/** How long a salvo's wall stands (s, then ticks) from the launch; it thins over the last SMOKE_FADE seconds. */
export const SMOKE_LIFE = 18;
export const SMOKE_FADE = 4;
export const SMOKE_LIFE_TICKS = Math.round(SMOKE_LIFE / TICK_DT);
/** Salvos a tank carries, and the ticks the dischargers take to reload one. */
export const SMOKE_LOAD = 2;
export const SMOKE_RELOAD_TICKS = Math.round(40 / TICK_DT);
/** Shortest gap between two salvos from one tank (ticks). */
export const SMOKE_INTERVAL_TICKS = Math.round(2 / TICK_DT);
/** Most salvos standing in a room at once (the snapshot's cap); the oldest goes when a new one needs the room. */
export const MAX_SMOKE = 8;
/** Smoke clouds as a seeker's false targets: ids from here up (past flares' FLARE_TARGET). */
export const SMOKE_TARGET = 0x30000;
/** Only the cloud's dense core blocks a seeker's view (share of its radius). */
const BLOCK_CORE = 0.85;
/** Where the dischargers sit on the turret (m over the tank's origin). */
const DISCHARGER_Y = 2.4;

/** How many salvos a vehicle carries: only tanks have dischargers. */
export const smokeLoad = (v: { model?: number }): number => (v.model === VehicleModel.Tank ? SMOKE_LOAD : 0);

/** Grenade `i`'s direction across the fan (world yaw). */
const grenadeYaw = (s: Pick<SmokeSalvo, 'yaw'>, i: number): number => s.yaw + SMOKE_FAN * ((2 * i) / (SMOKE_GRENADES - 1) - 1);

/** Where grenade `i` bursts: SMOKE_THROW out along its heading (forward is -Z at yaw 0), SMOKE_HEIGHT up. */
function burstAt(s: SmokeSalvo, i: number): { x: number; y: number; z: number } {
  const yaw = grenadeYaw(s, i);
  return { x: s.x - Math.sin(yaw) * SMOKE_THROW, y: s.y + SMOKE_HEIGHT, z: s.z - Math.cos(yaw) * SMOKE_THROW };
}

/**
 * Grenade `i` in flight at `tick` (fractional for drawing), or null before the launch or after it has burst: a lob
 * from the dischargers to its burst point, peaking a few metres up.
 */
export function grenadeAt(s: SmokeSalvo, i: number, tick: number): { x: number; y: number; z: number } | null {
  const t = (tick - s.tick) * TICK_DT;
  if (t < 0 || t >= SMOKE_FLIGHT) return null;
  const k = t / SMOKE_FLIGHT;
  const end = burstAt(s, i);
  const y0 = s.y + DISCHARGER_Y;
  return { x: s.x + (end.x - s.x) * k, y: y0 + (end.y - y0) * k + 4 * 3 * k * (1 - k), z: s.z + (end.z - s.z) * k };
}

/** A cloud of the wall: its centre, radius (m) and how thick it still is (0..1, thinning out at the end). */
export interface SmokeCloud {
  x: number;
  y: number;
  z: number;
  r: number;
  density: number;
}

/** A salvo's clouds at `tick` (fractional is fine): none before the grenades burst or after the wall is gone. Pure. */
export function smokeClouds(s: SmokeSalvo, tick: number): SmokeCloud[] {
  const t = (tick - s.tick) * TICK_DT;
  if (t < SMOKE_FLIGHT || t > SMOKE_LIFE) return [];
  const grow = Math.min(1, (t - SMOKE_FLIGHT) / SMOKE_BLOOM);
  // Eased out: it billows fast, then slows.
  const r = SMOKE_RADIUS * (1 - (1 - grow) * (1 - grow)) + 0.5;
  const density = Math.min(1, (SMOKE_LIFE - t) / SMOKE_FADE);
  const out: SmokeCloud[] = [];
  for (let i = 0; i < SMOKE_GRENADES; i++) out.push({ ...burstAt(s, i), r, density });
  return out;
}

/** Whether every cloud of a salvo is gone by `tick`. */
export const smokeDone = (s: Pick<SmokeSalvo, 'tick'>, tick: number): boolean => tick - s.tick > SMOKE_LIFE_TICKS;

/** The false-target id of cloud `i` of salvo `id`. */
export const smokeTargetId = (salvo: number, i: number): number => SMOKE_TARGET + (salvo & 0xffff) * SMOKE_GRENADES + i;

/** Every standing cloud as a point a blinded seeker steers into (ids from SMOKE_TARGET up). */
export function smokeSources(salvos: Iterable<SmokeSalvo>, tick: number): LockTarget[] {
  const out: LockTarget[] = [];
  for (const s of salvos) smokeClouds(s, tick).forEach((c, i) => out.push({ id: smokeTargetId(s.id, i), x: c.x, y: c.y, z: c.z }));
  return out;
}

/**
 * The first cloud (nearest `a`) whose dense core the straight line from `a` to `b` passes through, as its false-target
 * id, or null when the view is clear. A cloud thinning out at the end blocks less of itself. Pure.
 */
export function smokeBlocker(salvos: Iterable<SmokeSalvo>, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, tick: number): number | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const len2 = dx * dx + dy * dy + dz * dz;
  let best: number | null = null;
  let bestT = Infinity;
  for (const s of salvos) {
    const clouds = smokeClouds(s, tick);
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i]!;
      const core = c.r * BLOCK_CORE * c.density;
      if (core <= 0.5) continue;
      const t = len2 > 1e-9 ? Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy + (c.z - a.z) * dz) / len2)) : 0;
      const px = a.x + dx * t - c.x;
      const py = a.y + dy * t - c.y;
      const pz = a.z + dz * t - c.z;
      if (px * px + py * py + pz * pz < core * core && t < bestT) {
        best = smokeTargetId(s.id, i);
        bestT = t;
      }
    }
  }
  return best;
}

/** Whether any standing cloud's dense core hides `b` from `a`. */
export const smokeBlocks = (salvos: Iterable<SmokeSalvo>, a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, tick: number): boolean => smokeBlocker(salvos, a, b, tick) !== null;
