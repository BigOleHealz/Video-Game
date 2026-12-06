import { TICK_DT } from './constants';
import { HIMARS_KIND, HIMARS_SPEEDS } from './himars';
import { MORTAR_GRAVITY } from './mortar';
import { VehicleModel } from './boat';
import type { VehicleState } from './vehicle';

/**
 * The destroyer's guns (docs/PLAN.md, "Warship", phase 3). The Mk 45 5-inch on the foredeck is worked from the gun seat
 * (a station inside the superstructure): the gunner looks where to shoot and the mount slews after the view at its own
 * rates, inside its arc (it can't fire aft through the superstructure). Its aim rides the tank's `turret` and `gun`
 * fields (turret from the bow, positive to port as yaw; gun the elevation), so every client sees the mount turn.
 *
 * Its shell is a rocket of its own kind on a ballistic arc (rockets.ts): flat and fast close in, a slight lob at long
 * range, bursting with half again a tank shell's blast. One round every 3 s from a 20-round loader drum, which takes
 * 20 s to refill once it's empty, as the real Mk 45's does. Unlimited drums.
 *
 * Measured off the DDG-125 model in the hull frame (bow toward -Z, y over the waterline).
 */

/** The destroyer's seats (seats.ts): the helm, the 5-inch gun's station, and the two bridge wings. */
export const DESTROYER_GUN_SEAT = 1;
export const isDestroyerGunner = (v: Pick<VehicleState, 'model'> | undefined, seat: number | undefined): boolean => v?.model === VehicleModel.Destroyer && seat === DESTROYER_GUN_SEAT;

/** The mount's turning axis on the foredeck, and the trunnions the barrel elevates about (hull frame). */
export const MK45_MOUNT: readonly [number, number, number] = [-0.3, 7.53, -46.6];
export const MK45_TRUNNION: readonly [number, number, number] = [-0.37, 9.3, -48.3];
/** Trunnions to muzzle (m), and the elevation the model's barrel was built at (rad). */
export const MK45_BARREL = 5.2;
export const MK45_MODEL_ELEVATION = 0.19;
/** Traverse either side of the bow, and elevation limits (rad): the real mount's -15° to +65°. */
export const MK45_ARC = (150 * Math.PI) / 180;
export const MK45_LOW = (-15 * Math.PI) / 180;
export const MK45_HIGH = (65 * Math.PI) / 180;
/** Slew rates (rad/s): 30°/s in traverse, 20°/s in elevation. */
export const MK45_TRAVERSE_RATE = (30 * Math.PI) / 180;
export const MK45_ELEVATE_RATE = (20 * Math.PI) / 180;
/** One round every 3 s; the drum's 20 rounds, and its 20 s refill. */
export const MK45_INTERVAL_TICKS = Math.round(3 / TICK_DT);
export const MK45_DRUM = 20;
export const MK45_REFILL_TICKS = Math.round(20 / TICK_DT);
/** The burst: half again a tank shell's blast power, and half again its hit on a vehicle. */
export const NAVAL_SHELL_POWER_SCALE = 1.5;

/** The 5-inch shell's rocket kind (after the HIMARS's), its muzzle speed (m/s) and life (ticks: about 2 km on a flat shot). */
export const NAVAL_SHELL_KIND = HIMARS_KIND + HIMARS_SPEEDS.length;
export const NAVAL_SHELL_SPEED = 300;
export const NAVAL_SHELL_LIFE_TICKS = Math.round(7.5 / TICK_DT);
export const isNavalShell = (kind: number | undefined): boolean => kind === NAVAL_SHELL_KIND;

/**
 * The destroyer's missiles and torpedoes (warship-missiles.ts) take the next rocket kinds: the land attack missile
 * (Tomahawk-like, cruising low to a point), the anti-air missile (SM-2-like, homing on a lock) and the torpedo (Mk 54-like,
 * running under the surface). Their speeds (m/s) and lives (ticks) are here so rockets.ts can size them without an
 * import cycle.
 */
export const LAND_MISSILE_KIND = NAVAL_SHELL_KIND + 1;
export const AIR_MISSILE_KIND = NAVAL_SHELL_KIND + 2;
export const TORPEDO_KIND = NAVAL_SHELL_KIND + 3;
export const LAND_MISSILE_SPEED = 140;
export const AIR_MISSILE_SPEED = 280;
export const TORPEDO_SPEED = 20;
/** About 2.9 km of flight for the land attack missile (2.5 km range, plus the climb), 3.2 km for the anti-air, 1.6 km of run for a torpedo. */
export const LAND_MISSILE_LIFE_TICKS = Math.round(2900 / LAND_MISSILE_SPEED / TICK_DT);
export const AIR_MISSILE_LIFE_TICKS = Math.round(3200 / AIR_MISSILE_SPEED / TICK_DT);
export const TORPEDO_LIFE_TICKS = Math.round(1600 / TORPEDO_SPEED / TICK_DT);
export const isLandMissile = (kind: number | undefined): boolean => kind === LAND_MISSILE_KIND;
export const isAirMissile = (kind: number | undefined): boolean => kind === AIR_MISSILE_KIND;
export const isTorpedo = (kind: number | undefined): boolean => kind === TORPEDO_KIND;
/** Any of the destroyer's own munitions that pass through her own hull on the way out. */
export const isShipMunition = (kind: number | undefined): boolean => isNavalShell(kind) || isLandMissile(kind) || isAirMissile(kind) || isTorpedo(kind);

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const toward = (from: number, to: number, step: number): number => from + clamp(to - from, -step, step);

/**
 * Slews the mount after the gunner's view (world yaw and pitch) for `dt`. Past the arc it waits at the arc's edge; it
 * goes the long way round rather than through the superstructure aft.
 */
export function stepMk45(v: Pick<VehicleState, 'yaw' | 'turret' | 'gun'>, aimYaw: number, aimPitch: number, dt: number): void {
  const turret = v.turret ?? 0;
  const want = clamp(wrap(aimYaw - v.yaw), -MK45_ARC, MK45_ARC);
  // Both are inside the arc, so the straight difference never crosses the stern.
  v.turret = toward(turret, want, MK45_TRAVERSE_RATE * dt);
  v.gun = toward(v.gun ?? 0, clamp(aimPitch, MK45_LOW, MK45_HIGH), MK45_ELEVATE_RATE * dt);
}

/** A point in the hull frame (bow -Z, y over the waterline) carried to the world. */
function hullPoint(v: Pick<VehicleState, 'x' | 'y' | 'z' | 'yaw'>, p: readonly [number, number, number]): { x: number; y: number; z: number } {
  const c = Math.cos(v.yaw);
  const s = Math.sin(v.yaw);
  return { x: v.x + p[0] * c + p[2] * s, y: v.y + p[1], z: v.z - p[0] * s + p[2] * c };
}

/** The muzzle and the barrel's unit direction (world), for the mount's turret and gun now. */
export function mk45Muzzle(v: Pick<VehicleState, 'x' | 'y' | 'z' | 'yaw' | 'turret' | 'gun'>): { x: number; y: number; z: number; dx: number; dy: number; dz: number } {
  const turret = v.turret ?? 0;
  const pitch = v.gun ?? 0;
  // The trunnions swing round the mount's axis with the turret.
  const [mx, , mz] = MK45_MOUNT;
  const ox = MK45_TRUNNION[0] - mx;
  const oz = MK45_TRUNNION[2] - mz;
  const c = Math.cos(turret);
  const s = Math.sin(turret);
  const trunnion = hullPoint(v, [mx + ox * c + oz * s, MK45_TRUNNION[1], mz - ox * s + oz * c]);
  const yaw = v.yaw + turret;
  const cp = Math.cos(pitch);
  const dx = -Math.sin(yaw) * cp;
  const dy = Math.sin(pitch);
  const dz = -Math.cos(yaw) * cp;
  return { x: trunnion.x + dx * MK45_BARREL, y: trunnion.y + dy * MK45_BARREL, z: trunnion.z + dz * MK45_BARREL, dx, dy, dz };
}

/** The gun's loader: rounds left in the drum and the ticks it can next fire and the drum is full again. */
export interface Mk45Loader {
  rounds: number;
  next: number;
  refilled: number;
}

export const newMk45Loader = (): Mk45Loader => ({ rounds: MK45_DRUM, next: 0, refilled: 0 });

/** Whether the gun can fire at `tick`: a round in the drum (or the empty drum refilled) and the last one's interval past. */
export function mk45Ready(l: Mk45Loader, tick: number): boolean {
  if (l.rounds === 0 && tick >= l.refilled) l.rounds = MK45_DRUM;
  return l.rounds > 0 && tick >= l.next;
}

/** Fires a round from the loader at `tick` (call after mk45Ready). The last round starts the drum's refill. */
export function mk45Fire(l: Mk45Loader, tick: number): void {
  l.rounds--;
  l.next = tick + MK45_INTERVAL_TICKS;
  if (l.rounds === 0) l.refilled = tick + MK45_REFILL_TICKS;
}

/**
 * Where a 5-inch round fired now comes down (the gunner's fall-of-shot marker): its arc stepped every `step` seconds
 * until it meets `floor` (the sea or the ground under it) or something `blocked` reports along a step (the fraction of
 * the step it got), or until its life runs out (an air burst). Pure.
 */
export function mk45Fall(
  v: Pick<VehicleState, 'x' | 'y' | 'z' | 'yaw' | 'turret' | 'gun'>,
  floor: (x: number, z: number) => number,
  blocked?: (from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }) => number | null,
  step = 0.2,
  muzzle?: { x: number; y: number; z: number; dx: number; dy: number; dz: number },
): { x: number; y: number; z: number; t: number; air: boolean } {
  const m = muzzle ?? mk45Muzzle(v);
  const life = NAVAL_SHELL_LIFE_TICKS * TICK_DT;
  let from = { x: m.x, y: m.y, z: m.z };
  for (let t = step; ; t += step) {
    const s = Math.min(t, life);
    const to = { x: m.x + m.dx * NAVAL_SHELL_SPEED * s, y: m.y + m.dy * NAVAL_SHELL_SPEED * s - 0.5 * MORTAR_GRAVITY * s * s, z: m.z + m.dz * NAVAL_SHELL_SPEED * s };
    const hit = blocked?.(from, to) ?? null;
    if (hit !== null) return { x: from.x + (to.x - from.x) * hit, y: from.y + (to.y - from.y) * hit, z: from.z + (to.z - from.z) * hit, t: s - step * (1 - hit), air: false };
    const ground = floor(to.x, to.z);
    if (to.y <= ground) {
      // Between the two samples, where it crossed the floor.
      const f = (from.y - ground) / Math.max(1e-6, from.y - to.y);
      return { x: from.x + (to.x - from.x) * f, y: ground, z: from.z + (to.z - from.z) * f, t: s - step * (1 - f), air: false };
    }
    if (s >= life) return { ...to, t: s, air: true };
    from = to;
  }
}
