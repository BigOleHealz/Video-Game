import { TICK_DT } from './constants';
import { VehicleModel } from './boat';
import type { LandShape } from './armor';
import type { CarSpec, VehicleState } from './vehicle';

/**
 * Turtle Rocks battery's guns (docs/PLAN.md, "Turtle Rocks battery"; issue #809, phase 2): the two 3-inch quick-firers
 * on their pedestals in the gun pits (world/turtle-battery.ts `batteryGuns`), manned like a vehicle with one seat. The
 * gunner stands at the breech and the gun follows their view at its handwheels' rates, inside its arc over the parapet;
 * the trigger fires a shell on the destroyer's 5-inch arc (warship-guns.ts NAVAL_SHELL_KIND), one every 4 s from the
 * pit's ready rack of 12, which takes 15 s to fill from the magazine once it's empty. Unlimited racks.
 *
 * Each gun is a vehicle that never moves (its own model, CoastalGun): its aim rides the tank's `turret` and `gun`
 * fields (turret from its seaward line, positive to port as yaw; gun the elevation), so everyone sees it turn, and the
 * client turns the scanned gun (client/cays-battery.ts) to match. Shells can't hurt it.
 *
 * Measured off the gun model (tools/assets make-coastal-battery.ts): the turntable's centre is the vehicle's origin.
 */

/** The guns' vehicle ids, one per pit: under the warships' (96 on), after the aircraft's (80 on). */
export const COASTAL_GUN_ID_BASE = 94;
export const COASTAL_GUN_COUNT = 2;
export const isCoastalGun = (v: { model?: number } | undefined): boolean => v?.model === VehicleModel.CoastalGun;

/** The trunnions (where the barrel elevates about) over the turntable's centre, and trunnions to muzzle (m). */
export const COASTAL_GUN_TRUNNION: readonly [number, number, number] = [0, 1.85, -0.18];
export const COASTAL_GUN_BARREL = 4.1;
/** Traverse either side of seaward, and elevation (rad): kept over the parapet; the real mounting's +15° tops it. */
export const COASTAL_GUN_ARC = (80 * Math.PI) / 180;
export const COASTAL_GUN_LOW = (-2 * Math.PI) / 180;
export const COASTAL_GUN_HIGH = (15 * Math.PI) / 180;
/** Handwheel rates (rad/s): brisker than the real crew's so a gunner can follow a boat. */
export const COASTAL_GUN_TRAVERSE_RATE = (20 * Math.PI) / 180;
export const COASTAL_GUN_ELEVATE_RATE = (8 * Math.PI) / 180;
/** One round every 4 s; the ready rack's 12 rounds, and its 15 s refill. */
export const COASTAL_GUN_INTERVAL_TICKS = Math.round(4 / TICK_DT);
export const COASTAL_GUN_RACK = 12;
export const COASTAL_GUN_REFILL_TICKS = Math.round(15 / TICK_DT);

/** Its collision box (the pedestal and shield) and where the gunner steps off: to the pit floor beside the breech. */
export const COASTAL_GUN_SHAPE: LandShape = { halfWidth: 0.85, halfLength: 0.85, halfHeight: 1.1, boardRange: 2.2, exitSide: 1.4 };
/** For contacts: a pedestal bolted into concrete moves for nothing. */
export const COASTAL_GUN_SPEC: CarSpec = { id: 'coastal-gun', mass: 1e6, inertia: 1e9, driveForce: 0, power: 0, brakeForce: 0, maxSpeed: 0, spinAt: Infinity };

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const toward = (from: number, to: number, step: number): number => from + clamp(to - from, -step, step);

/** Turns the gun after its gunner's view (world yaw and pitch) for `dt`; past the arc it waits at the arc's edge. */
export function stepCoastalGun(v: Pick<VehicleState, 'yaw' | 'turret' | 'gun'>, aimYaw: number, aimPitch: number, dt: number): void {
  const want = clamp(wrap(aimYaw - v.yaw), -COASTAL_GUN_ARC, COASTAL_GUN_ARC);
  v.turret = toward(v.turret ?? 0, want, COASTAL_GUN_TRAVERSE_RATE * dt);
  v.gun = toward(v.gun ?? 0, clamp(aimPitch, COASTAL_GUN_LOW, COASTAL_GUN_HIGH), COASTAL_GUN_ELEVATE_RATE * dt);
}

/** The muzzle and the barrel's unit direction (world), for the gun's turret and elevation now. */
export function coastalGunMuzzle(v: Pick<VehicleState, 'x' | 'y' | 'z' | 'yaw' | 'turret' | 'gun'>): { x: number; y: number; z: number; dx: number; dy: number; dz: number } {
  const yaw = v.yaw + (v.turret ?? 0);
  const pitch = v.gun ?? 0;
  const [, ty, tz] = COASTAL_GUN_TRUNNION;
  // The trunnions sit a little forward of the pedestal's axis, and swing round it with the traverse.
  const tx = v.x - Math.sin(yaw) * -tz;
  const tzw = v.z - Math.cos(yaw) * -tz;
  const cp = Math.cos(pitch);
  const dx = -Math.sin(yaw) * cp;
  const dy = Math.sin(pitch);
  const dz = -Math.cos(yaw) * cp;
  return { x: tx + dx * COASTAL_GUN_BARREL, y: v.y + ty + dy * COASTAL_GUN_BARREL, z: tzw + dz * COASTAL_GUN_BARREL, dx, dy, dz };
}

/** How far behind the pedestal's axis the gunner stands, at the breech (m). */
export const COASTAL_GUNNER_BACK = 1.35;

/** Where the gunner stands (at the breech, behind the barrel) and faces (along it), for the gun's traverse now. */
export function coastalGunnerAt(v: Pick<VehicleState, 'x' | 'z' | 'yaw' | 'turret'>): { x: number; z: number; yaw: number } {
  const yaw = v.yaw + (v.turret ?? 0);
  return { x: v.x + Math.sin(yaw) * COASTAL_GUNNER_BACK, z: v.z + Math.cos(yaw) * COASTAL_GUNNER_BACK, yaw };
}

/** A gun's ready rack: rounds left, and the ticks it can next fire and the rack is full again. */
export interface CoastalGunRack {
  rounds: number;
  next: number;
  refilled: number;
}

export const newCoastalGunRack = (): CoastalGunRack => ({ rounds: COASTAL_GUN_RACK, next: 0, refilled: 0 });

/** Whether the gun can fire at `tick`: a round in the rack (or the empty rack refilled) and the last one's interval past. */
export function coastalGunReady(r: CoastalGunRack, tick: number): boolean {
  if (r.rounds === 0 && tick >= r.refilled) r.rounds = COASTAL_GUN_RACK;
  return r.rounds > 0 && tick >= r.next;
}

/** Fires a round from the rack at `tick` (call after coastalGunReady). The last round starts the rack's refill. */
export function coastalGunFire(r: CoastalGunRack, tick: number): void {
  r.rounds--;
  r.next = tick + COASTAL_GUN_INTERVAL_TICKS;
  if (r.rounds === 0) r.refilled = tick + COASTAL_GUN_REFILL_TICKS;
}
