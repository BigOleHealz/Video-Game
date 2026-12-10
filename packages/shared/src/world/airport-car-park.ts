import type { StaticBox } from '../casino/geometry';
import type { Pose } from './block';
import { VehicleModel } from '../boat';
import { BUS } from '../bus';
import { TERMINAL, TERMINAL_ENTRANCE_Z } from './airport-terminal';
import { AIRPORT_APRON_Z, AIRPORT_ISLAND, AIRPORT_SPUR_X } from './isla-larga';

/**
 * The airport's car park and planting: the block inside the forecourt loop, east of the spur road and across it from
 * the terminal's entrance. Plan (metres, x east, z south): a row of eight bays along the block's north side, noses to
 * the forecourt road, five of them with a car in (real cars: they drive, wreck and come back like the city's own); a
 * bus lane along the south side with two airport shuttle buses parked nose to tail; and at the east end a garden bed
 * inside a clipped hedge. Two planters stand either side of the terminal's entrance.
 *
 * The hedge and the planters are solid (airportCarParkStatics). The buses are real vehicles too (shared bus.ts): anyone
 * can get in and drive one off, passengers aboard, and a wreck comes back to its stand. The client draws the lines and
 * planting (client airport-car-park-view.ts) and the buses with the other modelled vehicles (client armor-view.ts).
 */
export const CAR_PARK = {
  west: AIRPORT_SPUR_X + 9,
  east: AIRPORT_ISLAND.east - 23,
  north: AIRPORT_APRON_Z - 20,
  south: AIRPORT_APRON_Z - 8,
} as const;

/** The car bays: 2.7 m wide and 5.2 m deep, side by side from the block's west end along its north side. */
export const CAR_BAY = { width: 2.7, depth: 5.2, count: 8 } as const;
export const carBayCentre = (i: number): { x: number; z: number } => ({ x: CAR_PARK.west + 1 + CAR_BAY.width * (i + 0.5), z: CAR_PARK.north + 0.3 + CAR_BAY.depth / 2 });

/**
 * The parked cars: which bays have one (the rest are free for a player's own). Nose to the forecourt road. They have
 * vehicle ids of their own (sim.ts spawnVehicles), below the showroom's and the boats', so the layout's cars and any
 * car a server parks after them (parkVehicle: the next free id from 1) keep the ids they had before the car park.
 */
const TAKEN_BAYS = [0, 1, 3, 4, 6] as const;
export const AIRPORT_CAR_ID_BASE = 30;
export const AIRPORT_PARKED_CARS: readonly (Pose & { id: number })[] = TAKEN_BAYS.map((bay, i) => ({ id: AIRPORT_CAR_ID_BASE + i, ...carBayCentre(bay), yaw: 0 }));

/** A shuttle bus's size (shared bus.ts's box): 11 m long, 2.55 m wide and 3.2 m high, parked along x (nose west). */
export const SHUTTLE_BUS = { length: BUS.halfLength * 2, width: BUS.halfWidth * 2, height: BUS.halfHeight * 2 } as const;
/** The buses' vehicle ids: straight after the parked cars', still below the showroom's (40) and the boats'. */
export const AIRPORT_BUS_ID_BASE = AIRPORT_CAR_ID_BASE + TAKEN_BAYS.length;
/**
 * Nose west, to the spur road (yaw pi/2: a vehicle's front is -Z turned by its yaw), so the front bus drives straight out
 * and the one behind follows it; nose east they would face the garden hedge.
 */
export const AIRPORT_BUSES: readonly (Pose & { id: number; model: number })[] = [0, 1].map((i) => ({
  id: AIRPORT_BUS_ID_BASE + i,
  x: CAR_PARK.west + 1.5 + SHUTTLE_BUS.length * (i + 0.5) + i * 1.6,
  z: CAR_PARK.south - 0.4 - SHUTTLE_BUS.width / 2,
  yaw: Math.PI / 2,
  model: VehicleModel.Bus,
}));

/** The garden bed at the block's east end, and the hedge round it (a gap in the west side to walk in by). */
export const GARDEN_BED = { west: CAR_PARK.east - 11, east: CAR_PARK.east, north: CAR_PARK.north + 0.5, south: CAR_PARK.south - 0.5, hedge: 0.7, hedgeTop: 1.1, gate: 2 } as const;

/** The planters either side of the terminal's entrance, on the pavement outside its east wall. */
export const TERMINAL_PLANTERS: readonly { x0: number; x1: number; z0: number; z1: number; top: number }[] = [-1, 1].map((side) => {
  const z = TERMINAL_ENTRANCE_Z + side * (TERMINAL.door / 2 + 6.5);
  return { x0: TERMINAL.east + 0.5, x1: TERMINAL.east + 1.5, z0: z - 3, z1: z + 3, top: 0.6 };
});

const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): StaticBox => ({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, hz: (z1 - z0) / 2 });

/** The hedge's runs: north, south and east sides whole, the west side either side of its gate. */
export function gardenHedge(): StaticBox[] {
  const g = GARDEN_BED;
  const mid = (g.north + g.south) / 2;
  return [
    box(g.west, g.east, 0, g.hedgeTop, g.north, g.north + g.hedge),
    box(g.west, g.east, 0, g.hedgeTop, g.south - g.hedge, g.south),
    box(g.east - g.hedge, g.east, 0, g.hedgeTop, g.north + g.hedge, g.south - g.hedge),
    box(g.west, g.west + g.hedge, 0, g.hedgeTop, g.north + g.hedge, mid - g.gate / 2),
    box(g.west, g.west + g.hedge, 0, g.hedgeTop, mid + g.gate / 2, g.south - g.hedge),
  ];
}

/** Every solid of the car park and planting: the hedge and the planters. */
export function airportCarParkStatics(): StaticBox[] {
  return [...gardenHedge(), ...TERMINAL_PLANTERS.map((p) => box(p.x0, p.x1, 0, p.top, p.z0, p.z1))];
}

