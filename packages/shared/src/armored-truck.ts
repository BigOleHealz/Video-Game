import type { DamageKind } from './armor';
import { TICK_HZ } from './constants';

/**
 * Armored truck heists (docs/PLAN.md). A cash truck leaves the Harbor Key bank on a schedule and drives a round of
 * stops. Players stop it (run-flat tyres, ramming), blow its back doors with explosives, and carry its cash bags to a
 * heist drop-off one at a time. The server runs it (server/src/armored-truck.ts); this file holds the rules both sides
 * read: the stops, the numbers, where the doors and the grab spot are, and the prompt.
 */

/** Where the truck calls, in order: it leaves the bank, goes round these and comes home. */
export const TRUCK_STOPS: readonly { name: string; x: number; z: number }[] = [
  { name: 'Biscayne Mutual', x: -7, z: -174 },
  { name: 'Pelican Fuel', x: -28, z: -258 },
  { name: 'Lantern Park', x: -24, z: -460 },
  { name: 'Bayfront casino', x: -112, z: 44 },
];
/** The truck counts a stop as made within this far of it (m) and drives on to the next. */
export const TRUCK_STOP_REACH = 30;

/** Seconds from a room's start to its first truck, and between one run's end and the next departure. */
export const TRUCK_FIRST_SECONDS = 180;
export const TRUCK_GAP_MIN_SECONDS = 480;
export const TRUCK_GAP_MAX_SECONDS = 720;
/** A run nobody stops ends at the bank; a run that never gets there (stuck) ends after this long out of everyone's sight. */
export const TRUCK_RUN_SECONDS = 420;

/** Hits a run-flat tyre takes before it goes (a car's goes on the first). Two flats and the driver pulls over. */
export const TRUCK_TYRE_HITS = 4;
export const TRUCK_STOP_FLATS = 2;
/** Below this share of its health the crew gives up on the run and stops (rammed, shot up, blasted). */
export const TRUCK_STOP_HEALTH = 0.5;

/** The cargo: this many bags of this much cash. */
export const TRUCK_BAGS = 6;
export const TRUCK_BAG_VALUE = 500;
/** Holding the grab at the open back for this long takes one bag. */
export const TRUCK_GRAB_SECONDS = 1.5;
/** Once the doors are open, the truck stays this long, then a tow takes it (and any bags left). */
export const TRUCK_OPEN_SECONDS = 120;
/** A dropped bag lies on the ground this long before it's gone. */
export const LOOSE_BAG_SECONDS = 120;
/** Walking within this far of a dropped bag (with empty hands) picks it up. */
export const LOOSE_BAG_REACH = 1.3;

/**
 * The rear doors' centre: this far behind the truck's middle (their face, ahead of the bumper and step that reach
 * ARMORED_TRUCK_SHAPE's tail), at this height (m). Measured off the fitted model (client car-styles ARMORED_STYLE).
 */
export const TRUCK_DOOR_BACK = 2.7;
export const TRUCK_DOOR_HEIGHT = 1.6;
/** A blast this close to the doors' centre (m) blows them. C4 stuck on them always does. */
export const TRUCK_BREACH_REACH = 1.8;
/** The grab spot: standing within this far of a point this far behind the doors. */
export const TRUCK_GRAB_REACH = 1.6;
const GRAB_BEHIND = 1.0;

/** Where guards come from: the truck's crew of two get out when it stops under attack, and stay near it. */
export const TRUCK_GUARDS = 2;
/** Guards go for attackers within this far of the truck, and come back to it past this. */
export const GUARD_AGGRO = 35;
export const GUARD_LEASH = 55;

export const SECOND_TICKS = TICK_HZ;

export const TruckPhase = { Idle: 0, Driving: 1, Stopped: 2, Open: 3 } as const;
export type TruckPhase = (typeof TruckPhase)[keyof typeof TruckPhase];

export const TruckActionCode = { Grab: 1 } as const;

/** How much of a hit the truck's armour lets through, by kind: it takes about four car blasts to wreck it. */
export function truckArmor(kind: DamageKind): number {
  switch (kind) {
    case 'bullet':
      return 0.3;
    case 'melee':
      return 0.2;
    case 'crash':
      return 0.5;
    case 'blast':
    case 'shell':
      return 0.25;
    default:
      return 1;
  }
}

/** A point behind the truck, `back` metres past its rear doors, in the world. Cars face -Z at yaw 0. */
function behind(v: { x: number; z: number; yaw: number }, back: number): { x: number; z: number } {
  const d = TRUCK_DOOR_BACK + back;
  return { x: v.x + Math.sin(v.yaw) * d, z: v.z + Math.cos(v.yaw) * d };
}

/** The rear doors' centre in the world. */
export function truckDoors(v: { x: number; y: number; z: number; yaw: number }): { x: number; y: number; z: number } {
  const at = behind(v, 0);
  return { x: at.x, y: v.y + TRUCK_DOOR_HEIGHT, z: at.z };
}

/** Whether a blast at (x, y, z) is close enough to the doors to blow them. */
export function breaches(v: { x: number; y: number; z: number; yaw: number }, x: number, y: number, z: number): boolean {
  const d = truckDoors(v);
  return Math.hypot(d.x - x, d.y - y, d.z - z) <= TRUCK_BREACH_REACH;
}

/** Whether someone standing at (x, z) is at the open back, close enough to reach in. */
export function atTruckBack(v: { x: number; z: number; yaw: number }, x: number, z: number): boolean {
  const g = behind(v, GRAB_BEHIND);
  return Math.hypot(g.x - x, g.z - z) <= TRUCK_GRAB_REACH;
}

export interface LooseBag {
  x: number;
  y: number;
  z: number;
  value: number;
}

/** Server → each player: the truck's run, who carries what, the dropped bags, and the player's own part. */
export interface TruckView {
  phase: TruckPhase;
  /** The truck's vehicle id while it's out, 0 in between. */
  vehicle: number;
  /** The stop it's driving to (TRUCK_STOPS index). */
  stop: number;
  /** Bags still in the back. */
  bags: number;
  /** The tick the next truck leaves (Idle), or the tow comes (Open). */
  deadline: number;
  carriers: readonly { id: number; value: number }[];
  loose: readonly LooseBag[];
}

export interface TruckYou {
  /** Cash in the bag in this player's hands, 0 when empty-handed. */
  carrying: number;
  /** The tick their grab finishes, 0 when not grabbing. */
  grabbing: number;
}

export interface TruckPrompt {
  action: 'grab' | null;
  label: string;
  detail: string;
}

/** What the player standing at (x, z) on foot is offered at the truck, or null away from it. Pure, for the UI and tests. */
export function truckPrompt(view: TruckView, you: TruckYou, truck: { x: number; z: number; yaw: number } | undefined, x: number, z: number, tick: number): TruckPrompt | null {
  if (!truck || !atTruckBack(truck, x, z)) return null;
  if (view.phase === TruckPhase.Driving || view.phase === TruckPhase.Stopped) return { action: null, label: '', detail: 'Armored doors · Blow them with explosives' };
  if (view.phase !== TruckPhase.Open) return null;
  if (you.grabbing) return { action: null, label: '', detail: `Grabbing a bag… ${Math.max(0, Math.ceil((you.grabbing - tick) / SECOND_TICKS * 10) / 10).toFixed(1)}s` };
  if (!view.bags) return { action: null, label: '', detail: 'The truck is empty' };
  return { action: 'grab', label: 'Grab cash bag', detail: `Cash bag · $${TRUCK_BAG_VALUE} · ${view.bags} left` };
}
