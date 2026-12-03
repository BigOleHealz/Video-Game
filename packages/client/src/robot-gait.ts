import { ROBOT_BODY } from '@game/shared';

/**
 * The robot dog's legs (shared robot.ts): a machine's trot, not an animal's walk. The server decides where the robot
 * is and which way its body faces; this lays a gait on top of that motion, on the client alone (seeded by nothing,
 * so everyone sees the same thing from the same motion).
 *
 * How real legged robots walk, and so how this one does:
 * - A trot: the legs go in diagonal pairs (front left with hind right, front right with hind left), one pair swinging
 *   while the other stands, with a short moment on all four in between. The rhythm quickens as it speeds up.
 * - Each foot is planted on the ground and stays exactly where it was put while it bears weight (no sliding), then
 *   lifts straight up, swings across fast and flat, and is set down hard where the controller wants it next: the
 *   hip's spot as the robot will stand at touchdown, plus half a stance's travel (Raibert's foot placement), on the
 *   ground found there (stairs, kerbs, rubble).
 * - The body is held level and steady, at a set height over the feet, tilting only to follow the ground under them
 *   (up stairs, across a slope), with a slight firm dip as each pair lands.
 * - Stopping or turning on the spot, it doesn't freeze with its legs askew: any foot left off its spot is put back
 *   with a short corrective step or two, by pairs, then it stands square and still.
 */

/** A point. */
export interface P3 {
  x: number;
  y: number;
  z: number;
}

/** What the gait reads each frame. */
export interface GaitFrame {
  /** Where the robot stands (its feet's level, from the server or the prediction) and which way its body faces. */
  x: number;
  y: number;
  z: number;
  heading: number;
  /** Its velocity across the ground (m/s). */
  vx: number;
  vz: number;
  dt: number;
  /** 0 folded down sitting, 1 standing. */
  stand: number;
  /** The floor's height at (x, z), looking near height `near`. */
  ground: (x: number, z: number, near: number) => number;
}

/** The body's pose as drawn: its middle and its attitude (yaw like the game's: 0 faces -z). */
export interface BodyPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
}

/** Legs in order: front left, front right, hind left, hind right. Pairs: 0 with 3, 1 with 2. */
export const LEGS = [
  { x: -1, z: -1 },
  { x: 1, z: -1 },
  { x: -1, z: 1 },
  { x: 1, z: 1 },
] as const;
const PAIR = [0, 1, 1, 0] as const;

/** Of a cycle, the share each pair spends swinging (the rest standing): just under half, for a moment on all four. */
export const SWING_SHARE = 0.42;
/** A cycle's length (s): longer walking, quicker trotting. */
const CYCLE_SLOW = 0.4;
const CYCLE_FAST = 0.32;
/** How high a foot lifts over the higher of where it left and where it lands (m). */
export const CLEARANCE = 0.1;
/** A foot this far off its spot (m) wants a step even standing still. */
const SETTLE = 0.06;
/** The furthest a foot is placed from its spot (m): the legs' reach. */
const REACH = 0.3;
/** The feet stand this far outside the legs' line (m): splayed a touch, for a steady stance. */
const STANCE_OUT = 0.015;
/** A jump in position bigger than this (m) puts the feet straight back under it (a teleport, a respawn). */
const TELEPORT = 2;
/** How stiffly the body holds its height and tilt (1/s², and critically damped). */
const BODY_STIFF = 260;

interface Foot extends P3 {
  from: P3;
  to: P3;
  swinging: boolean;
  /** Its swing's start in the cycle (0 or 0.5). */
  start: number;
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp01 = (t: number): number => Math.max(0, Math.min(1, t));
/** Smootherstep: no speed at either end, so a swing starts and ends crisply without a jolt. */
const smoother = (t: number): number => {
  const u = clamp01(t);
  return u * u * u * (u * (u * 6 - 15) + 10);
};

/** A foot's swing at `s` (0..1) from `from` to `to`: straight up, across flat and fast, then set straight down. */
export function swingPoint(from: P3, to: P3, s: number, out: P3): P3 {
  const top = Math.max(from.y, to.y) + CLEARANCE;
  const u = smoother((s - 0.14) / 0.7);
  out.x = from.x + (to.x - from.x) * u;
  out.z = from.z + (to.z - from.z) * u;
  if (s < 0.22) {
    const k = s / 0.22;
    out.y = from.y + (top - from.y) * (1 - (1 - k) * (1 - k));
  } else if (s < 0.74) out.y = top;
  else {
    // Down hard: it speeds up into the ground (a robot puts its foot down, it doesn't feel for it).
    const k = clamp01((s - 0.74) / 0.26);
    out.y = top + (to.y - top) * k * k;
  }
  return out;
}

/** The world spot under hip `leg` for a body at (x, z) facing `heading`, with the feet `out` from the hips. */
export function footSpot(leg: number, x: number, z: number, heading: number): { x: number; z: number } {
  const l = LEGS[leg]!;
  const lx = l.x * (ROBOT_BODY.legX + STANCE_OUT);
  const lz = l.z * ROBOT_BODY.hipZ;
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  // Local right is (cos, -sin) and back is (sin, cos) for this yaw.
  return { x: x + c * lx + s * lz, z: z - s * lx + c * lz };
}

export class RobotGait {
  readonly feet: Foot[];
  /** Where in the cycle (0..1). Pair 0 swings from 0, pair 1 from 0.5. */
  phase = 0;
  readonly body: BodyPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };
  private bodyVy = 0;
  private pitchV = 0;
  private rollV = 0;
  private last: { x: number; z: number; heading: number; vx: number; vz: number } | null = null;
  private yawRate = 0;
  private wasBusy = false;
  /** A pair that just landed (for a footfall sound, and the body's dip), by leg; cleared each update. */
  readonly landed: number[] = [];
  /** Footfalls so far (tests). */
  steps = 0;
  private scratch: P3 = { x: 0, y: 0, z: 0 };

  constructor() {
    this.feet = LEGS.map(() => ({ x: 0, y: 0, z: 0, from: { x: 0, y: 0, z: 0 }, to: { x: 0, y: 0, z: 0 }, swinging: false, start: 0 }));
  }

  /** Puts every foot on its spot under the robot, standing square (a new robot, or after a jump in position). */
  reset(f: GaitFrame): void {
    for (let i = 0; i < 4; i++) {
      const spot = footSpot(i, f.x, f.z, f.heading);
      const foot = this.feet[i]!;
      foot.x = spot.x;
      foot.z = spot.z;
      foot.y = f.ground(spot.x, spot.z, f.y);
      foot.swinging = false;
    }
    this.last = { x: f.x, z: f.z, heading: f.heading, vx: f.vx, vz: f.vz };
    this.body.x = f.x;
    this.body.z = f.z;
    this.body.yaw = f.heading;
    this.body.y = f.y + ROBOT_BODY.sit + (ROBOT_BODY.stand - ROBOT_BODY.sit) * f.stand;
    this.body.pitch = this.body.roll = 0;
    this.bodyVy = this.pitchV = this.rollV = 0;
    this.yawRate = 0;
  }

  /** Whether any foot is in the air. */
  get stepping(): boolean {
    return this.feet.some((f) => f.swinging);
  }

  /** One frame. */
  update(f: GaitFrame): void {
    this.landed.length = 0;
    if (!this.last || Math.hypot(f.x - this.last.x, f.z - this.last.z) > TELEPORT) this.reset(f);
    const last = this.last!;
    const dt = Math.max(1e-4, f.dt);
    this.yawRate += (wrap(f.heading - last.heading) / dt - this.yawRate) * Math.min(1, dt * 20);
    const ax = (f.vx - last.vx) / dt;
    const az = (f.vz - last.vz) / dt;
    this.last = { x: f.x, z: f.z, heading: f.heading, vx: f.vx, vz: f.vz };
    const speed = Math.hypot(f.vx, f.vz);
    const cycle = CYCLE_SLOW + (CYCLE_FAST - CYCLE_SLOW) * clamp01(speed / 2.6);
    const standing = f.stand > 0.98;
    // Busy: moving, turning, or a foot left off its spot. Otherwise it stands square and still.
    const moving = speed > 0.06 || Math.abs(this.yawRate) > 0.12;
    let off = false;
    for (let i = 0; i < 4 && !moving; i++) {
      const spot = footSpot(i, f.x, f.z, f.heading);
      const foot = this.feet[i]!;
      if (!foot.swinging && Math.hypot(foot.x - spot.x, foot.z - spot.z) > SETTLE) off = true;
    }
    const busy = standing && (moving || off);
    // Setting off from standing still: the next pair goes at once, not after waiting out the rest of a cycle.
    if (busy && !this.wasBusy && !this.stepping) this.phase = this.phase < 0.5 ? 0.5 - 1e-6 : 1 - 1e-6;
    this.wasBusy = busy;
    if (busy || this.stepping) {
      const before = this.phase;
      this.phase = (this.phase + Math.min(0.45, dt / cycle)) % 1;
      // A pair's window opening: lift it, if it has anywhere to go.
      for (const start of [0, 0.5]) {
        const crossed = (this.phase - start + 1) % 1 < (before - start + 1) % 1;
        if (!crossed || !busy) continue;
        const pair = start === 0 ? 0 : 1;
        for (let i = 0; i < 4; i++) {
          if (PAIR[i] !== pair) continue;
          const foot = this.feet[i]!;
          if (foot.swinging) continue;
          const spot = footSpot(i, f.x, f.z, f.heading);
          const needed = moving || Math.hypot(foot.x - spot.x, foot.z - spot.z) > SETTLE * 0.5;
          if (!needed) continue;
          foot.swinging = true;
          foot.start = start;
          foot.from.x = foot.x;
          foot.from.y = foot.y;
          foot.from.z = foot.z;
          this.target(i, foot, f, 0, cycle);
        }
      }
      for (let i = 0; i < 4; i++) {
        const foot = this.feet[i]!;
        if (!foot.swinging) continue;
        let s = (this.phase - foot.start + 1) % 1 / SWING_SHARE;
        if (s >= 1) {
          // Down: planted, and it stays exactly there until it lifts again.
          foot.swinging = false;
          foot.x = foot.to.x;
          foot.y = foot.to.y;
          foot.z = foot.to.z;
          this.landed.push(i);
          this.steps++;
          continue;
        }
        s = Math.max(0, s);
        // Still early in the swing: aim at where the robot will be, as its speed and turn change.
        if (s < 0.6) this.target(i, foot, f, s, cycle);
        swingPoint(foot.from, foot.to, s, foot);
      }
    }
    this.carry(f, ax, az, dt);
  }

  /** Where foot `i` is to land: its spot as the robot will stand at touchdown, plus half a stance's travel. */
  private target(i: number, foot: Foot, f: GaitFrame, s: number, cycle: number): void {
    const left = (1 - s) * SWING_SHARE * cycle;
    const stance = (1 - SWING_SHARE) * cycle;
    const heading = f.heading + this.yawRate * (left + stance * 0.5);
    const spot = footSpot(i, f.x + f.vx * left, f.z + f.vz * left, heading);
    let dx = f.vx * stance * 0.5;
    let dz = f.vz * stance * 0.5;
    const reach = Math.hypot(dx, dz);
    if (reach > REACH) {
      dx *= REACH / reach;
      dz *= REACH / reach;
    }
    foot.to.x = spot.x + dx;
    foot.to.z = spot.z + dz;
    foot.to.y = f.ground(foot.to.x, foot.to.z, f.y);
  }

  /** The body: held level and steady over the feet, tilted to the ground they stand on, dipping as a pair lands. */
  private carry(f: GaitFrame, ax: number, az: number, dt: number): void {
    const b = this.body;
    b.x = f.x;
    b.z = f.z;
    b.yaw = f.heading;
    // The ground under the legs: where each foot stands, or is going to.
    const g = this.feet.map((foot) => (foot.swinging ? foot.to.y : foot.y));
    const front = (g[0]! + g[1]!) / 2;
    const hind = (g[2]! + g[3]!) / 2;
    const left = (g[0]! + g[2]!) / 2;
    const right = (g[1]! + g[3]!) / 2;
    const floor = (front + hind) / 2;
    const height = ROBOT_BODY.sit + (ROBOT_BODY.stand - ROBOT_BODY.sit) * f.stand;
    // A firm lean against a hard start or stop (nose up speeding up, down braking), nothing more.
    const c = Math.cos(f.heading);
    const s = Math.sin(f.heading);
    const accelFwd = -(s * ax + c * az);
    const pitch = Math.max(-0.35, Math.min(0.35, Math.atan2(front - hind, ROBOT_BODY.hipZ * 2))) + Math.max(-0.04, Math.min(0.04, accelFwd * 0.006));
    const roll = Math.max(-0.2, Math.min(0.2, Math.atan2(right - left, ROBOT_BODY.legX * 2)));
    if (this.landed.length && f.stand > 0.98) this.bodyVy -= 0.09;
    const damp = 2 * Math.sqrt(BODY_STIFF);
    const k = Math.min(dt, 1 / 30);
    this.bodyVy += ((floor + height - b.y) * BODY_STIFF - this.bodyVy * damp) * k;
    b.y += this.bodyVy * k;
    this.pitchV += ((pitch - b.pitch) * BODY_STIFF - this.pitchV * damp) * k;
    b.pitch += this.pitchV * k;
    this.rollV += ((roll - b.roll) * BODY_STIFF - this.rollV * damp) * k;
    b.roll += this.rollV * k;
    // Never lower than its legs allow, nor floating off them: within reach of the feet.
    b.y = Math.max(floor + ROBOT_BODY.sit * 0.8, Math.min(floor + ROBOT_BODY.stand + 0.06, b.y));
  }
}

/**
 * A two-bone leg's joint angles in its own plane: the hip at the origin, the foot `down` below it and `fwd` ahead of
 * it (m), thigh `a` and shin `b`. The knee bends backwards (towards -fwd), as on most robot dogs. Returns the thigh's
 * swing from straight down (rad, + forward) and the knee's bend (rad, 0 straight).
 */
export function legIk(fwd: number, down: number, a: number, b: number): { hip: number; knee: number } {
  const reach = Math.max(1e-4, Math.min(a + b - 1e-4, Math.hypot(fwd, down)));
  const toFoot = Math.atan2(fwd, down);
  // Law of cosines: the angle at the hip between the line to the foot and the thigh, and the knee's inner angle.
  const atHip = Math.acos(Math.max(-1, Math.min(1, (a * a + reach * reach - b * b) / (2 * a * reach))));
  const inner = Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - reach * reach) / (2 * a * b))));
  // Knee behind the line: the thigh swings back of it, and the shin forward again to the foot.
  return { hip: toFoot - atHip, knee: Math.PI - inner };
}
