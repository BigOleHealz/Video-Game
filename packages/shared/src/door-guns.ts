import { attitudeQuat, BLACK_HAWK, rotate } from './aircraft';
import { VehicleModel } from './boat';
import type { Ray, WeaponDef } from './combat';
import type { VehicleState } from './vehicle';

/**
 * The Black Hawk's door guns: an M134 minigun on a pintle in each open cabin door, worked by whoever sits in that
 * door's gunner seat (seats.ts: seat 1 the left door, seat 2 the right). The gun swings toward the gunner's camera aim
 * within its arc of the door: well aft, less far forward (the stub wing and its pylons are there), down steeply, a
 * little up. The arc is the body's, so a banking helicopter tips its low side's gun further down at the ground.
 * Pure and shared: the server fires along doorGunRay, and every client draws the gun and its rounds from the same
 * numbers.
 */
export interface DoorGun {
  /** -1 the left (port) door, 1 the right. */
  side: -1 | 1;
  /** The pintle the gun turns on, in the body frame (m): right, up over the origin (the wheels), forward. */
  pivot: { right: number; up: number; forward: number };
  /** The muzzle's distance ahead of the pintle along the barrels (m). */
  barrel: number;
  /** How far the gun swings from straight out of the door toward the nose and toward the tail (rad). */
  fore: number;
  aft: number;
  /** Lowest and highest the barrels go from the body's level (rad, up positive). */
  low: number;
  high: number;
  /** Half-angle of the rounds' scatter (rad). */
  spread: number;
}

/**
 * The minigun's rounds: 7.62 mm, hitscan like the Apache's chain gun but lighter and much faster. One round every
 * other tick (900 a minute; the real gun's 3,000 would be 100 shot events a second per gunner), a light scatter.
 */
export const MINIGUN: WeaponDef = { name: 'minigun', kind: 'gun', damage: 20, headshot: 1, interval: 2, magazine: 0, reloadTicks: 0, range: 450 };

/**
 * The pintles: in each doorway's forward half, just inside the door line (the cabin's walls are 1.17 m out, the door
 * skin 1.3 m), at a seated gunner's chest height (the cabin floor is 0.86 m up).
 */
const PIVOT = { right: 1.22, up: 1.72, forward: 2.5 };
const LEFT_GUN: DoorGun = { side: -1, pivot: { ...PIVOT, right: -PIVOT.right }, barrel: 0.78, fore: 0.95, aft: 1.35, low: -1.05, high: 0.35, spread: 0.01 };
const RIGHT_GUN: DoorGun = { ...LEFT_GUN, side: 1, pivot: PIVOT };

/** The Black Hawk's gunner seats (seats.ts), left door then right. */
export const BLACK_HAWK_LEFT_GUNNER = 1;
export const BLACK_HAWK_RIGHT_GUNNER = 2;

/** The door gun worked from seat `seat` of vehicle `v`, or null if that seat has none. */
export function doorGun(v: Pick<VehicleState, 'model'>, seat: number | undefined): DoorGun | null {
  if (v.model !== VehicleModel.BlackHawk) return null;
  return seat === BLACK_HAWK_LEFT_GUNNER ? LEFT_GUN : seat === BLACK_HAWK_RIGHT_GUNNER ? RIGHT_GUN : null;
}

/** Every door gun a vehicle carries, with the seat that works it. */
export function doorGuns(v: Pick<VehicleState, 'model'>): readonly { seat: number; gun: DoorGun }[] {
  return v.model === VehicleModel.BlackHawk ? BLACK_HAWK_GUNS : [];
}
const BLACK_HAWK_GUNS = [
  { seat: BLACK_HAWK_LEFT_GUNNER, gun: LEFT_GUN },
  { seat: BLACK_HAWK_RIGHT_GUNNER, gun: RIGHT_GUN },
];

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

type Attitude = Pick<VehicleState, 'yaw' | 'pitch' | 'roll'>;

/**
 * Where the gun points for a camera aim of world `yaw`, `pitch` (up positive), in the body's own frame: `yaw` about
 * the body's up from its nose (left positive, as world yaws are), `pitch` up from the body's level. Clamped to the
 * gun's arc, so it stops at the edges and the camera can look on past them.
 */
export function doorGunAim(v: Attitude, gun: DoorGun, yaw: number, pitch: number): { yaw: number; pitch: number } {
  const q = attitudeQuat(v.yaw, v.pitch, v.roll);
  const cp = Math.cos(pitch);
  // The aim into the body frame (the attitude's inverse).
  const d = rotate({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, -Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
  const out = -gun.side * (Math.PI / 2);
  // Toward the nose is the sign of the side: forward of out on the right door is a positive turn.
  const off = clamp(wrap(Math.atan2(-d.x, -d.z) - out) * gun.side, -gun.aft, gun.fore) * gun.side;
  return { yaw: out + off, pitch: clamp(Math.asin(clamp(d.y, -1, 1)), gun.low, gun.high) };
}

/** A body-frame direction for a local yaw and pitch, as world yaws and pitches map to world directions. */
function localDirection(yaw: number, pitch: number): { x: number; y: number; z: number } {
  const cp = Math.cos(pitch);
  return { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp };
}

/**
 * The ray a round leaves the door gun along, for a camera aim of world `yaw`, `pitch`. `jitter` is two numbers in
 * -1..1 (a seeded scatter). The muzzle swings with the barrels about the pintle. The body turns about its box's
 * centre, as the client draws it, so the rounds leave from the gun as drawn.
 */
export function doorGunRay(v: Pick<VehicleState, 'x' | 'y' | 'z' | 'yaw' | 'pitch' | 'roll'>, gun: DoorGun, yaw: number, pitch: number, jitter: readonly [number, number] = [0, 0]): Ray {
  const aim = doorGunAim(v, gun, yaw, pitch);
  const q = attitudeQuat(v.yaw, v.pitch, v.roll);
  const barrel = localDirection(aim.yaw, aim.pitch);
  const c = BLACK_HAWK.centre;
  const p = rotate(q, gun.pivot.right + barrel.x * gun.barrel, gun.pivot.up - c + barrel.y * gun.barrel, -gun.pivot.forward + barrel.z * gun.barrel);
  p.y += c;
  const shot = localDirection(aim.yaw + jitter[0] * gun.spread, aim.pitch + jitter[1] * gun.spread);
  const d = rotate(q, shot.x, shot.y, shot.z);
  return { ox: v.x + p.x, oy: v.y + p.y, oz: v.z + p.z, dx: d.x, dy: d.y, dz: d.z };
}
