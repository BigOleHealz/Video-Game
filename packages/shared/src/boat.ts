import type { PhysicsWorld } from './physics';
import { clearanceAt, type Bridge } from './bridge';
import type { DriveInput, VehicleHooks, VehicleState } from './vehicle';
import { inBay, onLandOrWall, seabedY, WATER_LEVEL } from './water';
import type { Land } from './world/block';
import { rockTopY } from './drop-off-rocks';
import { wreckFloorY } from './shipwreck';
import { ARCH_BOUNDS, nearArches } from './sea-arches';
import { SUB_CLEARANCE, SUB_DEEP, SUB_FLOAT, SUB_HATCH, SUB_PITCH, SUB_SIZE, SUB_STEP, SUB_VERTICAL } from './sub';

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
export const VehicleModel = { Cheetah: 0, Paloma: 1, JetSki: 2, Speedboat: 3, Rib: 4, Humvee: 5, Tank: 6, Apache: 7, BlackHawk: 8, F35B: 9, Himars: 10, Sub: 11 } as const;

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
  /** A hull that turns on its thrusters (the submersible): the yaw rate at full helm (rad/s), whatever her speed. */
  pivot?: number;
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
 * The research submersible (sub.ts has her shape and seats): 7 m/s ahead (a real one does 3 kn, which would make the
 * dive sites no nearer), reaching it in about five seconds, and turning on the spot on her thrusters. She is a boat
 * that can also leave the surface: `rise` in her helm's input takes her down and up (stepBoat).
 */
export const SUB: BoatSpec = {
  halfWidth: SUB_SIZE.halfWidth,
  halfLength: (SUB_SIZE.ahead + SUB_SIZE.astern) / 2,
  halfHeight: (SUB_SIZE.below + SUB_HATCH.y) / 2,
  centre: WATER_LEVEL - SUB_FLOAT + (SUB_HATCH.y - SUB_SIZE.below) / 2,
  keel: WATER_LEVEL - SUB_FLOAT - SUB_SIZE.below,
  ahead: 7,
  astern: 2,
  thrust: 1.4,
  brake: 3,
  drag: 0.9,
  dragSpeed: 0.15,
  rudder: 0,
  flow: 1,
  response: 2.5,
  grip: 2.5,
  trim: 0,
  heel: 0.012,
  maxHeel: 0.1,
  attitude: 1.6,
  pivot: 0.75,
  airDraft: SUB_SIZE.above - SUB_FLOAT,
  boardRange: 1.6,
  exitSide: 1.3,
};

const BOATS: Record<number, BoatSpec> = {
  [VehicleModel.Sub]: SUB,
  [VehicleModel.Paloma]: PALOMA,
  [VehicleModel.JetSki]: JET_SKI,
  [VehicleModel.Speedboat]: SPEEDBOAT,
  [VehicleModel.Rib]: RIB,
};

export const isBoat = (v: Pick<VehicleState, 'model'>): boolean => !!v.model && v.model in BOATS;
export const isSub = (v: Pick<VehicleState, 'model'>): boolean => v.model === VehicleModel.Sub;
/** How far under the waterline the sub's origin is (0 afloat). */
export const subDepth = (v: Pick<VehicleState, 'y'>): number => Math.max(0, WATER_LEVEL - v.y);
/** Down where surface traffic passes over her (sub.ts SUB_DEEP). */
export const subDeep = (v: Pick<VehicleState, 'model' | 'y'>): boolean => isSub(v) && subDepth(v) > SUB_DEEP;

/**
 * The lowest the sub's origin can be with her hull at (x, z) heading `yaw`: the highest of the seabed, the drop-off's
 * rocks, the shipwreck and the Arches' rock under her bow, middle and stern, plus her draft. She goes over the wreck
 * and the Arches, never into them: both are far too tight for her.
 */
export function subFloor(lands: readonly Land[], x: number, z: number, yaw: number): number {
  const reach = SUB.halfLength * GROUND_POINTS;
  const fx = -Math.sin(yaw) * reach;
  const fz = -Math.cos(yaw) * reach;
  let top = -Infinity;
  for (const k of [-1, 0, 1]) {
    const px = x + fx * k;
    const pz = z + fz * k;
    top = Math.max(top, seabedY(lands, px, pz), rockTopY(lands, px, pz));
    top = Math.max(top, wreckFloorY(px, pz, Infinity, SUB.halfWidth));
    if (nearArches(px, pz, SUB.halfWidth)) top = Math.max(top, ARCH_BOUNDS.y1);
  }
  return top + (WATER_LEVEL - SUB.keel) + SUB_CLEARANCE;
}

/** The sub's own way through deep water: she stops at the shore, the bay's edge and a rise in the bottom too steep to ride up. */
function subBlocked(lands: readonly Land[], x: number, z: number, yaw: number, y: number): boolean {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  for (const [l, w] of HULL_POINTS) {
    const px = x + w * SUB.halfWidth * c - l * SUB.halfLength * s;
    const pz = z - w * SUB.halfWidth * s - l * SUB.halfLength * c;
    if (!inBay(px, pz, 1) || onLandOrWall(lands, px, pz)) return true;
  }
  return subFloor(lands, x, z, yaw) > y + SUB_STEP;
}
export const boatSpec = (v: Pick<VehicleState, 'model'>): BoatSpec => BOATS[v.model ?? -1] ?? PALOMA;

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
  const spec = boatSpec(v);
  const throttle = clamp(input.throttle, -1, 1);
  const helm = clamp(input.steer, -1, 1);
  v.steer = approach(v.steer, helm, 1 - Math.exp(-HELM_RATE * dt), STEER_GRID);

  // Aground, the drive lifts clear and the sand holds the hull.
  const grounded = physics ? hullGrounding(physics.lands, spec, v.x, v.z, v.yaw) : null;
  const aground = grounded ? Math.min(1, grounded.aground) : 0;
  const bite = 1 - aground;
  const target = throttle * (throttle < 0 ? spec.astern : spec.ahead) * bite;
  const rate = !throttle || !bite ? spec.drag + spec.dragSpeed * Math.abs(v.speed) : target * v.speed < 0 ? spec.brake : spec.thrust * bite;
  v.speed = grid(v.speed + clamp(target - v.speed, -rate * dt, rate * dt), SPEED_GRID);
  // The sand's drag grows with the square of how far aground: a hull just touching slides, one a draft up is held.
  // Ploughing up the slope takes all of it; sliding back down toward deep water (her weight helping) a quarter.
  const downhill = grounded !== null && v.speed !== 0 && (v.speed > 0 ? grounded.pitch > 0 : grounded.pitch < 0);
  const hold = GROUND_DRAG * aground * aground * (downhill ? 0.25 : 1) * dt;
  if (aground > 0) v.speed = grid(v.speed - clamp(v.speed, -hold, hold), SPEED_GRID);

  // Off the throttle a jet ski has only the water's own bite: steering goes soft and the stern steps out and keeps going.
  const power = spec.coast === undefined ? 1 : spec.coast + (1 - spec.coast) * Math.abs(throttle);
  const targetSpin = spec.pivot !== undefined ? v.steer * spec.pivot * bite : (v.steer * spec.rudder * power * v.speed * bite) / (spec.flow + Math.abs(v.speed));
  v.spin = approach(v.spin, targetSpin, 1 - Math.exp(-spec.response * dt), SPIN_GRID);
  // The stern swings out: the hull's track points outside its heading.
  const grip = spec.grip * power;
  const skid = clamp(-v.spin / grip, -MAX_SKID * (spec.coast === undefined ? 1 : 1 + 1.5 * (1 - power)), MAX_SKID * (spec.coast === undefined ? 1 : 1 + 1.5 * (1 - power)));
  v.lateral = approach(v.lateral, v.speed * Math.sin(skid), 1 - Math.exp(-grip * dt), SPEED_GRID);

  const yaw0 = v.yaw;
  v.yaw = wrap(v.yaw - v.spin * dt);
  const vx = -Math.sin(v.yaw) * v.speed + Math.cos(v.yaw) * v.lateral;
  const vz = -Math.cos(v.yaw) * v.speed - Math.sin(v.yaw) * v.lateral;
  const sub = isSub(v);
  if (physics && subDeep(v)) {
    // Deep, she passes under the hulls and decks overhead, and only the shore and the bottom stop her.
    const nx = v.x + vx * dt;
    const nz = v.z + vz * dt;
    if (subBlocked(physics.lands, nx, nz, v.yaw, v.y)) {
      if (subBlocked(physics.lands, v.x, v.z, v.yaw, v.y) && !subBlocked(physics.lands, v.x, v.z, yaw0, v.y)) v.yaw = yaw0;
      v.speed = grid(-v.speed * BOUNCE, SPEED_GRID);
      v.lateral = 0;
      v.spin = grid(v.spin * 0.4, SPIN_GRID);
    } else {
      v.x = nx;
      v.z = nz;
    }
    physics.placeBox(v.id, v.x, v.z, v.yaw);
  } else if (physics && (vx !== 0 || vz !== 0 || v.yaw !== yaw0)) collide(v, spec, yaw0, vx, vz, dt, physics, hooks);
  else if (!physics) {
    v.x += vx * dt;
    v.z += vz * dt;
  }

  // Trim and heel: bow up as she gets going (a dip when she slows hard), leaning into the turn.
  // A sport hull also squats and lifts its bow while she's pulling hard, easing off as she planes out.
  const pull = spec.nose === undefined ? 0 : clamp((target - v.speed) / spec.ahead, 0, 0.4) / 0.4;
  // The sub's ballast and thrusters: up and down at a steady rate, between the surface and the bottom, holding whatever
  // depth she is left at. She doesn't come up into a hull or a deck: up to SUB_DEEP only where her box is clear.
  const rise = sub ? clamp(input.rise ?? 0, -1, 1) : 0;
  let subY = v.y;
  if (sub && physics) {
    const floor = subFloor(physics.lands, v.x, v.z, v.yaw);
    subY = Math.min(WATER_LEVEL, Math.max(floor, v.y + rise * SUB_VERTICAL * dt));
    if (subDeep(v) && WATER_LEVEL - subY <= SUB_DEEP && physics.boxBlocked(v.id, v.x, v.z, v.yaw)) subY = Math.min(v.y, Math.fround(WATER_LEVEL - SUB_DEEP - 0.01));
    subY = Math.fround(subY);
  } else if (sub) subY = Math.fround(Math.min(WATER_LEVEL, v.y + rise * SUB_VERTICAL * dt));
  const climbing = sub && dt > 0 ? (subY - v.y) / (SUB_VERTICAL * dt) : 0;
  const pitchTarget = sub
    ? -SUB_PITCH * clamp(climbing, -1, 1) * clamp(Math.abs(v.speed) / spec.ahead, 0, 1)
    : -spec.trim * clamp(v.speed / spec.ahead, -0.4, 1) - (spec.nose ?? 0) * pull * (v.speed > 0 ? 1 : 0);
  const rollTarget = clamp(v.spin * v.speed * spec.heel + (spec.lean ?? 0) * v.steer * clamp(v.speed / spec.ahead, -0.5, 1), -spec.maxHeel, spec.maxHeel);
  const k = 1 - Math.exp(-(spec.attitude ?? ATTITUDE_RATE) * dt);
  const ground = physics ? hullGrounding(physics.lands, spec, v.x, v.z, v.yaw) : null;
  if (ground && ground.aground > 0) {
    // On the bottom: she sits on the sand's slope, level across it, and settles there.
    v.pitch = grid(ground.pitch, ATTITUDE_GRID);
    v.roll = approach(v.roll, 0, k, ATTITUDE_GRID);
    v.lateral = approach(v.lateral, 0, 1 - Math.exp(-GROUND_DRAG * dt), SPEED_GRID);
    v.y = Math.fround(ground.y);
  } else {
    v.pitch = approach(v.pitch, pitchTarget, k, ATTITUDE_GRID);
    v.roll = approach(v.roll, rollTarget, k, ATTITUDE_GRID);
    // At the surface she is exactly where any boat is; under it, on the wire's float32.
    v.y = sub && WATER_LEVEL - subY > 1e-4 ? subY : WATER_LEVEL;
  }
  v.pitchRate = v.rollRate = 0;
  return v;
}

/** True while a boat is under way or still settling, so an empty one needs stepping. */
export function boatActive(v: VehicleState): boolean {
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
