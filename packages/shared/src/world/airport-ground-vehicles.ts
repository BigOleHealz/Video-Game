import { GATE_SHELTER, TERMINAL_GATE_X } from './airport-terminal';
import type { Pose } from './block';
import { VehicleModel } from '../boat';
import { BAGGAGE_TRUCK } from '../baggage-truck';
import { AIRPORT_BUS_ID_BASE, AIRPORT_BUSES } from './airport-car-park';

/**
 * The drivable baggage trucks (shared baggage-truck.ts), loaded with suitcases: two on the terminal gate stand's front
 * row, either side of the boarding shelter's middle, nose south to the open stand so they drive straight out. Their ids
 * follow the car park's buses, still below the showroom's (40). (The parked ground equipment, the tug, carts, stairs and
 * fuel truck, are our real models on the jet centre's apron: world/airport.ts PARKED_GSE.)
 */
export const AIRPORT_BAGGAGE_ID_BASE = AIRPORT_BUS_ID_BASE + AIRPORT_BUSES.length;
/** Nose south (yaw pi: a vehicle's front is -Z turned by its yaw). */
export const AIRPORT_BAGGAGE_TRUCKS: readonly (Pose & { id: number; model: number })[] = [-1, 1].map((side, i) => ({
  id: AIRPORT_BAGGAGE_ID_BASE + i,
  x: TERMINAL_GATE_X + side * 4,
  z: GATE_SHELTER.south + 0.8 + BAGGAGE_TRUCK.halfLength,
  yaw: Math.PI,
  model: VehicleModel.BaggageTruck,
}));
