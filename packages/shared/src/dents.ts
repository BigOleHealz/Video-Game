import type { VehicleState } from './vehicle';

/**
 * Crumple zones. A car keeps how badly each side is caved in (0..DENT_FULL), the server adds to them
 * from where each impact landed, and clients bend the body to match. Front damage costs top speed,
 * and a car caved in on one side pulls toward it.
 */
export const Dent = { Front: 0, Rear: 1, Left: 2, Right: 3, Roof: 4 } as const;
export const DENT_ZONES = 5;
export const DENT_FULL = 255;
/** Impacts slower than this (m/s) leave no mark. Lower than CRASH_DAMAGE_SPEED: a firm nudge scuffs the bumper. */
export const DENT_SPEED = 3;
/** Dent per m/s over DENT_SPEED. A head-on hit at about 28 m/s caves a side in completely. */
export const DENT_PER_MS = 10.5;
/** An explosion at point blank: dents the side facing it this much, and the roof by DENT_BLAST_ROOF of it. */
export const DENT_BLAST = 160;
export const DENT_BLAST_ROOF = 0.6;
/** Top speed lost with the front fully caved in. */
export const DENT_TOP_SPEED_LOSS = 0.3;
/** Steering pull (of full lock) with one side fully caved in and the other untouched. */
export const DENT_PULL = 0.1;

/**
 * Adds a dent to `v` from an impact in world direction (dx, dz) from its centre (toward what hit it).
 * Split between the end and the side it came from by angle, so a corner hit dents both.
 */
export function dentVehicle(v: VehicleState, dx: number, dz: number, amount: number): void {
  if (!(amount > 0)) return;
  const length = Math.hypot(dx, dz);
  if (length < 1e-6) return;
  const f = (-Math.sin(v.yaw) * dx - Math.cos(v.yaw) * dz) / length;
  const r = (Math.cos(v.yaw) * dx - Math.sin(v.yaw) * dz) / length;
  const along = Math.abs(f) / (Math.abs(f) + Math.abs(r));
  const dents = (v.dents ??= [0, 0, 0, 0, 0]);
  add(dents, f >= 0 ? Dent.Front : Dent.Rear, amount * along);
  add(dents, r >= 0 ? Dent.Right : Dent.Left, amount * (1 - along));
}

/** Dents the roof (an explosion or something heavy landing on it). */
export function dentRoof(v: VehicleState, amount: number): void {
  if (!(amount > 0)) return;
  add((v.dents ??= [0, 0, 0, 0, 0]), Dent.Roof, amount);
}

function add(dents: number[], zone: number, amount: number): void {
  dents[zone] = Math.min(DENT_FULL, Math.round((dents[zone] ?? 0) + amount));
}

/** The share of top speed the car still has. */
export function dentSpeedScale(v: Pick<VehicleState, 'dents'>): number {
  return v.dents ? 1 - DENT_TOP_SPEED_LOSS * (v.dents[Dent.Front]! / DENT_FULL) : 1;
}

/** The steering the bent car adds by itself (positive pulls right). */
export function dentPull(v: Pick<VehicleState, 'dents'>): number {
  return v.dents ? (DENT_PULL * (v.dents[Dent.Right]! - v.dents[Dent.Left]!)) / DENT_FULL : 0;
}
