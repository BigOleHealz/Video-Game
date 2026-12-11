import { unset } from './shape';
import type { PhysicsWorld } from './physics';
import type { VehicleHooks, VehicleState } from './vehicle';
import type { Bounds } from './world/block';
import { VehicleModel } from './boat';
import { pastRects, WATER_LEVEL } from './water';
import { quantYaw, yawFrom } from './net/codec';
import type { Ray, WeaponDef } from './combat';
import { RocketKind } from './rockets';
import { flareLoad } from './flares';
import { APACHE_HULL, BLACK_HAWK_HULL, F35B_HULL } from './aircraft-hulls';
import { FAR_REGIONS } from './world/regions';

/**
 * Military aircraft flown by players (the military rooms' base): an AH-64 Apache attack helicopter, a UH-60 Black
 * Hawk utility helicopter and an F-35B, which hovers like a helicopter on its lift fan and swivelling nozzle and flies
 * like a fighter once the nozzle is aft.
 *
 * Arcade but believable, GTA-like: a helicopter's nose follows the camera, so you look where you want to go.
 *
 * Helicopters: W/S tilt the disc forward and back (and so accelerate), A/D bank to slide sideways, Space climbs and C
 * descends; let go and it holds its height. The rotor spools up after getting in before it can lift, and winds down
 * with nobody at the controls, so an abandoned helicopter sinks and crashes.
 *
 * F-35B: Q swings the nozzle between hover and wing-borne flight (only below TRANSITION_SPEED), R raises or lowers the
 * gear. In hover it handles like a helicopter. Wing-borne it flies like a real jet: W/S set the throttle, A/D roll,
 * and the stick (the mouse's vertical movement, or Space and C) pulls the nose up or pushes it down relative to the
 * wings, so it turns by banking and pulling; the camera only looks around. The fly-by-wire holds the flight path with
 * the stick centred and eases the wings level with nothing held. The wings lift in proportion to the square of the
 * airspeed, so below the stall it sinks. It loops and rolls all the way round. On the ground with the gear down it
 * taxis (A/D steer the nose wheel) and takes off along the runway (rotating once fast enough with the stick pulled),
 * or lifts straight off in hover. A part-swung nozzle blends the two (a short take-off).
 *
 * An aircraft is a VehicleState with `model` set (VehicleModel 7..9), so seats, damage, wrecks, snapshots and
 * prediction come with it, with no new wire fields:
 * - `speed`, `lateral` and `vy` are the world velocity in the heading's frame (forward, right, up). `vy` is missing on
 *   the ground, as for cars.
 * - `spin` is the yaw rate (rad/s, positive turning toward -X as yaw), `pitch` nose down positive, `roll` roof to the
 *   right positive; `pitchRate` and `rollRate` are their rates of change (for drawing between snapshots).
 * - `steer` is the rotor's speed (0..1) on a helicopter, the throttle (0..1) on the jet.
 * - `shift` is the jet's nozzle: 0 aft (wing-borne) to 1 down (hover), plus HOVER_FLAG once it's been told to swing
 *   down (so a toggle survives the trip across the wire).
 * - `siren` is the jet's gear: true while it's raised.
 * The state is kept on the wire's grid after every step (snapAircraft), so the pilot's prediction replays exactly.
 */

const G = 9.8;

export interface AircraftSpec {
  kind: 'heli' | 'jet';
  /** Shown on the HUD. */
  name: string;
  /** The body as a box (no rotor): half extents (m) and its centre's height over the origin (the skids or wheels). */
  halfWidth: number;
  halfHeight: number;
  halfLength: number;
  centre: number;
  /**
   * The body's collision shape: convex hulls fitted to the model (aircraft-hulls.ts, model frame, wheels on y = 0).
   * People, cars, shots and the aircraft's own flight meet this, not the box: the box above is the rough bounds that
   * boarding, exits and run-overs measure from.
   */
  hull: readonly (readonly number[])[];
  /** Mass (kg), for cars that run into it on the ground. */
  mass: number;
  /** Main rotor radius and its height over the origin (helicopters). */
  rotorRadius: number;
  rotorY: number;
  /** Top level speed (m/s): the helicopter flat out, or the jet at full throttle. */
  maxSpeed: number;
  /** Climb and descent rates (m/s) with Space and C held. */
  climb: number;
  descend: number;
  /** Most nose-down and bank angles of the disc (rad), and how fast it tilts there (rad/s). */
  maxPitch: number;
  maxRoll: number;
  tiltRate: number;
  /** How fast the nose swings round to the camera (rad/s). */
  yawRate: number;
  /**
   * Helicopters' handling, after the original game's flight model: the stick asks for a velocity and the disc tilts
   * towards the difference, lagging behind as a heavy rotor does. `disc` and `pedal` are how fast (1/s) the disc's tilt
   * and the yaw rate close on what's asked (a first-order lag, so they ease in and out); `cyclic` is how hard (1/s) the
   * disc chases the velocity the stick asks for, which with the stick let go is the hover; `hover` is the most speed
   * (m/s) the stick asks for before translational lift builds, from which forward flight runs on up to the top speed.
   */
  handling?: { disc: number; pedal: number; cyclic: number; hover: number };
  /** Rounds and splinters do this share of their damage to it (armour); blasts and crashes do all of theirs. */
  toughness: number;
  /** Getting in: within this of the body (m), on the ground; getting out: this far off the left side. */
  boardRange: number;
  exitSide: number;
  /** Where the camera looks from, over the origin (m). */
  eye: number;
  /** Landing faster than this (m/s down) breaks something. */
  safeLanding: number;
}

/** The AH-64D Apache: tandem two-seat gunship, 14.6 m rotor, about 293 km/h; here quick and agile, armoured. */
export const APACHE: AircraftSpec = {
  kind: 'heli',
  name: 'AH-64 Apache',
  halfWidth: 1.5,
  halfHeight: 1.45,
  halfLength: 7.4,
  centre: 1.95,
  hull: APACHE_HULL,
  mass: 6800,
  rotorRadius: 7.3,
  rotorY: 4.4,
  maxSpeed: 72,
  climb: 12,
  descend: 9,
  maxPitch: 0.46,
  maxRoll: 0.5,
  tiltRate: 1.9,
  yawRate: 1.2,
  handling: { disc: 1.8, pedal: 2.6, cyclic: 0.5, hover: 18 },
  toughness: 0.35,
  boardRange: 2.4,
  exitSide: 2.0,
  eye: 3.2,
  safeLanding: 5,
};

/** The UH-60 Black Hawk: utility helicopter, 16.4 m rotor, a cabin for a squad; steadier and a little slower. */
export const BLACK_HAWK: AircraftSpec = {
  kind: 'heli',
  name: 'UH-60 Black Hawk',
  halfWidth: 1.6,
  halfHeight: 1.5,
  halfLength: 7.9,
  centre: 2.0,
  hull: BLACK_HAWK_HULL,
  mass: 7700,
  rotorRadius: 8.2,
  rotorY: 4.6,
  maxSpeed: 64,
  climb: 10,
  descend: 8,
  maxPitch: 0.42,
  maxRoll: 0.44,
  tiltRate: 1.5,
  yawRate: 0.95,
  handling: { disc: 1.4, pedal: 2.1, cyclic: 0.4, hover: 16 },
  toughness: 0.55,
  boardRange: 2.6,
  exitSide: 2.5,
  eye: 3.4,
  safeLanding: 5.5,
};

/** The F-35B Lightning II: 15.6 m long, 10.7 m span. Top speed kept to the bay's size (125 m/s, 450 km/h). */
export const F35B: AircraftSpec = {
  kind: 'jet',
  name: 'F-35B Lightning II',
  // The fuselage and the inner wings (the span is 10.7 m), for boarding and exits; the body itself is the hull.
  halfWidth: 3,
  halfHeight: 1.15,
  halfLength: 7.8,
  centre: 2.25,
  hull: F35B_HULL,
  mass: 14700,
  rotorRadius: 0,
  rotorY: 0,
  maxSpeed: 125,
  climb: 8,
  descend: 6,
  maxPitch: 0.12,
  maxRoll: 0.16,
  tiltRate: 0.8,
  yawRate: 0.9,
  toughness: 0.6,
  boardRange: 2.2,
  exitSide: 1.2,
  eye: 3.6,
  safeLanding: 4.5,
};

const AIRCRAFT: Record<number, AircraftSpec> = {
  [VehicleModel.Apache]: APACHE,
  [VehicleModel.BlackHawk]: BLACK_HAWK,
  [VehicleModel.F35B]: F35B,
};

export const isAircraft = (v: Pick<VehicleState, 'model'>): boolean => !!v.model && v.model in AIRCRAFT;
export const aircraftSpec = (v: Pick<VehicleState, 'model'>): AircraftSpec => AIRCRAFT[v.model ?? -1] ?? APACHE;
export const isHelicopter = (v: Pick<VehicleState, 'model'>): boolean => isAircraft(v) && aircraftSpec(v).kind === 'heli';
export const isJet = (v: Pick<VehicleState, 'model'>): boolean => isAircraft(v) && aircraftSpec(v).kind === 'jet';
/** Off the ground (or the water). */
export const airborne = (v: Pick<VehicleState, 'vy'>): boolean => v.vy !== undefined;

/** Added to `shift` once the jet's nozzle has been told to swing down to hover. */
export const HOVER_FLAG = 1.2;
/** The jet's nozzle position, 0 aft (wing-borne) to 1 down (hover). */
export const nozzle = (v: Pick<VehicleState, 'shift'>): number => grid(v.shift >= HOVER_FLAG - 0.05 ? v.shift - HOVER_FLAG : v.shift, 100);
/** Whether the jet's nozzle is set for hover (swinging down, or there). */
export const hoverSet = (v: Pick<VehicleState, 'shift'>): boolean => v.shift >= HOVER_FLAG - 0.05;
export const gearUp = (v: Pick<VehicleState, 'siren'>): boolean => !!v.siren;
/** A helicopter's rotor speed or the jet's throttle, 0..1. */
export const power = (v: Pick<VehicleState, 'steer'>): number => Math.max(0, v.steer);

/** Jet: the wings carry 1 g at this airspeed (m/s), with the nozzle aft. Below it the jet sinks. */
export const STALL_SPEED = 52;
/** Jet: rotates off the runway at this airspeed with the nozzle aft (less with it part-way down: a short take-off). */
export const ROTATE_SPEED = 62;
/** Jet: the nozzle only swings (either way) below this airspeed (m/s). */
export const TRANSITION_SPEED = 95;
/** Jet: the most g the wings pull. */
const MAX_G = 8;
/** Jet: how hard the wings turn the flight path towards the nose (per radian of angle of attack, per m/s of airspeed). */
const LIFT_GAIN = 6;
/** Jet: full-throttle thrust (m/s²); the quadratic drag sets the top speed from it. */
const THRUST = 17;
/** Jet: the nozzle swings from one end to the other in this long (s). */
const NOZZLE_TIME = 3.2;
/** Jet in hover: top speeds forward, sideways and back (m/s), and how fast it gets there (m/s²). */
const HOVER_FORWARD = 26;
const HOVER_SIDE = 14;
const HOVER_ACCEL = 6;
/** Helicopters: horizontal push per radian of tilt's tangent (m/s²) and linear drag (1/s); the quadratic follows from the top speed. */
const TILT_ACCEL = 1.7 * G;
const LINEAR_DRAG = 0.02;
/** How hard the climb rate can change (m/s²), and how fast (1/s) it eases to what the collective asks. */
const CLIMB_ACCEL = 10;
const COLLECTIVE = 1.3;
/** The climb rate closes on the collective's at least this fast (m/s²). */
const COLLECTIVE_SETTLE = 2.5;
/** Helicopters: the share of the most forward tilt that holds the top speed (the rest is to get there). */
const TOP_TILT = 0.92;
/** Translational lift builds from this speed (m/s) over the next TL_SPAN, opening forward flight up to the top speed. */
const TL_START = 4;
const TL_SPAN = 14;
/** Backwards flies at this share of the hover speed; sideways gains this share more once translational lift builds. */
const BACK_SHARE = 0.6;
const SIDE_GAIN = 0.5;
/** The pedals' yaw rate halves by this speed (m/s): fast, it turns by banking. */
const PEDAL_FADE = 30;
/** The heading error's gain is the pedals' rate over this: a damping ratio of about 0.75, so the nose settles on the camera's heading without swinging past it. */
const PEDAL_DAMPING = 2.2;
const DEFAULT_HANDLING = { disc: 2, pedal: 2.4, cyclic: 0.5, hover: 16 };
/** The rotor spools up from rest in about 2 s, and winds down in about 4 s with nobody flying it (steps of the wire's 1/127 a tick). */
const SPOOL_UP_STEP = 2 / 127;
const SPOOL_DOWN_STEP = 1 / 127;
/** A helicopter lifts off once its rotor is at this share of its speed. */
const LIFT_RPM = 0.95;
/** The rotor's lift (0..1) at a rotor speed: none below half speed, all of it near full speed. */
const rotorLift = (rpm: number): number => clamp((rpm - 0.5) / 0.45, 0, 1) ** 2;
/** Falling with no lift at all (m/s): where a dead rotor or an empty cockpit ends up. */
const FREE_FALL = -26;
/** Shot down: the tail rotor's gone, it spins up to this yaw rate (rad/s) and falls. */
const DEATH_SPIN = 2.8;
/** On the ground: the skids or the brakes stop it this hard (m/s²). */
const GROUND_FRICTION = 9;
/** Jet taxiing: rolling drag, and the brakes with S at idle (m/s²). */
const ROLL_DRAG = 0.25;
const BRAKES = 11;
/**
 * Jet on its wheels: the nose wheel turns it no tighter than this radius (m), no faster than NOSEWHEEL_RATE (rad/s), and
 * never harder than the tyres' grip sideways (m/s²), so it swings round at a walking pace but holds the centre line at
 * speed; the turn rate eases in at NOSEWHEEL_EASE (rad/s²).
 */
const NOSEWHEEL_RADIUS = 9;
const NOSEWHEEL_RATE = 0.5;
const NOSEWHEEL_GRIP = 3.5;
const NOSEWHEEL_EASE = 1.6;
/**
 * Jet rotating on the runway: from this share of the rotate speed, pulling back (mouse up or Space) lifts the nose
 * at ROTATE_RATE (rad/s) to ROTATE_PITCH (short of a tail strike); it leaves the ground at the rotate speed once the nose
 * is up past LIFTOFF_PITCH. Let go and the nose comes down again at DEROTATE_RATE, which also lowers it after a landing.
 */
const ROTATE_FROM = 0.85;
const ROTATE_RATE = 0.22;
export const ROTATE_PITCH = 0.17;
const LIFTOFF_PITCH = 0.09;
const DEROTATE_RATE = 0.2;
/** Jet wing-borne: A/D roll it this fast at full authority (rad/s). */
const ROLL_RATE = 2.4;
/** Jet wing-borne: how much harder than the square of the airspeed the wings pull past the stall (per stall's worth). */
const PULL_BOOST = 0.8;
/** Jet wing-borne with nothing held: the wings ease level at this gain (1/s), never faster than LEVEL_RATE (rad/s). */
const LEVEL_GAIN = 0.6;
const LEVEL_RATE = 0.35;
/** Jet wing-borne: the angle of attack (rad) the stick can ask for, and how fast the elevators get there (rad/s). */
const ALPHA_MAX = 0.4;
const ALPHA_MIN = -0.2;
const ALPHA_RATE = 1.6;
/** Jet wing-borne: drag from lift (m/s² per m/s² pulled), so a hard turn bleeds speed. */
const INDUCED_DRAG = 0.08;
/** Jet wing-borne: within this far (m) under the ceiling a climb is eased level, at this much (1/s) of its climb rate. */
const CEILING_EASE = 120;
const CEILING_GAIN = 1;
/** The yaw rate kept on record (rad/s); over the top of a loop the heading flips by π in one step. */
const SPIN_LIMIT = 3;
/**
 * Sinking after ditching: it wallows at the surface at SETTLE_RATE (m/s) while it fills, down to SETTLE_DEPTH (m) under
 * its floor, then goes under at SINK_RATE, nose and one side heavy, to the seabed or SINK_DEPTH (m) below the surface.
 */
const SETTLE_RATE = 0.18;
const SETTLE_DEPTH = 0.7;
const SINK_RATE = 0.65;
export const SINK_DEPTH = 12;
/** Where a sinking aircraft ends up leaning: nose down (pitch) and over on one side (roll), and how fast (rad/s). */
const SINK_PITCH = 0.32;
const SINK_ROLL = 0.38;
const SINK_LEAN_RATE = 0.16;
/** A rotor in a wall does this much crash speed (m/s) a tick, and bounces the helicopter back this fast (m/s). */
const ROTOR_STRIKE = 22;
const ROTOR_BOUNCE = 3;
/** Scrapes slower than this (m/s into the wall) do no damage. */
export const AIR_SCRAPE = 4;
/** Crash damage per m/s over the safe speed (helicopters and jet alike). */
export const AIR_CRASH_DAMAGE_PER_MS = 11;

/**
 * Aircraft fly freely up to this far outside the world's lands (m); beyond it the air thickens (the outward speed
 * bleeds off at AIRSPACE_PUSH m/s²) until AIRSPACE_HARD further on, where it stops. No higher than the ceiling (m).
 */
export const AIRSPACE_MARGIN = 320;
const AIRSPACE_PUSH = 22;
const AIRSPACE_HARD = 250;
/** A jet on its wings past the soft edge is turned back at this rate (rad/s), up to three times it near the hard one. */
const EDGE_TURN = 0.35;
/**
 * The far lands round the bay (world/regions.ts) are a backdrop, built to be seen from kilometres off: flown over, a
 * city of boxes shows (#931). The air thickens this far off their coasts (m) the same way as at the airspace's edge,
 * and stops an aircraft just short of the shore. A region set `playable` drops out of this. (The nearest playable shore, the
 * mainland's south tip, stands 177 m off a backdrop coast, so the zone can't start further out than that.)
 */
export const FAR_LAND_SOFT = 150;
/** Where it stops (m off the coast): short of the shore, so a tick's slide along a narrow channel can't cross it. */
const FAR_LAND_STOP = 20;

/** The backdrop's coasts as segments with a box each, for the edge test (a pure table, built once). */
const FAR_COASTS = FAR_REGIONS.filter((r) => !r.playable).map((r) => {
  const pts = r.outline.map((p) => [p[0], p[1]] as const);
  let west = Infinity;
  let east = -Infinity;
  let north = Infinity;
  let south = -Infinity;
  for (const [x, z] of pts) {
    west = Math.min(west, x);
    east = Math.max(east, x);
    north = Math.min(north, z);
    south = Math.max(south, z);
  }
  return { pts, west, east, north, south };
});

/**
 * How far a point stands off the nearest backdrop coast (m, negative over the land), and the unit direction from the
 * point toward that land, within `reach` of a coast; null when every backdrop coast is further than that.
 */
export function farLandEdge(x: number, z: number, reach = FAR_LAND_SOFT): { off: number; nx: number; nz: number } | null {
  let best: { off: number; nx: number; nz: number } | null = null;
  for (const c of FAR_COASTS) {
    if (x < c.west - reach || x > c.east + reach || z < c.north - reach || z > c.south + reach) continue;
    let d2 = Infinity;
    let cx = 0;
    let cz = 0;
    let inside = false;
    const n = c.pts.length;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const [ax, az] = c.pts[j]!;
      const [bx, bz] = c.pts[i]!;
      if (bz > z !== az > z && x < ((ax - bx) * (z - bz)) / (az - bz) + bx) inside = !inside;
      const ex = bx - ax;
      const ez = bz - az;
      const t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1), 0, 1);
      const px = ax + ex * t;
      const pz = az + ez * t;
      const q = (x - px) ** 2 + (z - pz) ** 2;
      if (q < d2) {
        d2 = q;
        cx = px;
        cz = pz;
      }
    }
    const d = Math.sqrt(d2);
    const off = inside ? -d : d;
    if (off > reach || (best && off >= best.off)) continue;
    // Toward the land: to the nearest coast point from outside, away from it from inside.
    const s = inside ? -1 : 1;
    const l = d || 1;
    best = { off, nx: (s * (cx - x)) / l, nz: (s * (cz - z)) / l };
  }
  return best;
}
export const AIR_CEILING = 450;
/** Coming down with C near the floor, the descent eases to this per metre of height (1/s), and no slower than the minimum (m/s). */
const FLARE = 0.8;
const FLARE_MIN = 2.2;

/** What the pilot's controls ask for this step. */
export interface FlyInput {
  /** W +1, S -1. */
  forward: number;
  /** D +1, A -1. */
  side: number;
  /** Space +1, C -1. */
  lift: number;
  /** The camera's yaw: a helicopter's nose follows it (and the jet's, in hover). */
  heading: number;
  /** The camera's pitch (up positive): where the guns aim. */
  aim: number;
  /** The jet's stick, -1 push (nose down) .. 1 pull (nose up). */
  stick?: number;
  /** Edge: swing the jet's nozzle (Q). */
  nozzle?: boolean;
  /** Edge: raise or lower the jet's gear (R). */
  gear?: boolean;
}

export const NO_PILOT: FlyInput = { forward: 0, side: 0, lift: 0, heading: 0, aim: 0 };

/**
 * A parked aircraft. The F-35B starts set for hover (a vertical take-off), or with `runway` its nozzle aft, lined up for
 * a rolling take-off. Every one starts with its full load of flares.
 */
export function createAircraft(id: number, x: number, z: number, yaw: number, model: number, y = 0, runway = false): VehicleState {
  const shift = model === VehicleModel.F35B && !runway ? HOVER_FLAG + 1 : 0;
  return { id, model, x, y, z, yaw, speed: 0, lateral: 0, spin: 0, steer: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0, driver: 0, shift, flares: flareLoad({ model }) };
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const grid = (v: number, steps: number): number => Math.round(v * steps) / steps || 0;
const toward = (v: number, target: number, step: number): number => v + clamp(target - v, -step, step);

/** A rotation (x, y, z, w) for yaw, then pitch (nose down positive) and roll (roof right positive) in the body frame. */
export function attitudeQuat(yaw: number, pitch: number, roll: number): { x: number; y: number; z: number; w: number } {
  // q = qy(yaw) * qx(-pitch) * qz(-roll), the same order as THREE's 'YXZ' Euler (-pitch, yaw, -roll).
  const [cy, sy] = [Math.cos(yaw / 2), Math.sin(yaw / 2)];
  const [cx, sx] = [Math.cos(-pitch / 2), Math.sin(-pitch / 2)];
  const [cz, sz] = [Math.cos(-roll / 2), Math.sin(-roll / 2)];
  // qy * qx
  const a = { w: cy * cx, x: cy * sx, y: sy * cx, z: -sy * sx };
  // (qy qx) * qz
  return { w: a.w * cz - a.z * sz, x: a.x * cz + a.y * sz, y: a.y * cz - a.x * sz, z: a.w * sz + a.z * cz };
}

/** The nose's direction for a yaw and pitch (nose down positive). */
export function noseVector(yaw: number, pitch: number): { x: number; y: number; z: number } {
  const cp = Math.cos(pitch);
  return { x: -Math.sin(yaw) * cp, y: -Math.sin(pitch), z: -Math.cos(yaw) * cp };
}

/** World velocity from the heading-frame fields. */
export function airVelocity(v: Pick<VehicleState, 'yaw' | 'speed' | 'lateral' | 'vy'>): { x: number; y: number; z: number } {
  const s = Math.sin(v.yaw);
  const c = Math.cos(v.yaw);
  return { x: -s * v.speed + c * v.lateral, y: v.vy ?? 0, z: -c * v.speed - s * v.lateral };
}

function setVelocity(v: VehicleState, x: number, y: number, z: number, aloft: boolean): void {
  const s = Math.sin(v.yaw);
  const c = Math.cos(v.yaw);
  v.speed = -s * x - c * z;
  v.lateral = c * x - s * z;
  if (aloft) v.vy = y;
  else unset(v, 'vy');
}

/** Puts the state on the snapshot's grid (see the file comment). */
export function snapAircraft(v: VehicleState): void {
  v.x = Math.fround(v.x);
  v.y = Math.fround(v.y);
  v.z = Math.fround(v.z);
  v.yaw = yawFrom(quantYaw(v.yaw));
  v.speed = grid(v.speed, 100);
  v.lateral = grid(v.lateral, 100);
  v.spin = grid(v.spin, 1000);
  v.steer = grid(clamp(v.steer, -1, 1), 127);
  v.pitch = grid(v.pitch, 10000);
  v.roll = grid(v.roll, 10000);
  v.pitchRate = grid(v.pitchRate, 1000);
  v.rollRate = grid(v.rollRate, 1000);
  v.shift = grid(clamp(v.shift, 0, 2.55), 100);
  if (v.vy !== undefined) v.vy = Math.fround(v.vy);
}

/** What's under an aircraft: the height of the first solid thing (a roof, a deck, the ground) or the sea. */
function floorUnder(v: VehicleState, physics: PhysicsWorld | undefined, reach: number): { y: number; water: boolean } {
  if (!physics) return { y: 0, water: false };
  const from = v.y + 1;
  const hit = physics.raycast(v.x, from, v.z, 0, -1, 0, reach + 1, v.id, true);
  // To the millimetre, so a helicopter on its pad sits at 0 rather than a float's hair above it.
  if (hit && from - hit.t >= WATER_LEVEL - 0.05) return { y: Math.fround(Math.round((from - hit.t) * 1000) / 1000) || 0, water: false };
  return { y: WATER_LEVEL, water: true };
}

/**
 * The crash damage an impact at `incoming` m/s does to an aircraft (into a wall, or down onto the ground faster than
 * it lands safely; the server's handler gets the speed). A heavy landing dents it; flying into a wall at speed is the
 * end of it.
 */
export function aircraftCrashDamage(v: Pick<VehicleState, 'model'>, incoming: number): number {
  const safe = Math.max(AIR_SCRAPE, aircraftSpec(v).safeLanding);
  return Math.max(0, incoming - safe) * AIR_CRASH_DAMAGE_PER_MS;
}

/**
 * One step of flight. Mutates and returns `v`. With `physics` it meets the world (walls, roofs, the ground, the sea)
 * and reports impacts through `hooks.crash`. `input` is the pilot's, or NO_PILOT for an empty cockpit; a burning
 * aircraft (health 0) ignores it and goes down.
 */
export function stepAircraft(v: VehicleState, input: FlyInput, dt: number, piloted: boolean, physics?: PhysicsWorld, hooks?: VehicleHooks, airspace?: readonly Bounds[]): VehicleState {
  const spec = aircraftSpec(v);
  const dying = v.health === 0 && !v.wrecked;
  // Sinking only goes on over the bay. One on dry ground has been put back on its pad (a respawn): the wire doesn't
  // carry the flag, so a client that flew it into the sea still has it set, and would sink it into the pad again.
  if (v.sinking && physics && physics.carGround(v.x, v.z).y >= WATER_LEVEL) unset(v, 'sinking');
  if (v.wrecked) {
    // Blown up in the air: the wreck falls where it was going.
    if (airborne(v) && !v.sinking) fallWreck(v, dt, physics);
    else if (v.sinking) sink(v, dt, physics);
    return v;
  }
  const pitch0 = v.pitch;
  const roll0 = v.roll;
  if (v.sinking) {
    sink(v, dt, physics);
    return v;
  }
  // Height over the floor, for the flare: C brings it down to a gentle touchdown rather than into the ground.
  const agl = airborne(v) && input.lift < 0 ? v.y - floorUnder(v, physics, 40).y : Infinity;
  const pilot = piloted && !dying ? input : NO_PILOT;
  if (spec.kind === 'heli') flyHeli(v, spec, pilot, dt, piloted && !dying, dying, agl);
  else flyJet(v, spec, pilot, dt, piloted && !dying, dying, agl);
  if (airspace) keepInAirspace(v, airspace, dt, spec.kind === 'jet' && airborne(v) && nozzle(v) < 0.5);
  // The short way round (a roll passes ±π, a loop flips the Euler angles over the top), and no more than a real rate.
  v.pitchRate = clamp(wrap(v.pitch - pitch0) / dt, -SPIN_LIMIT, SPIN_LIMIT);
  v.rollRate = clamp(wrap(v.roll - roll0) / dt, -SPIN_LIMIT, SPIN_LIMIT);
  move(v, spec, dt, physics, hooks, dying);
  snapAircraft(v);
  if (physics) physics.placeBoxAt(v.id, v.x, v.y + spec.centre, v.z, attitudeQuat(v.yaw, v.pitch, v.roll));
  return v;
}

/** Whether an aircraft needs stepping with nobody in it (in the air, rolling, or its rotor still turning). */
export function aircraftActive(v: VehicleState): boolean {
  if (v.wrecked) return airborne(v);
  return airborne(v) || !!v.sinking || v.health === 0 || Math.abs(v.speed) > 0.01 || Math.abs(v.lateral) > 0.01 || v.steer > 0 || Math.abs(v.pitch) > 1e-4 || Math.abs(v.roll) > 1e-4 || Math.abs(v.spin) > 1e-4;
}

function flyHeli(v: VehicleState, spec: AircraftSpec, input: FlyInput, dt: number, piloted: boolean, dying: boolean, agl: number): void {
  // The rotor: up to speed with a pilot, winding down without (or with the engine on fire, slower: it still turns).
  v.steer = piloted ? Math.min(1, v.steer + SPOOL_UP_STEP) : Math.max(0, v.steer - SPOOL_DOWN_STEP);
  const rpm = v.steer;
  const aloft = airborne(v);
  const vel = airVelocity(v);
  if (!aloft) {
    // On the skids: no tilting; it can swing its nose round once the rotor's up, and lifts off with Space.
    v.pitch = toward(v.pitch, 0, spec.tiltRate * dt);
    v.roll = toward(v.roll, 0, spec.tiltRate * dt);
    const turn = rpm >= LIFT_RPM ? clamp(wrap(input.heading - v.yaw) * 2, -spec.yawRate * 0.5, spec.yawRate * 0.5) : 0;
    v.spin = turn;
    v.yaw = wrap(v.yaw + turn * dt);
    const h = Math.hypot(vel.x, vel.z);
    const k = h > 0 ? Math.max(0, h - GROUND_FRICTION * dt) / h : 0;
    if (piloted && input.lift > 0 && rpm >= LIFT_RPM) {
      setVelocity(v, vel.x * k, 1, vel.z * k, true);
      return;
    }
    setVelocity(v, vel.x * k, 0, vel.z * k, false);
    return;
  }
  const handling = spec.handling ?? DEFAULT_HANDLING;
  const lag = (rate: number): number => -Math.expm1(-dt * rate);
  const fx = -Math.sin(v.yaw);
  const fz = -Math.cos(v.yaw);
  const rx = Math.cos(v.yaw);
  const rz = -Math.sin(v.yaw);
  const h = Math.hypot(vel.x, vel.z);
  // Tilt pushes it along (with the rotor turning); drag holds it to its top speed with the disc nearly all the way over.
  const push = TILT_ACCEL * rotorLift(rpm);
  const top = spec.maxSpeed;
  const quad = Math.max(0, TILT_ACCEL * Math.tan(spec.maxPitch) * TOP_TILT - LINEAR_DRAG * top) / (top * top);
  const drag = LINEAR_DRAG + quad * h;
  let wantPitch: number;
  let wantRoll: number;
  if (dying) {
    // Shot down, it lurches.
    wantPitch = 0.22;
    wantRoll = 0.45 * Math.sign(Math.sin(v.yaw * 3) || 1);
  } else {
    // The stick asks for a velocity in the nose's frame: a docking speed in the hover, and forward flight opens up to
    // the top speed once translational lift builds; let go, it asks for the hover and the disc flares back to stop.
    const f = input.forward;
    const s = input.side;
    const stick = Math.max(1, Math.hypot(f, s));
    const lifting = clamp((h - TL_START) / TL_SPAN, 0, 1);
    const ahead = handling.hover + lifting * (top - handling.hover);
    const wantF = (f > 0 ? f * ahead : f * handling.hover * BACK_SHARE) / stick;
    const wantS = (s * handling.hover * (1 + lifting * SIDE_GAIN)) / stick;
    const nowF = vel.x * fx + vel.z * fz;
    const nowS = vel.x * rx + vel.z * rz;
    // The push the disc needs: chase the velocity asked, plus what holds the drag off there.
    const needF = (wantF - nowF) * handling.cyclic + drag * wantF;
    const needS = (wantS - nowS) * handling.cyclic + drag * wantS;
    const p = push > 0.1 ? push : TILT_ACCEL;
    wantPitch = piloted ? clamp(Math.atan(needF / p), -spec.maxPitch, spec.maxPitch) : 0;
    wantRoll = piloted ? clamp(Math.atan(needS / p), -spec.maxRoll, spec.maxRoll) : 0;
  }
  v.pitch += (wantPitch - v.pitch) * lag(handling.disc);
  v.roll += (wantRoll - v.roll) * lag(handling.disc);
  // The nose follows the camera (a pilot), or spins with the tail rotor gone. At speed the tail fin holds it straight
  // and the pedals turn it slower: it turns by banking instead, and carries its momentum round the corner.
  const yawTop = spec.yawRate / (1 + h / PEDAL_FADE);
  const wantSpin = dying ? DEATH_SPIN : piloted ? clamp((wrap(input.heading - v.yaw) * handling.pedal) / PEDAL_DAMPING, -yawTop, yawTop) : 0;
  v.spin += (wantSpin - v.spin) * lag(dying ? 3 : handling.pedal);
  const tp = Math.tan(v.pitch);
  const tr = Math.tan(v.roll);
  vel.x += (push * (tp * fx + tr * rx) - drag * vel.x) * dt;
  vel.z += (push * (tp * fz + tr * rz) - drag * vel.z) * dt;
  // The collective: climb or sink at the rate asked, holding height with the stick let go. Less rotor, less lift.
  const asked = dying ? -14 : input.lift > 0 ? input.lift * spec.climb : Math.max(input.lift * spec.descend, -Math.max(FLARE_MIN, agl * FLARE));
  const lift = rotorLift(rpm);
  // Climbing, the disc's tilt spends some of its thrust going along rather than up.
  const upright = asked > 0 ? Math.cos(v.pitch) * Math.cos(v.roll) : 1;
  const wantVy = asked * upright * lift + FREE_FALL * (1 - lift);
  // It eases in rather than snapping to the new rate, but settles in the end (a held hover holds), and never
  // changes faster than CLIMB_ACCEL.
  const err = wantVy - vel.y;
  const dvy = dying ? Math.abs(err) : Math.max(Math.abs(err) * lag(COLLECTIVE), COLLECTIVE_SETTLE * dt);
  vel.y += Math.sign(err) * Math.min(Math.abs(err), dvy, CLIMB_ACCEL * dt);
  v.yaw = wrap(v.yaw + v.spin * dt);
  setVelocity(v, vel.x, vel.y, vel.z, true);
}

function flyJet(v: VehicleState, spec: AircraftSpec, input: FlyInput, dt: number, piloted: boolean, dying: boolean, agl: number): void {
  const vel = airVelocity(v);
  const airspeed = Math.hypot(vel.x, vel.y, vel.z);
  const aloft = airborne(v);
  // Switches: the nozzle swings only slow enough; the gear only goes up off the ground.
  let hover = hoverSet(v);
  let n = nozzle(v);
  if (input.nozzle && airspeed < TRANSITION_SPEED) hover = !hover;
  if (input.gear && aloft) v.siren = !v.siren;
  // Swinging aft, the nozzle only goes as fast as the wings take the weight (they carry it all from the stall speed).
  const wings = clamp((airspeed / STALL_SPEED) ** 2, 0, 1);
  n = grid(toward(n, hover ? 1 : aloft ? Math.min(n, 1 - wings) : 0, dt / NOZZLE_TIME), 100);
  v.shift = n + (hover ? HOVER_FLAG : 0);
  // The throttle: W/S wing-borne (in hover the engine follows the stick on its own).
  const idle = piloted ? 0 : -1;
  // On the runway S chops the throttle quickly, so the brakes come on soon after touchdown.
  const chop = !aloft && input.forward < 0 ? 2.5 : 0.6;
  v.steer = clamp(piloted ? (hover ? v.steer + (0.55 - v.steer) * dt : v.steer + input.forward * chop * dt) : v.steer + idle * dt * 0.5, 0, 1);
  const throttle = v.steer;
  const fx = -Math.sin(v.yaw);
  const fz = -Math.cos(v.yaw);
  if (!aloft) {
    let ground = v.speed;
    const rolling = Math.abs(ground);
    // Rolling down the runway: the nose comes up as the pilot pulls the stick (mouse up, or Space) near the rotate speed.
    const rotate = ROTATE_SPEED * (1 - 0.65 * n);
    const pull = piloted && n <= 0.9 && ((input.stick ?? 0) > 0.1 || input.lift > 0);
    const rotating = pull && ground > rotate * ROTATE_FROM;
    v.pitch = rotating ? toward(v.pitch, -ROTATE_PITCH, ROTATE_RATE * dt) : toward(v.pitch, 0, DEROTATE_RATE * dt);
    v.roll = toward(v.roll, 0, 0.6 * dt);
    // The nose wheel steers with A/D (set for hover, towards the camera): tight at a crawl, gently at speed, and not at
    // all standing still (except in hover, where the lift fan and the reaction jets swing the nose round on the spot).
    const pivot = n > 0.9 && rolling < 0.3;
    const reach = pivot ? spec.yawRate * 0.5 : Math.min(rolling / NOSEWHEEL_RADIUS, NOSEWHEEL_RATE, NOSEWHEEL_GRIP / Math.max(1, rolling));
    const steer = hover ? clamp(wrap(input.heading - v.yaw) * 2, -reach, reach) : -input.side * reach;
    const wantSpin = piloted && (rolling > 0.05 || pivot) ? steer : 0;
    v.spin = clamp(toward(v.spin, wantSpin, NOSEWHEEL_EASE * dt), -reach, reach);
    v.yaw = wrap(v.yaw + v.spin * dt);
    ground += (throttle * THRUST * (1 - n) - Math.sign(ground) * ROLL_DRAG - Math.sign(ground) * (piloted && input.forward < 0 && throttle === 0 ? BRAKES : 0)) * dt;
    if (Math.abs(ground) < 0.05 && throttle === 0) ground = 0;
    ground = Math.max(0, ground);
    // Off the runway: at the rotate speed with the nose up; or straight up in hover.
    const off = piloted && ((rotating && ground >= rotate && v.pitch <= -LIFTOFF_PITCH) || (n > 0.9 && input.lift > 0));
    v.speed = ground;
    v.lateral = 0;
    if (off) v.vy = n > 0.9 ? 1 : 1.5;
    else unset(v, 'vy');
    return;
  }
  // Wing-borne: flown like a real jet. A/D roll, the stick (mouse up and down) pulls the nose up or pushes it down
  // relative to the wings, so a turn is a bank and a pull; the camera only looks around. The fly-by-wire holds the
  // flight path with the stick centred, and eases the wings level (gently) with nothing held.
  const authority = clamp((airspeed - 15) / 50, 0.15, 1);
  const err = wrap(input.heading - v.yaw);
  const stick = dying ? 0 : piloted ? clamp((input.stick ?? 0) + (hover ? 0 : input.lift), -1, 1) : 0;
  const yaw0 = v.yaw;
  const q0 = attitudeQuat(v.yaw, v.pitch, v.roll);
  const f = rotate(q0, 0, 0, -1);
  let u = rotate(q0, 0, 1, 0);
  let r = rotate(q0, 1, 0, 0);
  // Roll about the nose: A/D at the roll rate, the wings levelling on their own when the pilot holds nothing (weaker
  // nose up or down, where "level" means less), a burning jet rolling as it goes down.
  const bank = Math.atan2(-r.y, u.y);
  const level = clamp(-bank * LEVEL_GAIN, -LEVEL_RATE, LEVEL_RATE) * (1 - Math.abs(f.y));
  const rollRate = dying ? 1 : piloted && input.side !== 0 ? input.side * ROLL_RATE * authority : !piloted || Math.abs(stick) < 0.15 ? level : 0;
  if (rollRate !== 0) {
    const c = Math.cos(rollRate * dt);
    const sn = Math.sin(rollRate * dt);
    const ru = { x: u.x * c + r.x * sn, y: u.y * c + r.y * sn, z: u.z * c + r.z * sn };
    r = { x: r.x * c - u.x * sn, y: r.y * c - u.y * sn, z: r.z * c - u.z * sn };
    u = ru;
  }
  const conv = { x: vel.x, y: vel.y, z: vel.z };
  // The angle of attack: the nose over the flight path, in the plane of the wings' lift (nose up positive).
  const sp0 = Math.max(1e-6, airspeed);
  const alpha = Math.atan2(-(conv.x * u.x + conv.y * u.y + conv.z * u.z) / sp0, (conv.x * f.x + conv.y * f.y + conv.z * f.z) / sp0);
  // What the wings can pull at this airspeed, and the pull the stick asks for: centred, just enough to hold the path
  // against gravity (fly-by-wire); pulled, up to all of it; pushed, down to half of it the other way.
  // (Up to the stall they carry their weight with the square of the airspeed; past it they pull harder, so a loop fits
  // under the ceiling.)
  const q = (airspeed / STALL_SPEED) ** 2;
  const reach = G * Math.min(MAX_G, q + Math.max(0, q - 1) * PULL_BOOST);
  // The lift's direction: square to the path, towards the wings' up.
  const d0 = airspeed > 1 ? { x: vel.x / airspeed, y: vel.y / airspeed, z: vel.z / airspeed } : f;
  const ud0 = u.x * d0.x + u.y * d0.y + u.z * d0.z;
  const lift0 = { x: u.x - d0.x * ud0, y: u.y - d0.y * ud0, z: u.z - d0.z * ud0 };
  const liftLength = Math.hypot(lift0.x, lift0.y, lift0.z);
  // Centred, the stick holds the path's climb or dive: in a bank that takes more pull (a level turn, so rolling alone
  // turns it gently), up to about three g past 70 degrees, where it fades to nothing at 90 (and holds it inverted).
  // Less what the thrust gives at this angle of attack.
  const flat = Math.max(1e-3, Math.hypot(d0.x, d0.z));
  const share = liftLength > 1e-6 ? lift0.y / liftLength / flat : 0;
  const trim = (Math.abs(share) > 0.35 ? (G * flat) / share : (G * flat * share) / 0.35 ** 2) - throttle * THRUST * Math.sin(alpha);
  // Under the ceiling the fly-by-wire bends a climb level, rather than flying into it nose high and stalling there.
  const ceiling = clamp((v.y - (AIR_CEILING - CEILING_EASE)) / CEILING_EASE, 0, 1) * Math.max(0, vel.y);
  const under = liftLength > 1e-6 ? (-ceiling * CEILING_GAIN * lift0.y) / liftLength : 0;
  const centred = trim + under;
  const pull = dying ? 0 : stick >= 0 ? centred + stick * Math.max(0, reach - centred) : centred + stick * Math.max(0, reach * 0.5 + centred);
  const wantAlpha = clamp(pull / (LIFT_GAIN * Math.max(30, airspeed)), ALPHA_MIN, ALPHA_MAX);
  {
    // Thrust along the nose, drag against the motion (and from the lift), gravity down.
    const lift = clamp(alpha * airspeed * LIFT_GAIN, -reach, reach);
    const drag = (THRUST / (spec.maxSpeed * spec.maxSpeed)) * airspeed + (Math.abs(lift) * INDUCED_DRAG) / sp0;
    conv.x += (f.x * throttle * THRUST - drag * conv.x) * dt;
    conv.y += (f.y * throttle * THRUST - drag * conv.y - G) * dt;
    conv.z += (f.z * throttle * THRUST - drag * conv.z) * dt;
    // Lift turns the path towards the nose.
    if (airspeed > 1 && liftLength > 1e-6) {
      conv.x += (lift0.x / liftLength) * lift * dt;
      conv.y += (lift0.y / liftLength) * lift * dt;
      conv.z += (lift0.z / liftLength) * lift * dt;
    }
  }
  // The new attitude: the wings where the roll left them, the nose on the new flight path plus the angle of attack,
  // which moves to what the stick asks at the elevators' rate (so the nose leads the path round a turn).
  const sp = Math.hypot(conv.x, conv.y, conv.z);
  let yawC = v.yaw;
  let pitchC = v.pitch;
  let rollC = v.roll;
  if (sp > 1) {
    const d = { x: conv.x / sp, y: conv.y / sp, z: conv.z / sp };
    const a0 = Math.atan2(-(d.x * u.x + d.y * u.y + d.z * u.z), d.x * f.x + d.y * f.y + d.z * f.z);
    const a1 = toward(a0, wantAlpha, ALPHA_RATE * authority * dt);
    const rd = r.x * d.x + r.y * d.y + r.z * d.z;
    let rx = r.x - d.x * rd;
    let ry = r.y - d.y * rd;
    let rz = r.z - d.z * rd;
    const rl = Math.hypot(rx, ry, rz) || 1;
    rx /= rl;
    ry /= rl;
    rz /= rl;
    // Up square to the path (right x forward), then tipped back by the angle of attack.
    const ux = ry * d.z - rz * d.y;
    const uy = rz * d.x - rx * d.z;
    const uz = rx * d.y - ry * d.x;
    const ca = Math.cos(a1);
    const sa = Math.sin(a1);
    const nf = { x: d.x * ca + ux * sa, y: d.y * ca + uy * sa, z: d.z * ca + uz * sa };
    const nu = { x: ux * ca - d.x * sa, y: uy * ca - d.y * sa, z: uz * ca - d.z * sa };
    ({ yaw: yawC, pitch: pitchC, roll: rollC } = attitudeFrom({ x: rx, y: ry, z: rz }, nu, nf));
  }
  {
    // The hover controller: the lift fan and nozzle hold height and take it where the stick says.
    const hov = { x: vel.x, y: vel.y, z: vel.z };
    const rx = Math.cos(v.yaw);
    const rz = -Math.sin(v.yaw);
    // Set for hover the stick moves it about; swinging aft, the fan and nozzle only hold it up while the wings speed up.
    const fwd = piloted && hover ? input.forward * (input.forward > 0 ? HOVER_FORWARD : HOVER_SIDE) : 0;
    const side = piloted && hover ? input.side * HOVER_SIDE : 0;
    const wx = hover ? fx * fwd + rx * side : conv.x;
    const wz = hover ? fz * fwd + rz * side : conv.z;
    const step = HOVER_ACCEL * dt;
    const dx = wx - hov.x;
    const dz = wz - hov.z;
    const d = Math.hypot(dx, dz);
    if (d > step) {
      hov.x += (dx / d) * step;
      hov.z += (dz / d) * step;
    } else {
      hov.x = wx;
      hov.z = wz;
    }
    const wy = dying ? -14 : piloted ? (input.lift > 0 ? input.lift * spec.climb : Math.max(input.lift * spec.descend, -Math.max(FLARE_MIN, agl * FLARE))) : -4;
    hov.y = toward(hov.y, wy, CLIMB_ACCEL * dt);
    if (n === 0) {
      // All on the wings: the attitude is the one just worked out.
      v.yaw = yawC;
      v.pitch = pitchC;
      v.roll = rollC;
      v.spin = clamp(wrap(yawC - yaw0) / dt, -SPIN_LIMIT, SPIN_LIMIT);
    } else {
      // Part in hover: level and nose to the camera in hover, blended with the wings' attitude by the nozzle.
      const hoverPitch = !hover ? pitchC : piloted ? input.forward * spec.maxPitch : 0;
      const hoverRoll = !hover ? rollC : piloted ? input.side * spec.maxRoll : 0;
      const spinConv = clamp(wrap(yawC - yaw0) / dt, -SPIN_LIMIT, SPIN_LIMIT);
      const spinHover = !hover ? spinConv : piloted ? clamp(err * 2.5, -spec.yawRate, spec.yawRate) : 0;
      v.roll = blendAngle(rollC, toward(v.roll, hoverRoll, spec.tiltRate * dt), n);
      v.pitch = blendAngle(pitchC, toward(v.pitch, hoverPitch, spec.tiltRate * dt), n);
      v.spin = toward(v.spin, spinConv * (1 - n) + spinHover * n, 4 * dt);
      v.yaw = wrap(v.yaw + v.spin * dt);
    }
    vel.x = conv.x * (1 - n) + hov.x * n;
    vel.y = conv.y * (1 - n) + hov.y * n;
    vel.z = conv.z * (1 - n) + hov.z * n;
  }
  setVelocity(v, vel.x, vel.y, vel.z, true);
}

/** From `a` toward `b` by `t` (0..1), the short way round. */
const blendAngle = (a: number, b: number, t: number): number => wrap(a + wrap(b - a) * t);

/**
 * Yaw, pitch (nose down positive) and roll (roof right positive) for a body with these world axes (right, up and
 * forward, unit and square to each other): the inverse of attitudeQuat, as THREE's 'YXZ' Euler from a rotation matrix.
 */
export function attitudeFrom(r: { x: number; y: number; z: number }, u: { x: number; y: number; z: number }, f: { x: number; y: number; z: number }): { yaw: number; pitch: number; roll: number } {
  // The matrix's columns are right, up and back (-forward).
  const m23 = -f.y;
  const ex = Math.asin(clamp(-m23, -1, 1));
  if (Math.abs(m23) < 0.9999999) return { yaw: Math.atan2(-f.x, -f.z), pitch: -ex, roll: -Math.atan2(r.y, u.y) };
  return { yaw: Math.atan2(-r.z, r.x), pitch: -ex, roll: 0 };
}

/** Out at the edge of the airspace, near a backdrop coast or at the ceiling: the move outward stops there, and it slides along. */
function keepInAirspace(v: VehicleState, airspace: readonly Bounds[], dt: number, keepSpeed: boolean): void {
  const vel = airVelocity(v);
  let out = false;
  // Each edge it's past: how far past the soft edge (m, positive outward) and the unit direction outward. The airspace's
  // edge, and the nearest far land's coast.
  const edges: { past: number; hard: number; nx: number; nz: number }[] = [];
  const side = (past: number, nx: number, nz: number, hard = AIRSPACE_HARD) => {
    if (past > 0) edges.push({ past, hard, nx, nz });
  };
  // Past the airspace's rectangles (the sea's: its walls stand about AIRSPACE_MARGIN past the outermost lands), by how
  // far and which way out. (Since Miami, one box round every land would take in kilometres with no sea under them.)
  const past = pastRects(airspace, v.x, v.z);
  side(past.past, past.nx, past.nz);
  const far = farLandEdge(v.x, v.z);
  if (far) side(FAR_LAND_SOFT - far.off, far.nx, far.nz, FAR_LAND_SOFT - FAR_LAND_STOP);
  if (keepSpeed) {
    // A jet on its wings can't stop in the air: the edge turns it back instead, at the same speed (its nose follows
    // the path round), harder the further out it is, and along the edge by the hard limit.
    let nx = 0;
    let nz = 0;
    let deep = 0;
    for (const e of edges) {
      if (vel.x * e.nx + vel.z * e.nz <= 0) continue;
      nx += e.nx;
      nz += e.nz;
      deep = Math.max(deep, e.past / e.hard);
    }
    const h = Math.hypot(vel.x, vel.z);
    if ((nx || nz) && h > 1) {
      const nl = Math.hypot(nx, nz);
      nx /= nl;
      nz /= nl;
      // Turn towards whichever way along the edge it's already going (right if straight at it).
      const right = vel.x * -nz + vel.z * nx >= 0;
      const tx = right ? -nz : nz;
      const tz = right ? nx : -nx;
      const ang = Math.atan2(vel.x * tz - vel.z * tx, vel.x * tx + vel.z * tz);
      const turn = deep >= 1 ? Math.abs(ang) : Math.min(Math.abs(ang), (EDGE_TURN + EDGE_TURN * 2 * deep) * dt);
      const a = Math.sign(ang) * turn;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const x = vel.x * c - vel.z * sn;
      vel.z = vel.x * sn + vel.z * c;
      vel.x = x;
      out = true;
    }
  } else {
    for (const e of edges) {
      const outward = vel.x * e.nx + vel.z * e.nz;
      if (outward <= 0) continue;
      const keep = e.past >= e.hard ? 0 : Math.max(0, outward - AIRSPACE_PUSH * dt);
      const cut = outward - keep;
      vel.x -= e.nx * cut;
      vel.z -= e.nz * cut;
      out = true;
    }
  }
  if (v.y > AIR_CEILING && vel.y > 0) {
    vel.y = 0;
    out = true;
  }
  if (out) setVelocity(v, vel.x, vel.y, vel.z, airborne(v));
}

/** Moves an aircraft by its velocity: walls, rotor strikes, landings, crashes and ditching. */
function move(v: VehicleState, spec: AircraftSpec, dt: number, physics: PhysicsWorld | undefined, hooks: VehicleHooks | undefined, dying: boolean): void {
  const vel = airVelocity(v);
  let dx = vel.x * dt;
  let dy = vel.y * dt;
  let dz = vel.z * dt;
  if (!airborne(v) && dx * dx + dz * dz < 1e-10) {
    // Parked: it stays on whatever it stands on.
    return;
  }
  const q = attitudeQuat(v.yaw, v.pitch, v.roll);
  if (physics && dx * dx + dy * dy + dz * dz > 1e-10) {
    const half = { x: spec.halfWidth, y: spec.halfHeight, z: spec.halfLength };
    // Into a wall, a roof's edge or another vehicle: stop against it, a little bounce, and the impact for damage.
    const hit = physics.sweepAir(v.id, half, v.x, v.y + spec.centre, v.z, q, dx, dy, dz);
    if (hit) {
      const into = -(vel.x * hit.nx + vel.y * hit.ny + vel.z * hit.nz);
      const f = Math.max(0, hit.fraction - 0.02);
      dx *= f;
      dy *= f;
      dz *= f;
      if (into > 0) {
        vel.x += hit.nx * into * 1.25;
        vel.y += hit.ny * into * 1.25;
        vel.z += hit.nz * into * 1.25;
        // Landing on a car or a roof's lip from above is a landing (the floor check below takes it); otherwise a crash.
        if (!(hit.ny > 0.7 && into < spec.safeLanding) && into > AIR_SCRAPE) hooks?.crash?.(v, dying ? Math.max(into, 30) : into, hit.nx, hit.nz, { x: v.x - hit.nx * spec.halfWidth, z: v.z - hit.nz * spec.halfWidth, impulse: into * spec.mass });
      }
      setVelocity(v, vel.x, vel.y, vel.z, airborne(v));
    }
  }
  v.x += dx;
  v.z += dz;
  const next = v.y + dy;
  // The ground (or a roof, a deck, the sea) under it.
  const floor = floorUnder(v, physics, Math.max(4, -dy + 3));
  if (next <= floor.y + 1e-3) {
    v.y = floor.y;
    if (airborne(v) || floor.water) touchdown(v, spec, vel, floor.water, hooks, dying);
  } else {
    v.y = next;
    // Rolled off the end of something: it's in the air.
    if (!airborne(v)) v.vy = 0;
  }
  // The rotor disc in a wall or a tree of lamp posts: a rotor strike, the end of most helicopters.
  if (physics && spec.kind === 'heli' && v.steer > 0.3 && airborne(v)) {
    const r = spec.rotorRadius * 0.92;
    const up = { x: 0, y: spec.rotorY - spec.centre, z: 0 };
    // The disc's centre: up the mast from the box centre, tilted with the body (small angles).
    const cx = v.x + Math.sin(v.roll) * Math.cos(v.yaw) * up.y - Math.sin(v.pitch) * Math.sin(v.yaw) * up.y;
    const cz = v.z - Math.sin(v.roll) * Math.sin(v.yaw) * up.y - Math.sin(v.pitch) * Math.cos(v.yaw) * up.y;
    if (physics.airBlocked(v.id, { x: r * 0.72, y: 0.12, z: r * 0.72 }, cx, v.y + spec.rotorY, cz, q)) {
      const h = Math.hypot(vel.x, vel.z) || 1;
      setVelocity(v, (-vel.x / h) * ROTOR_BOUNCE, Math.min(vel.y, 0), (-vel.z / h) * ROTOR_BOUNCE, true);
      hooks?.crash?.(v, ROTOR_STRIKE + spec.safeLanding, vel.x / h, vel.z / h, { x: cx, z: cz, impulse: ROTOR_STRIKE * spec.mass });
    }
  }
}

/** Coming down onto the floor: a landing, a heavy landing, a crash, or a ditching in the sea. */
function touchdown(v: VehicleState, spec: AircraftSpec, vel: { x: number; y: number; z: number }, water: boolean, hooks: VehicleHooks | undefined, dying: boolean): void {
  const down = Math.max(0, -vel.y);
  const across = Math.hypot(vel.x, vel.z);
  const jet = spec.kind === 'jet';
  const gear = !jet || !gearUp(v);
  // How hard it hit: the sink rate, plus the ground speed when it can't roll (skids, the sea, a jet's belly), plus a
  // wing or the disc in the ground when banked over.
  const tilt = Math.abs(v.roll) > 0.4 || v.pitch > 0.3 || v.pitch < -0.5;
  let incoming = down;
  if (!jet || !gear || water) incoming = Math.max(incoming, across * (water ? 0.7 : jet ? 0.45 : 0.55));
  if (tilt) incoming += 8;
  if (dying) incoming = Math.max(incoming, 30);
  // Into the sea it is marked sinking before the impact is reported, so the server takes it as a ditching (a splash,
  // no fire and no blast) rather than a crash.
  if (water) v.sinking = true;
  if (incoming > spec.safeLanding || water) hooks?.crash?.(v, Math.max(incoming, water ? spec.safeLanding + 6 : 0), 0, 0, { x: v.x, z: v.z, impulse: incoming * spec.mass });
  if (water) {
    // Ditched: the engine drowns and it settles into the bay.
    v.steer = 0;
    setVelocity(v, vel.x * 0.3, 0, vel.z * 0.3, true);
    return;
  }
  // On the ground: skids and the jet's belly scrape to a stop; the jet on its gear rolls on.
  // The jet lands on its main wheels nose up and lowers the nose onto the runway as it rolls (flyJet's derotation).
  v.pitch = jet ? (gear ? clamp(v.pitch, -ROTATE_PITCH, 0) : 0) : v.pitch * 0.5;
  v.roll *= 0.5;
  if (jet && gear) {
    const s = Math.sin(v.yaw);
    const c = Math.cos(v.yaw);
    const forward = Math.max(0, -s * vel.x - c * vel.z);
    setVelocity(v, -s * forward, 0, -c * forward, false);
  } else setVelocity(v, vel.x * 0.4, 0, vel.z * 0.4, false);
}

/** A wreck falling out of the sky: ballistic, down onto whatever is under it, or into the sea. */
function fallWreck(v: VehicleState, dt: number, physics: PhysicsWorld | undefined): void {
  const vel = airVelocity(v);
  vel.y -= G * dt;
  v.x += vel.x * dt;
  v.z += vel.z * dt;
  const next = v.y + vel.y * dt;
  const floor = floorUnder(v, physics, Math.max(4, -vel.y * dt + 3));
  v.roll = toward(v.roll, 0.5, 0.8 * dt);
  if (next <= floor.y) {
    v.y = floor.y;
    if (floor.water) {
      v.sinking = true;
      setVelocity(v, vel.x * 0.2, 0, vel.z * 0.2, true);
    } else setVelocity(v, 0, 0, 0, false);
  } else {
    v.y = next;
    setVelocity(v, vel.x, vel.y, vel.z, true);
  }
  snapAircraft(v);
  if (physics) physics.placeBoxAt(v.id, v.x, v.y + aircraftSpec(v).centre, v.z, attitudeQuat(v.yaw, v.pitch, v.roll));
}

/** Ditched: drifting to a stop as it goes down. The server clears it once it's gone. */
function sink(v: VehicleState, dt: number, physics: PhysicsWorld | undefined): void {
  const vel = airVelocity(v);
  const k = Math.max(0, 1 - 1.5 * dt);
  v.x += vel.x * dt;
  v.z += vel.z * dt;
  const floor = Math.max(WATER_LEVEL - SINK_DEPTH, physics ? physics.carGround(v.x, v.z).y : -Infinity);
  // Afloat while it fills, then going down.
  const rate = v.y > WATER_LEVEL - SETTLE_DEPTH ? SETTLE_RATE : SINK_RATE;
  v.y = Math.fround(Math.max(floor, Math.min(v.y, v.y - rate * dt)));
  v.steer = 0;
  // Leaning over the way it was already rolled (to the right if level).
  v.roll = toward(v.roll, v.roll < 0 ? -SINK_ROLL : SINK_ROLL, SINK_LEAN_RATE * dt);
  v.pitch = toward(v.pitch, SINK_PITCH, SINK_LEAN_RATE * dt);
  setVelocity(v, vel.x * k, v.y > floor ? -rate : 0, vel.z * k, true);
  snapAircraft(v);
  if (physics) physics.placeBoxAt(v.id, v.x, v.y + aircraftSpec(v).centre, v.z, attitudeQuat(v.yaw, v.pitch, v.roll));
}

/** Flooded to the middle of the cabin: the crew get out and swim for it. */
export const aircraftSubmerged = (v: VehicleState): boolean => !!v.sinking && v.y + aircraftSpec(v).centre < WATER_LEVEL;

/** Distance (m) from (x, z) to the body's footprint. */
export function aircraftDistance(v: VehicleState, x: number, z: number): number {
  const spec = aircraftSpec(v);
  const dx = x - v.x;
  const dz = z - v.z;
  const c = Math.cos(v.yaw);
  const s = Math.sin(v.yaw);
  const right = Math.abs(dx * c - dz * s) - spec.halfWidth;
  const back = Math.abs(dx * s + dz * c) - spec.halfLength;
  return Math.hypot(Math.max(0, right), Math.max(0, back));
}

/** Where the pilot steps out: off the left side (ahead of the jet's wing, by the cockpit ladder). */
export function aircraftExit(v: VehicleState): { x: number; y: number; z: number } {
  const spec = aircraftSpec(v);
  const rx = Math.cos(v.yaw);
  const rz = -Math.sin(v.yaw);
  const fx = -Math.sin(v.yaw);
  const fz = -Math.cos(v.yaw);
  const side = spec.halfWidth + spec.exitSide;
  const ahead = spec.kind === 'jet' ? spec.halfLength * 0.55 : spec.halfLength * 0.2;
  return { x: v.x - rx * side + fx * ahead, y: v.y, z: v.z - rz * side + fz * ahead };
}

/** The pilot's controls from an input sample (see the file comment for the keys). */
export function flyInput(input: { moveX: number; moveZ: number; yaw: number; pitch?: number; stick?: number; buttons: number }, buttons: { rise: number; dive: number; nozzle: number; gear: number }): FlyInput {
  return {
    forward: clamp(-input.moveZ, -1, 1),
    side: clamp(input.moveX, -1, 1),
    lift: (input.buttons & buttons.rise ? 1 : 0) - (input.buttons & buttons.dive ? 1 : 0),
    heading: input.yaw,
    aim: input.pitch ?? 0,
    stick: input.stick ?? 0,
    nozzle: (input.buttons & buttons.nozzle) !== 0,
    gear: (input.buttons & buttons.gear) !== 0,
  };
}

/**
 * An aircraft's gun (the pilot's trigger): hitscan rounds like a carbine's, from a muzzle on the airframe. The Apache's
 * 30 mm chin turret swings to the camera's aim within its arc; the F-35B's 25 mm cannon fires along the nose (the HUD
 * draws its pipper there). The Black Hawk's pilot has none: its guns are the door gunners' (door-guns.ts).
 */
export interface AircraftGun {
  weapon: WeaponDef;
  /** Muzzle offset in the body frame (m): right, up over the origin, forward. */
  muzzle: { right: number; up: number; forward: number };
  /** Aims with the camera within `arc` (rad) of the nose, and between `low` and `high` (rad, up positive) of level. */
  turret: boolean;
  arc: number;
  low: number;
  high: number;
  /** Half-angle of the rounds' scatter (rad). */
  spread: number;
}

const APACHE_GUN: AircraftGun = {
  weapon: { name: 'chain gun', kind: 'gun', damage: 34, headshot: 1, interval: 3, magazine: 0, reloadTicks: 0, range: 420 },
  muzzle: { right: 0, up: 0.95, forward: 4.7 },
  turret: true,
  arc: 1.9,
  low: -1.05,
  high: 0.19,
  spread: 0.006,
};

const F35_GUN: AircraftGun = {
  weapon: { name: 'cannon', kind: 'gun', damage: 30, headshot: 1, interval: 2, magazine: 0, reloadTicks: 0, range: 520 },
  muzzle: { right: -0.9, up: 2.7, forward: 3.6 },
  turret: false,
  arc: 0,
  low: 0,
  high: 0,
  spread: 0.004,
};

export const aircraftGun = (v: Pick<VehicleState, 'model'>): AircraftGun | null => (v.model === VehicleModel.Apache ? APACHE_GUN : v.model === VehicleModel.F35B ? F35_GUN : null);

/**
 * The ray a round leaves an aircraft's gun along, for a camera aim of `yaw`, `pitch`. `jitter` is two numbers in
 * -1..1 (a seeded scatter). Pure, so the client draws the same pipper the server shoots along.
 */
export function aircraftGunRay(v: Pick<VehicleState, 'x' | 'y' | 'z' | 'yaw' | 'pitch' | 'roll' | 'model'>, gun: AircraftGun, yaw: number, pitch: number, jitter: readonly [number, number] = [0, 0]): Ray {
  const q = attitudeQuat(v.yaw, v.pitch, v.roll);
  const m = rotate(q, gun.muzzle.right, gun.muzzle.up, -gun.muzzle.forward);
  let dirYaw: number;
  let dirPitch: number;
  if (gun.turret) {
    // The turret swings within its arc of the nose and its limits up and down (from level; the body's pitch is small).
    const off = clamp(wrap(yaw - v.yaw), -gun.arc, gun.arc);
    dirYaw = v.yaw + off;
    dirPitch = clamp(pitch, gun.low, gun.high);
  } else {
    dirYaw = v.yaw;
    dirPitch = -v.pitch;
  }
  dirYaw += jitter[0] * gun.spread;
  dirPitch += jitter[1] * gun.spread;
  const d = noseVector(dirYaw, -dirPitch);
  return { ox: v.x + m.x, oy: v.y + m.y, oz: v.z + m.z, dx: d.x, dy: d.y, dz: d.z };
}

/** Rotates the body-frame vector (x right, y up, z back) by `q` (an attitudeQuat). */
export function rotate(q: { x: number; y: number; z: number; w: number }, x: number, y: number, z: number): { x: number; y: number; z: number } {
  // v' = q v q*, expanded.
  const ix = q.w * x + q.y * z - q.z * y;
  const iy = q.w * y + q.z * x - q.x * z;
  const iz = q.w * z + q.x * y - q.y * x;
  const iw = -q.x * x - q.y * y - q.z * z;
  return { x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y, y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z, z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x };
}

/**
 * An aircraft's rockets or missiles (the pilot's right mouse button): rockets.ts projectiles of a faster kind, fired
 * in turn from each station toward the camera's aim within `cone` (rad) of the nose.
 */
export interface AircraftLauncher {
  kind: number;
  /** Ticks between shots. */
  interval: number;
  /** Stations in the body frame (m): right, up over the origin, forward. */
  stations: readonly { right: number; up: number; forward: number }[];
  cone: number;
}

const APACHE_ROCKETS: AircraftLauncher = {
  kind: RocketKind.Hydra,
  interval: 6,
  // The two pods under the stub wings.
  stations: [{ right: -2.2, up: 1.35, forward: 1.6 }, { right: 2.2, up: 1.35, forward: 1.6 }],
  cone: 0.3,
};

const F35_MISSILES: AircraftLauncher = {
  kind: RocketKind.Missile,
  interval: 15,
  // The weapon bays either side of the belly.
  stations: [{ right: -1.1, up: 0.75, forward: 1 }, { right: 1.1, up: 0.75, forward: 1 }],
  cone: 0.2,
};

/**
 * The Black Hawk's Hellfires: a four-round rack (two by two) under each stub wing's outboard pylon, where an armed
 * Black Hawk carries them in place of the fuel tanks. Homing missiles like the F-35B's: hold the aim on a target about
 * a second to lock it. Stations are the missiles' noses (the client draws the racks and missiles from the same numbers).
 */
export const BLACK_HAWK_MISSILES: AircraftLauncher = {
  kind: RocketKind.Missile,
  interval: 15,
  // Left and right in turn: the outer missiles of the top row, the inner ones, then the bottom row's.
  stations: [
    { right: -3.26, up: 1.74, forward: 3.55 },
    { right: 3.26, up: 1.74, forward: 3.55 },
    { right: -2.92, up: 1.74, forward: 3.55 },
    { right: 2.92, up: 1.74, forward: 3.55 },
    { right: -3.26, up: 1.5, forward: 3.55 },
    { right: 3.26, up: 1.5, forward: 3.55 },
    { right: -2.92, up: 1.5, forward: 3.55 },
    { right: 2.92, up: 1.5, forward: 3.55 },
  ],
  cone: 0.2,
};

const LAUNCHERS: Record<number, AircraftLauncher> = {
  [VehicleModel.Apache]: APACHE_ROCKETS,
  [VehicleModel.F35B]: F35_MISSILES,
  [VehicleModel.BlackHawk]: BLACK_HAWK_MISSILES,
};

export const aircraftLauncher = (v: Pick<VehicleState, 'model'>): AircraftLauncher | null => LAUNCHERS[v.model ?? -1] ?? null;

/** Where the `shot`-th rocket leaves and which way it flies, for a camera aim of `yaw`, `pitch`. Pure. */
export function aircraftLaunch(v: Pick<VehicleState, 'x' | 'y' | 'z' | 'yaw' | 'pitch' | 'roll'>, launcher: AircraftLauncher, yaw: number, pitch: number, shot: number): Ray {
  const q = attitudeQuat(v.yaw, v.pitch, v.roll);
  const s = launcher.stations[shot % launcher.stations.length]!;
  const m = rotate(q, s.right, s.up, -s.forward);
  // Toward the aim, but no further off the nose than the cone (the body's own pitch is nose-down positive).
  const dirYaw = v.yaw + clamp(wrap(yaw - v.yaw), -launcher.cone, launcher.cone);
  const dirPitch = -v.pitch + clamp(pitch + v.pitch, -launcher.cone * 2, launcher.cone);
  const d = noseVector(dirYaw, -dirPitch);
  return { ox: v.x + m.x, oy: v.y + m.y, oz: v.z + m.z, dx: d.x, dy: d.y, dz: d.z };
}
