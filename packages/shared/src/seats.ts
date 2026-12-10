import { aircraftSpec, isAircraft } from './aircraft';
import { doorGun } from './door-guns';
import { isHumvee, isTank } from './armor';
import { isCoastalGun } from './coastal-guns';
import { BUS_SEATS, isBus } from './bus';
import { BAGGAGE_TRUCK_SEATS, isBaggageTruck } from './baggage-truck';
import { isHimars } from './himars';
import { boatSpec, isBoat, VehicleModel } from './boat';
import { carCabin, carSeatHip, fromCarFrame, type HullCover } from './car-glass';
import { SUB_PILOT_HIP } from './sub';
import { DESTROYER_HELM } from './warship';
import { WATER_LEVEL } from './water';
import { CAR_CLASSES, carClassIndex, landShape, type VehicleState } from './vehicle';

/**
 * Seats in a vehicle. Seat 0 is the driver's (the helm of a boat); passengers ride in the rest. A player's seat is
 * `SimPlayer.seat` (left out at the wheel) beside `vehicle`. Points are in the vehicle's frame: a car's fitted frame
 * (forward -Z, road at y = 0, +X to the right, as car-glass.ts measures cabins), a hull's frame (the waterline
 * amidships, bow along -Z). Clients seat bodies at the same points, and the server traces rounds at them.
 */
export interface SeatPoint {
  /** Sitting (the point is the hip), astride a saddle (the hip), or standing (the feet). */
  kind: 'seat' | 'straddle' | 'stand';
  at: readonly [number, number, number];
}

/** Seats per car class (CAR_CLASSES order: cheetah, sedan, wagon, compact, pickup, taxi): the supercar and the sport coupé seat two, and the pickup its front bench's two. */
const CAR_SEATS: readonly number[] = [2, 4, 4, 2, 2, 4];
if (CAR_SEATS.length !== CAR_CLASSES.length) throw new Error('a seat count per car class');

/**
 * Every hull's seats, helm first (the same points car-glass.ts BOAT_RIDERS traces helmsmen at). Passengers: the
 * cruiser's flybridge chairs either side of the helm and two standing at the stern rail; a pillion astride the jet
 * ski; the speedboat's port seat and her rear bench; two standing behind the RIB's console.
 */
const BOAT_SEATS: Readonly<Record<number, readonly SeatPoint[]>> = {
  [VehicleModel.Paloma]: [
    { kind: 'seat', at: [-0.05, 2.5, 1.3] },
    { kind: 'seat', at: [0.6, 2.5, 1.3] },
    { kind: 'seat', at: [-0.7, 2.5, 1.3] },
    { kind: 'stand', at: [-0.75, 0.62, 4.4] },
    { kind: 'stand', at: [0.75, 0.62, 4.4] },
  ],
  [VehicleModel.JetSki]: [
    { kind: 'straddle', at: [0, 0.62, 0.3] },
    { kind: 'straddle', at: [0, 0.66, 0.82] },
  ],
  [VehicleModel.Speedboat]: [
    { kind: 'seat', at: [0.5, 0.55, 0.6] },
    { kind: 'seat', at: [-0.5, 0.55, 0.6] },
    { kind: 'seat', at: [-0.5, 0.5, 2.3] },
    { kind: 'seat', at: [0.5, 0.5, 2.3] },
  ],
  // The sub's pilot forward in the dome, two riders on the bench behind them (sub.ts; the hull at SUB_SCALE).
  [VehicleModel.Sub]: [
    { kind: 'seat', at: SUB_PILOT_HIP },
    { kind: 'seat', at: [-0.75, -1.3, -0.9] },
    { kind: 'seat', at: [0.75, -1.3, -0.9] },
  ],
  // The destroyer (warship.ts): the helmsman on the bridge, the 5-inch gun's station beside them under armour
  // (warship-guns.ts), and two riders out on the bridge wings at the rail.
  [VehicleModel.Destroyer]: [
    { kind: 'stand', at: DESTROYER_HELM },
    { kind: 'stand', at: [1.6, DESTROYER_HELM[1], DESTROYER_HELM[2] + 2.5] },
    // The Phalanx is worked from inside the hangar under armour; the 25 mm gunners stand at their mounts in the open.
    { kind: 'stand', at: [0, 8, 24] },
    { kind: 'stand', at: [-7.1, 6.15, 2.6] },
    { kind: 'stand', at: [6.65, 6.1, 3.7] },
    { kind: 'stand', at: [-9.4, DESTROYER_HELM[1], DESTROYER_HELM[2] + 1] },
    { kind: 'stand', at: [9.4, DESTROYER_HELM[1], DESTROYER_HELM[2] + 1] },
    // The missile station (warship-missiles.ts): the combat information centre under the bridge, under armour.
    { kind: 'stand', at: [-1.6, DESTROYER_HELM[1], DESTROYER_HELM[2] + 2.5] },
  ],
  // The airboat (boat.ts AIRBOAT): the driver up on the seat before the fan cage, a rider on the bench forward.
  [VehicleModel.Airboat]: [
    { kind: 'seat', at: [0, 0.62, 0.55] },
    { kind: 'seat', at: [0, 0.42, -0.6] },
  ],
  [VehicleModel.Rib]: [
    { kind: 'stand', at: [0, -0.1, 1.45] },
    { kind: 'stand', at: [-0.42, -0.1, 2.35] },
    { kind: 'stand', at: [0.42, -0.1, 2.35] },
  ],
};

/**
 * The Humvee's four bucket seats (its body frame: ground at the wheels, nose -Z). The driver's hip is the client's
 * measured fit (vehicle-seat.ts HUMVEE_FIT); the front passenger's seat is its mirror image, and the rear pair stand
 * 0.92 m behind (the model's rear cushions and seatbacks repeat the front ones that far back).
 */
const HUMVEE_DRIVER: readonly [number, number, number] = [-0.77, 1.28, -0.15];
/** The HIMARS's driver, in its tall cab's left seat (the commander sits opposite). */
const HIMARS_DRIVER: readonly [number, number, number] = [-0.55, 1.55, -2.35];
export const HUMVEE_REAR_ROW = 0.92;

/**
 * The Black Hawk's seats (the built model's frame: wheels at y = 0, nose -Z). Seat 0 is the pilot's (on the right; the
 * model has its two pilots built in, so the pilot and co-pilot aren't drawn). Seats 1 and 2 are the door gunners', on
 * the cabin's front bench in the left and right doorways, behind the miniguns (door-guns.ts): boarding takes a free
 * gunner's seat first. Seat 3 is the co-pilot's chair, and 4 to 7 the rear bench, four abreast against the back
 * bulkhead facing forward (the cabin floor is 0.86 m up, the bench cushions 1.27 m, the walls 1.17 m out).
 */
const BLACK_HAWK_SEATS: readonly SeatPoint[] = [
  { kind: 'seat', at: [0.55, 1.25, -5.0] },
  { kind: 'seat', at: [-0.62, 1.33, -2.5] },
  { kind: 'seat', at: [0.62, 1.33, -2.5] },
  { kind: 'seat', at: [-0.55, 1.25, -5.0] },
  { kind: 'seat', at: [-0.75, 1.33, -0.95] },
  { kind: 'seat', at: [-0.25, 1.33, -0.95] },
  { kind: 'seat', at: [0.25, 1.33, -0.95] },
  { kind: 'seat', at: [0.75, 1.33, -0.95] },
];

/** What each of the Black Hawk's seats is called on the seat panel (number key = seat + 1). */
const BLACK_HAWK_SEAT_NAMES: readonly string[] = ['Pilot', 'Left gunner', 'Right gunner', 'Co-pilot', 'Cabin', 'Cabin', 'Cabin', 'Cabin'];
if (BLACK_HAWK_SEAT_NAMES.length !== BLACK_HAWK_SEATS.length) throw new Error('a name per Black Hawk seat');

/**
 * Seats picked by number key, as in war games' helicopters: key 1 the pilot's seat, 2 and 3 the door gunners', 4 on the
 * rest (seat = key - 1). Only aircraft with more than one seat (the Black Hawk): there the number keys switch seats,
 * not weapons.
 */
export const seatKeys = (v: Pick<VehicleState, 'id' | 'model' | 'police'>): boolean => (isAircraft(v) || v.model === VehicleModel.Destroyer) && seatCount(v) > 1;

/** The destroyer's stations, by seat (warship-guns.ts DESTROYER_GUN_SEAT, warship-mounts.ts). */
const DESTROYER_SEAT_NAMES = ['Helm', '5-inch gun', 'Phalanx', '25 mm port', '25 mm starboard', 'Port wing', 'Starboard wing', 'Missiles'];

/** A seat's name on the seat panel ('Pilot', 'Left gunner', 'Cabin'...). */
export function seatName(v: Pick<VehicleState, 'id' | 'model' | 'police'>, seat: number): string {
  if (isAircraft(v) && v.model === VehicleModel.BlackHawk) return BLACK_HAWK_SEAT_NAMES[seat] ?? 'Cabin';
  if (v.model === VehicleModel.Destroyer) return DESTROYER_SEAT_NAMES[seat] ?? 'Rider';
  if (seat === 0) return isAircraft(v) ? 'Pilot' : isBoat(v) ? 'Helm' : 'Driver';
  return 'Passenger';
}

/** The Black Hawk's co-pilot's seat: the model's own co-pilot sits there, so whoever takes it isn't drawn. */
export const BLACK_HAWK_COPILOT = 3;

function boatSeats(v: Pick<VehicleState, 'model'>): readonly SeatPoint[] {
  return BOAT_SEATS[v.model ?? VehicleModel.Paloma] ?? BOAT_SEATS[VehicleModel.Paloma]!;
}

/** Seats boarding fills first, nearest first among them: the Black Hawk's door gunners'. */
export const preferredSeat = (v: Pick<VehicleState, 'model'>, seat: number): boolean => doorGun(v, seat) !== null;

/** How many seats a vehicle has, the driver's included. A police boat carries its crew only: just the helm. */
export function seatCount(v: Pick<VehicleState, 'id' | 'model' | 'police'>): number {
  if (isBoat(v)) return v.police ? 1 : boatSeats(v).length;
  if (isAircraft(v)) return v.model === VehicleModel.BlackHawk ? BLACK_HAWK_SEATS.length : 1;
  // The tank's crew is its commander in the hatch; the Humvee seats four. A coastal gun has its gunner (coastal-guns.ts).
  if (isTank(v) || isCoastalGun(v)) return 1;
  if (isHumvee(v)) return 4;
  // The HIMARS's two-seat cab: the driver and the commander beside them.
  if (isHimars(v)) return 2;
  // The airport bus: its driver and eleven passengers.
  if (isBus(v)) return BUS_SEATS.length;
  // The baggage truck's bench: the driver and one more.
  if (isBaggageTruck(v)) return BAGGAGE_TRUCK_SEATS.length;
  return CAR_SEATS[carClassIndex(v.id)] ?? 2;
}

/** Where seat `seat` is in the vehicle's frame, and how its occupant sits there. */
export function seatPoint(v: Pick<VehicleState, 'id' | 'model' | 'police'>, seat: number): SeatPoint {
  if (isBoat(v)) {
    const seats = boatSeats(v);
    return seats[Math.min(seat, seats.length - 1)]!;
  }
  if (isAircraft(v)) return BLACK_HAWK_SEATS[Math.min(seat, BLACK_HAWK_SEATS.length - 1)]!;
  if (isHumvee(v)) return { kind: 'seat', at: carSeatHip(HUMVEE_DRIVER, seat, HUMVEE_REAR_ROW) };
  if (isHimars(v)) return { kind: 'seat', at: carSeatHip(HIMARS_DRIVER, Math.min(seat, 1), 0) };
  if (isBus(v)) return { kind: 'seat', at: BUS_SEATS[Math.min(seat, BUS_SEATS.length - 1)]! };
  if (isBaggageTruck(v)) return { kind: 'seat', at: BAGGAGE_TRUCK_SEATS[Math.min(seat, BAGGAGE_TRUCK_SEATS.length - 1)]! };
  return { kind: 'seat', at: carSeatHip(carCabin(v).seat, seat, carCabin(v).rearRow) };
}

/** Where on the ground a seat is: a passenger's position follows it (the driver's is the vehicle's own). */
/** The destroyer's stations out in the open (the 25 mm mounts and the bridge wings): a gun from a boat alongside reaches them. */
export const DESTROYER_EXPOSED_SEATS: readonly number[] = [3, 4, 5, 6];

/** Where a crew member at destroyer station `seat` stands, chest high (world). */
export function destroyerCrewPoint(v: VehicleState, seat: number): { x: number; y: number; z: number } {
  const [lx, ly, lz] = seatPoint(v, seat).at;
  const [x, , z] = fromCarFrame(v, lx, 0, lz);
  return { x, y: (v.y ?? 0) + ly + 1.3, z };
}

export function seatWorld(v: VehicleState, seat: number): { x: number; z: number } {
  const [lx, , lz] = seatPoint(v, seat).at;
  const [x, , z] = fromCarFrame(v, lx, 0, lz);
  return { x, z };
}

/**
 * Where a passenger steps out: beside their own door (port for a seat on the middle line), level with their seat.
 * The driver's is exitPoint / boatExitPoint.
 */
export function seatExit(v: VehicleState, seat: number): { x: number; z: number } {
  const [lx, , lz] = seatPoint(v, seat).at;
  const side = lx > 0 ? 1 : -1;
  // Out of an aircraft by the cabin door on their side, clear of the fuselage.
  const air = isAircraft(v) ? aircraftSpec(v) : null;
  const shape = isBoat(v) || air ? null : landShape(v);
  const out = air ? air.halfWidth + air.exitSide : shape ? shape.halfWidth + shape.exitSide * 0.5 : boatSpec(v).halfWidth + boatSpec(v).exitSide;
  const [x, , z] = fromCarFrame(v, side * out, 0, lz);
  return { x, z };
}

/** A hull as cover for whoever is aboard (car-glass.ts traceRider): its collision box, keel to deck, in its own frame. */
export function hullCover(v: Pick<VehicleState, 'model'>): HullCover {
  const spec = boatSpec(v);
  return { halfWidth: spec.halfWidth, halfLength: spec.halfLength, keel: spec.keel - WATER_LEVEL, top: spec.centre + spec.halfHeight - WATER_LEVEL };
}
