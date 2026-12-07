import { VehicleModel } from './boat';
import type { Ray, WeaponDef } from './combat';
import type { VehicleState } from './vehicle';

/**
 * The destroyer's close-in guns (docs/PLAN.md, "Warship", phase 3): the Phalanx 20 mm Gatling on the hangar roof aft,
 * and the two Mk 38 25 mm chain guns on her main deck amidships, port and starboard. Each has its own seat (seats.ts)
 * and its gunner aims with the camera, as the Black Hawk's door gunners do: rounds go where they look, inside the
 * mount's arc (none fires through the superstructure).
 *
 * The Phalanx is the ship's anti-aircraft and anti-rocket gun: a fast stream of tracer with an overheat bar, and a
 * rocket or missile that crosses the stream has a chance each round to burst early (combat.ts). Its aim rides the
 * snapshot (`mounts`: traverse and elevation from the hull, the Phalanx's then each 25 mm's) so every client sees the
 * mounts turn. The 25 mm guns fire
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
  /** Its pair in `mounts` (traverse at 2 × slot, elevation after it). */
  slot: number;
  /** How fast it slews (rad/s): traverse and elevation. */
  traverseRate: number;
  elevateRate: number;
}

const DEG = Math.PI / 180;

/** The Phalanx's 20 mm: a stream of tracer (one round a tick), each a light hit, out to 600 m. */
export const PHALANX_GUN: WeaponDef = { name: 'phalanx', kind: 'gun', damage: 14, headshot: 1, interval: 1, magazine: 0, reloadTicks: 0, range: 600 };
/** The Mk 38's 25 mm: five rounds a second, each a heavy hit, out to 1 km. */
export const MK38_GUN: WeaponDef = { name: 'mk38', kind: 'gun', damage: 40, headshot: 1, interval: 6, magazine: 0, reloadTicks: 0, range: 1000 };

/** The Phalanx on the hangar roof: it covers everything but the 60° cone forward over the superstructure. */
export const PHALANX: ShipMount = { seat: PHALANX_SEAT, name: 'Phalanx', pivot: [0.45, 11.9, 27.4], barrel: 1.6, centre: Math.PI, arc: 150 * DEG, low: -20 * DEG, high: 85 * DEG, eye: 3.4, weapon: PHALANX_GUN, slot: 0, traverseRate: 100 * DEG, elevateRate: 90 * DEG };
/**
 * The Mk 38s at her main deck's edge amidships, built pointing out on their beams. Measured off the model (their own
 * material): the port mount's traverse axis at x -8.2, z 2.06, the starboard's at 7.75, 3.19 (not mirror images), the
 * barrels 6 m over the waterline and 2.4 m long.
 */
export const MK38_PORT: ShipMount = { seat: MK38_PORT_SEAT, name: '25 mm port', pivot: [-8.2, 6.0, 2.06], barrel: 2.4, centre: Math.PI / 2, arc: 85 * DEG, low: -20 * DEG, high: 50 * DEG, eye: 1.3, weapon: MK38_GUN, slot: 1, traverseRate: 80 * DEG, elevateRate: 60 * DEG };
export const MK38_STARBOARD: ShipMount = { ...MK38_PORT, seat: MK38_STARBOARD_SEAT, name: '25 mm starboard', pivot: [7.75, 5.94, 3.19], centre: -Math.PI / 2, slot: 2 };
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
export const PHALANX_TRAVERSE_RATE = PHALANX.traverseRate;
export const PHALANX_ELEVATE_RATE = PHALANX.elevateRate;

/** `mounts` at rest: each mount at the centre of its arc, level. */
export const MOUNTS_AT_REST: readonly number[] = SHIP_MOUNTS.flatMap((m) => [m.centre, 0]);

/** A mount's traverse and elevation in `mounts` (rest if the field is short or missing). */
export function mountPose(mounts: readonly number[] | undefined, m: ShipMount): { traverse: number; elevation: number } {
  const k = m.slot * 2;
  return { traverse: mounts?.[k] ?? m.centre, elevation: mounts?.[k + 1] ?? 0 };
}

/**
 * Slews mount `m` after its gunner's view for `dt`, inside its arc. The aims are `mounts` (rad from the hull, a pair per
 * mount by slot), on the wire for model 12, so everyone sees them turn.
 */
export function stepMount(v: Pick<VehicleState, 'yaw' | 'mounts'>, m: ShipMount, aimYaw: number, aimPitch: number, dt: number): void {
  const want = mountAim(m, v.yaw, aimYaw, aimPitch);
  const now = mountPose(v.mounts, m);
  // Measured from the arc's centre both stay inside ±arc, so the straight step never swings the wrong way round.
  const from = wrap(now.traverse - m.centre);
  const to = wrap(want.traverse - m.centre);
  const step = (a: number, b: number, rate: number): number => a + clamp(b - a, -rate * dt, rate * dt);
  const next = v.mounts && v.mounts.length >= MOUNTS_AT_REST.length ? [...v.mounts] : [...MOUNTS_AT_REST].map((r, i) => v.mounts?.[i] ?? r);
  next[m.slot * 2] = wrap(m.centre + step(from, to, m.traverseRate));
  next[m.slot * 2 + 1] = step(now.elevation, want.elevation, m.elevateRate);
  v.mounts = next;
}

/** Slews the Phalanx (stepMount). */
export function stepPhalanx(v: Pick<VehicleState, 'yaw' | 'mounts'>, aimYaw: number, aimPitch: number, dt: number): void {
  stepMount(v, PHALANX, aimYaw, aimPitch, dt);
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
