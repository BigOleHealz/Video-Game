import { VehicleModel } from './boat';
import type { LandShape } from './armor';
import type { CarSpec, VehicleState } from './vehicle';

/**
 * The M142 HIMARS: a six-wheeled truck carrying a launcher pod of six rockets. It drives on the car's tyre model (a
 * heavy truck: slow to pull away, 85 km/h flat out) and parks in the military base's motor pool.
 *
 * Its pod is hinged at its rear bottom edge and raises its front end over the cab, on a turntable that traverses it
 * once it's clear of the cab. The pod's state rides the tank's turret fields: `turret` is the traverse (rad from the
 * hull's heading, positive toward the hull's left as yaw) and `gun` the elevation (rad up). Both step here, on the
 * server and in the driver's own prediction alike, so the pod moves the moment the driver asks.
 *
 * The driver lays it by holding the sights (Buttons.Sights): the pod rises and swings to where they look, the view's
 * pitch picks the range, and the truck holds still on its brakes while the pod is up. Letting go swings it home and
 * lowers it. Fire looses the salvo once the pod is laid (server combat.ts).
 */

/** M142: 7 m long, 2.4 m wide, 2.6 m to the cab roof (the model as built: assets/models/military/m142-himars.glb). */
export const HIMARS: LandShape = { halfWidth: 1.21, halfLength: 3.5, halfHeight: 1.29, boardRange: 2.6, exitSide: 1.7 };

/** Inertia for a mass spread over a footprint, scaled from the Cheetah's (1450 kg, 2600 kg m², 4.57 by 1.96 m). */
const inertia = (mass: number, s: LandShape): number => (2600 * mass * (s.halfLength ** 2 + s.halfWidth ** 2)) / (1450 * (2.283 ** 2 + 0.979 ** 2));

/**
 * The truck at the pedals: 16 t, a 290 hp diesel through an automatic, 85 km/h flat out. It pulls away like the lorry
 * it is, shoves cars aside, and never spins its wheels. Brakes are the cars' per kilogram.
 */
export const HIMARS_SPEC: CarSpec = { id: 'himars', mass: 16000, inertia: inertia(16000, HIMARS), driveForce: 52000, power: 215000, brakeForce: (43500 * 16000) / 1450, maxSpeed: 23.6, spinAt: Infinity };

export const isHimars = (v: { model?: number }): boolean => v.model === VehicleModel.Himars;

/**
 * The pod's hinge (the vehicle's frame: forward -Z, ground y 0), the middle of its rear bottom edge, as the model
 * puts it (tools/assets import-model's `Pod` pivot). The turntable turns about a vertical axis through the pod's
 * middle; the pod is this long from the hinge to its front face, and its six tubes' mouths sit in two rows of three
 * across that face.
 */
export const POD_HINGE = { y: 1.011, z: 3.314 } as const;
export const POD_LENGTH = 3.46;
export const POD_TURNTABLE_Z = POD_HINGE.z - POD_LENGTH / 2;
/** The tubes' mouths on the pod's front face, from its bottom edge (m up) and its centre line (m across). */
export const POD_TUBES: readonly { up: number; across: number }[] = [
  { up: 0.95, across: -0.6 }, { up: 0.95, across: 0 }, { up: 0.95, across: 0.6 },
  { up: 0.45, across: -0.6 }, { up: 0.45, across: 0 }, { up: 0.45, across: 0.6 },
];

/** Elevation rate (rad/s) and traverse rate (rad/s): about 8 s to come up to 60 degrees, as the real launcher. */
export const POD_RAISE_RATE = 0.14;
export const POD_TRAVERSE_RATE = 0.35;
/** The pod's elevation limits (rad): stowed flat, and the highest it raises. */
export const POD_MAX = (80 * Math.PI) / 180;
/** Below this elevation the pod's front would swing into the cab: it doesn't traverse, and it lowers only once home. */
export const POD_CLEAR = (25 * Math.PI) / 180;
/** Laid: within this of the elevation and traverse it was asked for (rad). */
export const POD_LAID = 0.02;

export interface PodInput {
  /** Holding the sights: the pod raises and lays on the aim. */
  deploy: boolean;
  /** The world bearing the driver looks along (rad, forward -Z at 0, as yaw). */
  aimYaw: number;
  /** The elevation the pod should lie at to reach the range they ask for (himarsLaunch). */
  elevation: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const toward = (from: number, to: number, step: number): number => from + clamp(to - from, -step, step);

/** One step of the pod. Mutates `v.turret` and `v.gun`. */
export function stepPod(v: Pick<VehicleState, 'yaw' | 'turret' | 'gun'>, input: PodInput, dt: number): void {
  let elevation = v.gun ?? 0;
  let traverse = v.turret ?? 0;
  if (input.deploy) {
    const want = clamp(input.elevation, POD_CLEAR, POD_MAX);
    elevation = toward(elevation, want, POD_RAISE_RATE * dt);
    // Clear of the cab: swing to the bearing the shortest way.
    if (elevation >= POD_CLEAR - 1e-6) traverse = wrap(traverse + clamp(wrap(input.aimYaw - v.yaw - traverse), -POD_TRAVERSE_RATE * dt, POD_TRAVERSE_RATE * dt));
  } else if (Math.abs(traverse) > 1e-4) {
    // Home first, held clear of the cab, then down.
    if (elevation < POD_CLEAR) elevation = toward(elevation, POD_CLEAR, POD_RAISE_RATE * dt);
    else traverse = wrap(traverse - clamp(traverse, -POD_TRAVERSE_RATE * dt, POD_TRAVERSE_RATE * dt));
  } else {
    traverse = 0;
    elevation = toward(elevation, 0, POD_RAISE_RATE * dt);
  }
  v.gun = elevation;
  v.turret = traverse;
}

/** Whether the pod is up at all: the truck holds on its brakes. */
export const podUp = (v: Pick<VehicleState, 'gun'>): boolean => (v.gun ?? 0) > 1e-3;

/** Whether the pod lies where it was asked to (elevation and bearing), ready to fire. */
export function podLaid(v: Pick<VehicleState, 'yaw' | 'turret' | 'gun'>, aimYaw: number, elevation: number): boolean {
  const e = clamp(elevation, POD_CLEAR, POD_MAX);
  return Math.abs((v.gun ?? 0) - e) < POD_LAID && Math.abs(wrap(aimYaw - v.yaw - (v.turret ?? 0))) < POD_LAID;
}

/** The pod's world bearing and elevation. */
export function podAim(v: Pick<VehicleState, 'yaw' | 'turret' | 'gun'>): { yaw: number; pitch: number } {
  return { yaw: wrap(v.yaw + (v.turret ?? 0)), pitch: v.gun ?? 0 };
}

/**
 * Where tube `i`'s mouth is (world) and the pod's unit direction. The hull's own pitch and roll are left out (the pod
 * is only laid on level ground in practice; a few centimetres on a slope don't show).
 */
export function tubeMouth(v: Pick<VehicleState, 'x' | 'y' | 'z' | 'yaw' | 'turret' | 'gun'>, i: number): { x: number; y: number; z: number; dx: number; dy: number; dz: number } {
  const tube = POD_TUBES[((i % POD_TUBES.length) + POD_TUBES.length) % POD_TUBES.length]!;
  const e = v.gun ?? 0;
  const t = v.yaw + (v.turret ?? 0);
  const ce = Math.cos(e);
  const se = Math.sin(e);
  // In the turntable's frame (forward -Z): the hinge sits half a pod behind the turntable's axis; the mouth is a pod
  // ahead of the hinge along the elevated axis, and `up` along the pod's own up.
  const back = POD_HINGE.z - POD_TURNTABLE_Z;
  const fz = back - POD_LENGTH * ce + tube.up * se;
  const fy = POD_HINGE.y + POD_LENGTH * se + tube.up * ce;
  const fx = tube.across;
  // Turntable frame to world: the turntable's axis is POD_TURNTABLE_Z behind the hull's centre (backward is (sin, cos)).
  const ax = v.x + Math.sin(v.yaw) * POD_TURNTABLE_Z;
  const az = v.z + Math.cos(v.yaw) * POD_TURNTABLE_Z;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  // Local (x right, z back) rotated by the bearing: right is (cos, -sin), back is (sin, cos).
  return {
    x: ax + fx * cos + fz * sin,
    y: v.y + fy,
    z: az - fx * sin + fz * cos,
    dx: -Math.sin(t) * ce,
    dy: se,
    dz: -Math.cos(t) * ce,
  };
}

/**
 * The salvo's reach. Rockets fly a plain ballistic arc under HIMARS_GRAVITY (the mortar's game gravity, heavier than
 * real so a shot lands in seconds), at one of two motor speeds: the short motor for close targets, the long one past
 * its reach. The pod is laid at the high-angle elevation that drops them on the spot, so they come down steeply,
 * over the buildings between.
 */
export const HIMARS_GRAVITY = 16;
export const HIMARS_SPEEDS: readonly number[] = [56, 92];
export const HIMARS_MIN_RANGE = 70;
export const HIMARS_MAX_RANGE = 520;
/** The view pitch (rad, up positive) that asks for the closest and the farthest range; between them it grows geometrically. */
export const HIMARS_PITCH_NEAR = -0.6;
export const HIMARS_PITCH_FAR = 0.45;
/** The flattest a salvo is laid (rad): always a plunging high-angle shot. */
export const HIMARS_MIN_ELEVATION = Math.PI / 4;

/** The range (m from the pod) the view's pitch asks for. */
export function himarsRange(pitch: number): number {
  const u = clamp((pitch - HIMARS_PITCH_NEAR) / (HIMARS_PITCH_FAR - HIMARS_PITCH_NEAR), 0, 1);
  return HIMARS_MIN_RANGE * Math.pow(HIMARS_MAX_RANGE / HIMARS_MIN_RANGE, u);
}

/**
 * The launch that drops a rocket `range` metres away at height `targetY` from a mouth at `mouthY`: the shorter motor
 * that has a high-angle solution inside the pod's limits, and that elevation, with the flight time (s). Out of reach,
 * the long motor at 45 degrees (its farthest).
 */
export function himarsShot(mouthY: number, range: number, targetY: number): { motor: number; pitch: number; flight: number } {
  const g = HIMARS_GRAVITY;
  const h = targetY - mouthY;
  const r = Math.max(1, range);
  for (let i = 0; i < HIMARS_SPEEDS.length; i++) {
    const v = HIMARS_SPEEDS[i]!;
    const v2 = v * v;
    const root = v2 * v2 - g * (g * r * r + 2 * h * v2);
    if (root < 0) continue;
    const pitch = Math.atan((v2 + Math.sqrt(root)) / (g * r));
    if (pitch > POD_MAX || pitch < HIMARS_MIN_ELEVATION) continue;
    return { motor: i, pitch, flight: r / (v * Math.cos(pitch)) };
  }
  const motor = HIMARS_SPEEDS.length - 1;
  const v = HIMARS_SPEEDS[motor]!;
  const vy = v * Math.sin(HIMARS_MIN_ELEVATION);
  const d = vy * vy - 2 * g * h;
  return { motor, pitch: HIMARS_MIN_ELEVATION, flight: d < 0 ? vy / g : (vy + Math.sqrt(d)) / g };
}

/** The pod's elevation for a view pitch on level ground: what the pod lays to while the driver aims. */
export const himarsElevation = (pitch: number): number => himarsShot(0, himarsRange(pitch), 0).pitch;
