import type { PhysicsWorld } from './physics';
import { clearanceAt, type Bridge } from './bridge';
import type { DriveInput, VehicleHooks, VehicleState } from './vehicle';
import { seabedY, WATER_LEVEL } from './water';
import type { Land } from './world/block';
import { gladeZoneAt, GladeZone } from './world/glades-bank';
import { DESTROYER_AIR_DRAFT, DESTROYER_BEAM, DESTROYER_HULL_TOP, DESTROYER_KEEL, DESTROYER_LENGTH, destroyerActive, stepDestroyerHelm } from './warship';
import { SUB_DIVE_ACCEL, SUB_DIVE_SPEED, SUB_KEEL, SUB_PLANE, SUB_SCALE, SUB_STEP, SUB_TOP, SUB_TURN, subFloor, subLowest } from './sub';

/**
 * Boats. The helm is the old game's water-helm.js: the throttle chases a target speed (ahead or
 * astern) at a thrust, brake or drag rate; the rudder's authority grows with water speed and the
 * yaw rate settles toward it; the hull skids outward in a turn. On top of that the hull trims bow-up
 * with speed and heels into its turns, and it meets seawalls and other hulls with a soft impulse.
 *
 * A boat is a VehicleState with `model` set, so it shares seats, damage, snapshots and prediction
 * with the cars. `speed` is along the hull, `lateral` the skid (positive to starboard), `spin` the
 * yaw rate (positive turning right), `steer` the helm, `pitch` the trim (positive bow down) and
 * `roll` the heel (positive to starboard).
 */

/** Land and sea vehicle kinds. Humvee and Tank are land vehicles on the car path (armor.ts); 7 and up are aircraft. */
export const VehicleModel = { Cheetah: 0, Paloma: 1, JetSki: 2, Speedboat: 3, Rib: 4, Humvee: 5, Tank: 6, Apache: 7, BlackHawk: 8, F35B: 9, Himars: 10, Sub: 11, Destroyer: 12, Airboat: 13, CoastalGun: 14, Bus: 15, BaggageTruck: 16 } as const;

export interface BoatSpec {
  halfWidth: number;
  halfLength: number;
  /** Half the collision box's height, and its centre. The box runs from the keel to the deck. */
  halfHeight: number;
  centre: number;
  /** Lowest point of the hull. */
  keel: number;
  /** Top speed ahead and astern (m/s), and the rates (m/s²) the throttle reaches them at, brakes, and coasts. */
  ahead: number;
  astern: number;
  thrust: number;
  brake: number;
  drag: number;
  dragSpeed: number;
  /** Rudder authority (rad/s at speed), the speed at which it's half there, and how fast the yaw rate follows. */
  rudder: number;
  flow: number;
  response: number;
  /** How hard the hull resists skidding (1/s); the skid angle is the yaw rate over this. */
  grip: number;
  /** Bow-up trim at full speed and heel per (rad/s × m/s) of turn, rad. */
  trim: number;
  heel: number;
  /** Most heel, rad: a cruiser stays nearly level, a jet ski leans hard into its turns. */
  maxHeel: number;
  /** Height over the waterline of the highest part (m): what a bridge has to clear. */
  airDraft: number;
  /** Getting aboard: how close to the hull (m), and where the helmsman steps off (to port). */
  boardRange: number;
  exitSide: number;
  /**
   * Handling extras a light sport hull has and a cruiser doesn't (left out, a boat behaves as before):
   * `nose`, extra bow-up under hard acceleration (rad); `coast`, the share of its steering bite and grip it keeps
   * off the throttle (a jet ski steers by its thrust, so lifting off lets the stern slide and the line go wide);
   * `lean`, heel from the wheel itself at speed (rad), so she dips into a turn at once instead of after the yaw
   * catches up; `attitude`, how quickly trim and heel follow (1/s).
   */
  nose?: number;
  coast?: number;
  lean?: number;
  attitude?: number;
  /**
   * An airboat's extras: `fan`, steering bite from its prop wash alone (share of `rudder` at full throttle, standing
   * still: air rudders behind an air propeller steer with or without water speed, and nothing turns her with the fan
   * idle); `glide`, how high (m over the water) a wet marsh or mud bank can stand under her flat bottom before it
   * starts to hold her: she skims it, the fan still driving; `asternThrust`, the share of `thrust` she has backing
   * (an airboat's reverse is a small one).
   */
  fan?: number;
  glide?: number;
  asternThrust?: number;
  /**
   * A flat, keelless hull's slide: `maxSkid`, the most angle (rad) her track runs outside her heading (in place of the
   * keeled hulls' MAX_SKID, whatever the throttle); `slide`, how quickly that skid builds and dies away (1/s, in place
   * of `grip`, and the same on or off the throttle: the water holds the hull, not the fan); `scrub`, the share of her
   * speed a full sideways skid takes off (a hull skating sideways ploughs, so a hard turn bleeds speed).
   */
  maxSkid?: number;
  slide?: number;
  scrub?: number;
}

/**
 * Paloma, the SS Minnow III model: a 38 ft (11.6 m) Wheeler cabin cruiser. The old game sailed it
 * on its cabin cruiser hydrodynamics; the top speed here is a little higher (10 m/s, about 19 kn)
 * so crossing the bay doesn't drag.
 */
export const PALOMA: BoatSpec = {
  halfWidth: 1.58,
  halfLength: 5.79,
  halfHeight: 0.94,
  centre: WATER_LEVEL + 0.16,
  keel: WATER_LEVEL - 0.78,
  ahead: 10,
  astern: 2.35,
  thrust: 2.65,
  brake: 3.7,
  drag: 0.78,
  dragSpeed: 0.078,
  rudder: 0.69,
  flow: 2.5,
  response: 2.28,
  grip: 4.1,
  trim: 0.055,
  heel: 0.012,
  maxHeel: 0.14,
  airDraft: 3.6,
  boardRange: 2,
  exitSide: 1,
};

/**
 * A sit-down personal watercraft: the 2012 Sea-Doo GTI SE 130 model, 3.3 m. The real one
 * tops out near 50 mph (22 m/s); here it's 36 m/s (about 80 mph, the user's call: twice the first 18 m/s),
 * by far the quickest thing on the bay, reaching it in about four seconds. Small and light, so the helm bites
 * at once, it carves (high rudder, quick response, a little less grip, so the stern steps out) and leans hard
 * into turns, still the tightest turner at full speed. iBR-style braking stops it short.
 */
export const JET_SKI: BoatSpec = {
  halfWidth: 0.62,
  halfLength: 1.65,
  halfHeight: 0.45,
  centre: WATER_LEVEL + 0.2,
  keel: WATER_LEVEL - 0.25,
  ahead: 36,
  astern: 2,
  thrust: 9.2,
  brake: 9,
  drag: 2.2,
  dragSpeed: 0.1,
  rudder: 2.3,
  flow: 1.8,
  response: 4.8,
  grip: 3.2,
  trim: 0.07,
  heel: 0.03,
  maxHeel: 0.5,
  nose: 0.2,
  coast: 0.45,
  lean: 0.28,
  attitude: 4.5,
  airDraft: 0.85,
  boardRange: 1.4,
  exitSide: 0.8,
};

/**
 * The speedboat: an 8.5 m sport motor yacht (the ZEFIRO model), twin outdrives, about 40 kn flat out;
 * 16 m/s here. Quicker and handier than the Paloma but still a deep-vee hull that tracks and leans
 * only a little.
 */
export const SPEEDBOAT: BoatSpec = {
  halfWidth: 1.35,
  halfLength: 4.25,
  halfHeight: 0.8,
  centre: WATER_LEVEL + 0.2,
  keel: WATER_LEVEL - 0.6,
  ahead: 16,
  astern: 2.5,
  thrust: 3.4,
  brake: 4,
  drag: 0.9,
  dragSpeed: 0.08,
  rudder: 0.95,
  flow: 3,
  response: 2.8,
  grip: 4.4,
  trim: 0.08,
  heel: 0.016,
  maxHeel: 0.18,
  airDraft: 1.75,
  boardRange: 2,
  exitSide: 1,
};

/**
 * A rigid inflatable patrol boat, 8 m (the "Patrol Speed Boat" model, untextured so it can be tinted).
 * The tubes keep it stable and the deep-vee hull grips: it turns flatter and harder than the speedboat
 * and runs about as fast (17 m/s, a little over 33 kn).
 */
export const RIB: BoatSpec = {
  halfWidth: 0.76,
  halfLength: 4,
  halfHeight: 0.7,
  centre: WATER_LEVEL + 0.15,
  keel: WATER_LEVEL - 0.5,
  ahead: 17,
  astern: 2.5,
  thrust: 3.8,
  brake: 4.5,
  drag: 1,
  dragSpeed: 0.08,
  rudder: 1.05,
  flow: 3,
  response: 3.2,
  grip: 5.5,
  trim: 0.06,
  heel: 0.02,
  maxHeel: 0.2,
  airDraft: 2.3,
  boardRange: 1.8,
  exitSide: 1,
};

/**
 * Sawgrass Island's airboat (the "Rascal Mini Airboat" model, 4.4 m): a flat aluminium hull drawing a few centimetres,
 * pushed by an aircraft engine's propeller in a cage astern and steered by the air rudders behind it. About 20 m/s
 * (45 mph) flat out. She skims wet sawgrass and mud banks (`glide`) where any other hull goes aground, steers by her
 * prop wash even standing still (`fan`), slides wide in a turn (little grip: no keel) and has a small reverse, a
 * quarter of her thrust.
 */
export const AIRBOAT: BoatSpec = {
  halfWidth: 1.1,
  halfLength: 2.2,
  halfHeight: 0.4,
  centre: WATER_LEVEL + 0.32,
  keel: WATER_LEVEL - 0.08,
  ahead: 20,
  astern: 3.5,
  thrust: 5.2,
  brake: 3.2,
  drag: 2.4,
  dragSpeed: 0.1,
  rudder: 0.55,
  flow: 2,
  response: 2.2,
  grip: 1.3,
  trim: 0.03,
  heel: -0.004,
  maxHeel: 0.05,
  coast: 0.1,
  attitude: 3,
  airDraft: 2.3,
  boardRange: 1.8,
  exitSide: 1.1,
  fan: 1.6,
  glide: 0.3,
  asternThrust: 0.25,
  maxSkid: 0.4,
  slide: 1.5,
  scrub: 0.6,
};

/**
 * The submarine (sub.ts): a 9.6 m three-seat submersible (the model at SUB_SCALE) with a clear dome forward and a ducted
 * propeller astern. Slow for a boat (7 m/s, about 14 kn, reached in about five seconds) but it goes down. The box runs
 * from its keel to the top of its hatch tower, and from the dome to the back of the propeller's duct.
 */
export const SUB: BoatSpec = {
  halfWidth: 1.28 * SUB_SCALE,
  halfLength: 3.45 * SUB_SCALE,
  halfHeight: (SUB_KEEL + SUB_TOP) / 2,
  centre: WATER_LEVEL + (SUB_TOP - SUB_KEEL) / 2,
  keel: WATER_LEVEL - SUB_KEEL,
  ahead: 7,
  astern: 2,
  thrust: 1.4,
  brake: 3,
  drag: 0.8,
  dragSpeed: 0.05,
  rudder: SUB_TURN,
  flow: 0,
  response: 2,
  grip: 6,
  trim: 0,
  heel: 0.02,
  maxHeel: 0.12,
  airDraft: SUB_TOP,
  boardRange: 2.2,
  exitSide: 0.8,
};

/**
 * The destroyer (warship.ts): 152 m, with its own helm (an engine-order telegraph and a rudder that holds). Only the box,
 * boarding and the bridge-clearance fields here are used by the shared hull code; the handling numbers live in warship.ts.
 * The box runs from the keel (the sonar dome) to the forecastle and the superstructure's lower decks.
 */
export const DESTROYER: BoatSpec = {
  halfWidth: DESTROYER_BEAM / 2,
  halfLength: DESTROYER_LENGTH / 2,
  halfHeight: (DESTROYER_KEEL + DESTROYER_HULL_TOP) / 2,
  centre: WATER_LEVEL + (DESTROYER_HULL_TOP - DESTROYER_KEEL) / 2,
  keel: WATER_LEVEL - DESTROYER_KEEL,
  ahead: 15,
  astern: 6,
  thrust: 0.38,
  brake: 0.45,
  drag: 0.04,
  dragSpeed: 0.012,
  rudder: 0.085,
  flow: 4,
  response: 0.35,
  grip: 2.5,
  trim: 0.004,
  heel: 0.11,
  maxHeel: 0.105,
  airDraft: DESTROYER_AIR_DRAFT,
  // A swimmer alongside climbs the hull's side ladders; the helmsman steps off into the water beside her.
  boardRange: 3,
  exitSide: 2.5,
};

const BOATS: Record<number, BoatSpec> = {
  [VehicleModel.Paloma]: PALOMA,
  [VehicleModel.JetSki]: JET_SKI,
  [VehicleModel.Speedboat]: SPEEDBOAT,
  [VehicleModel.Rib]: RIB,
  [VehicleModel.Sub]: SUB,
  [VehicleModel.Destroyer]: DESTROYER,
  [VehicleModel.Airboat]: AIRBOAT,
};

export const isBoat = (v: Pick<VehicleState, 'model'>): boolean => !!v.model && v.model in BOATS;
export const boatSpec = (v: Pick<VehicleState, 'model'>): BoatSpec => BOATS[v.model ?? -1] ?? PALOMA;
export const isSub = (v: Pick<VehicleState, 'model'>): boolean => v.model === VehicleModel.Sub;
export const isDestroyer = (v: Pick<VehicleState, 'model'>): boolean => v.model === VehicleModel.Destroyer;
export const isAirboat = (v: Pick<VehicleState, 'model'>): boolean => v.model === VehicleModel.Airboat;

/** An airboat skimming a marsh: drag (m/s²) from the grass and mud under her, at a full `glide` of it. */
const GLIDE_DRAG = 1.4;
/**
 * Standing sawgrass under an airboat that floats (the prairie: a hand of water over the marl): the blades drag at her
 * flat bottom like this share of a full glide, so she runs about a fifth slower there and coasts shorter than on open water.
 */
const SAWGRASS_GLIDE = 0.6;

/**
 * How aground a hull is (0 afloat, 1 held): for most, the grounding's own measure; an airboat skims whatever stands
 * under `glide` over the water, and only what rises past that holds her (fully a quarter metre on).
 */
function heldBy(spec: BoatSpec, grounded: { y: number; aground: number }): number {
  if (spec.glide === undefined) return Math.min(1, grounded.aground);
  return clamp((grounded.y - WATER_LEVEL - spec.glide) / 0.25, 0, 1);
}

/** Most skid angle, rad (the old helm's ±0.14). */
const MAX_SKID = 0.14;
/** How fast the helm turns to the wheel input (1/s), and the trim and heel settle (1/s). */
const HELM_RATE = 5;
const ATTITUDE_RATE = 2.2;
/** Against a seawall or another hull: a little bounce, a little scrape, and the turn mostly killed. */
const BOUNCE = 0.25;
const SCRAPE = 0.15;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/**
 * Running aground. Where the seabed comes up under the keel (a beach), the hull rides up its slope on its
 * momentum: the sand drags at it harder the more of the hull is out of the water (growing to GROUND_DRAG m/s² once
 * the keel is a full draft up), and the propeller or jet loses its bite as it lifts clear, so a boat driven
 * hard at a beach slides up onto the sand and stays there. Partly afloat, it can still back off.
 */
const GROUND_DRAG = 11;
/** Where the hull touches bottom, as fractions of its half-length (bow ahead, stern astern). */
const GROUND_POINTS = 0.8;

/**
 * How the seabed holds the hull at (x, z) heading `yaw`: the height of the hull's origin (the waterline, or
 * higher once it's aground), its bow-up pitch from the sand's slope (positive bow down, as `pitch`), and how far
 * aground it is (0 afloat, 1 with the keel a full draft up, more on the sand).
 */
export function hullGrounding(lands: readonly Land[], spec: BoatSpec, x: number, z: number, yaw: number): { y: number; pitch: number; aground: number } {
  const draft = WATER_LEVEL - spec.keel;
  const reach = spec.halfLength * GROUND_POINTS;
  const fx = -Math.sin(yaw) * reach;
  const fz = -Math.cos(yaw) * reach;
  const lift = (px: number, pz: number) => Math.max(0, seabedY(lands, px, pz) + draft - WATER_LEVEL);
  const bow = lift(x + fx, z + fz);
  const stern = lift(x - fx, z - fz);
  const mid = lift(x, z);
  const rise = Math.max(mid, (bow + stern) / 2);
  if (rise === 0 && bow === 0 && stern === 0) return { y: WATER_LEVEL, pitch: 0, aground: 0 };
  return { y: WATER_LEVEL + rise, pitch: -Math.atan2(bow - stern, 2 * reach), aground: rise / draft };
}

/**
 * A boat's state lives on the snapshot's grid (steps per unit: speeds 1/100, yaw rate 1/1000, helm
 * 1/127, attitude 1/10000), so the helmsman's prediction replays from exactly what the server had.
 */
const SPEED_GRID = 100;
const SPIN_GRID = 1000;
const STEER_GRID = 127;
const ATTITUDE_GRID = 10000;
const grid = (v: number, steps: number): number => Math.round(v * steps) / steps || 0;

/** Eases toward a target on a grid: never stalls a step short (it moves at least one step), lands exactly. */
function approach(value: number, target: number, k: number, steps: number): number {
  const goal = grid(target, steps);
  const gap = goal - value;
  if (Math.abs(gap) <= 1 / steps + 1e-12) return goal;
  const move = gap * k;
  return grid(value + (Math.abs(move) < 1 / steps ? Math.sign(gap) / steps : move), steps);
}

export function createBoat(id: number, x: number, z: number, yaw: number, model: number = VehicleModel.Paloma): VehicleState {
  return { id, model, x, y: WATER_LEVEL, z, yaw, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 0, shift: 0 };
}

/** One step at the helm. Mutates and returns `v`. With `physics`, the hull sweeps against the world. */
export function stepBoat(v: VehicleState, input: DriveInput, dt: number, physics?: PhysicsWorld, hooks?: VehicleHooks): VehicleState {
  if (isSub(v)) return stepSub(v, input, dt, physics, hooks);
  if (isDestroyer(v)) return stepDestroyer(v, input, dt, physics, hooks);
  const spec = boatSpec(v);
  const throttle = clamp(input.throttle, -1, 1);
  const helm = clamp(input.steer, -1, 1);
  v.steer = approach(v.steer, helm, 1 - Math.exp(-HELM_RATE * dt), STEER_GRID);

  // Aground, the drive lifts clear and the sand holds the hull.
  const grounded = physics ? hullGrounding(physics.lands, spec, v.x, v.z, v.yaw) : null;
  const aground = grounded ? heldBy(spec, grounded) : 0;
  const bite = 1 - aground;
  // An airboat over the marsh: the grass and mud under her drag at her (she still has her fan's bite), taking off up
  // to a third of her speed and some of her pull, and a fifth in standing sawgrass she floats over.
  const bank = spec.glide !== undefined && grounded && grounded.y > WATER_LEVEL ? Math.min(1, (grounded.y - WATER_LEVEL) / spec.glide) : 0;
  const grass = spec.glide !== undefined && physics && gladeZoneAt(v.x, v.z) === GladeZone.Sawgrass ? SAWGRASS_GLIDE : 0;
  const share = Math.max(bank, grass);
  const skim = GLIDE_DRAG * share;
  // A flat hull skating sideways ploughs: the skid takes speed off her, driven or coasting.
  const skate = spec.scrub === undefined ? 0 : spec.scrub * Math.min(1, Math.abs(v.lateral) / Math.max(1, Math.abs(v.speed)));
  const target = throttle * (throttle < 0 ? spec.astern : spec.ahead) * bite * (1 - share / 3) * (1 - skate);
  const thrust = spec.thrust * (throttle < 0 ? (spec.asternThrust ?? 1) : 1);
  const rate = !throttle || !bite ? spec.drag + spec.dragSpeed * Math.abs(v.speed) + skim + skate * spec.thrust : target * v.speed < 0 ? spec.brake : Math.max(0.1, thrust * bite - skim);
  v.speed = grid(v.speed + clamp(target - v.speed, -rate * dt, rate * dt), SPEED_GRID);
  // The sand's drag grows with the square of how far aground: a hull just touching slides, one a draft up is held.
  // Ploughing up the slope takes all of it; sliding back down toward deep water (her weight helping) a quarter.
  const downhill = grounded !== null && v.speed !== 0 && (v.speed > 0 ? grounded.pitch > 0 : grounded.pitch < 0);
  const hold = GROUND_DRAG * aground * aground * (downhill ? 0.25 : 1) * dt;
  if (aground > 0) v.speed = grid(v.speed - clamp(v.speed, -hold, hold), SPEED_GRID);

  // Off the throttle a jet ski has only the water's own bite: steering goes soft and the stern steps out and keeps going.
  const power = spec.coast === undefined ? 1 : spec.coast + (1 - spec.coast) * Math.abs(throttle);
  // An airboat's rudders sit in the fan's wash: they turn her with the throttle open even standing still (always the
  // same way for the same helm: the wash blows aft whichever way she's moving).
  const wash = spec.fan === undefined ? 0 : spec.fan * Math.abs(throttle) * Math.max(0, 1 - Math.abs(v.speed) / spec.ahead);
  const targetSpin = v.steer * spec.rudder * bite * ((power * v.speed) / (spec.flow + Math.abs(v.speed)) + wash);
  v.spin = approach(v.spin, targetSpin, 1 - Math.exp(-spec.response * dt), SPIN_GRID);
  // The stern swings out: the hull's track points outside its heading. A keelless hull (`slide`) skids the same
  // whatever the throttle; a jet ski's grip goes with its thrust.
  const grip = spec.grip * (spec.slide === undefined ? power : 1);
  const most = spec.maxSkid ?? MAX_SKID * (spec.coast === undefined ? 1 : 1 + 1.5 * (1 - power));
  const skid = clamp(-v.spin / grip, -most, most);
  v.lateral = approach(v.lateral, v.speed * Math.sin(skid), 1 - Math.exp(-(spec.slide ?? grip) * dt), SPEED_GRID);

  const yaw0 = v.yaw;
  v.yaw = wrap(v.yaw - v.spin * dt);
  const vx = -Math.sin(v.yaw) * v.speed + Math.cos(v.yaw) * v.lateral;
  const vz = -Math.cos(v.yaw) * v.speed - Math.sin(v.yaw) * v.lateral;
  if (physics && (vx !== 0 || vz !== 0 || v.yaw !== yaw0)) collide(v, spec, yaw0, vx, vz, dt, physics, hooks);
  else if (!physics) {
    v.x += vx * dt;
    v.z += vz * dt;
  }

  // Trim and heel: bow up as she gets going (a dip when she slows hard), leaning into the turn (a flat hull with a
  // negative `heel` tips a little out of it instead, her outer chine dug in by the skid).
  // A sport hull also squats and lifts its bow while she's pulling hard, easing off as she planes out.
  const pull = spec.nose === undefined ? 0 : clamp((target - v.speed) / spec.ahead, 0, 0.4) / 0.4;
  const pitchTarget = -spec.trim * clamp(v.speed / spec.ahead, -0.4, 1) - (spec.nose ?? 0) * pull * (v.speed > 0 ? 1 : 0);
  const rollTarget = clamp(v.spin * v.speed * spec.heel + (spec.lean ?? 0) * v.steer * clamp(v.speed / spec.ahead, -0.5, 1), -spec.maxHeel, spec.maxHeel);
  const k = 1 - Math.exp(-(spec.attitude ?? ATTITUDE_RATE) * dt);
  const ground = physics ? hullGrounding(physics.lands, spec, v.x, v.z, v.yaw) : null;
  if (ground && ground.aground > 0 && spec.glide !== undefined && heldBy(spec, ground) === 0) {
    // Skimming the marsh: riding up on it, trimmed to its slope, still leaning into her turns.
    v.pitch = approach(v.pitch, ground.pitch + pitchTarget, k, ATTITUDE_GRID);
    v.roll = approach(v.roll, rollTarget, k, ATTITUDE_GRID);
    v.y = Math.fround(ground.y);
  } else if (ground && ground.aground > 0) {
    // On the bottom: she sits on the sand's slope, level across it, and settles there.
    v.pitch = grid(ground.pitch, ATTITUDE_GRID);
    v.roll = approach(v.roll, 0, k, ATTITUDE_GRID);
    v.lateral = approach(v.lateral, 0, 1 - Math.exp(-GROUND_DRAG * dt), SPEED_GRID);
    v.y = Math.fround(ground.y);
  } else {
    v.pitch = approach(v.pitch, pitchTarget, k, ATTITUDE_GRID);
    v.roll = approach(v.roll, rollTarget, k, ATTITUDE_GRID);
    v.y = WATER_LEVEL;
  }
  v.pitchRate = v.rollRate = 0;
  return v;
}

/** True while a boat is under way or still settling, so an empty one needs stepping. */
export function boatActive(v: VehicleState): boolean {
  if (isDestroyer(v)) return destroyerActive(v);
  if (isSub(v)) return v.speed !== 0 || v.lateral !== 0 || v.spin !== 0 || v.pitch !== 0 || v.roll !== 0 || v.steer !== 0 || v.pitchRate !== 0;
  // Aground, she rests on the sand's slope: pitched, but settled.
  if (v.y > WATER_LEVEL) return v.speed !== 0 || v.lateral !== 0 || v.spin !== 0 || v.roll !== 0 || v.steer !== 0;
  return v.speed !== 0 || v.lateral !== 0 || v.spin !== 0 || v.pitch !== 0 || v.roll !== 0 || v.steer !== 0;
}

/**
 * Whether a hull at (x, z) heading `yaw` meets a bridge's deck: less air over the water than her air draft anywhere
 * along her (bow, stern, both sides and amidships).
 */
export function underDeck(bridges: readonly Bridge[], spec: BoatSpec, x: number, z: number, yaw: number, angles?: readonly number[]): boolean {
  if (!bridges.length) return false;
  const [fx, fz] = [-Math.sin(yaw), -Math.cos(yaw)];
  const [rx, rz] = [Math.cos(yaw), -Math.sin(yaw)];
  for (const [a, b] of HULL_POINTS) {
    const px = x + fx * a * spec.halfLength + rx * b * spec.halfWidth;
    const pz = z + fz * a * spec.halfLength + rz * b * spec.halfWidth;
    if (clearanceAt(bridges, px, pz, angles) < spec.airDraft) return true;
  }
  return false;
}
const HULL_POINTS: readonly (readonly [number, number])[] = [[1, 0], [1, 1], [1, -1], [0, 1], [0, -1], [-1, 1], [-1, -1], [-1, 0]];

function collide(v: VehicleState, spec: BoatSpec, yaw0: number, vx: number, vz: number, dt: number, physics: PhysicsWorld, hooks?: VehicleHooks): void {
  const [x0, z0] = [v.x, v.z];
  const heavy = isDestroyer(v);
  // A sub under the water passes under a bridge's deck its dome is clear of.
  if (isSub(v)) spec = { ...spec, airDraft: spec.airDraft + (v.y - WATER_LEVEL) };
  const clear0 = !underDeck(physics.bridges, spec, x0, z0, yaw0, physics.bridgeAngles);
  // A turn that would swing the hull into a wall doesn't happen.
  if (v.yaw !== yaw0 && physics.boxBlocked(v.id, v.x, v.z, v.yaw)) {
    if (physics.boxBlocked(v.id, v.x, v.z, yaw0)) {
      const out = physics.boxPushOut(v.id, v.x, v.z, v.yaw);
      v.x += out.x;
      v.z += out.z;
    } else {
      v.yaw = yaw0;
      v.spin = 0;
    }
  }
  let mx = vx * dt;
  let mz = vz * dt;
  let hardest = 0;
  let hardestX = 0;
  let hardestZ = 0;
  // Boats carry no mass in this model, so their contacts report a point but no impulse.
  let hardestAt = { x: v.x, z: v.z, impulse: 0 };
  for (let pass = 0; pass < 3; pass++) {
    const hit = physics.sweepBox(v.id, v.x, v.z, v.yaw, mx, mz);
    const fraction = hit ? hit.fraction : 1;
    v.x += mx * fraction;
    v.z += mz * fraction;
    if (!hit) break;
    const into = -(vx * hit.nx + vz * hit.nz);
    const shoved = heavy && hit.vehicle !== undefined ? hooks?.vehicle?.(hit.vehicle) : undefined;
    if (into > 0 && shoved && !shoved.wrecked && isBoat(shoved) && !isDestroyer(shoved)) {
      // The destroyer doesn't feel a small boat: she shoves it off her bow at her own speed and a little more, and keeps
      // her way (this pass she goes no further; next step it's clear).
      const push = into + 1;
      const ox = -Math.sin(shoved.yaw) * shoved.speed + Math.cos(shoved.yaw) * shoved.lateral - hit.nx * push;
      const oz = -Math.cos(shoved.yaw) * shoved.speed - Math.sin(shoved.yaw) * shoved.lateral - hit.nz * push;
      shoved.speed = grid(-Math.sin(shoved.yaw) * ox - Math.cos(shoved.yaw) * oz, SPEED_GRID);
      shoved.lateral = grid(Math.cos(shoved.yaw) * ox - Math.sin(shoved.yaw) * oz, SPEED_GRID);
      hooks?.bump?.(v, shoved, into, hit.nx, hit.nz, { x: hit.px, z: hit.pz, impulse: 0 });
      break;
    }
    if (into > 0) {
      if (into > hardest) [hardest, hardestX, hardestZ, hardestAt] = [into, hit.nx, hit.nz, { x: hit.px, z: hit.pz, impulse: 0 }];
      // Take out the speed into the wall (and a little back), and some of the speed along it.
      vx += hit.nx * into * (1 + BOUNCE);
      vz += hit.nz * into * (1 + BOUNCE);
      const tx = -hit.nz;
      const tz = hit.nx;
      const along = vx * tx + vz * tz;
      const scrape = Math.min(Math.abs(along), into * SCRAPE) * Math.sign(along);
      vx -= tx * scrape;
      vz -= tz * scrape;
      v.spin *= 0.4;
      const other = hit.vehicle !== undefined ? hooks?.vehicle?.(hit.vehicle) : undefined;
      if (other && !other.wrecked) {
        // Hull on hull: the other boat takes half the blow (they're alike in mass) and drifts off on its own steps.
        if (isBoat(other)) {
          const share = into * (1 + BOUNCE) * 0.5;
          vx -= hit.nx * share;
          vz -= hit.nz * share;
          const ox = -Math.sin(other.yaw) * other.speed + Math.cos(other.yaw) * other.lateral - hit.nx * share;
          const oz = -Math.cos(other.yaw) * other.speed - Math.sin(other.yaw) * other.lateral - hit.nz * share;
          other.speed = grid(-Math.sin(other.yaw) * ox - Math.cos(other.yaw) * oz, SPEED_GRID);
          other.lateral = grid(Math.cos(other.yaw) * ox - Math.sin(other.yaw) * oz, SPEED_GRID);
        }
        hooks?.bump?.(v, other, into, hit.nx, hit.nz, { x: hit.px, z: hit.pz, impulse: 0 });
      }
    }
    const rest = 1 - fraction;
    mx = vx * dt * rest;
    mz = vz * dt * rest;
    if (Math.hypot(mx, mz) < 1e-5) break;
  }
  // Too tall to pass under a bridge's deck here: she stops short of it, as against a wall, and backs off a little.
  if (clear0 && underDeck(physics.bridges, spec, v.x, v.z, v.yaw, physics.bridgeAngles)) {
    hardest = Math.max(hardest, Math.hypot(vx, vz));
    v.x = x0;
    v.z = z0;
    v.yaw = yaw0;
    v.spin = 0;
    vx *= -BOUNCE;
    vz *= -BOUNCE;
  }
  v.speed = grid(-Math.sin(v.yaw) * vx - Math.cos(v.yaw) * vz, SPEED_GRID);
  v.lateral = grid(Math.cos(v.yaw) * vx - Math.sin(v.yaw) * vz, SPEED_GRID);
  v.spin = grid(v.spin, SPIN_GRID);
  if (hardest > 0) hooks?.crash?.(v, hardest, hardestX, hardestZ, hardestAt);
  physics.placeBox(v.id, v.x, v.z, v.yaw);
}

/**
 * One step of the submarine at the controls (sub.ts). Throttle and the thrusters' turn as a boat's, without the need for
 * way on to turn and with no skid; rise and dive set the vertical speed (in `pitchRate`), held at zero (neutral buoyancy)
 * when let go. It floats at the surface and never goes below the floor under its hull; a floor stepping up more than
 * SUB_STEP stops it like a wall. The bow pitches toward a climb or a dive as it goes.
 */
function stepSub(v: VehicleState, input: DriveInput, dt: number, physics?: PhysicsWorld, hooks?: VehicleHooks): VehicleState {
  const spec = SUB;
  const throttle = clamp(input.throttle, -1, 1);
  const helm = clamp(input.steer, -1, 1);
  const rise = clamp(input.rise ?? 0, -1, 1);
  v.steer = approach(v.steer, helm, 1 - Math.exp(-HELM_RATE * dt), STEER_GRID);
  const target = throttle * (throttle < 0 ? spec.astern : spec.ahead);
  const rate = !throttle ? spec.drag + spec.dragSpeed * Math.abs(v.speed) : target * v.speed < 0 ? spec.brake : spec.thrust;
  v.speed = grid(v.speed + clamp(target - v.speed, -rate * dt, rate * dt), SPEED_GRID);
  const pace = Math.min(1, Math.abs(v.speed) / spec.ahead);
  v.spin = approach(v.spin, v.steer * SUB_TURN * (1 - 0.35 * pace), 1 - Math.exp(-spec.response * dt), SPIN_GRID);
  v.lateral = approach(v.lateral, 0, 1 - Math.exp(-spec.grip * dt), SPEED_GRID);

  // Ballast: the vertical speed eases to what the buttons ask (none: it holds its depth).
  const want = rise * SUB_DIVE_SPEED;
  v.pitchRate = grid(v.pitchRate + clamp(want - v.pitchRate, -SUB_DIVE_ACCEL * dt, SUB_DIVE_ACCEL * dt), VY_GRID);
  let y = v.y + v.pitchRate * dt;
  if (y >= WATER_LEVEL) {
    y = WATER_LEVEL;
    if (v.pitchRate > 0) v.pitchRate = 0;
  }
  if (physics) {
    const lowest = subLowest(subFloor(physics, v.x, v.z, v.yaw, spec.halfWidth, spec.halfLength));
    if (y < lowest) {
      y = Math.min(WATER_LEVEL, lowest);
      if (v.pitchRate < 0) v.pitchRate = 0;
    }
  }
  v.y = y >= WATER_LEVEL ? WATER_LEVEL : Math.fround(y);

  const yaw0 = v.yaw;
  v.yaw = wrap(v.yaw - v.spin * dt);
  const vx = -Math.sin(v.yaw) * v.speed + Math.cos(v.yaw) * v.lateral;
  const vz = -Math.cos(v.yaw) * v.speed - Math.sin(v.yaw) * v.lateral;
  if (physics) {
    // Its box goes down with it: it meets quay walls and piers at its depth, and passes under the boats above.
    physics.setBoxLift(v.id, v.y - WATER_LEVEL);
    const [x0, z0] = [v.x, v.z];
    if (vx !== 0 || vz !== 0 || v.yaw !== yaw0) collide(v, spec, yaw0, vx, vz, dt, physics, hooks);
    // The floor where it's got to: up onto a gentle rise, stopped by a steep one (a rock, the wreck's side, a reef cliff).
    const floor = subLowest(subFloor(physics, v.x, v.z, v.yaw, spec.halfWidth, spec.halfLength));
    if (floor > v.y + SUB_STEP) {
      const into = Math.abs(v.speed);
      v.x = x0;
      v.z = z0;
      // Turning on the spot into it: no turn either.
      if (subLowest(subFloor(physics, v.x, v.z, v.yaw, spec.halfWidth, spec.halfLength)) > v.y + SUB_STEP) {
        v.yaw = yaw0;
        v.spin = 0;
      }
      v.speed = grid(-v.speed * 0.2, SPEED_GRID);
      v.lateral = 0;
      if (into > 0.5) hooks?.crash?.(v, into, Math.sin(v.yaw) * Math.sign(v.speed || 1), Math.cos(v.yaw) * Math.sign(v.speed || 1), { x: v.x, z: v.z, impulse: 0 });
      physics.placeBox(v.id, v.x, v.z, v.yaw);
    } else if (floor > v.y) {
      v.y = floor >= WATER_LEVEL ? WATER_LEVEL : Math.fround(floor);
      physics.setBoxLift(v.id, v.y - WATER_LEVEL);
      physics.placeBox(v.id, v.x, v.z, v.yaw);
    }
  } else {
    v.x += vx * dt;
    v.z += vz * dt;
  }

  // Bow up into a climb, down into a dive, more so with way on; a little heel in a turn.
  const plane = SUB_PLANE * (0.35 + 0.65 * pace);
  const afloat = v.y >= WATER_LEVEL;
  const pitchTarget = afloat ? 0 : -clamp(v.pitchRate / SUB_DIVE_SPEED, -1, 1) * plane;
  const rollTarget = clamp(v.spin * v.speed * spec.heel, -spec.maxHeel, spec.maxHeel);
  const k = 1 - Math.exp(-ATTITUDE_RATE * dt);
  v.pitch = approach(v.pitch, pitchTarget, k, ATTITUDE_GRID);
  v.roll = approach(v.roll, rollTarget, k, ATTITUDE_GRID);
  v.rollRate = 0;
  return v;
}
/** The sub's vertical speed (in `pitchRate`) is on the snapshot's attitude-rate grid. */
const VY_GRID = 1000;

/**
 * One step of the destroyer at the helm (warship.ts): the telegraph and the rudder, her slow way and turn, and her hull
 * swept through the world like any boat's. Grounding hard or striking the highway's girder is a crash.
 */
function stepDestroyer(v: VehicleState, input: DriveInput, dt: number, physics?: PhysicsWorld, hooks?: VehicleHooks): VehicleState {
  const spec = DESTROYER;
  stepDestroyerHelm(
    v,
    input,
    dt,
    spec,
    physics,
    (vx, vz, yaw0) => {
      if (physics) collide(v, spec, yaw0, vx, vz, dt, physics, hooks);
      else {
        v.x += vx * dt;
        v.z += vz * dt;
      }
    },
    {
      ground: (into) => {
        if (physics) physics.placeBox(v.id, v.x, v.z, v.yaw);
        if (into > 0.5) hooks?.crash?.(v, into, Math.sin(v.yaw), Math.cos(v.yaw), { x: v.x, z: v.z, impulse: 0 });
      },
    },
  );
  return v;
}

/** Where the helmsman ends up stepping off: to port, beside the hull. */
export function boatExitPoint(v: VehicleState): { x: number; z: number } {
  const spec = boatSpec(v);
  const rx = Math.cos(v.yaw);
  const rz = -Math.sin(v.yaw);
  const out = spec.halfWidth + spec.exitSide;
  return { x: v.x - rx * out, z: v.z - rz * out };
}

/** How far (m) a point is from a boat's hull, measured flat (0 inside it). */
export function hullDistance(v: VehicleState, x: number, z: number): number {
  const spec = boatSpec(v);
  const dx = x - v.x;
  const dz = z - v.z;
  const c = Math.cos(v.yaw);
  const s = Math.sin(v.yaw);
  const right = Math.abs(dx * c - dz * s) - spec.halfWidth;
  const back = Math.abs(dx * s + dz * c) - spec.halfLength;
  return Math.hypot(Math.max(0, right), Math.max(0, back));
}

function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
