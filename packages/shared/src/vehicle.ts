import { unset } from './shape';
import type { PhysicsWorld, SweepHit } from './physics';
import type { Fields } from './shape';
import { alongGrade, bridgeSurface, LEAF_OPEN } from './bridge';
import { rampSurface } from './world/stunts';
import { dentPull, dentSpeedScale } from './dents';
import { axleGrip, FLAT_DRAG, FLAT_PULL, FLAT_DRAG_PACE, FLAT_TOP_SPEED, flatCount, sideFlats } from './tyres';
import { carTilt, WATER_LEVEL } from './water';
import { tunnelDryAt } from './world/mudshark-tunnel';
import { isShowroomCar } from './casino/terrace';
import { COASTAL_GUN_SHAPE, COASTAL_GUN_SPEC, isCoastalGun } from './coastal-guns';
import { HUMVEE, HUMVEE_SPEC, isHumvee, isTank, TANK, TANK_SPEC, type LandShape } from './armor';
import { BUS, BUS_SPEC, isBus } from './bus';
import { BAGGAGE_TRUCK, BAGGAGE_TRUCK_SPEC, isBaggageTruck } from './baggage-truck';
import { HIMARS, HIMARS_SPEC, isHimars } from './himars';
import { offWheels, stepTumble, tumbleResting, tumbling, type SlamHandler, type TumbleBody } from './tumble';

/**
 * Called when the car hits a destructible chunk (`hit.chunk`), or a zone's building mesh (`hit.mesh`, no chunk: one of
 * Miami's polygon buildings not yet cut into chunks). Returns true when the obstacle broke, so the car carries on
 * through it (minus some speed) instead of stopping.
 */
export type ImpactHandler = (v: VehicleState, hit: SweepHit, incoming: number) => boolean;

/** Where a car touched something and how hard: the world point (m) and the impulse (N·s, normal and friction together) it took. */
export interface CarContact {
  x: number;
  z: number;
  impulse: number;
}

/**
 * Told the hardest impact of a step that hit something: its speed (m/s into the obstacle; against another car,
 * scaled by the two masses so a light car takes a heavy one's hit harder, and equal cars match the closing speed),
 * that contact's normal (pointing at the car, so the hit came from -nx, -nz), and the contact. The server turns it
 * into damage and dents.
 */
export type CrashHandler = (v: VehicleState, incoming: number, nx: number, nz: number, contact: CarContact) => void;

/**
 * Told when a car hits another car, with the closing speed (m/s), the contact normal (pointing at `v`, so `other`
 * was hit from +nx, +nz) and the contact. The server dents and damages it, and lets go of traffic it knocks hard.
 */
export type BumpHandler = (v: VehicleState, other: VehicleState, closing: number, nx: number, nz: number, contact: CarContact) => void;

/**
 * How hard a hit lands on a car of `mass` from one of `otherMass` at `closing` m/s, in m/s of equal-car closing
 * speed: the change in its velocity, relative to what two equal cars would each get. A pickup ramming a compact
 * lands about 1.3 times as hard on the compact as on itself.
 */
export function carHitSeverity(closing: number, mass: number, otherMass: number): number {
  return (closing * 2 * otherMass) / (mass + otherMass);
}

/**
 * Called when the car runs into a knockable prop (a sunbed, a bin), with the car's velocity and how fast it closes on
 * it. Returns the share of its speed the car keeps when the prop is knocked flying, or null when it holds (the car
 * stops at it like a wall).
 */
export type KnockHandler = (v: VehicleState, hit: SweepHit & { prop: number }, vx: number, vz: number, incoming: number) => number | null;

/**
 * Called when the car runs into a breakable wall panel (breakable-walls.ts), with its velocity and how fast it closes on
 * the wall. Returns the share of its speed the car keeps smashing through, or null when the wall holds.
 */
export type WallHandler = (v: VehicleState, hit: SweepHit & { wall: number }, vx: number, vz: number, incoming: number) => number | null;

/** What a step of driving may touch besides the car itself. */
export interface VehicleHooks {
  impact?: ImpactHandler;
  knock?: KnockHandler;
  wall?: WallHandler;
  crash?: CrashHandler;
  /** Looks up the car a sweep ran into, so the two trade momentum. Without it other cars are walls. */
  vehicle?: (id: number) => VehicleState | undefined;
  bump?: BumpHandler;
  /** A tumbling car slammed into the ground on a corner (tumble.ts). */
  slam?: SlamHandler;
  /** How much harder than a flat wall a knockable prop that holds lands (a pole or a trunk: PropKindSpec.wallHit). */
  propWall?: (prop: number) => number;
}

/** The driver's controls for one step. */
export interface DriveInput {
  /** -1..1, W is +1. Against the direction of travel it brakes. */
  throttle: number;
  /** -1..1, D (right) is +1. */
  steer: number;
  /** Locks the rear wheels and cuts the drive. */
  handbrake?: boolean;
  /** The submarine's ballast: -1 (dive) .. 1 (rise). Ignored by everything else. */
  rise?: number;
}

/** Share of its speed a car keeps when it smashes through a wall panel. */
/**
 * Breaking through a building's front takes this much momentum (kg m/s) from the vehicle, so what it keeps depends on its
 * mass: a Cheetah at full speed comes out at a crawl and a Humvee at 30 m/s at about a third, so neither gets through
 * the back wall without a fresh run; the tank barely notices. A vehicle with less than BREAK_MOMENTUM doesn't break it.
 */
export const PANEL_MOMENTUM = 55000;
/** The least momentum (kg m/s) that breaks a panel at all: a Cheetah needs about 17 m/s, the Humvee 9.3. */
export const BREAK_MOMENTUM = 25000;
export const BREAK_KEEP_MIN = 0.05;
export const BREAK_KEEP_MAX = 0.96;
/** The share of its speed a vehicle of `mass` (kg) keeps going through one building panel at `into` m/s. */
export function breakThroughKeep(mass: number, into: number): number {
  return Math.min(BREAK_KEEP_MAX, Math.max(BREAK_KEEP_MIN, 1 - PANEL_MOMENTUM / (mass * Math.max(into, 1e-3))));
}

/**
 * A car: a single-track (bicycle) chassis with yaw inertia, slip-angle tyres on each axle, a
 * friction circle per axle, and a sprung body whose pitch and roll move the load between the
 * axles and across them. Longitudinal control keeps the old game's Cheetah tuning (rover.js):
 * the same torque taper, top speed, reverse gear and brake-before-reverse rule.
 */
export interface VehicleState {
  id: number;
  x: number;
  y: number;
  z: number;
  /** 0 faces -Z; positive turns toward -X. */
  yaw: number;
  /** Forward speed along the chassis, m/s. Negative is reverse. */
  speed: number;
  /** Sideways velocity of the centre of mass, m/s (positive is to the car's right). */
  lateral: number;
  /** Yaw rate, rad/s, positive turning right (the same sense as steer). */
  spin: number;
  /** Front wheel steer, -1..1 (positive is right). */
  steer: number;
  /** Body pitch, rad, positive nose down (the dive under braking). */
  pitch: number;
  pitchRate: number;
  /** Body roll, rad, positive leaning the roof to the car's right (a left turn). */
  roll: number;
  rollRate: number;
  /** Player id at the wheel, 0 when empty. */
  driver: number;
  /** Seconds left before a change of direction engages (brakes must stop the wheels first). */
  shift: number;
  /** 0..VEHICLE_HEALTH; 0 is on fire. Missing means full. The server owns damage. */
  health?: number;
  /** Blown up: nobody can get in, and it doesn't move until the server respawns it. */
  wrecked?: boolean;
  /** Flattened under a tank (always also `wrecked`): squashed flat, not burnt, and a tank rolls over it. The server owns it. */
  crushed?: boolean;
  /** Where the tank went over it (crush.ts): two bits a cell of its footprint. Missing with `crushed` unset. The server owns it. */
  crush?: number;
  /** Crumple zones, 0..255 each, indexed by Dent (dents.ts). Missing means untouched. The server owns them. */
  dents?: number[];
  /** How hard the driven wheels are spinning on the road, 0..1 (a burnout or power oversteer). Sent, for smoke and squeal. */
  wheelspin?: number;
  /** Tyres shot out, a bitmask of Wheel (tyres.ts). Missing means none. The server owns it. */
  flats?: number;
  /** The baggage truck's suitcases still aboard (baggage-truck.ts); the server sheds them, the snapshot carries them. */
  bags?: number;
  /** Tank, 0..100 (see fuel.ts). Missing means full. Empty: the car rolls and brakes but won't drive. */
  fuel?: number;
  /** Afloat over deep water, sinking to the seabed (not sent: the height is, and the client's own car works it out again). */
  sinking?: boolean;
  /** In the air (off a raised leaf's tip, or falling into the gap): its vertical speed, m/s. Missing on the ground. Sent. */
  vy?: number;
  /** Server only: driven by traffic. Not sent; cleared for good when a player takes the car. */
  ai?: boolean;
  /** What it is (VehicleModel in boat.ts). Missing means the Cheetah. */
  model?: number;
  /** The person at the wheel when no player is (a traffic driver): 0 or missing for nobody, else 1 + their look. Sent, so clients draw them. */
  occupant?: number;
  /** A police cruiser (drawn in police paint with a light bar). Sent. */
  police?: boolean;
  /** Lights and siren on. Sent. */
  siren?: boolean;
  /** The horn is sounding (a traffic driver held up or startled). Sent. */
  horn?: boolean;
  /** Cracked and broken windows, two bits a pane (car-glass.ts). Missing means whole. The server owns it. Sent. */
  glass?: number;
  /** Its traffic driver (`occupant`) was shot dead at the wheel and sits slumped over it. Sent. */
  slumped?: boolean;
  /** Server only: a player killed at the wheel, still slumped in the seat (they're the car's no longer; it rolls on). */
  corpse?: number;
  /**
   * A tank's turret, rad from the hull's heading (positive turns toward the hull's left, as yaw), and its gun's
   * elevation (rad, up positive); a HIMARS's launcher pod traverse and elevation the same way (himars.ts). Sent for both.
   */
  turret?: number;
  gun?: number;
  /** The destroyer's Phalanx: traverse from the bow (positive to port, as `turret`) and elevation, rad (warship-mounts.ts). Sent for model 12. */
  mounts?: number[];
  /** The destroyer's missile magazine (warship-missiles.ts): land attack, anti-air and torpedo rounds left, then re-arming 0..1. Sent for model 12. */
  magazine?: number[];
  /** An aircraft's countermeasure flares left (flares.ts), filled on the ground. Sent for aircraft. */
  flares?: number;
}

/** Every VehicleState field, in one order: the simulation's vehicles start from this so they share one shape (shape.ts). */
export const VEHICLE_FIELDS: Fields<VehicleState> = { id: 0, x: 0, y: 0, z: 0, yaw: 0, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 0, shift: 0, health: undefined, wrecked: undefined, crushed: undefined, crush: undefined, dents: undefined, wheelspin: undefined, flats: undefined, fuel: undefined, sinking: undefined, vy: undefined, ai: undefined, model: undefined, occupant: undefined, police: undefined, siren: undefined, horn: undefined, glass: undefined, slumped: undefined, corpse: undefined, turret: undefined, gun: undefined, mounts: undefined, magazine: undefined, flares: undefined, bags: undefined };

export const VEHICLE_HEALTH = 250;
/** Below this the engine smokes (client only). */
export const SMOKE_HEALTH = 110;
/** Impacts slower than this (m/s into the obstacle) do no damage: parking nudges and scrapes. */
export const CRASH_DAMAGE_SPEED = 7;
/**
 * Damage per m/s of impact over CRASH_DAMAGE_SPEED (up to CRASH_DAMAGE_KNEE). A head-on wall hit at the fastest
 * car's top speed (the Cheetah's 200 mph, crashDamage) costs about half the car, so no single crash wrecks a healthy car: a T-bone into traffic at full speed
 * leaves it smoking, a second big one finishes it. (Tuned when the top speed was 30 m/s, this stayed at 5.5 when it
 * went to 55, and a full-speed hit into a crossing car took all 250 at once.)
 */
export const CRASH_DAMAGE_PER_MS = 2.6;
/**
 * Past this impact speed (the town's top end, the Cheetah's old 55 m/s) each further m/s does a quarter as much: the
 * Cheetah's 200 mph on the Isla Larga highway made a full-speed wall hit cost 214 of 250 and break the rule above.
 */
export const CRASH_DAMAGE_KNEE = 55;

/** The damage an impact `speed` m/s into something does (0 under CRASH_DAMAGE_SPEED). */
export function crashDamage(speed: number): number {
  if (speed <= CRASH_DAMAGE_SPEED) return 0;
  const town = Math.min(speed, CRASH_DAMAGE_KNEE) - CRASH_DAMAGE_SPEED;
  return (town + Math.max(0, speed - CRASH_DAMAGE_KNEE) * 0.25) * CRASH_DAMAGE_PER_MS;
}
/** A car at zero health burns this long, then explodes (4 s). */
export const BURN_TICKS = 120;
/** A wreck is replaced at its spawn after this long (30 s). */
export const WRECK_RESPAWN_TICKS = 900;
/**
 * A boat's wreck lasts longer (45 s): it burns afloat, listing, for about ten seconds, goes down over the next
 * fifteen, and its slick burns out on the water after it. Then it's back at its berth, or a patrol boat is cleared.
 */
export const BOAT_WRECK_TICKS = 1350;
/** A car moving faster than this hurts people it drives through. */
export const RUNOVER_SPEED = 4;
export const RUNOVER_DAMAGE_PER_MS = 4.5;
/** A person's mass (kg) for a car hitting them: the car gives up that much momentum, and a bit more as the body folds onto the bonnet. */
export const PERSON_MASS = 80;
/** Car damage per m/s of the hit over RUNOVER_SPEED: a person at 15 m/s costs a car about 2% of its health. */
export const PERSON_HIT_DAMAGE_PER_MS = 0.45;

/**
 * A car hitting a person at `pace` (m/s along its heading): the car slows by the momentum it hands over (the person
 * leaves at about the car's speed, plus a little bounce), a heavier car less than a light one. Returns the speed lost.
 */
export function hitPerson(v: VehicleState, pace: number): number {
  const mass = carSpec(v).mass;
  const lost = Math.min(Math.abs(v.speed), (PERSON_MASS * 1.2 * pace) / (mass + PERSON_MASS));
  v.speed -= Math.sign(v.speed) * lost;
  return lost;
}

/** Cheetah: a Ferrari 296 GTB-sized footprint, from the old supercarLayout. */
export const CHEETAH = {
  halfWidth: 0.979,
  halfLength: 2.283,
  halfHeight: 0.6,
  /** Front and rear axle offsets along the chassis from the centre of mass (forward is negative). */
  axles: [-1.208, 1.312] as const,
  mass: 1450,
  /** Yaw moment of inertia, kg m². A little over a 296's, which keeps rotation weighty. */
  inertia: 2600,
  /** Centre of mass height and track width, m: they set how much load moves under braking and cornering. */
  cgHeight: 0.44,
  track: 1.66,
  driveForce: 26000,
  /** Power at the rear wheels, W (about 650 hp at the crank): what pulls once the tyres stop being the limit. */
  power: 430000,
  brakeForce: 43500,
  /**
   * 200 mph (322 km/h): far beyond the family cars. In town the avenues end long before it; the Isla Larga highway's
   * high bridge is where it's held (the owner's call, docs/PLAN.md).
   */
  maxSpeed: 89.4,
  reverseSpeed: 5.8,
  fullLock: 0.64,
  /**
   * Peak lateral friction of each axle. Real road tyres give about 1.1; this is about 1.6 so the
   * city's 90° corners can be taken above a crawl. The rear is a touch grippier (wider tyres), so
   * the car settles into mild understeer at the limit instead of spinning.
   */
  gripFront: 1.58,
  gripRear: 1.75,
  /** Longitudinal friction: the most the brakes (with ABS) or the rear tyres (with traction control) can use. */
  gripLong: 1.6,
  /** Slip angle of peak grip, rad, and how much grip is left in a full slide (the tyre curve's tail). */
  peakSlip: 0.12,
  slideGrip: 0.8,
  /** Friction a locked (handbraked) rear tyre keeps, as a share of its grip. */
  lockedGrip: 0.62,
  /** A loaded tyre grips a little less per newton: lateral load transfer costs an axle grip. */
  loadSensitivity: 0.12,
  /** Share of the measured longitudinal load transfer the tyres feel (anti-dive and anti-squat geometry). */
  pitchTransfer: 0.6,
  /** Share of the lateral load transfer the front axle takes (front roll stiffness). */
  rollFront: 0.56,
  /** Body attitude per m/s² of acceleration, rad, and the springs' natural frequency (rad/s) and damping ratio. */
  pitchGain: 0.0032,
  rollGain: 0.0042,
  pitchSpring: 10.5,
  pitchDamping: 0.42,
  rollSpring: 9.4,
  rollDamping: 0.48,
  /** Seat exit offset to the driver's (left) side. */
  exitSide: 1.6,
  /** How close a player must be to get in. */
  boardRange: 2.6,
} as const;

/** How far round a person's middle counts as them (m): a car's footprint grown by this is where it touches them. */
export const PERSON_RADIUS = 0.3;

/**
 * The shortest move (world x, z) that takes someone standing at (x, z) out of a car's footprint grown by `r`, or null
 * when they're clear of it. They leave by the nearer side or by the end the car is driving toward (`speed` < 0 is
 * reversing), never by its trailing end: that would put a person the car just struck behind it, as if it had driven
 * through them. With `anyEnd` (a car at a standstill) either end will do.
 */
export function carFootprintExit(
  car: { x: number; z: number; yaw: number; speed: number; id?: number; model?: number },
  x: number,
  z: number,
  r = PERSON_RADIUS,
  anyEnd = false,
): { x: number; z: number } | null {
  const fx = -Math.sin(car.yaw);
  const fz = -Math.cos(car.yaw);
  const dx = x - car.x;
  const dz = z - car.z;
  const along = dx * fx + dz * fz;
  const side = dx * -fz + dz * fx;
  const shape = landShape(car);
  const ha = shape.halfLength + r;
  const hs = shape.halfWidth + r;
  if (along >= ha || along <= -ha || side >= hs || side <= -hs) return null;
  // A hair past the edge, so the next test finds them clear.
  const skin = 0.01;
  const ahead = car.speed < 0 ? -1 : 1;
  let da = ahead * (ha + skin) - along;
  if (anyEnd && Math.abs(-ahead * (ha + skin) - along) < Math.abs(da)) da = -ahead * (ha + skin) - along;
  const dl = (side >= 0 ? hs + skin : -hs - skin) - side;
  if (Math.abs(dl) < Math.abs(da)) return { x: -fz * dl, z: fx * dl };
  return { x: fx * da, z: fz * da };
}

/**
 * What differs between the cars on the road: weight, power, brakes and top speed. Every car shares the Cheetah's
 * footprint, tyres and suspension (the traffic models are fitted to its box), so the spec is what you feel at the pedals.
 * `spinAt` is how far the drive can overload the rear tyres (drive force over what they can hold) before they break
 * loose and spin. Under it, traction control trims the throttle; past it the wheels spin up, smoke, and lose most of
 * their sideways grip, so flooring a powerful car mid-corner kicks the tail out. Only cars with real power get there.
 */
export interface CarSpec {
  id: string;
  mass: number;
  /** Yaw moment of inertia, kg m². */
  inertia: number;
  /** Most tractive force (low gears), N, and power at the wheels, W: the pull is the lesser of the two and power over speed. */
  driveForce: number;
  power: number;
  brakeForce: number;
  maxSpeed: number;
  spinAt: number;
  /** Drives over trees, pushing them flat (the tank): see Simulation.snapsTrees. Everything else stops at a tree. */
  snapsTrees?: boolean;
}

/** Inertia for a car of this mass with the Cheetah's footprint and weight spread. */
const inertiaFor = (mass: number) => (CHEETAH.inertia * mass) / CHEETAH.mass;
const car = (id: string, mass: number, driveForce: number, power: number, maxSpeed: number, spinAt = Infinity): CarSpec => ({
  id,
  mass,
  inertia: inertiaFor(mass),
  driveForce,
  power,
  // The same stopping power per kilogram on every car (the ABS is tyre-limited anyway).
  brakeForce: (CHEETAH.brakeForce * mass) / CHEETAH.mass,
  maxSpeed,
  spinAt,
});

/**
 * The car classes, in the order the client draws them (car-styles.ts STYLES), with their share of traffic. The Cheetah
 * is a 650 hp mid-engined supercar; the rest are 1980s family cars and a work truck that can't overpower their tyres.
 */
export const CAR_CLASSES: readonly CarSpec[] = [
  car('cheetah', CHEETAH.mass, CHEETAH.driveForce, CHEETAH.power, CHEETAH.maxSpeed, 1.6),
  car('sedan', 1500, 6000, 130000, 51),
  car('wagon', 1600, 5600, 120000, 49),
  car('compact', 1100, 4600, 90000, 47),
  car('pickup', 1900, 7500, 150000, 45),
  car('taxi', 1550, 6000, 130000, 49),
];
export const TRAFFIC_SHARES: readonly number[] = [1, 4, 3, 3, 2, 1];
/** Police interceptors: strong enough to keep up, with traction control that never lets go. */
export const POLICE_CAR: CarSpec = car('police', 1700, 17000, 330000, 65);
/**
 * The layout's own cars are supercars (the Cheetah class): id 1 at the spawn and ids 2 and 3 at Club Lucero's valet stand
 * (CITY.vehicles). Every other car's class comes from a hash of its id.
 */
export const SUPERCAR_IDS = 3;
/**
 * The supercars parked at the `?at=` spawn places (world/supercar-spots.ts), all Cheetahs: ids 12 to 29 and 42 to 49
 * (the layout's and the base's cars are 1 to 11, the airport's 30 to 39, the showroom's 40 and 41, boats from 50).
 */
export const isSupercarSpot = (id: number): boolean => (id >= 12 && id < 30) || (id >= 42 && id < 50);

/**
 * The cash truck's vehicle ids (armored-truck.ts): a block of its own, clear of traffic (which wraps below 0xe000), the
 * police cruisers, patrol boats, dogs and helicopters. One truck runs at a time; the id moves on for each run so a
 * client never mistakes a new truck for the last one's wreck.
 */
export const ARMORED_TRUCK_ID_BASE = 0xec00;
export const ARMORED_TRUCK_IDS = 16;
/** The class (CAR_CLASSES) the truck drives and is cut as: the pickup. */
export const ARMORED_TRUCK_CLASS = 4;
export const isArmoredTruckId = (id: number): boolean => id >= ARMORED_TRUCK_ID_BASE && id < ARMORED_TRUCK_ID_BASE + ARMORED_TRUCK_IDS;
/**
 * The cash truck's own box: a 6 m conventional-cab van (client car-styles ARMORED_STYLE fits its model to this length),
 * 2.1 m across the armoured body, so it collides, is shot and is breached where it's drawn. Its wheels drive as the
 * pickup's (ARMORED_TRUCK_CLASS); only the box, the axles (for tyre hits) and the doors differ.
 */
export const ARMORED_TRUCK_SHAPE: LandShape = { halfWidth: 1.05, halfLength: 3.0, halfHeight: 1.22, boardRange: 2.6, exitSide: 1.6 };
/** The truck's axles along the body from its middle (forward negative), measured off its fitted model's hubs. */
export const ARMORED_TRUCK_AXLES: readonly [number, number] = [-2.2, 1.6];

/** The crew-cab pickup's class (CAR_CLASSES): drawn and collided at its own length, PICKUP_SHAPE. */
export const PICKUP_CLASS = 4;
/**
 * The crew-cab pickup's length, m. Every other car shares the Cheetah's 4.57 m box; a full-size crew cab shrunk that far
 * leaves no headroom, so it is drawn and collides at its own length and width (client car-styles fits its model to it).
 */
export const PICKUP_LENGTH = 5.2;
export const PICKUP_SHAPE: LandShape = { halfWidth: 0.95, halfLength: PICKUP_LENGTH / 2, halfHeight: 0.9, boardRange: CHEETAH.boardRange, exitSide: CHEETAH.exitSide };
/** A traffic pickup: a plain car (no model byte, not police, not the cash truck) whose id falls in PICKUP_CLASS. */
export const isCrewCab = (v: { model?: number; id?: number; police?: boolean }): boolean =>
  !v.model && !v.police && v.id !== undefined && !isArmoredTruckId(v.id) && carClassIndex(v.id) === PICKUP_CLASS;

/** Which of CAR_CLASSES a car is: stable for a car id, spread so neighbouring ids differ, weighted by TRAFFIC_SHARES. */
export function carClassIndex(id: number): number {
  // The cash truck (armored-truck.ts) is a pickup underneath: its chassis, cab and seat.
  if (isArmoredTruckId(id)) return ARMORED_TRUCK_CLASS;
  // The layout's own cars (the spawn's and Club Lucero's) and the casino's turntable cars are Cheetahs.
  if ((id >= 1 && id <= SUPERCAR_IDS) || isSupercarSpot(id) || isShowroomCar(id)) return 0;
  let total = 0;
  for (const share of TRAFFIC_SHARES) total += share;
  let h = Math.imul(id ^ 0x7f4a7c15, 0x2c1b3c6d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  let pick = (h >>> 0) % total;
  for (let i = 0; i < TRAFFIC_SHARES.length; i++) {
    pick -= TRAFFIC_SHARES[i]!;
    if (pick < 0) return i;
  }
  return 0;
}

/** A land vehicle's spec. */
export function carSpec(v: Pick<VehicleState, 'id' | 'police'> & { model?: number }): CarSpec {
  if (v.model !== undefined) {
    if (isHumvee(v)) return HUMVEE_SPEC;
    if (isTank(v)) return TANK_SPEC;
    if (isHimars(v)) return HIMARS_SPEC;
    if (isCoastalGun(v)) return COASTAL_GUN_SPEC;
    if (isBus(v)) return BUS_SPEC;
    if (isBaggageTruck(v)) return BAGGAGE_TRUCK_SPEC;
  }
  return v.police ? POLICE_CAR : CAR_CLASSES[carClassIndex(v.id)]!;
}

/** A land vehicle's box and doors: the Humvee's, the tank's, the HIMARS's, a coastal gun's, the bus's, the baggage truck's, the cash truck's or the crew-cab pickup's, otherwise the Cheetah footprint every other car shares. */
export function landShape(v: { model?: number; id?: number; police?: boolean }): LandShape {
  if (v.id !== undefined && isArmoredTruckId(v.id)) return ARMORED_TRUCK_SHAPE;
  if (isCrewCab(v)) return PICKUP_SHAPE;
  return isTank(v) ? TANK : isHumvee(v) ? HUMVEE : isHimars(v) ? HIMARS : isCoastalGun(v) ? COASTAL_GUN_SHAPE : isBus(v) ? BUS : isBaggageTruck(v) ? BAGGAGE_TRUCK : CHEETAH;
}

const G = 9.81;
/** Dynamics substeps per tick (120 Hz at the 30 Hz tick). Collision is swept once per tick. */
const SUBSTEPS = 4;
/** Below this forward speed slip angles are measured against it, and the chassis blends toward pure rolling. */
const CRAWL = 3;
/** Wall contact: restitution on hard hits, and friction along the wall. */
const WALL_BOUNCE = 0.12;
const WALL_FRICTION = 0.32;
/** Car on car: a little bouncier, and paint on paint grips less. */
const CAR_BOUNCE = 0.2;
const CAR_FRICTION = 0.22;
/** Crumpling bodywork soaks up some of a hit's turning effect (a rigid box would spin too much). */
const CONTACT_TWIST = 0.6;
const MAX_PITCH = 0.1;
/** Speed (m/s) over which the overload a powerful car needs to spin its wheels doubles (higher gears). */
const SPIN_FADE = 18;
const MAX_ROLL = 0.11;

const FRONT = -CHEETAH.axles[0];
const REAR = CHEETAH.axles[1];
const WHEELBASE = FRONT + REAR;
/** Static load on one tyre, N: the reference for load sensitivity. */
const WHEEL_LOAD = (CHEETAH.mass * G) / 4;
/** Pacejka-style curve y = sin(C atan(B a)), fitted so it peaks at peakSlip and falls to slideGrip. */
const CURVE_C = 1 + (2 / Math.PI) * Math.acos(CHEETAH.slideGrip);
const CURVE_B = Math.tan(Math.PI / (2 * CURVE_C)) / CHEETAH.peakSlip;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export function createVehicle(id: number, x: number, z: number, yaw: number): VehicleState {
  return { id, x, y: 0, z, yaw, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 0, shift: 0 };
}

/** Puts a car at rest: no motion, the body level. */
export function stopVehicle(v: VehicleState): void {
  v.speed = v.lateral = v.spin = v.steer = 0;
  v.pitch = v.pitchRate = v.roll = v.rollRate = 0;
}

export function coastSpeed(speed: number, dt: number): number {
  const pace = Math.abs(speed);
  return Math.sign(speed) * Math.max(0, pace - (0.75 + pace * 0.065) * dt);
}

/** Normalised lateral force (0..1 of the axle's grip) at a slip angle. */
export function tyreCurve(slip: number): number {
  return Math.sin(CURVE_C * Math.atan(CURVE_B * slip));
}

/** Grip of one tyre (N of lateral force at its peak) under a load, with load sensitivity. */
function tyreGrip(load: number, grip: number): number {
  const fz = Math.max(0, load);
  return grip * fz * Math.max(0.5, 1 - CHEETAH.loadSensitivity * (fz / WHEEL_LOAD - 1));
}

/**
 * Most front wheel angle that still does useful work at a speed: the angle for a limit corner plus
 * most of the peak slip angle. Past that the front tyres only scrub, so a full stick (or a jabbed key)
 * turns as hard as the grip allows instead of ploughing on. Plays the old steerRoadWheels' role.
 */
export function steerLimit(speed: number): number {
  const pace = Math.max(1, Math.abs(speed));
  return Math.min(CHEETAH.fullLock, (WHEELBASE * CHEETAH.gripFront * G) / (pace * pace) + 0.6 * CHEETAH.peakSlip);
}

/**
 * Front road-wheel angle (rad, positive right) from the steering and the car's motion: the input
 * scaled to what grip can use, plus the counter-steer assist in a slide (the wheels turning toward
 * where the car is going, as caster does with light hands, so a thumb on a touch stick can catch
 * it). The renderer draws the front wheels at this angle.
 */
export function wheelAngle(v: Pick<VehicleState, 'speed' | 'lateral' | 'spin' | 'steer'>): number {
  const pace = Math.abs(v.speed);
  const travel = pace > 0.5 ? Math.atan2(v.lateral + FRONT * v.spin, pace) : 0;
  const beta = Math.atan2(v.lateral, Math.max(pace, CRAWL));
  const slide = clamp((Math.abs(beta) - 0.06) / 0.16, 0, 1);
  const delta = v.steer * steerLimit(v.speed) * (1 - 0.5 * slide) + slide * 0.85 * travel * Math.sign(v.speed || 1);
  return clamp(delta, -CHEETAH.fullLock, CHEETAH.fullLock);
}

/** Moves the steering toward the input; it slows with speed, like the old steerRoadWheels. */
export function steerWheels(v: VehicleState, input: number, dt: number): void {
  const speed = Math.abs(v.speed);
  const target = clamp(input, -1, 1);
  const response = (input ? 8.5 : 11) / (1 + Math.min(1.2, speed / 20));
  const steer = target + (v.steer - target) * Math.exp(-response * dt);
  v.steer = Math.abs(steer - target) < 0.0003 ? target : steer;
}

/**
 * One step of driving. Mutates and returns `v`. With `physics`, the car sweeps against the world;
 * `hooks` reports impacts and lets cars push each other.
 */
export function stepVehicle(v: VehicleState, input: DriveInput, dt: number, physics?: PhysicsWorld, hooks?: VehicleHooks): VehicleState {
  // Thrown off its wheels: it flies, rolls and slides as a box until it settles, and nobody drives it meanwhile.
  if (tumbling(v)) return tumbleVehicle(v, dt, physics, hooks, tumbleDrive(v, input));
  const throttle = clamp(input.throttle, -1, 1);
  const handbrake = !!input.handbrake;
  // A bent car pulls while it rolls (not at rest, so a parked wreck still settles).
  steerWheels(v, clamp(input.steer + dentPull(v) * clamp(Math.abs(v.speed) / 5, 0, 1), -1, 1), dt);
  const yaw0 = v.yaw;
  const [x0, z0] = [v.x, v.z];
  const wx0 = -Math.sin(yaw0) * v.speed + Math.cos(yaw0) * v.lateral;
  const wz0 = -Math.cos(yaw0) * v.speed - Math.sin(yaw0) * v.lateral;

  const spec = carSpec(v);
  const top = spec.maxSpeed * dentSpeedScale(v) * FLAT_TOP_SPEED ** flatCount(v.flats);
  const direction = Math.sign(throttle);
  const opposing = v.speed * direction < 0;
  const braking = opposing || v.shift > 0;
  // What the wheels are on: sand (softer, and down a beach into the sea) or the street.
  const ground = physics ? groundUnder(v, physics) : STREET;
  // Out of fuel, or flooded: the pedal still brakes against the direction of travel, but nothing drives the wheels.
  const empty = v.fuel === 0 || ground.flooded;
  const h = dt / SUBSTEPS;
  let dx = 0;
  let dz = 0;
  let spinning = 0;
  for (let n = 0; n < SUBSTEPS; n++) {
    // What the pedals ask for this substep, as a longitudinal acceleration (the old speed-target rule).
    let want: number;
    let drive = false;
    if (handbrake) want = 0;
    else if (throttle && !braking && empty) want = (coastSpeed(v.speed, h) - v.speed) / h;
    else if (throttle && !braking) {
      const pull = Math.min(spec.driveForce, spec.power / Math.max(1, Math.abs(v.speed))) / spec.mass;
      const target = throttle * (direction < 0 ? CHEETAH.reverseSpeed : top);
      want = clamp(target - v.speed, -pull * h, pull * h) / h;
      drive = v.speed * throttle >= 0;
    } else if (throttle) {
      const stop = spec.brakeForce / spec.mass;
      want = clamp(-v.speed, -stop * h, stop * h) / h;
    } else want = (coastSpeed(v.speed, h) - v.speed) / h;
    spinning = Math.max(spinning, integrate(v, spec, want, drive, braking && !!throttle, handbrake, throttle > 0, h, ground.traction));
    if (ground.roll || ground.drag) {
      // Sand and water hold the car back: a rolling drag that grows with the sink, and a quadratic one with the water.
      const pace = Math.abs(v.speed);
      v.speed -= Math.sign(v.speed) * Math.min(pace, (ground.roll + ground.drag * pace * pace) * h);
    }
    // Down a beach's slope: rolls downhill unless the brakes hold it.
    if (ground.pull && !handbrake && !(braking && throttle)) v.speed += ground.pull * h;
    dx += (-Math.sin(v.yaw) * v.speed + Math.cos(v.yaw) * v.lateral) * h;
    dz += (-Math.cos(v.yaw) * v.speed - Math.sin(v.yaw) * v.lateral) * h;
  }
  // Brakes holding a near-stopped car stop it, and the wheels settle at rest.
  if ((braking && throttle) || handbrake) {
    if (Math.abs(v.speed) < 0.05 && Math.abs(v.lateral) < 0.05) v.speed = 0;
  }
  if (!throttle && Math.abs(v.speed) < 0.01 && Math.abs(v.lateral) < 0.01 && Math.abs(v.spin) < 0.002) v.speed = v.lateral = v.spin = 0;
  if (spinning > 0.01) v.wheelspin = spinning;
  else unset(v, 'wheelspin');
  // Reverse (or first gear from reverse) engages only once the wheels have stopped.
  if (v.shift > 0) v.shift = Math.max(0, v.shift - dt);
  else if (opposing && v.speed === 0) v.shift = 0.3;

  // A car that hasn't moved (parked, or only its body still settling) costs no collision queries.
  if (physics && (v.yaw !== yaw0 || dx * dx + dz * dz > 1e-12)) collide(v, yaw0, dx, dz, dt, physics, hooks);
  else if (!physics) {
    v.x += dx;
    v.z += dz;
  }
  settleBody(v, wx0, wz0, yaw0, dt);
  if (physics) settle(v, physics, dt, x0, z0, hooks);
  return v;
}

/** The tumble's view of a car's body (the Cheetah's box, or the cash truck's or the pickup's own). */
export function tumbleBody(v: VehicleState): TumbleBody {
  const spec = carSpec(v);
  const shape = landShape(v);
  return { mass: spec.mass, halfWidth: shape.halfWidth, halfLength: shape.halfLength, yawInertia: spec.inertia };
}

/**
 * What the pedals ask of the wheels while the body is settling after a landing (m/s² along the car): the engine pulls
 * and the brakes hold through whichever tyres are touching (tumble.ts limits it to their grip). Nothing while it's
 * on its side or roof, or out of fuel.
 */
function tumbleDrive(v: VehicleState, input: DriveInput): number {
  const throttle = clamp(input.throttle, -1, 1);
  if (!throttle || offWheels(v) || v.fuel === 0) return 0;
  const spec = carSpec(v);
  if (v.speed * throttle < 0) return -Math.sign(v.speed) * Math.min(spec.brakeForce / spec.mass, Math.abs(v.speed) * 30);
  if (throttle > 0 && v.speed >= spec.maxSpeed) return 0;
  return (throttle * Math.min(spec.driveForce, spec.power / Math.max(1, Math.abs(v.speed)))) / spec.mass;
}

/** One step of a car off its wheels (tumble.ts), sweeping against the world at its own height. */
function tumbleVehicle(v: VehicleState, dt: number, physics?: PhysicsWorld, hooks?: VehicleHooks, drive = 0): VehicleState {
  if (tumbleResting(v)) return v;
  // The road at the car's own height: off a viaduct's edge it falls to what's under it, not up onto the deck above.
  const ground = (x: number, z: number) => (physics ? physics.carGround(x, z, v.y).y : 0);
  stepTumble(
    v,
    tumbleBody(v),
    dt,
    ground,
    (yaw0, dx, dz) => {
      if (!physics) {
        v.x += dx;
        v.z += dz;
        return;
      }
      physics.setBoxLift(v.id, Math.max(0, v.y - ground(v.x, v.z)));
      if (v.yaw !== yaw0 || dx * dx + dz * dz > 1e-12) collide(v, yaw0, dx, dz, dt, physics, hooks);
    },
    hooks?.slam,
    drive,
  );
  if (physics) {
    // Back on its wheels, the box rides on the road again.
    const under = ground(v.x, v.z);
    physics.setBoxLift(v.id, offWheels(v) || v.vy !== undefined ? Math.max(0, v.y - under) : 0);
    physics.setBoxLevel(v.id, under);
    physics.placeBox(v.id, v.x, v.z, v.yaw);
  }
  return v;
}

/** How fast a car that drove off into deep water sinks to the seabed (m/s): a few seconds afloat, bubbling. */
export const SINK_RATE = 0.45;
/** Water deeper than this over the ground (m) floats a car for a while: it settles rather than following the bed down. */
const FLOAT_DEPTH = 1;
/** Height of a car's roof over its wheels (m): under the surface, the driver bails out. */
export const CAR_ROOF = 1.25;

/** The ground has to fall away more than this under a car (m, in a tick) before it leaves it: a crest at speed doesn't. */
const AIR_GAP = 0.02;
/**
 * The same on a bridge's deck. Its ramps squeeze a real approach (a gentle crest hundreds of metres long) into a few
 * dozen, so a car at speed would fly off the crest like a ski jump; instead it follows the deck over the top, as it
 * would on the real thing, and only leaves it where the road truly falls away: off a raised leaf's end into the gap.
 */
const DECK_HOLD = 0.15;
/** Ground this much over the car (m) is a wall, not a slope: a raised leaf's end seen from the gap, the deck from the water under it. */
const ROAD_STEP = 0.6;
/**
 * How much of a raised leaf's climb a car takes off its end, and the most (m/s up). Followed to the letter, a 20 degree
 * leaf throws a car at 200 km/h 20 m up and nearly 200 m on; the real thing's suspension soaks the kink at the hinge
 * and the leaf is too short to pitch the car up, so it leaves flatter: over the gap, down onto the far ramp or just past it.
 */
const LAUNCH_LIFT = 0.8;
const LAUNCH_MAX = 7.5;
/**
 * Leaving a ramp's lip, the front wheels run out of road while the rear ones still push the tail up: the car pitches
 * nose down, more the slower it goes (the rear stays on the ramp longer). The rate it leaves with (rad/s) is this over
 * its speed (m/s): weight about the rear axle (game gravity) over the time the wheelbase takes to cross the lip.
 */
const TIP_OVER = 5;
/**
 * The share of its flight path's climb the body's nose takes as it leaves (the rest went with the front wheels running
 * out of road first): this keeps its tail up clear of the far leaf's tip as it crosses the slot.
 */
const LAUNCH_PITCH = 0.75;
/** The most of that tip it takes (rad/s): a car creeping off still noses into the gap, it doesn't flip. */
const TIP_OVER_MAX = 1.6;

/** How fast a car leaves a raised leaf's end upward (m/s), from how fast it was climbing it. */
function launchSpeed(v: VehicleState, climb: number): number {
  const lift = LAUNCH_LIFT * (CHEETAH.mass / carSpec(v).mass) ** LAUNCH_MASS;
  return LAUNCH_MAX * Math.tanh((climb * lift) / LAUNCH_MAX);
}

/**
 * Off a raised leaf's end: the car takes the leaf's climb (less what its suspension soaks at the hinge, more for a
 * heavy car), leaves at the leaf's angle and starts to pitch forward over the lip. From here the rigid body flies it
 * (tumble.ts): its pitch is its own, not the road's, until it lands and settles on its wheels.
 */
function launch(v: VehicleState, climb: number): void {
  const forward = Math.abs(v.speed) > 0.5 ? v.speed : 0.5;
  // Nose up along the way it leaves (pitch is positive nose down); backwards off it, tail up. What the springs soaked
  // at the hinge they took off the body's pitch too: a fast car leaves flatter than the leaf.
  v.pitch = v.pitch - LAUNCH_PITCH * Math.atan((v.vy ?? climb) / forward);
  v.pitchRate += Math.sign(forward) * Math.min(TIP_OVER_MAX, TIP_OVER / Math.abs(forward));
}
/** How strongly a car's mass cuts its launch (the heavier it is, the more of the kink its springs soak). */
const LAUNCH_MASS = 0.35;
/** An airborne car falls this fast (m/s²): a game car's weight, heavier than real, so a jump lands rather than floats. */
const AIR_G = 2 * G;
/** A car this close to a deck's road (m), or over it, is driving on it. */
const ON_DECK = 0.25;
/** Landing faster than this (m/s down) is a crash. */
const LANDING_SPEED = 6;

/**
 * How fast a car on a bridge's deck is climbing (m/s), from the road's grade where it was and how far north it went.
 * Undefined anywhere else, including the water under a deck.
 */
function climbRate(physics: PhysicsWorld, y: number, x0: number, z0: number, dx: number, dz: number, dt: number): number | undefined {
  const s = bridgeSurface(physics.bridges, x0, z0, physics.bridgeAngles);
  if (s) return y > s.h - ON_DECK ? (s.grade * alongGrade(s.bridge, dx, dz)) / dt : undefined;
  // A stunt ramp: the same, along the ramp's own direction.
  const r = physics.ramps.length ? rampSurface(physics.ramps, x0, z0) : undefined;
  return r && y > r.h - ON_DECK ? (r.grade * (dx * r.ramp.dx + dz * r.ramp.dz)) / dt : undefined;
}

/**
 * Puts the wheels on the ground: up a bridge's ramp or down a beach's slope at once, but over deep water the car
 * goes down at SINK_RATE until it rests on the seabed. Off the end of a raised leaf it flies: it carries part of the
 * deck's climb, falls under AIR_G, and lands on the other leaf, the road beyond, or in the water. Meeting a leaf's end
 * (or the deck, from the water under it) stops it dead where it was. On the wire's float32 grid.
 */
export function settle(v: VehicleState, physics: PhysicsWorld, dt: number, x0: number, z0: number, hooks?: VehicleHooks): void {
  // Where roads stand over one another (viaducts), the one at the car's own height.
  const level = v.y;
  let g = physics.carGround(v.x, v.z, level).y;
  // Inside the Mudshark Tunnel the sea is kept out: no floating, no sinking, however far under the water the road is.
  const sea = physics.tunnel && tunnelDryAt(v.x, g + 0.1, v.z) ? -Infinity : WATER_LEVEL;
  const air = v.vy !== undefined;
  // Climbing as the deck does where the car was (bridges); elsewhere it simply follows the ground.
  const climb = air ? undefined : climbRate(physics, v.y, x0, z0, v.x - x0, v.z - z0, dt);
  // Over a raised leaf's tip in one tick (a fast car steps right across the gap): the road ahead falls away, so it flies.
  const ahead = climb !== undefined && climb > 0 ? bridgeSurface(physics.bridges, v.x, v.z, physics.bridgeAngles) : undefined;
  // Off a stunt ramp's lip: the surface under the car's last position is the ramp, the one under its new position is not.
  const offRamp = climb !== undefined && climb > 0 && physics.ramps.length > 0 && rampSurface(physics.ramps, x0, z0) !== undefined && rampSurface(physics.ramps, v.x, v.z) === undefined;
  const tipped = offRamp || (!!ahead && ahead.grade * alongGrade(ahead.bridge, v.x - x0, v.z - z0) < 0);
  // Off an edge (a viaduct's side or end, a seawall, a ramp's side): the road under it fell away by more than a kerb in
  // one tick, so it goes over the edge and falls, rather than snapping down to what's under it (or, over the sea,
  // drifting down at the sinking rate from the deck's height).
  const edge = !air && climb === undefined && g < v.y - ROAD_STEP;
  const hold = air || tipped || edge ? 0 : climb !== undefined ? DECK_HOLD : AIR_GAP;
  // Off a raised leaf's end the car keeps only part of the leaf's climb (LAUNCH_LIFT), and in the air it falls with AIR_G.
  const rise = (ground: number) => (air ? v.vy! : edge ? 0 : climb === undefined ? (ground - v.y) / dt : climb > 0 ? launchSpeed(v, climb) : climb);
  const fall = ((climb === undefined && !air && !edge ? G : AIR_G) * dt * dt) / 2;
  let vy0 = rise(g);
  let next = v.y + vy0 * dt - fall;
  const moved = Math.hypot(v.x - x0, v.z - z0);
  // On the deck, the road can rise by as much as a raised leaf climbs over the distance moved: up onto the leaf at its hinge, however fast.
  if (g > (air ? next : v.y) + ROAD_STEP + (climb !== undefined ? moved * Math.tan(LEAF_OPEN) : 0)) {
    const incoming = moved / dt;
    // The contact normal points back the way the car came.
    const [nx, nz] = moved > 0 ? [(x0 - v.x) / moved, (z0 - v.z) / moved] : [0, 0];
    v.x = x0;
    v.z = z0;
    v.speed = v.lateral = v.spin = 0;
    physics.placeBox(v.id, v.x, v.z, v.yaw);
    // Taken on the end of the car that met the leaf's edge.
    if (incoming > 0) hooks?.crash?.(v, incoming, nx, nz, { x: v.x - nx * landShape(v).halfLength, z: v.z - nz * landShape(v).halfLength, impulse: 0 });
    g = physics.carGround(v.x, v.z, level).y;
    // Back where it was, it follows the ground there (in the water under a deck: sinks to the seabed).
    vy0 = rise(g);
    next = v.y + vy0 * dt - fall;
  }
  if (next > g + hold && next > sea - FLOAT_DEPTH) {
    v.y = Math.fround(next);
    v.vy = Math.fround(vy0 - AIR_G * dt);
    v.sinking = false;
    physics.setBoxLevel(v.id, g);
    if (!air && climb !== undefined && climb > 0) launch(v, climb);
    return;
  }
  unset(v, 'vy');
  // A hard landing is a crash (the server's damage), as hard as the drop was fast, taken on the nose.
  if (air && next <= g && vy0 < -LANDING_SPEED) hooks?.crash?.(v, -vy0, Math.sin(v.yaw), Math.cos(v.yaw), { x: v.x - Math.sin(v.yaw) * landShape(v).halfLength, z: v.z - Math.cos(v.yaw) * landShape(v).halfLength, impulse: 0 });
  // Down from the air: on the ground, or into the water short of it (and sinking from there).
  const from = air ? Math.max(next, g) : v.y;
  v.y = Math.fround(g < from && g < sea - FLOAT_DEPTH ? Math.max(g, from - (air ? 0 : SINK_RATE * dt)) : g);
  v.sinking = v.y > g + 1e-3;
  physics.setBoxLevel(v.id, g);
}

/** Whether a car's roof is under the water: nobody stays at the wheel (not in the Mudshark Tunnel, which is dry). */
export const carSubmerged = (v: VehicleState): boolean => v.y + CAR_ROOF < WATER_LEVEL && !tunnelDryAt(v.x, v.y + 0.1, v.z);

/** One dynamics substep: tyre forces, the friction circles, assists, then the chassis moves. Returns the wheelspin, 0..1. */
function integrate(
  v: VehicleState,
  spec: CarSpec,
  want: number,
  drive: boolean,
  braking: boolean,
  handbrake: boolean,
  power: boolean,
  h: number,
  traction = 1,
): number {
  const gripLong = CHEETAH.gripLong * traction;
  // A tyre on its rim keeps only part of its grip, sideways and under the brakes.
  const [kF, kR] = axleGrip(v.flats);
  const longF = gripLong * kF;
  const longR = gripLong * kR;
  const m = spec.mass;
  const inertia = spec.inertia;
  const u = v.speed;
  const lat = v.lateral;
  const w = v.spin;
  const pace = Math.abs(u);

  // Axle loads: the sprung body's pitch and roll say how much load has moved (so it lags, like a real car).
  const surge = v.pitch / CHEETAH.pitchGain;
  const moved = clamp((CHEETAH.pitchTransfer * m * CHEETAH.cgHeight * surge) / WHEELBASE, -0.45 * m * G, 0.45 * m * G);
  const loadF = Math.max(0.1 * m * G, (m * G * REAR) / WHEELBASE + moved);
  const loadR = Math.max(0.1 * m * G, (m * G * FRONT) / WHEELBASE - moved);
  const across = Math.min(0.95, Math.abs((m * CHEETAH.cgHeight * v.roll) / CHEETAH.rollGain / CHEETAH.track));
  const shiftF = Math.min(loadF / 2, across * CHEETAH.rollFront);
  const shiftR = Math.min(loadR / 2, across * (1 - CHEETAH.rollFront));
  const gripF = (tyreGrip(loadF / 2 + shiftF, CHEETAH.gripFront) + tyreGrip(loadF / 2 - shiftF, CHEETAH.gripFront)) * traction * kF;
  const gripR = (tyreGrip(loadR / 2 + shiftR, CHEETAH.gripRear) + tyreGrip(loadR / 2 - shiftR, CHEETAH.gripRear)) * traction * kR;

  // Longitudinal: rear drive, four-wheel brakes with ABS.
  const force = m * want;
  const share = loadF / (loadF + loadR);
  const fxF = braking ? clamp(force * share, -longF * loadF, longF * loadF) : 0;
  // What the rear tyres can put down: less while they are also holding the car in a corner (the friction circle).
  const rearSlip = Math.atan2(lat - REAR * w, Math.max(pace, CRAWL));
  const cornering = Math.abs(tyreCurve(rearSlip));
  const holdR = longR * loadR * Math.sqrt(1 - 0.75 * cornering * cornering);
  // Asking for more than spec.spinAt times that breaks the wheels loose: they spin, put down a little less, and
  // keep only a fraction of their sideways grip. Below it, traction control trims the drive to what grips.
  // The gearing multiplies torque at low speed, so the wheels let go there: a peel-out from a standstill, or the tail
  // stepping out on a slow corner exit. Higher up the gears the same pedal can't overpower the tyres.
  const overload = drive ? Math.abs(force) / holdR : 0;
  const spinning = clamp((overload - spec.spinAt * (1 + pace / SPIN_FADE)) / 0.35, 0, 1);
  const fxR = drive
    ? spinning > 0
      ? Math.sign(force) * holdR * (1 - 0.12 * spinning)
      : clamp(force, -0.92 * holdR, 0.92 * holdR)
    : braking
      ? clamp(force * (1 - share), -longR * loadR, longR * loadR)
      : force;
  // Hard braking or a hard launch leaves less of the friction circle for cornering; spinning tyres keep little of it.
  const circleF = Math.sqrt(1 - (0.75 * Math.min(1, Math.abs(fxF) / (longF * loadF))) ** 2);
  const circleR = Math.sqrt(1 - (0.75 * Math.min(1, Math.abs(fxR) / (longR * loadR))) ** 2) * (1 - 0.6 * spinning);

  // Front axle, with the counter-steer assist in wheelAngle.
  const frontLat = lat + FRONT * w;
  const beta = Math.atan2(lat, Math.max(pace, CRAWL));
  const delta = wheelAngle(v);
  const cd = Math.cos(delta);
  const sd = Math.sin(delta);
  const rollF = u * cd + frontLat * sd;
  const slipF = -u * sd + frontLat * cd;
  let fyF = -gripF * circleF * tyreCurve(Math.atan2(slipF, Math.max(Math.abs(rollF), CRAWL)));
  // A force bigger than the one that stops the axle sliding this substep would overshoot and chatter.
  const stopF = (Math.abs(slipF) / h) / (1 / m + (FRONT * FRONT) / inertia);
  fyF = clamp(fyF, -stopF, stopF);
  const frontU = fxF * cd - fyF * sd;
  const frontV = fxF * sd + fyF * cd;

  // Rear axle: rolling with slip, or locked by the handbrake and sliding along its own velocity.
  const rearLat = lat - REAR * w;
  let rearU: number;
  let rearV: number;
  const stopR = (Math.abs(rearLat) / h) / (1 / m + (REAR * REAR) / inertia);
  if (handbrake) {
    const sliding = Math.hypot(u, rearLat);
    const friction = CHEETAH.lockedGrip * gripR;
    const scale = sliding > 1e-4 ? friction / sliding : 0;
    rearU = clamp(-u * scale, -(m * pace) / h, (m * pace) / h);
    rearV = clamp(-rearLat * scale, -stopR, stopR);
  } else {
    rearU = fxR;
    rearV = clamp(-gripR * circleR * tyreCurve(Math.atan2(rearLat, Math.max(pace, CRAWL))), -stopR, stopR);
  }

  // Yaw moment from the axles, plus a stability assist that reins in yaw beyond what grip can hold.
  let moment = FRONT * frontV - REAR * rearV;
  // Flat tyres drag on their side of the car: it slows, and pulls toward the flats (a moment toward that side).
  let rimDrag = 0;
  if (v.flats) {
    const [left, right] = sideFlats(v.flats);
    const perWheel = FLAT_DRAG * ((m * G) / 4) * (1 + pace / FLAT_DRAG_PACE) * Math.min(1, pace / CRAWL);
    rimDrag = (left + right) * perWheel;
    moment += Math.sign(u) * (right - left) * perWheel * FLAT_PULL * (CHEETAH.track / 2);
  }
  // Stability assist, off while the handbrake is held. It reins in yaw beyond what grip can hold,
  // and a tail stepping out (rotating into the slide): hard off the throttle, so a lift mid-corner
  // doesn't spin the car, and softly on it, so a handbrake flick can be held as a powered drift.
  if (!handbrake && pace > 2) {
    const most = (1.3 * CHEETAH.gripRear * traction * G) / Math.max(pace, 5);
    const over = Math.abs(w) - most;
    // Spinning rear wheels are past what the assist can catch: a powerful car floored mid-corner spins out.
    const hold = 1 - spinning;
    if (over > 0) moment -= (Math.sign(w) * inertia * over * hold) / 0.4;
    const out = Math.abs(beta) - 0.12;
    if (out > 0 && w * beta < 0) moment -= Math.sign(w) * inertia * out * (power ? 7 : 16) * hold;
  }

  // The chassis turns under the velocity, then the forces act.
  const turn = w * h;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  v.speed = u * c + lat * s + ((frontU + rearU) / m) * h;
  if (rimDrag) v.speed -= Math.sign(v.speed) * Math.min(Math.abs(v.speed), (rimDrag / m) * h);
  v.lateral = lat * c - u * s + ((frontV + rearV) / m) * h;
  v.spin = w + (moment / inertia) * h;
  // At a crawl the tyres just roll: blend toward the geometric turn so parking is calm.
  // A car shoved sideways (a T-bone) still scrubs off its slide on the tyres instead.
  if (pace < CRAWL && Math.abs(v.lateral) < 1.5) {
    const k = (1 - Math.exp(-h * 40 * (1 - pace / CRAWL) ** 2)) * Math.min(1, 1.5 - Math.abs(v.lateral));
    const rolling = (v.speed * Math.tan(delta)) / WHEELBASE;
    v.spin += (rolling - v.spin) * k;
    v.lateral += (REAR * v.spin - v.lateral) * k;
  }
  v.yaw = wrap(v.yaw - v.spin * h);
  return spinning;
}

/** Sweeps the step's motion against the world, resolving hits as impulses at the touching corner. */
export function collide(v: VehicleState, yaw0: number, dx: number, dz: number, dt: number, physics: PhysicsWorld, hooks?: VehicleHooks): void {
  // Turning in place into a wall would leave the box inside it: keep the old heading instead. If
  // the car is already a little inside (it was turned there by a hit), push it back out.
  const blocked = v.yaw !== yaw0 && physics.boxBlocked(v.id, v.x, v.z, v.yaw);
  if (blocked && physics.boxBlocked(v.id, v.x, v.z, yaw0)) {
    const out = physics.boxPushOut(v.id, v.x, v.z, v.yaw);
    v.x += out.x;
    v.z += out.z;
  } else if (blocked) {
    const wx = -Math.sin(v.yaw) * v.speed + Math.cos(v.yaw) * v.lateral;
    const wz = -Math.cos(v.yaw) * v.speed - Math.sin(v.yaw) * v.lateral;
    v.yaw = yaw0;
    v.speed = -Math.sin(yaw0) * wx - Math.cos(yaw0) * wz;
    v.lateral = Math.cos(yaw0) * wx - Math.sin(yaw0) * wz;
    v.spin *= -0.25;
  }
  let vx = -Math.sin(v.yaw) * v.speed + Math.cos(v.yaw) * v.lateral;
  let vz = -Math.cos(v.yaw) * v.speed - Math.sin(v.yaw) * v.lateral;
  let mx = dx;
  let mz = dz;
  let remaining = 1;
  let contacted = false;
  let breaks = 0;
  let knocks = 0;
  let hardest = 0;
  let hardestX = 0;
  let hardestZ = 0;
  let hardestAt: CarContact = { x: v.x, z: v.z, impulse: 0 };
  for (let pass = 0; pass < 2 + breaks + knocks && remaining > 1e-7; pass++) {
    const hit = physics.sweepBox(v.id, v.x, v.z, v.yaw, mx * remaining, mz * remaining);
    const fraction = hit ? hit.fraction : 1;
    v.x += mx * remaining * fraction;
    v.z += mz * remaining * fraction;
    if (!hit) break;
    contacted = true;
    remaining *= 1 - fraction;
    const into = Math.max(0, -(vx * hit.nx + vz * hit.nz));
    // A sunbed or a bin goes flying and the car carries on, a little slower. No damage.
    if (hit.prop !== undefined && hooks?.knock && knocks < 4) {
      const keep = hooks.knock(v, hit as SweepHit & { prop: number }, vx, vz, into);
      if (keep !== null) {
        knocks++;
        vx *= keep;
        vz *= keep;
        mx *= keep;
        mz *= keep;
        continue;
      }
    }
    // A garden wall hit hard enough comes down; the car goes through, slowed and hurt by how much the wall took.
    if (hit.wall !== undefined && hooks?.wall && breaks < 3) {
      const keep = hooks.wall(v, hit as SweepHit & { wall: number }, vx, vz, into);
      if (keep !== null) {
        const severity = into * (1 - keep);
        if (severity > hardest) [hardest, hardestX, hardestZ, hardestAt] = [severity, hit.nx, hit.nz, { x: hit.px, z: hit.pz, impulse: 0 }];
        breaks++;
        vx *= keep;
        vz *= keep;
        mx *= keep;
        mz *= keep;
        continue;
      }
    }
    if ((hit.chunk !== undefined || hit.mesh) && hooks?.impact && breaks < 3) {
      if (hooks.impact(v, hit, into)) {
        // Smashing through a panel still hurts a little: more the more speed it cost, never nothing.
        const keep = breakThroughKeep(carSpec(v).mass, into);
        const severity = Math.max(CRASH_DAMAGE_SPEED + into * 0.2, into * (1 - keep) * 0.8);
        if (severity > hardest) [hardest, hardestX, hardestZ, hardestAt] = [severity, hit.nx, hit.nz, { x: hit.px, z: hit.pz, impulse: 0 }];
        breaks++;
        vx *= keep;
        vz *= keep;
        mx *= keep;
        mz *= keep;
        continue;
      }
    }
    setWorldVelocity(v, vx, vz);
    const other = hit.vehicle !== undefined ? hooks?.vehicle?.(hit.vehicle) : undefined;
    // A wreck is a wall, except to a tank, which shoves it aside by its mass.
    const car = other && (!other.wrecked || isTank(v)) ? other : undefined;
    const contact = contactImpulse(v, hit, car);
    const closing = contact ? contact.closing : 0;
    const severity = car ? carHitSeverity(closing, carSpec(v).mass, carSpec(car).mass) : hit.prop !== undefined ? closing * (hooks?.propWall?.(hit.prop) ?? 1) : closing;
    if (contact && severity > hardest) [hardest, hardestX, hardestZ, hardestAt] = [severity, hit.nx, hit.nz, contact];
    if (car && contact) hooks?.bump?.(v, car, closing, hit.nx, hit.nz, contact);
    vx = -Math.sin(v.yaw) * v.speed + Math.cos(v.yaw) * v.lateral;
    vz = -Math.cos(v.yaw) * v.speed - Math.sin(v.yaw) * v.lateral;
    // The impulse stops the touching corner; the centre must not keep pressing into a wall either,
    // or the rest of the step would hit it again. (A car that was hit moves off on its own step.)
    const press = vx * hit.nx + vz * hit.nz;
    if (press < 0 && !car) {
      vx -= press * hit.nx;
      vz -= press * hit.nz;
    }
    if (Math.hypot(vx, vz) < 0.12 && Math.abs(v.spin) < 0.05) {
      vx = vz = 0;
      v.spin = 0;
      break;
    }
    // The rest of the step continues with the new velocity.
    mx = vx * dt;
    mz = vz * dt;
  }
  if (contacted) {
    setWorldVelocity(v, vx, vz);
    if (hooks?.crash && hardest > 0) hooks.crash(v, hardest, hardestX, hardestZ, hardestAt);
  }
  physics.placeBox(v.id, v.x, v.z, v.yaw);
}

/**
 * How far two car footprints (each car's box, the Cheetah's unless given, at x, z, yaw each) overlap, in metres along the axis of least
 * overlap, or 0 when they don't touch. A separating-axis test on the two rectangles: cheap enough to run per pair.
 */
export function carOverlap(
  ax: number,
  az: number,
  ayaw: number,
  bx: number,
  bz: number,
  byaw: number,
  a: Pick<LandShape, 'halfWidth' | 'halfLength'> = CHEETAH,
  b: Pick<LandShape, 'halfWidth' | 'halfLength'> = CHEETAH,
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const hwa = a.halfWidth;
  const hla = a.halfLength;
  const hwb = b.halfWidth;
  const hlb = b.halfLength;
  // Further apart than two corner-to-centre reaches: they can't touch (the common case, so skip the axis tests).
  const reach = Math.hypot(hwa, hla) + Math.hypot(hwb, hlb);
  if (dx * dx + dz * dz >= reach * reach) return 0;
  const ac = Math.cos(ayaw);
  const as = Math.sin(ayaw);
  const bc = Math.cos(byaw);
  const bs = Math.sin(byaw);
  let least = Infinity;
  // Each box's right (cos, -sin) and forward (-sin, -cos) axes.
  for (let i = 0; i < 4; i++) {
    const c = i < 2 ? ac : bc;
    const sn = i < 2 ? as : bs;
    const ux = i % 2 === 0 ? c : -sn;
    const uz = i % 2 === 0 ? -sn : -c;
    const ra = hwa * Math.abs(ac * ux - as * uz) + hla * Math.abs(-as * ux - ac * uz);
    const rb = hwb * Math.abs(bc * ux - bs * uz) + hlb * Math.abs(-bs * ux - bc * uz);
    const depth = ra + rb - Math.abs(dx * ux + dz * uz);
    if (depth <= 0) return 0;
    if (depth < least) least = depth;
  }
  return least;
}

/** The street: full grip, nothing holding the car back, no slope. */
const STREET = { traction: 1, roll: 0, drag: 0, pull: 0, flooded: false } as const;
/** Water this deep over the wheels (m), up over the bonnet, floods the engine: the car stalls until it's back in the shallows. */
export const FLOOD_DEPTH = 1;
/** Dry sand: less grip, and the wheels sink in (a rolling drag, m/s², and a quadratic one, per m). */
const SAND = { traction: 0.6, roll: 1.2, drag: 0.014 };
/** Wet sand down a beach's slope is firmer; the water adds its own drag as it gets deeper. */
const WET = { traction: 0.7, roll: 0.5, drag: 0.01 };
const WATER = { roll: 2, drag: 0.05 };
const AIR = { traction: 0.02, roll: 0, drag: 0, pull: 0, flooded: false };

/** What a car's wheels are on at its position: grip, drags, the slope's pull along its heading, and whether it's flooded. */
function groundUnder(v: VehicleState, physics: PhysicsWorld): { traction: number; roll: number; drag: number; pull: number; flooded: boolean } {
  // In the air: nothing to push on or steer against.
  if (v.vy !== undefined) return AIR;
  const g = physics.carGround(v.x, v.z, v.y);
  if (!g.sand) {
    // Up or down a viaduct's grade: gravity along the car's heading (forward is (-sin yaw, -cos yaw)).
    const deck = physics.viaductUnder(v.x, v.z, v.y);
    if (!deck || Math.abs(deck.grade) < 1e-4) return STREET;
    const along = -Math.sin(v.yaw) * deck.dx - Math.cos(v.yaw) * deck.dz;
    return { ...STREET, pull: -G * Math.sin(Math.atan(deck.grade * along)) };
  }
  if (g.y >= 0) return { ...SAND, pull: 0, flooded: false };
  // Afloat over deep water: the wheels touch nothing, and the water holds it back.
  if (v.sinking) return { traction: 0.02, roll: WATER.roll, drag: WATER.drag, pull: 0, flooded: true };
  const depth = Math.max(0, WATER_LEVEL - g.y);
  const wet = Math.min(1, depth / FLOOD_DEPTH);
  const shape = landShape(v);
  const tilt = carTilt(physics.lands, v.x, v.z, v.yaw, shape.halfLength, shape.halfWidth);
  return {
    traction: WET.traction,
    roll: WET.roll + WATER.roll * wet,
    drag: WET.drag + WATER.drag * wet,
    // Gravity along the car's heading: nose down the slope, it rolls forward.
    pull: -G * Math.sin(tilt.pitch),
    flooded: depth > FLOOD_DEPTH,
  };
}

function setWorldVelocity(v: VehicleState, vx: number, vz: number): void {
  v.speed = -Math.sin(v.yaw) * vx - Math.cos(v.yaw) * vz;
  v.lateral = Math.cos(v.yaw) * vx - Math.sin(v.yaw) * vz;
}

/**
 * Where the car touches, in world space, given a contact normal pointing at it and a point of the
 * contact from the sweep. An angled hit touches at the car's corner. A square hit spreads along a
 * face, and the sweep's point (the middle of the overlap) says where: a rear-ender that catches one
 * side of the bumper, or a wall corner clipped by a headlight, turns the car.
 */
function contactPoint(v: VehicleState, nx: number, nz: number, px: number, pz: number): { x: number; z: number } {
  const fx = -Math.sin(v.yaw);
  const fz = -Math.cos(v.yaw);
  const rx = Math.cos(v.yaw);
  const rz = -Math.sin(v.yaw);
  const nf = fx * nx + fz * nz;
  const nr = rx * nx + rz * nz;
  const shape = landShape(v);
  const pf = -Math.sign(nf) * shape.halfLength * clamp(Math.abs(nf) / 0.3, 0, 1);
  const pr = -Math.sign(nr) * shape.halfWidth * clamp(Math.abs(nr) / 0.3, 0, 1);
  const x = v.x + fx * pf + rx * pr;
  const z = v.z + fz * pf + rz * pr;
  // Along the touching face, slide the point to the sweep's contact (kept on the car's own face).
  const face = 1 - clamp(Math.min(Math.abs(nf), Math.abs(nr)) / 0.3, 0, 1);
  const tx = -nz;
  const tz = nx;
  const extent = shape.halfWidth * Math.abs(rx * tx + rz * tz) + shape.halfLength * Math.abs(fx * tx + fz * tz);
  const along = clamp((px - v.x) * tx + (pz - v.z) * tz, -extent, extent) - ((x - v.x) * tx + (z - v.z) * tz);
  return { x: x + tx * along * face, z: z + tz * along * face };
}

/**
 * Resolves a contact with a normal (nx, nz) pointing at `v`, against a wall or another car: a normal
 * impulse with a little bounce and a friction impulse, both at the touching corner, so glancing
 * hits turn the car and a clipped rear corner spins it. Returns the closing speed (m/s), the contact point and the
 * impulse, or null when the two weren't closing.
 */
function contactImpulse(v: VehicleState, hit: SweepHit, other?: VehicleState): (CarContact & { closing: number }) | null {
  const { nx, nz } = hit;
  const specA = carSpec(v);
  const specB = other ? carSpec(other) : specA;
  const velocity = (car: VehicleState, p: { x: number; z: number }) => {
    // Spin turns right (clockwise from above): a point ahead of the centre moves to the right.
    const vx = -Math.sin(car.yaw) * car.speed + Math.cos(car.yaw) * car.lateral;
    const vz = -Math.cos(car.yaw) * car.speed - Math.sin(car.yaw) * car.lateral;
    return { x: vx - car.spin * p.z, z: vz + car.spin * p.x };
  };
  // Clockwise torque from an impulse j at lever p.
  const twist = (p: { x: number; z: number }, jx: number, jz: number) => p.x * jz - p.z * jx;
  const at = contactPoint(v, nx, nz, hit.px, hit.pz);
  const pa = { x: at.x - v.x, z: at.z - v.z };
  const va = velocity(v, pa);
  let pb = { x: 0, z: 0 };
  let vb = { x: 0, z: 0 };
  if (other) {
    pb = { x: at.x - other.x, z: at.z - other.z };
    vb = velocity(other, pb);
  }
  const rvx = va.x - vb.x;
  const rvz = va.z - vb.z;
  const vn = rvx * nx + rvz * nz;
  if (vn >= 0) return null;
  const tx = -nz;
  const tz = nx;
  const vt = rvx * tx + rvz * tz;
  const inverse = (spec: CarSpec, p: { x: number; z: number }, dx: number, dz: number) => 1 / spec.mass + (twist(p, dx, dz) ** 2 * CONTACT_TWIST) / spec.inertia;
  const kn = inverse(specA, pa, nx, nz) + (other ? inverse(specB, pb, nx, nz) : 0);
  const kt = inverse(specA, pa, tx, tz) + (other ? inverse(specB, pb, tx, tz) : 0);
  const bounce = -vn > 2 ? (other ? CAR_BOUNCE : WALL_BOUNCE) : 0;
  const jn = (-(1 + bounce) * vn) / kn;
  const friction = (other ? CAR_FRICTION : WALL_FRICTION) * jn;
  const jt = clamp(-vt / kt, -friction, friction);
  const jx = jn * nx + jt * tx;
  const jz = jn * nz + jt * tz;
  push(v, specA, pa, jx, jz);
  if (other) push(other, specB, pb, -jx, -jz);
  return { closing: -vn, x: at.x, z: at.z, impulse: Math.hypot(jn, jt) };

  function push(car: VehicleState, spec: CarSpec, p: { x: number; z: number }, ix: number, iz: number): void {
    const vx = -Math.sin(car.yaw) * car.speed + Math.cos(car.yaw) * car.lateral + ix / spec.mass;
    const vz = -Math.cos(car.yaw) * car.speed - Math.sin(car.yaw) * car.lateral + iz / spec.mass;
    setWorldVelocity(car, vx, vz);
    car.spin += (twist(p, ix, iz) * CONTACT_TWIST) / spec.inertia;
  }
}

/**
 * The sprung body: pitch and roll follow the chassis' measured acceleration (including crashes)
 * through damped springs. Their lag is the weight transfer the tyres feel on the next step.
 * `wx0, wz0, yaw0` are the world velocity and heading before the step. Traffic, which moves its
 * cars along lanes without the tyre model, calls it too so its cars dip and lean the same way.
 */
export function settleBody(v: VehicleState, wx0: number, wz0: number, yaw0: number, dt: number): void {
  const wx = -Math.sin(v.yaw) * v.speed + Math.cos(v.yaw) * v.lateral;
  const wz = -Math.cos(v.yaw) * v.speed - Math.sin(v.yaw) * v.lateral;
  const ax = (wx - wx0) / dt;
  const az = (wz - wz0) / dt;
  const mid = yaw0 + wrap(v.yaw - yaw0) / 2;
  const surge = -Math.sin(mid) * ax - Math.cos(mid) * az;
  const sway = Math.cos(mid) * ax - Math.sin(mid) * az;
  const pitchTarget = clamp(-surge * CHEETAH.pitchGain, -MAX_PITCH, MAX_PITCH);
  const rollTarget = clamp(-sway * CHEETAH.rollGain, -MAX_ROLL, MAX_ROLL);
  if (v.pitch === 0 && v.roll === 0 && v.pitchRate === 0 && v.rollRate === 0 && pitchTarget === 0 && rollTarget === 0) return;
  const h = dt / SUBSTEPS;
  const kp = CHEETAH.pitchSpring ** 2;
  const cp = 2 * CHEETAH.pitchDamping * CHEETAH.pitchSpring;
  const kr = CHEETAH.rollSpring ** 2;
  const cr = 2 * CHEETAH.rollDamping * CHEETAH.rollSpring;
  for (let n = 0; n < SUBSTEPS; n++) {
    v.pitchRate += (kp * (pitchTarget - v.pitch) - cp * v.pitchRate) * h;
    v.pitch += v.pitchRate * h;
    v.rollRate += (kr * (rollTarget - v.roll) - cr * v.rollRate) * h;
    v.roll += v.rollRate * h;
  }
  if (Math.abs(v.pitch) > MAX_PITCH) {
    v.pitch = Math.sign(v.pitch) * MAX_PITCH;
    v.pitchRate = 0;
  }
  if (Math.abs(v.roll) > MAX_ROLL) {
    v.roll = Math.sign(v.roll) * MAX_ROLL;
    v.rollRate = 0;
  }
  // Settled: exactly level, so parked cars stop costing anything.
  if (Math.abs(v.pitch) + Math.abs(v.roll) < 2e-5 && Math.abs(v.pitchRate) + Math.abs(v.rollRate) < 2e-4 && pitchTarget === 0 && rollTarget === 0) {
    v.pitch = v.pitchRate = v.roll = v.rollRate = 0;
  }
}

/** True while the car is moving or its body is still settling, so an empty car needs stepping. */
export function vehicleActive(v: VehicleState): boolean {
  // On its side or roof and still: it stays where it lies.
  if (offWheels(v)) return !tumbleResting(v);
  return !!v.sinking || v.vy !== undefined || v.speed !== 0 || v.lateral !== 0 || v.spin !== 0 || v.pitch !== 0 || v.roll !== 0 || v.pitchRate !== 0 || v.rollRate !== 0;
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/** Where the driver stands after getting out: beside the driver's (left) door. */
export function exitPoint(v: VehicleState): { x: number; z: number } {
  const rx = Math.cos(v.yaw);
  const rz = -Math.sin(v.yaw);
  const shape = landShape(v);
  return { x: v.x - rx * (shape.halfWidth + shape.exitSide * 0.5), z: v.z - rz * (shape.halfWidth + shape.exitSide * 0.5) };
}
