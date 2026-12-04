import { TICK_HZ } from './constants';
import { GEAR_DESK } from './gear';
import type { PlayerState } from './movement';
import { unset } from './shape';

/**
 * The diver scooter (docs/PLAN.md, "Submarine and diver scooter", S1): a handheld DPV, bought once as gear at the East
 * Quay dive desk. Like the scuba set it comes out by itself in the water (the server sets `scooter` from the owner's
 * gear) and stows on land. Out, pushing forward runs its motor: it pulls the diver along the view at SCOOTER_SPEED
 * (SCOOTER_SURFACE_SPEED across the top), on a battery that runs down while the motor turns and charges back at the
 * dive desk, or more slowly anywhere on dry land. An empty scooter just stops pulling: the diver swims on as usual.
 *
 * Everything here is pure and runs in the swim and walk steps on both sides, so the rider's prediction matches.
 */

/** Pulling under water, and across the surface, m/s (a finned diver kicks 4.3, a real Seabob about 5.5). */
export const SCOOTER_SPEED = 8;
export const SCOOTER_SURFACE_SPEED = 5;
/** How quickly the pull reaches its speed, per second: about 1.5 s to full from a standstill. */
export const SCOOTER_RESPONSE = 2;
/** A push forward of at least this much (of the stick's full travel) runs the motor; it pulls in proportion above it. */
export const SCOOTER_DEADZONE = 0.3;
/** The battery: four minutes of motor, in ticks. */
export const SCOOTER_BATTERY = 240 * TICK_HZ;
/** Within this far of the dive desk (m), on the jetty or in the water beside it, the battery charges fast: empty to full in 8 s. */
export const CHARGE_REACH = 9;
const DESK_CHARGE = SCOOTER_BATTERY / (8 * TICK_HZ);
/** Stowed anywhere else on dry land it charges back as fast as the motor drains it. */
const TRICKLE = 1;

/** The battery's ticks left (missing means full). */
export const batteryOf = (p: Pick<PlayerState, 'battery'>): number => p.battery ?? SCOOTER_BATTERY;
export const batteryShare = (p: Pick<PlayerState, 'battery'>): number => batteryOf(p) / SCOOTER_BATTERY;
export const atCharger = (x: number, z: number): boolean => Math.hypot(x - GEAR_DESK.x, z - GEAR_DESK.z) <= CHARGE_REACH;

/**
 * How hard the motor pulls this tick, 0..1, for a diver pushing `forward` (the stick's forward share, -1..1): nothing
 * unless the scooter is out, the battery has charge and they aren't out of breath (being carried up).
 */
export function scooterThrust(p: Pick<PlayerState, 'scooter' | 'battery' | 'surfacing'>, forward: number): number {
  if (!p.scooter || p.surfacing || batteryOf(p) <= 0 || forward < SCOOTER_DEADZONE) return 0;
  return Math.min(1, (forward - SCOOTER_DEADZONE) / (1 - SCOOTER_DEADZONE) * 0.5 + 0.5);
}

/** A tick of the motor at `thrust`: the battery runs down (a whole tick's worth, so it stays on the wire's integer grid) and `motor` says it's turning. */
export function runMotor(p: PlayerState, thrust: number): void {
  if (thrust > 0) {
    p.motor = true;
    p.battery = Math.max(0, batteryOf(p) - 1);
  } else unset(p, 'motor');
}

/** A tick out of the water (or with the scooter stowed): the battery charges at the desk, or trickles back elsewhere. */
export function chargeScooter(p: PlayerState, onLand: boolean): void {
  unset(p, 'motor');
  if (p.battery === undefined) return;
  const rate = atCharger(p.x, p.z) ? DESK_CHARGE : onLand ? TRICKLE : 0;
  if (!rate) return;
  // Whole ticks, so the wire carries it exactly.
  const next = p.battery + rate;
  if (next >= SCOOTER_BATTERY) unset(p, 'battery');
  else p.battery = next;
}
