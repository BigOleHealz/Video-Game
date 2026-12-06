import { VehicleModel } from './boat';
import type { Ray, WeaponDef } from './combat';
import type { VehicleState } from './vehicle';

/**
 * The destroyer's close-in guns (docs/PLAN.md, "Warship", phase 3): the Phalanx 20 mm Gatling on the hangar roof aft,
 * and the two Mk 38 25 mm chain guns on the 01 level amidships, port and starboard. Each has its own seat (seats.ts)
 * and its gunner aims with the camera, as the Black Hawk's door gunners do: rounds go where they look, inside the
 * mount's arc (none fires through the superstructure).
 *
 * The Phalanx is the ship's anti-aircraft and anti-rocket gun: a fast stream of tracer with an overheat bar, and a
 * rocket or missile that crosses the stream has a chance each round to burst early (combat.ts). Its aim rides the
 * snapshot (`mounts`: traverse and elevation from the hull) so every client sees the mount turn. The 25 mm guns fire
 * slower, harder-hitting rounds, with a small burst on boats and aircraft; bullets, so no building damage.
 *
 * Measured off the DDG-125 model in the hull frame (bow toward -Z, y over the waterline).
 */

/** The seats (seats.ts): helm 0, the 5-inch 1, then these, then the two bridge wings. */
export const PHALANX_SEAT = 2;
export const MK38_PORT_SEAT = 3;
export const MK38_STARBOARD_SEAT = 4;

export interface ShipMount {
  seat: number;
  /** What the mount is called on the seat panel and in its HUD line. */
  name: string;
  /** Its traverse axis at the trunnions' height (hull frame, m). */
  pivot: readonly [number, number, number];
  /** Trunnions to muzzle (m). */
  barrel: number;
  /** Where its arc is centred (rad from the bow, positive to port as yaw), and how far each way it goes. */
  centre: number;
  arc: number;
  /** Lowest and highest the barrel goes (rad). */
  low: number;
  high: number;
  /** How far over the trunnions the gunner's close camera rides (m): over the Phalanx's radome, so it never fills the view. */
  eye: number;
  weapon: WeaponDef;
}

const DEG = Math.PI / 180;

/** The Phalanx's 20 mm: a stream of tracer (one round a tick), each a light hit, out to 600 m. */
export const PHALANX_GUN: WeaponDef = { name: 'phalanx', kind: 'gun', damage: 14, headshot: 1, interval: 1, magazine: 0, reloadTicks: 0, range: 600 };
/** The Mk 38's 25 mm: five rounds a second, each a heavy hit, out to 1 km. */
export const MK38_GUN: WeaponDef = { name: 'mk38', kind: 'gun', damage: 40, headshot: 1, interval: 6, magazine: 0, reloadTicks: 0, range: 1000 };

/** The Phalanx on the hangar roof: it covers everything but the 60° cone forward over the superstructure. */
export const PHALANX: ShipMount = { seat: PHALANX_SEAT, name: 'Phalanx', pivot: [0.45, 11.9, 27.4], barrel: 1.6, centre: Math.PI, arc: 150 * DEG, low: -20 * DEG, high: 85 * DEG, eye: 3.4, weapon: PHALANX_GUN };
export const MK38_PORT: ShipMount = { seat: MK38_PORT_SEAT, name: '25 mm port', pivot: [-6.4, 10.2, 4], barrel: 2.2, centre: Math.PI / 2, arc: 85 * DEG, low: -20 * DEG, high: 50 * DEG, eye: 1.3, weapon: MK38_GUN };
export const MK38_STARBOARD: ShipMount = { ...MK38_PORT, seat: MK38_STARBOARD_SEAT, name: '25 mm starboard', pivot: [6.4, 10.2, 4], centre: -Math.PI / 2 };
export const SHIP_MOUNTS: readonly ShipMount[] = [PHALANX, MK38_PORT, MK38_STARBOARD];

/** The mount worked from `seat` aboard `v`, or null (not a destroyer, or not a gun seat). */
export function shipMount(v: Pick<VehicleState, 'model'> | undefined, seat: number | undefined): ShipMount | null {
  if (v?.model !== VehicleModel.Destroyer) return null;
  return SHIP_MOUNTS.find((m) => m.seat === seat) ?? null;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Where the mount points for a view (world yaw and pitch): traverse from the bow and elevation, held inside its arc. */
export function mountAim(m: ShipMount, shipYaw: number, aimYaw: number, aimPitch: number): { traverse: number; elevation: number } {
  const off = clamp(wrap(aimYaw - shipYaw - m.centre), -m.arc, m.arc);
  return { traverse: wrap(m.centre + off), elevation: clamp(aimPitch, m.low, m.high) };
}

/** Whether the view (world yaw) is inside the mount's arc, so its rounds go where the gunner looks. */
export function inMountArc(m: ShipMount, shipYaw: number, aimYaw: number): boolean {
  return Math.abs(wrap(aimYaw - shipYaw - m.centre)) <= m.arc + 1e-9;
}

/** The muzzle and the barrel's direction (world) for a mount's traverse and elevation. */
export function mountRay(v: Pick<VehicleState, 'x' | 'y' | 'z' | 'yaw'>, m: ShipMount, traverse: number, elevation: number): Ray {
  const c = Math.cos(v.yaw);
  const s = Math.sin(v.yaw);
  const [px, py, pz] = m.pivot;
  const yaw = v.yaw + traverse;
  const cp = Math.cos(elevation);
  const dx = -Math.sin(yaw) * cp;
  const dy = Math.sin(elevation);
  const dz = -Math.cos(yaw) * cp;
  const ox = v.x + px * c + pz * s;
  const oz = v.z - px * s + pz * c;
  return { ox: ox + dx * m.barrel, oy: v.y + py + dy * m.barrel, oz: oz + dz * m.barrel, dx, dy, dz };
}

/** The Phalanx turns fast (rad/s): traverse and elevation. */
export const PHALANX_TRAVERSE_RATE = 100 * DEG;
export const PHALANX_ELEVATE_RATE = 90 * DEG;

/**
 * Slews the Phalanx after its gunner's view for `dt`, inside its arc. Its aim is `mounts` [traverse, elevation] (rad
 * from the hull), on the wire for model 12, so everyone sees it turn.
 */
export function stepPhalanx(v: Pick<VehicleState, 'yaw' | 'mounts'>, aimYaw: number, aimPitch: number, dt: number): void {
  const want = mountAim(PHALANX, v.yaw, aimYaw, aimPitch);
  const now = v.mounts ?? [PHALANX.centre, 0];
  // Measured from the arc's centre (aft) both stay inside ±arc, so the straight step never swings through the bow.
  const from = wrap(now[0]! - PHALANX.centre);
  const to = wrap(want.traverse - PHALANX.centre);
  const step = (a: number, b: number, rate: number): number => a + clamp(b - a, -rate * dt, rate * dt);
  v.mounts = [wrap(PHALANX.centre + step(from, to, PHALANX_TRAVERSE_RATE)), step(now[1]!, want.elevation, PHALANX_ELEVATE_RATE)];
}

/** The Phalanx's barrels heat with every round and lock out once they're too hot, until they've cooled right down. */
export interface PhalanxHeat {
  heat: number;
  /** Locked out (overheated) until the heat is back under PHALANX_RESUME. */
  locked: boolean;
}
/** Heat each round adds: four seconds of continuous fire overheats it. */
export const PHALANX_HEAT_PER_ROUND = 1 / 120;
/** Heat shed each tick it isn't firing: back from full in about five seconds. */
export const PHALANX_COOL_PER_TICK = 1 / 150;
/** Overheated, it fires again once its heat is under this. */
export const PHALANX_RESUME = 0.35;

export const newPhalanxHeat = (): PhalanxHeat => ({ heat: 0, locked: false });

/** One tick of the Phalanx's heat: whether it may fire this tick if the trigger is held (and adds the round's heat if so). */
export function phalanxTick(h: PhalanxHeat, firing: boolean): boolean {
  if (h.locked && h.heat < PHALANX_RESUME) h.locked = false;
  if (firing && !h.locked) {
    h.heat = Math.min(1, h.heat + PHALANX_HEAT_PER_ROUND);
    if (h.heat >= 1) h.locked = true;
    return true;
  }
  h.heat = Math.max(0, h.heat - PHALANX_COOL_PER_TICK);
  return false;
}

/** How close (m) a rocket must pass to the Phalanx's stream to be at risk, and its chance each round there of bursting. */
export const INTERCEPT_RADIUS = 6;
export const INTERCEPT_CHANCE = 0.12;

/** How far a point is from a ray of `length` (m), and how far along it its nearest point is. */
export function rayMiss(ray: Ray, length: number, x: number, y: number, z: number): { miss: number; along: number } {
  const wx = x - ray.ox;
  const wy = y - ray.oy;
  const wz = z - ray.oz;
  const along = clamp(wx * ray.dx + wy * ray.dy + wz * ray.dz, 0, length);
  return { miss: Math.hypot(wx - ray.dx * along, wy - ray.dy * along, wz - ray.dz * along), along };
}
