import { VehicleModel } from './boat';
import type { LandShape } from './armor';
import type { CarSpec } from './vehicle';

/**
 * The airport's baggage truck: a little open-cab tractor with a flat bed behind its seat, loaded with suitcases. It
 * drives on the car path like the bus (seats, snapshots, prediction, damage), slow and light. Driven roughly (hard
 * acceleration, braking, cornering, a crash, a big tilt) the load shakes loose and bags fall off one at a time, top
 * layer and back first: the server keeps the count (`VehicleState.bags`, on the wire), and the client throws the bags
 * that went as loose debris that lands and lies there a while (never synced). Parked back at its stand it is loaded
 * up again. They wait on the terminal's gate stand (world/airport-ground-vehicles.ts).
 */

/** 4.4 m long, 1.6 m wide, 1.7 m to the cab's roof. */
export const BAGGAGE_TRUCK: LandShape = { halfWidth: 0.8, halfLength: 2.2, halfHeight: 0.85, boardRange: 2.2, exitSide: 1.3 };

const inertia = (mass: number, s: LandShape): number => (2600 * mass * (s.halfLength ** 2 + s.halfWidth ** 2)) / (1450 * (2.283 ** 2 + 0.979 ** 2));

/** 1.8 t with its load, an electric drive, 40 km/h flat out, and gentle brakes (about 0.6 g): full brakes alone don't shed the load. */
export const BAGGAGE_TRUCK_SPEC: CarSpec = { id: 'baggage-truck', mass: 1800, inertia: inertia(1800, BAGGAGE_TRUCK), driveForce: 8000, power: 30000, brakeForce: 1800 * 5.5, maxSpeed: 11, spinAt: Infinity };

export const isBaggageTruck = (v: { model?: number }): boolean => v.model === VehicleModel.BaggageTruck;

/** The seats in its frame (forward -Z, right +X, the road at y 0): the driver on the left of the bench, a passenger on the right. */
export const BAGGAGE_TRUCK_SEATS: readonly (readonly [number, number, number])[] = [
  [-0.32, 1.0, -1.15],
  [0.32, 1.0, -1.15],
];

/** The flat bed: its top and its extent along the truck (behind the cab) and across. */
export const BAGGAGE_BED = { top: 0.75, front: -0.55, back: 2.15, half: 0.72 } as const;
/** One suitcase lying flat: length (along the truck), width (across) and height. */
export const BAG_SIZE = { length: 0.72, width: 0.5, height: 0.3 } as const;
const ROWS = 3;
const ACROSS = 2;
const LAYERS = 2;
/** A full load. */
export const BAGGAGE_LOAD = ROWS * ACROSS * LAYERS;

/**
 * Where bag `i` lies on the bed (its centre, in the truck's frame), and its little turn about the vertical so the stack
 * looks loaded by hand. Bottom layer first, then the top; front to back in each. Bags fall from the end of this list.
 */
export function bagSlot(i: number): { x: number; y: number; z: number; yaw: number } {
  const layer = Math.floor(i / (ROWS * ACROSS));
  const k = i % (ROWS * ACROSS);
  const row = Math.floor(k / ACROSS);
  const side = k % ACROSS ? 1 : -1;
  const pitch = (BAGGAGE_BED.back - BAGGAGE_BED.front) / ROWS;
  return {
    x: side * (BAGGAGE_BED.half - BAG_SIZE.width / 2 - 0.04) + (layer ? side * -0.03 : 0),
    y: BAGGAGE_BED.top + BAG_SIZE.height * (layer + 0.5),
    z: BAGGAGE_BED.front + pitch * (row + 0.5),
    yaw: (((i * 7) % 5) - 2) * 0.04,
  };
}

/** Rougher than this (m/s², along or across) shakes the load. A firm stop or a brisk corner is fine. */
export const BAG_SAFE_ACCEL = 6.5;
/** How much rough driving loses one bag: m/s² over the safe limit, times seconds. */
export const BAG_SHAKE_PER_BAG = 4;
/** Tilted past this (rad, either way) the load slides: each second there counts as this much shake. */
export const BAG_TILT = 0.22;
const TILT_SHAKE = 1.5;
/** A calm load settles: shake fades by this much a second. */
const SETTLE = 0.4;

/** One truck's load as the server tracks it: its shake so far and last tick's speeds (for the accelerations). */
export interface BaggageLoad {
  shake: number;
  speed: number;
  lateral: number;
}

/**
 * One tick of the load on a moving truck: how many bags fall off. Pure and deterministic: the accelerations come from
 * the change in speed and the turn (speed times the yaw rate), the tilt from the body's pitch and roll.
 */
export function shakeLoad(load: BaggageLoad, v: { bags?: number; speed: number; lateral: number; spin: number; pitch: number; roll: number; wrecked?: boolean }, dt: number): number {
  const along = (v.speed - load.speed) / dt;
  const across = (v.lateral - load.lateral) / dt + v.speed * v.spin;
  load.speed = v.speed;
  load.lateral = v.lateral;
  const bags = v.bags ?? 0;
  if (bags <= 0) {
    load.shake = 0;
    return 0;
  }
  // A wreck throws the lot.
  if (v.wrecked) {
    load.shake = 0;
    return bags;
  }
  const rough = Math.max(0, Math.hypot(along, across) - BAG_SAFE_ACCEL);
  const tilt = Math.max(Math.abs(v.pitch), Math.abs(v.roll)) > BAG_TILT ? TILT_SHAKE : 0;
  load.shake = Math.max(0, load.shake + (rough / BAG_SHAKE_PER_BAG + tilt - (rough || tilt ? 0 : SETTLE)) * dt);
  let lost = 0;
  while (load.shake >= 1 && lost < bags) {
    load.shake -= 1;
    lost++;
  }
  if (lost === bags) load.shake = 0;
  return lost;
}
