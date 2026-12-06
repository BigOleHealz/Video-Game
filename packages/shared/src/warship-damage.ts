import { TICK_HZ } from './constants';
import { WATER_LEVEL } from './water';
// warship.ts imports this module too: its constants are only read inside functions here, so the cycle is harmless.
import { DESTROYER_BEAM, DESTROYER_HULL_TOP, DESTROYER_KEEL, DESTROYER_LENGTH } from './warship';

/**
 * The destroyer's damage and sinking (docs/PLAN.md, "Damage and sinking"). The server owns it all; the ship carries it
 * in fields already on the wire, so the helm's prediction and every client draw the same attitude:
 * - `health` (0..VEHICLE_HEALTH) is the whole ship's, about fifteen rockets' worth (armor.ts scales each hit).
 * - `dents` holds her flooding, 0..255 each: the bow, midships and stern zones (FLOOD_BOW..FLOOD_STERN), then how much
 *   came in on her port and starboard sides (FLOOD_PORT, FLOOD_STARBOARD), which sets her list.
 * - `wrecked` with `y`, `pitch` and `roll` is the sinking and the wreck on the seabed (sinkPose).
 */
export const FLOOD_BOW = 0;
export const FLOOD_MID = 1;
export const FLOOD_STERN = 2;
export const FLOOD_PORT = 3;
export const FLOOD_STARBOARD = 4;
export const FLOOD_SLOTS = 5;

/** Height of the superstructure's top over the waterline (m) where it stands (z -35..+20 in the hull frame). */
const SUPERSTRUCTURE_TOP = 30;
const SUPERSTRUCTURE: readonly [number, number] = [-35, 20];

/** The hull frame of a point: metres to her right (starboard) and aft of her centre. */
export function hullFrame(v: { x: number; z: number; yaw: number }, x: number, z: number): { right: number; back: number } {
  const dx = x - v.x;
  const dz = z - v.z;
  const c = Math.cos(v.yaw);
  const s = Math.sin(v.yaw);
  return { right: dx * c - dz * s, back: dx * s + dz * c };
}

/**
 * How far a point is from her steel (m): 0 on or inside the hull or superstructure. A blast measures to this, not to
 * her centre, so a rocket on her bow hurts her as much as one amidships.
 */
export function destroyerHullDistance(v: { x: number; y: number; z: number; yaw: number }, x: number, y: number, z: number): number {
  const { right, back } = hullFrame(v, x, z);
  const out = (d: number, half: number): number => Math.max(0, Math.abs(d) - half);
  const top = back > SUPERSTRUCTURE[0] && back < SUPERSTRUCTURE[1] ? SUPERSTRUCTURE_TOP : DESTROYER_HULL_TOP;
  const rel = y - v.y;
  const up = rel > top ? rel - top : rel < -DESTROYER_KEEL ? -DESTROYER_KEEL - rel : 0;
  return Math.hypot(out(right, DESTROYER_BEAM / 2), out(back, DESTROYER_LENGTH / 2), up);
}

/** Which zone a hit at (x, z) lands in: the forward, middle or after third of her. */
export function hullZone(v: { x: number; z: number; yaw: number }, x: number, z: number): number {
  const { back } = hullFrame(v, x, z);
  return back < -DESTROYER_LENGTH / 6 ? FLOOD_BOW : back > DESTROYER_LENGTH / 6 ? FLOOD_STERN : FLOOD_MID;
}

/** Health lost (of VEHICLE_HEALTH) that puts a zone fully under: a third of the ship. */
const ZONE_SHARE = 1 / 3;

/**
 * Her flooding after a hit costing `lost` health (of `full`) at (x, z), or with no point (a grounding, a crash) spread
 * along her keel. Returns a new array (the old one may be a snapshot's).
 */
export function floodAfterHit(v: { x: number; z: number; yaw: number; dents?: number[] | undefined }, lost: number, full: number, at?: { x: number; z: number }): number[] {
  const flood = Array.from({ length: FLOOD_SLOTS }, (_, i) => v.dents?.[i] ?? 0);
  const share = (lost / full / ZONE_SHARE) * 255;
  const add = (i: number, amount: number): void => {
    flood[i] = Math.min(255, Math.round(flood[i]! + amount));
  };
  if (!at) {
    for (const i of [FLOOD_BOW, FLOOD_MID, FLOOD_STERN]) add(i, share / 3);
    return flood;
  }
  add(hullZone(v, at.x, at.z), share);
  add(hullFrame(v, at.x, at.z).right >= 0 ? FLOOD_STARBOARD : FLOOD_PORT, share);
  return flood;
}

/** Most trim (bow or stern down) and list her flooding gives her afloat (rad). */
export const FLOOD_TRIM = 0.035;
export const FLOOD_LIST = 0.12;

/** Her flooding's trim (positive bow down, as `pitch`) and list (positive to starboard, as `roll`), rad. */
export function floodAttitude(dents: readonly number[] | undefined): { pitch: number; roll: number } {
  if (!dents) return { pitch: 0, roll: 0 };
  const f = (i: number): number => (dents[i] ?? 0) / 255;
  return { pitch: (f(FLOOD_BOW) - f(FLOOD_STERN)) * FLOOD_TRIM, roll: (f(FLOOD_STARBOARD) - f(FLOOD_PORT)) * FLOOD_LIST };
}

/** Share of her top speed her flooding leaves: 40 % off with two zones under, never under 40 % of it. */
export function floodSpeedFactor(dents: readonly number[] | undefined): number {
  if (!dents) return 1;
  const under = [FLOOD_BOW, FLOOD_MID, FLOOD_STERN].reduce((sum, i) => sum + (dents[i] ?? 0) / 255, 0);
  return Math.max(0.4, 1 - 0.2 * under);
}

/** She goes down over this long once her health is gone (ticks), rolling over in the last stretch. */
export const SHIP_SINK_TICKS = 75 * TICK_HZ;
/** The last part of the sinking (ticks): she rolls and slides under. */
export const SHIP_ROLL_TICKS = 20 * TICK_HZ;
/** The wreck lies on the seabed this long from going down (ticks), then a fresh ship comes to the anchorage. */
export const WRECK_REST_TICKS = 600 * TICK_HZ;
/** A wreck in the cruise channel clears sooner (ticks), so the only way north and south is never blocked for long. */
export const CHANNEL_WRECK_TICKS = 120 * TICK_HZ;
/** The cruise channel under the high bridge (x), where a wreck clears early. */
export const CRUISE_CHANNEL_X: readonly [number, number] = [2400, 2600];

/** Her deck awash before she rolls (m her waterline goes under). A function: warship.ts's constants load after this module. */
const settle = (): number => DESTROYER_HULL_TOP - 3;
/** How far over she lies on the bottom, and the trim she keeps there (rad). */
const REST_ROLL = 0.42;
const REST_PITCH = 0.04;

/**
 * Where she is `ticks` after her health ran out, sinking over `floor` (the seabed's height under her, destroyerFloor):
 * her waterline's height, trim and list. She settles by the more flooded end and side, rolls in the last 20 s, slides
 * under, and rests on the bottom heeled over.
 */
export function sinkPose(ticks: number, dents: readonly number[] | undefined, floor: number): { y: number; pitch: number; roll: number } {
  const SETTLE = settle();
  const lean = floodAttitude(dents);
  const bowDown = lean.pitch >= 0 ? 1 : -1;
  const toStarboard = lean.roll >= 0 ? 1 : -1;
  const rest = Math.min(WATER_LEVEL - SETTLE - 2, floor + DESTROYER_KEEL * 0.8);
  const settleTicks = SHIP_SINK_TICKS - SHIP_ROLL_TICKS;
  if (ticks <= settleTicks) {
    // Settling: she goes down by the head (or stern) and lists, slowly at first.
    const t = Math.max(0, ticks) / settleTicks;
    const k = t * t * (3 - 2 * t);
    return { y: WATER_LEVEL - SETTLE * k, pitch: lean.pitch + bowDown * 0.05 * k, roll: lean.roll + toStarboard * 0.12 * k };
  }
  const t = Math.min(1, (ticks - settleTicks) / SHIP_ROLL_TICKS);
  const k = t * t;
  const startPitch = lean.pitch + bowDown * 0.05;
  const startRoll = lean.roll + toStarboard * 0.12;
  // Rolling: past her rest heel at the moment she goes under, then easing back as she slides to the bottom.
  const roll = startRoll + (toStarboard * (REST_ROLL + 0.5) - startRoll) * Math.sin(t * Math.PI * 0.5) - toStarboard * 0.5 * k * k;
  return { y: WATER_LEVEL - SETTLE + (rest - (WATER_LEVEL - SETTLE)) * k, pitch: startPitch + (bowDown * REST_PITCH - startPitch) * t, roll };
}
