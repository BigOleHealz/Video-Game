import { VehicleModel } from './boat';
import { isArmor, type LandShape } from './armor';
import { isBaggageTruck } from './baggage-truck';
import type { CarSpec } from './vehicle';

/**
 * The airport's shuttle bus: an 11 m low-floor bus on the car path (seats, snapshots, prediction, damage), told apart
 * by its `model`. It drives on the car's tyre model as a heavy, slow vehicle: 11 t, 90 km/h flat out, never spins its
 * wheels. A driver at the front on the left and eleven passengers on forward-facing seats down both sides. It parks
 * in the airport's car park (world/airport-car-park.ts). The client draws the RoAZ-5236 city bus model (airport/shuttle-bus).
 */

/** 11 m long, 2.55 m wide, 2.72 m to the roof (the model's). */
export const BUS: LandShape = { halfWidth: 1.275, halfLength: 5.5, halfHeight: 1.36, boardRange: 3.2, exitSide: 1.9 };

/** Inertia for a mass spread over a footprint, scaled from the Cheetah's (1450 kg, 2600 kg m², 4.57 by 1.96 m). */
const inertia = (mass: number, s: LandShape): number => (2600 * mass * (s.halfLength ** 2 + s.halfWidth ** 2)) / (1450 * (2.283 ** 2 + 0.979 ** 2));

/** 11 t, a 230 hp diesel through an automatic, 90 km/h flat out. Brakes are the cars' per kilogram. */
export const BUS_SPEC: CarSpec = { id: 'bus', mass: 11000, inertia: inertia(11000, BUS), driveForce: 40000, power: 170000, brakeForce: (43500 * 11000) / 1450, maxSpeed: 25, spinAt: Infinity };

export const isBus = (v: { model?: number }): boolean => v.model === VehicleModel.Bus;

/** A land vehicle with its own model on the car path: the military's, the bus and the baggage truck. Not a car of the traffic classes. */
export const isLandModel = (v: { model?: number }): boolean => isArmor(v) || isBus(v) || isBaggageTruck(v);

/** The bus's axles along it from its middle (forward negative), where the model's wheels are. */
export const BUS_AXLES: readonly number[] = [-3.48, 2.46];

/** The floor's height inside (a low floor, a step up from the kerb), and the seats' hip height over the road. */
export const BUS_FLOOR = 0.45;
const HIP = BUS_FLOOR + 0.52;

/**
 * Each seat's hip point in the bus's frame (forward -Z, right +X, the road at y 0): the driver (seat 0) at the
 * front on the left behind the wheel, then the passengers in rows of two (window, left then right) from the front
 * door back, past the wheel arches.
 */
export const BUS_SEATS: readonly (readonly [number, number, number])[] = [
  [-0.7, HIP + 0.1, -4.2],
  ...[-2.4, -1.4, -0.4, 0.6, 1.6, 2.6].flatMap((z) => [[-0.85, HIP, z] as const, [0.85, HIP, z] as const]).slice(0, 11),
];
