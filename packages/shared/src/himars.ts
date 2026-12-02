import { VehicleModel } from './boat';
import { TICK_DT } from './constants';
import { MORTAR_CHARGES, MORTAR_GRAVITY, MORTAR_KIND } from './mortar';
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
 * real so a shot lands in seconds), at one of three motor speeds: the short motor for close targets, longer ones past
 * its reach. The pod is laid at the high-angle elevation that drops them on the spot, so they come down steeply,
 * over the buildings between.
 */
export const HIMARS_GRAVITY = MORTAR_GRAVITY;
export const HIMARS_SPEEDS: readonly number[] = [56, 72, 92];
/** The rockets' kind byte for the short motor (rockets.ts RocketKind.Himars); the longer motors are the next kinds. They follow the mortar's. */
export const HIMARS_KIND = MORTAR_KIND + MORTAR_CHARGES.length;
/** A rocket that hasn't come down after this long bursts anyway. */
export const HIMARS_LIFE_TICKS = Math.round(30 / TICK_DT);
/** Whether a rocket kind is a HIMARS rocket. */
export const isHimarsRocket = (kind: number | undefined): boolean => kind !== undefined && kind >= HIMARS_KIND && kind < HIMARS_KIND + HIMARS_SPEEDS.length;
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

/** The steepest a short-motor launch should be before the long motor (which lobs it higher) is preferred, rad. */
const STEEP = (60 * Math.PI) / 180;

/**
 * The launch that drops a rocket `range` metres away at height `targetY` from a mouth at `mouthY`: a high-angle
 * solution inside the pod's limits, from the shorter motor if it lobs the rocket at least STEEP up (so a salvo clears
 * the buildings round the truck, as a real one goes up nearly vertical), else the steepest any motor gives. Its
 * elevation and the flight time (s). Out of reach, the long motor at 45 degrees (its farthest).
 */
export function himarsShot(mouthY: number, range: number, targetY: number): { motor: number; pitch: number; flight: number } {
  const g = HIMARS_GRAVITY;
  const h = targetY - mouthY;
  const r = Math.max(1, range);
  let best: { motor: number; pitch: number; flight: number } | null = null;
  for (let i = 0; i < HIMARS_SPEEDS.length; i++) {
    const v = HIMARS_SPEEDS[i]!;
    const v2 = v * v;
    const root = v2 * v2 - g * (g * r * r + 2 * h * v2);
    if (root < 0) continue;
    const pitch = Math.atan((v2 + Math.sqrt(root)) / (g * r));
    if (pitch > POD_MAX || pitch < HIMARS_MIN_ELEVATION) continue;
    const shot = { motor: i, pitch, flight: r / (v * Math.cos(pitch)) };
    if (pitch >= STEEP) return shot;
    if (!best || pitch > best.pitch) best = shot;
  }
  if (best) return best;
  const motor = HIMARS_SPEEDS.length - 1;
  const v = HIMARS_SPEEDS[motor]!;
  const vy = v * Math.sin(HIMARS_MIN_ELEVATION);
  const d = vy * vy - 2 * g * h;
  return { motor, pitch: HIMARS_MIN_ELEVATION, flight: d < 0 ? vy / g : (vy + Math.sqrt(d)) / g };
}

/** The pod's elevation for a view pitch on level ground: what the pod lays to while the driver aims. */
export const himarsElevation = (pitch: number): number => himarsShot(0, himarsRange(pitch), 0).pitch;

/** Rockets in the pod, the ticks between one rocket and the next (0.4 s, so a tap looses one and holding ripples), and the reload once the pod is empty (20 s). */
export const SALVO_ROCKETS = POD_TUBES.length;
export const SALVO_RIPPLE_TICKS = 12;
export const HIMARS_RELOAD_TICKS = Math.round(20 / TICK_DT);
/** A HIMARS warhead's blast against an RPG's: it hits harder and reaches further (server combat.ts blast). */
export const HIMARS_POWER = 2.5;
export const HIMARS_REACH = 1.4;
/**
 * Where each rocket of a salvo is aimed around the marked spot (m: across the line of fire, then along it), so six
 * land as a tight group: the spot itself, then a ring about four metres out. Fixed, so the server and the marker agree.
 */
export const SALVO_PATTERN: readonly { across: number; along: number }[] = [
  { across: 0, along: 0 }, { across: 3.5, along: 1.5 }, { across: -3.5, along: 1.5 },
  { across: 2, along: -3.5 }, { across: -2, along: -3.5 }, { across: 0, along: 4 },
];
/** The first stretch of a rocket's flight checked for cover over the pod (s), in this many straight pieces. */
const CLEAR_TIME = 1;
const CLEAR_STEPS = 8;

/**
 * The spot a laid pod puts its salvo on: `himarsRange(pitch)` metres from the turntable along `yaw`, on the ground
 * there (`groundY`, the caller's physics: carGround, or the sea's surface).
 */
export function himarsSpot(v: Pick<VehicleState, 'x' | 'y' | 'z' | 'yaw'>, yaw: number, pitch: number, groundY: (x: number, z: number) => number): { x: number; y: number; z: number; range: number } {
  const ax = v.x + Math.sin(v.yaw) * POD_TURNTABLE_Z;
  const az = v.z + Math.cos(v.yaw) * POD_TURNTABLE_Z;
  const range = himarsRange(pitch);
  const x = ax - Math.sin(yaw) * range;
  const z = az - Math.cos(yaw) * range;
  return { x, y: groundY(x, z), z, range };
}

/**
 * Rocket `i` of a salvo on `spot`: it leaves tube `i`'s mouth on the high-angle launch that drops it on its place in
 * the pattern. Its kind (HIMARS_KIND plus the motor), launch point, unit direction and flight time (s).
 */
export function salvoRocket(v: Pick<VehicleState, 'x' | 'y' | 'z' | 'yaw' | 'turret' | 'gun'>, i: number, spot: { x: number; y: number; z: number }): { kind: number; x: number; y: number; z: number; dx: number; dy: number; dz: number; flight: number } {
  const m = tubeMouth(v, i);
  const bearing = Math.atan2(-(spot.x - m.x), -(spot.z - m.z));
  const p = SALVO_PATTERN[i % SALVO_PATTERN.length]!;
  // Along the line of fire is (-sin, -cos); across it (right) is (cos, -sin).
  const tx = spot.x + Math.cos(bearing) * p.across - Math.sin(bearing) * p.along;
  const tz = spot.z - Math.sin(bearing) * p.across - Math.cos(bearing) * p.along;
  const yaw = Math.atan2(-(tx - m.x), -(tz - m.z));
  const shot = himarsShot(m.y, Math.hypot(tx - m.x, tz - m.z), spot.y);
  const c = Math.cos(shot.pitch);
  return { kind: HIMARS_KIND + shot.motor, x: m.x, y: m.y, z: m.z, dx: -Math.sin(yaw) * c, dy: Math.sin(shot.pitch), dz: -Math.cos(yaw) * c, flight: shot.flight };
}

/**
 * Whether a rocket's first second of flight is clear: under a roof (the motor pool's canopy) or hard against a wall,
 * the salvo would go off on the truck, so it won't fire (the HUD says why). `hit` is the world's raycast along a unit
 * direction for a length; true when something is in the way.
 */
export function salvoClear(rocket: { kind: number; x: number; y: number; z: number; dx: number; dy: number; dz: number }, speed: number, hit: (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, length: number) => boolean): boolean {
  let ax = rocket.x;
  let ay = rocket.y;
  let az = rocket.z;
  for (let s = 1; s <= CLEAR_STEPS; s++) {
    const t = (s / CLEAR_STEPS) * CLEAR_TIME;
    const bx = rocket.x + rocket.dx * speed * t;
    const by = rocket.y + rocket.dy * speed * t - 0.5 * HIMARS_GRAVITY * t * t;
    const bz = rocket.z + rocket.dz * speed * t;
    const length = Math.hypot(bx - ax, by - ay, bz - az);
    if (length > 1e-6 && hit(ax, ay, az, (bx - ax) / length, (by - ay) / length, (bz - az) / length, length)) return false;
    ax = bx;
    ay = by;
    az = bz;
  }
  return true;
}
