import { unset } from './shape';
import type { VehicleState } from './vehicle';
import { WATER_LEVEL } from './water';
import { tunnelDryAt } from './world/mudshark-tunnel';

/**
 * A car off its wheels: thrown by a blast, it flies as a rigid box, lands on a corner, rolls, slides and comes to rest
 * upright, on its side or on its roof. The orientation stays the car's own yaw, pitch and roll (Euler YXZ, as the
 * client draws it: pitch positive nose down, roll positive leaning the roof to the right), so the snapshot carries it
 * with no new fields. Contacts are impulses at the box's eight corners, worked in those angles (generalised
 * coordinates), so a car landing on one edge turns over that edge as a real one would.
 *
 * Deterministic for a given state, like the rest of the vehicle model: the client predicts its own car through it.
 */

/** Height (m) of the body's turning point (roughly its centre of mass) over the road. The client turns the body about it too. */
export const BODY_PIVOT = 0.45;
/** Roof over the road (m): the box a tumbling car lands on. */
export const CAR_BODY_TOP = 1.3;
/** A thrown car falls at the same game gravity as a car off a ramp (vehicle.ts AIR_G): heavier than real, so it lands rather than floats. */
export const TUMBLE_G = 2 * 9.81;
/** The sprung body's limits (vehicle.ts MAX_PITCH, MAX_ROLL): past them the car is off its wheels. */
export const SPRUNG_PITCH = 0.1;
export const SPRUNG_ROLL = 0.11;

const SUBSTEPS = 4;
const ITERATIONS = 4;
/** Bodywork on asphalt: crumpling soaks most of a landing (a little bounce on hard ones). */
const RESTITUTION = 0.22;
const BOUNCE_SPEED = 1.5;
/** Steel on asphalt, sliding. */
const FRICTION = 0.6;
/** Tilted less than about 45° from its wheels, its low corners are its tyres. */
const WHEELS_DOWN = Math.SQRT1_2;
/** Tyres rolling along (a wreck's brakes are off): the drag they put up against what presses them. */
const TYRE_ROLL = 0.05;
/** A spinning car on its roof or side slows its spin this fast (rad/s²): the friction's turning drag. */
const SPIN_DRAG = 4;
/** Scrape and crumple take a little off the rolling each second in contact. */
const CONTACT_DAMPING = 1.4;
/** Slower than these (m/s, rad/s) in contact, a car near a stable face comes to rest on it. */
const REST_SPEED = 0.7;
const REST_RATE = 0.9;
/** How near a stable face (rad) the car must be to settle on it. */
const FACE_NEAR = 0.22;
/** Toppling off an end or a corner: the turning it gains (rad/s²) until it turns this fast (rad/s). */
const TOPPLE_ACCEL = 14;
const TOPPLE_RATE = 3;
/** Water this deep over the ground (m) floats a car down to the seabed (vehicle.ts FLOAT_DEPTH). */
const FLOAT_DEPTH = 1;
const SINK_RATE = 0.45;
/** How fast a plunge into deep water brakes to the sinking rate (1/s): about a body length under from a 20 m/s drop. */
const PLUNGE_DRAG = 7;
/** The share of its speed into the sea that a car takes as a slam: water is softer than the road, but not by much at speed. */
export const WATER_HIT = 0.8;
/** Landing this hard (m/s into the ground at a corner) is a crash. */
export const SLAM_SPEED = 4;
/**
 * The wheels, while the car is the right way up: each reaches WHEEL_DROOP below the floor and sags that much under its
 * share of the weight, and can be squeezed WHEEL_TRAVEL up before it bottoms out. A little under critically damped,
 * so a landing squats, rebounds once and settles.
 */
const WHEEL_DROOP = 0.08;
const WHEEL_TRAVEL = 0.16;
const WHEEL_DAMPING = 0.45;
/** What the suspension soaks off a landing that bottoms it out (m/s): only the rest of it is a slam. */
const WHEEL_SOAK = 7;
/** The four low corners (CORNERS' order: side, then top, then end). */
const WHEEL_MASK = 0b110011;
/** How far either side of its contact (m, along the car) a tyre finds road to roll on over a slot. */
const TYRE_SPAN = 0.6;
/** Ground standing more than this over a corner (m) is a wall to it, not a slope to land on. */
const STEP = 0.6;
/** How much of its speed into a wall of road a car keeps, bouncing off. */
const WALL_BOUNCE = 0.15;
/** A ramp tilted back this much (the normal's backward share, about 10 degrees) is one a rising car leaves. */
const RAMP_LEAVE = 0.17;
/** The ground's slope is read over this much either side of a point (m). */
const NORMAL_SPAN = 0.3;
/** Steeper than this (rise over run) the ground is a step, not a slope. */
const STEP_SLOPE = 1.2;
/** The road under a car's middle this far off its wheels' plane (m): it's bridging a gap, not on the road. */
const BRIDGING = 0.3;
/** A surface tilted more than this (rad) isn't one a car rests on. */
const MAX_SURFACE = 0.6;

/** What the tumble needs to know about the car's body. */
export interface TumbleBody {
  mass: number;
  halfWidth: number;
  halfLength: number;
  /** Yaw inertia, kg m² (the driving model's own). */
  yawInertia: number;
}

/** A hard landing on a corner of the box: its offset from the pivot in the car's frame (x right, y up, z back). */
export type SlamHandler = (v: VehicleState, speed: number, corner: { x: number; y: number; z: number }) => void;

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Pitch and roll inertia (kg m²) of a solid box of the car's size. */
function inertias(body: TumbleBody): { pitch: number; roll: number } {
  const h = CAR_BODY_TOP;
  const l = 2 * body.halfLength;
  const w = 2 * body.halfWidth;
  return { pitch: (body.mass * (l * l + h * h)) / 12, roll: (body.mass * (w * w + h * h)) / 12 };
}

/** Off its wheels: tilted past what the suspension allows. */
export function offWheels(v: Pick<VehicleState, 'pitch' | 'roll'>): boolean {
  return Math.abs(v.pitch) > SPRUNG_PITCH + 1e-3 || Math.abs(v.roll) > SPRUNG_ROLL + 1e-3;
}

/** Whether the car moves under the tumble rather than on its tyres. */
export function tumbling(v: VehicleState): boolean {
  // In the air for any reason (off a raised leaf, thrown), it flies as a rigid body until it lands and settles.
  return offWheels(v) || v.vy !== undefined;
}

/** At rest off its wheels (on its side or roof): nothing to step. */
export function tumbleResting(v: VehicleState): boolean {
  return offWheels(v) && v.vy === undefined && !v.sinking && v.pitchRate === 0 && v.rollRate === 0 && v.speed === 0 && v.lateral === 0 && v.spin === 0;
}

/**
 * Height over the pivot (m) of a point of the body at (bx, by, bz) in the car's frame, and the partial derivatives the
 * contacts use: the point's lateral and back offsets once turned.
 */
function corner(bx: number, by: number, bz: number, sp: number, cp: number, sr: number, cr: number) {
  const y1 = -bx * sr + by * cr;
  const h = y1 * cp + bz * sp;
  const x1 = bx * cr + by * sr;
  const z2 = -y1 * sp + bz * cp;
  return { h, y1, x1, z2 };
}

const CORNERS: readonly (readonly [number, number, number])[] = (() => {
  const out: [number, number, number][] = [];
  for (const sx of [-1, 1]) for (const top of [0, 1]) for (const sz of [-1, 1]) out.push([sx, top, sz]);
  return out;
})();

/** The lowest point of the body under the pivot (m, negative) at a pitch and roll. */
export function lowestPoint(body: Pick<TumbleBody, 'halfWidth' | 'halfLength'>, pitch: number, roll: number): number {
  const sp = Math.sin(pitch);
  const cp = Math.cos(pitch);
  const sr = Math.sin(roll);
  const cr = Math.cos(roll);
  let low = Infinity;
  for (const [sx, top, sz] of CORNERS) {
    const c = corner(sx * body.halfWidth, top ? CAR_BODY_TOP - BODY_PIVOT : -BODY_PIVOT, sz * body.halfLength, sp, cp, sr, cr);
    if (c.h < low) low = c.h;
  }
  return low;
}

/** Faces a box rests on, as (pitch, roll): wheels, sides, roof, and the same reached end over end. */
const FACES: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, Math.PI / 2],
  [0, -Math.PI / 2],
  [0, Math.PI],
  [Math.PI, 0],
  [Math.PI, Math.PI / 2],
  [Math.PI, -Math.PI / 2],
  [Math.PI, Math.PI],
];

function nearestFace(pitch: number, roll: number): { pitch: number; roll: number; off: number } {
  let best = { pitch: 0, roll: 0, off: Infinity };
  for (const [p, r] of FACES) {
    const off = Math.max(Math.abs(wrap(pitch - p)), Math.abs(wrap(roll - r)));
    if (off < best.off) best = { pitch: p, roll: r, off };
  }
  return best;
}

/** Upright (on its wheels, whichever way round it came down). */
const isUpright = (pitch: number, roll: number): boolean => Math.cos(pitch) * Math.cos(roll) > 0.5;

/**
 * Throws a car: an impulse (N s, world) at a point of its body (m from the pivot, world axes). The push moves it, and
 * the lever turns it: about its length (rolling over), its width (flipping end over end) and the vertical (spinning).
 * `twist` is the share of the lever's turning effect the car takes (a blast spreads over the body, it doesn't strike
 * one point). Leaves it tumbling, so the next step flies it.
 */
export function throwVehicle(v: VehicleState, body: TumbleBody, ix: number, iy: number, iz: number, rx: number, ry: number, rz: number, twist = 1): void {
  const m = body.mass;
  const s = Math.sin(v.yaw);
  const c = Math.cos(v.yaw);
  // World velocity, plus the push; back into the car's frame (forward (-sin, -cos), right (cos, -sin)).
  const wx = -s * v.speed + c * v.lateral + ix / m;
  const wz = -c * v.speed - s * v.lateral + iz / m;
  v.speed = -s * wx - c * wz;
  v.lateral = c * wx - s * wz;
  v.vy = Math.fround((v.vy ?? 0) + iy / m);
  // Torque r x J, then onto the car's axes: right (cos, 0, -sin), up, back (sin, 0, cos).
  const tx = ry * iz - rz * iy;
  const ty = rz * ix - rx * iz;
  const tz = rx * iy - ry * ix;
  const aboutRight = tx * c - tz * s;
  const aboutBack = tx * s + tz * c;
  const I = inertias(body);
  // A turn about +right lifts the nose (pitch is positive nose down); one about +back leans the roof left (roll is
  // positive to the right); one about +up turns left (spin is positive turning right).
  v.pitchRate -= (twist * aboutRight) / I.pitch;
  v.rollRate -= (twist * aboutBack) / I.roll;
  v.spin -= (twist * ty) / body.yawInertia;
  // Off its springs from here on, whichever way it goes.
  if (!offWheels(v)) {
    v.pitch = Math.sign(v.pitchRate || 1) * (SPRUNG_PITCH + 2e-3);
    if (Math.abs(v.rollRate) > Math.abs(v.pitchRate)) {
      v.pitch = clamp(v.pitch, -SPRUNG_PITCH, SPRUNG_PITCH);
      v.roll = Math.sign(v.rollRate || 1) * (SPRUNG_ROLL + 2e-3);
    }
  }
  v.sinking = false;
}

/** A point of contact found this substep. */
interface Touch {
  k: number;
  q: ReturnType<typeof corner>;
  /** How far the ground is over the corner (m, vertical): negative while a wheel is still reaching for it. */
  depth: number;
  wheel: boolean;
  /** The ground's normal there, in the car's axes (right, up, back). */
  nr: number;
  nu: number;
  nb: number;
}

/**
 * The ground's normal at (x, z) as world (x, y, z), from its slope there. Next to a step (a raised leaf's end, a kerb
 * of the deck) the slope means nothing, so it's taken as flat.
 */
function groundNormal(ground: (x: number, z: number) => number, x: number, z: number, here: number): [number, number, number] {
  const nx = -slope(ground(x - NORMAL_SPAN, z), here, ground(x + NORMAL_SPAN, z));
  const nz = -slope(ground(x, z - NORMAL_SPAN), here, ground(x, z + NORMAL_SPAN));
  const n = Math.hypot(nx, 1, nz);
  return [nx / n, 1 / n, nz / n];
}

/** The ground's slope along one axis from heights either side of a point: one-sided at a step's edge, flat at a spike. */
function slope(before: number, here: number, after: number): number {
  const a = (here - before) / NORMAL_SPAN;
  const b = (after - here) / NORMAL_SPAN;
  const aOk = Math.abs(a) <= STEP_SLOPE;
  const bOk = Math.abs(b) <= STEP_SLOPE;
  if (aOk && bOk) return (a + b) / 2;
  if (aOk) return a;
  if (bOk) return b;
  return 0;
}

/**
 * The ground's own pitch and roll under a car at (x, z, yaw), as the body would sit on it (pitch positive nose down,
 * roll positive right side down), from the heights under its four wheels; undefined where they disagree too much to be
 * one surface (straddling a gap or a step).
 */
export function groundAttitude(ground: (x: number, z: number) => number, body: Pick<TumbleBody, 'halfWidth' | 'halfLength'>, x: number, z: number, yaw: number): { pitch: number; roll: number; height: number } | undefined {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  const at = (right: number, back: number) => ground(x + c * right + s * back, z - s * right + c * back);
  const fl = at(-body.halfWidth, -body.halfLength);
  const fr = at(body.halfWidth, -body.halfLength);
  const bl = at(-body.halfWidth, body.halfLength);
  const br = at(body.halfWidth, body.halfLength);
  const pitch = Math.atan2((bl + br - fl - fr) / 2, 2 * body.halfLength);
  const roll = Math.atan2((fl + bl - fr - br) / 2, 2 * body.halfWidth);
  // A plane through three of them leaves the fourth this far out (m): a twist the body can't sit on.
  const twist = Math.abs(fl + br - fr - bl);
  if (Math.abs(pitch) > MAX_SURFACE || Math.abs(roll) > MAX_SURFACE || twist > 0.3) return undefined;
  return { pitch, roll, height: (fl + fr + bl + br) / 4 };
}

/**
 * One step of a tumbling car, or of one in the air off a ramp. `ground` gives the height of the road (or seabed) at a
 * point, `move` sweeps the step's travel against the world (the driving model's collide, at the car's height) and
 * `slam` hears hard landings and hits.
 *
 * Every corner of the box finds the ground under itself, and pushes back along the ground's normal there, so a car
 * coming down onto a ramp's slope lands along it, not against it. The right way up, the four low corners are its
 * wheels: they reach a little below the floor and take the landing on springs, squatting and rebounding, and only a
 * landing too hard for their travel bottoms them out on the bump stops (a slam, with sparks and a dent). Ground that
 * stands more than a step over a corner is a wall (a raised leaf's end met from the gap): the car glances off it
 * rather than climbing it.
 */
export function stepTumble(
  v: VehicleState,
  body: TumbleBody,
  dt: number,
  ground: (x: number, z: number) => number,
  move: (yaw0: number, dx: number, dz: number) => void,
  slam?: SlamHandler,
  drive = 0,
): void {
  if (tumbleResting(v)) return;
  const m = body.mass;
  const I = inertias(body);
  const h = dt / SUBSTEPS;
  const yaw0 = v.yaw;
  let wx = -Math.sin(v.yaw) * v.speed + Math.cos(v.yaw) * v.lateral;
  let wz = -Math.cos(v.yaw) * v.speed - Math.sin(v.yaw) * v.lateral;
  let vy = v.vy ?? 0;
  let pr = v.pitchRate;
  let rr = v.rollRate;
  const g = ground(v.x, v.z);
  // Over deep water it comes down onto the surface, then sinks slowly to the bed, the way it lay.
  const deep = g < WATER_LEVEL - FLOAT_DEPTH && !tunnelDryAt(v.x, g + 0.1, v.z);
  let dx = 0;
  let dz = 0;
  let contact = false;
  // Something actually held it up this step (a corner touching the ground but moving off it doesn't).
  let held = false;
  let wheelsOn = 0;
  let hardest = 0;
  let hardestCorner = { x: 0, y: 0, z: 0 };
  const hw = body.halfWidth;
  const hl = body.halfLength;
  // Each wheel's spring: the weight (under the game's gravity) spread over four, sagging WHEEL_DROOP at rest.
  const stiffness = (m * TUMBLE_G) / (4 * WHEEL_DROOP);
  const damping = 2 * WHEEL_DAMPING * Math.sqrt((stiffness * m) / 4);
  const total = new Float64Array(CORNERS.length);
  const touches: Touch[] = [];
  for (let n = 0; n < SUBSTEPS; n++) {
    const dry = v.y + BODY_PIVOT >= WATER_LEVEL;
    if (!deep || dry) vy -= TUMBLE_G * h;
    if (deep && !dry) {
      // In the water: it slows hard and stops turning, and a plunge brakes down to the rate it sinks at (a car dropped
      // from a deck goes a body length or two under first, it doesn't stop dead on the surface).
      const k = Math.exp(-3 * h);
      wx *= k;
      wz *= k;
      pr *= k;
      rr *= k;
      v.spin *= k;
      if (vy < -SINK_RATE) vy = -SINK_RATE + (vy + SINK_RATE) * Math.exp(-PLUNGE_DRAG * h);
      else vy = Math.max(vy - TUMBLE_G * h, -SINK_RATE);
    }
    v.y += vy * h;
    if (deep && dry && v.y + BODY_PIVOT < WATER_LEVEL && -vy * WATER_HIT > hardest) {
      // Into the sea from a height: the water hits back about as hard as the road would (most of it on the end that
      // went in first), so the drop's speed is a slam, as hard as the fall was long.
      hardest = -vy * WATER_HIT;
      hardestCorner = { x: 0, y: -BODY_PIVOT, z: (v.pitch >= 0 ? -1 : 1) * body.halfLength };
    }
    v.pitch = wrap(v.pitch + pr * h);
    v.roll = wrap(v.roll + rr * h);
    v.yaw = wrap(v.yaw - v.spin * h);
    dx += wx * h;
    dz += wz * h;
    const sp = Math.sin(v.pitch);
    const cp = Math.cos(v.pitch);
    const sr = Math.sin(v.roll);
    const cr = Math.cos(v.roll);
    const px = v.x + dx;
    const pz = v.z + dz;
    const s = Math.sin(v.yaw);
    const c = Math.cos(v.yaw);
    const wheelsDown = cp * cr > WHEELS_DOWN;
    const pivot = v.y + BODY_PIVOT;
    touches.length = 0;
    let lift = 0;
    let wall: { nx: number; nz: number; q: ReturnType<typeof corner>; k: number } | undefined;
    for (let k = 0; k < CORNERS.length; k++) {
      const [sx, top, sz] = CORNERS[k]!;
      const q = corner(sx * hw, top ? CAR_BODY_TOP - BODY_PIVOT : -BODY_PIVOT, sz * hl, sp, cp, sr, cr);
      const cx = px + c * q.x1 + s * q.z2;
      const cz = pz - s * q.x1 + c * q.z2;
      const wheel = !top && wheelsDown;
      let gc = ground(cx, cz);
      // A tyre spans a slot narrower than itself (the one between two raised leaves): it rides on the edges either side.
      if (wheel && gc < pivot + q.h - WHEEL_DROOP) gc = Math.max(gc, Math.min(ground(cx - s * TYRE_SPAN, cz - c * TYRE_SPAN), ground(cx + s * TYRE_SPAN, cz + c * TYRE_SPAN)));
      const depth = gc - (pivot + q.h);
      if (depth < (wheel ? -WHEEL_DROOP : -0.005)) continue;
      const [gx, gy, gz] = groundNormal(ground, cx, cz, gc);
      // Into the car's axes: right (cos, 0, -sin), up, back (sin, 0, cos).
      const nb = gx * s + gz * c;
      // Rising off a steep ramp's lip, the wheels still over it are leaving it, not landing on it: the launch already
      // took the ramp's climb (less what the springs soaked) and its tip forward.
      if (wheel && vy > 0 && nb * Math.sign(-wx * s - wz * c) > RAMP_LEAVE) continue;
      if (depth > STEP) {
        // A wall of road: the corner ran into it sideways. Pushed back the way it came (horizontally).
        const pace = Math.hypot(wx, wz);
        if (pace > 1e-6 && !wall) wall = { nx: -wx / pace, nz: -wz / pace, q, k };
        continue;
      }
      if (wheel) wheelsOn |= 1 << k;
      lift = Math.max(lift, depth - (wheel ? WHEEL_TRAVEL : 0));
      touches.push({ k, q, depth, wheel, nr: gx * c - gz * s, nu: gy, nb });
    }
    if (wall) {
      // Back out of the wall's footprint this substep, and off it with a knock.
      dx -= wx * h;
      dz -= wz * h;
      const into = -(wx * wall.nx + wz * wall.nz);
      if (into > 0) {
        wx += (1 + WALL_BOUNCE) * into * wall.nx;
        wz += (1 + WALL_BOUNCE) * into * wall.nz;
        if (into > hardest) {
          hardest = into;
          const [sx, top, sz] = CORNERS[wall.k]!;
          hardestCorner = { x: sx * hw, y: top ? CAR_BODY_TOP - BODY_PIVOT : -BODY_PIVOT, z: sz * hl };
        }
        // The low edge catches and the body pitches over it: a nose into a wall drops.
        pr += (into * 0.25 * (wall.q.z2 < 0 ? 1 : -1)) / Math.max(1, hl);
      }
      contact = true;
    }
    if (!touches.length) continue;
    contact = true;
    // Out of the ground first (position only), then the impulses.
    if (lift > 0) {
      v.y += lift;
      for (const t of touches) t.depth -= lift;
    }
    let speed = -s * wx - c * wz;
    let lat = c * wx - s * wz;
    let pressed = false;
    total.fill(0);
    // An impulse j along a touch's normal (and its effect on every rate).
    const push = (t: Touch, j: number, Jp: number, Jr: number) => {
      vy += (t.nu * j) / m;
      speed -= (t.nb * j) / m;
      lat += (t.nr * j) / m;
      pr += (Jp * j) / I.pitch;
      rr += (Jr * j) / I.roll;
      total[t.k]! += j;
      held = true;
      pressed = true;
    };
    const friction = (t: Touch, push = 0) => {
      const q = t.q;
      // Friction at the corner, sideways and along, within the friction cone of what pressed it this step.
      const Zp = -q.h;
      const Zr = q.x1 * sp;
      const vl = lat + q.y1 * rr;
      const vb = -speed + Zp * pr + Zr * rr;
      const kl = 1 / m + (q.y1 * q.y1) / I.roll;
      const kb = 1 / m + (Zp * Zp) / I.pitch + (Zr * Zr) / I.roll;
      let jl = -vl / kl;
      let jb = -vb / kb;
      const most = FRICTION * total[t.k]!;
      if (t.wheel) {
        // Still the right way up, the low corners are its tyres: they grip sideways but roll on along the car, so a
        // car kicked up by its tail runs on over its front wheels rather than digging its nose in and stopping.
        const roll = TYRE_ROLL * total[t.k]!;
        // Driven (or braked) wheels push along the car as far as their grip goes.
        jb = clamp(clamp(jb, -roll, roll) - push, -most, most);
        jl = clamp(jl, -most, most);
      } else {
        const want = Math.hypot(jl, jb);
        if (want > most) {
          jl *= most / want;
          jb *= most / want;
        }
      }
      lat += jl / m;
      rr += (jl * q.y1) / I.roll;
      speed -= jb / m;
      pr += (jb * Zp) / I.pitch;
      rr += (jb * Zr) / I.roll;
    };
    const jac = (t: Touch) => {
      const q = t.q;
      const Hp = q.z2;
      const Hr = -q.x1 * cp;
      const Zp = -q.h;
      const Zr = q.x1 * sp;
      const Jp = t.nu * Hp + t.nb * Zp;
      const Jr = t.nu * Hr + t.nb * Zr + t.nr * q.y1;
      return { Jp, Jr, vn: t.nu * vy - t.nb * speed + t.nr * lat + Jp * pr + Jr * rr, k: 1 / m + (Jp * Jp) / I.pitch + (Jr * Jr) / I.roll };
    };
    // The wheels' springs and dampers, once a substep: they hold the weight and soak a landing within their travel.
    for (const t of touches) {
      if (!t.wheel) continue;
      const { Jp, Jr, vn } = jac(t);
      const force = stiffness * (t.depth * t.nu + WHEEL_DROOP) - damping * vn;
      if (force <= 0) continue;
      push(t, force * h, Jp, Jr);
      friction(t, (m * drive * h) / 4);
    }
    // What the springs can't hold: the body on the ground, or a wheel bottomed out on its bump stop.
    for (let it = 0; it < ITERATIONS; it++) {
      for (const t of touches) {
        if (t.wheel && t.depth < WHEEL_TRAVEL - 1e-3) continue;
        const { Jp, Jr, vn, k } = jac(t);
        if (vn >= 0) continue;
        // A wheel that bottoms out has already had its spring's worth taken off the hit.
        const hit = t.wheel ? -vn - WHEEL_SOAK : -vn;
        if (it === 0 && hit > hardest) {
          hardest = hit;
          const [sx, top, sz] = CORNERS[t.k]!;
          hardestCorner = { x: sx * hw, y: top ? CAR_BODY_TOP - BODY_PIVOT : -BODY_PIVOT, z: sz * hl };
        }
        const e = it === 0 && -vn > BOUNCE_SPEED ? RESTITUTION : 0;
        push(t, (-(1 + e) * vn) / k, Jp, Jr);
        friction(t);
      }
    }
    // Scrape and crumple only where something pressed (a wheel hanging just over the road takes nothing off).
    if (pressed) {
      const damp = Math.exp(-CONTACT_DAMPING * h);
      pr *= damp;
      rr *= damp;
      v.spin -= Math.sign(v.spin) * Math.min(Math.abs(v.spin), SPIN_DRAG * h);
    }
    wx = -s * speed + c * lat;
    wz = -c * speed - s * lat;
  }
  v.vy = Math.fround(vy);
  v.pitchRate = pr;
  v.rollRate = rr;
  v.speed = -Math.sin(v.yaw) * wx - Math.cos(v.yaw) * wz;
  v.lateral = Math.cos(v.yaw) * wx - Math.sin(v.yaw) * wz;
  v.sinking = deep && !contact && v.y + BODY_PIVOT < WATER_LEVEL;
  move(yaw0, dx, dz);
  if (hardest > SLAM_SPEED) slam?.(v, hardest, hardestCorner);
  if (!held) return;
  // Settling is judged against the ground it sits on (a ramp's slope, a raised leaf), not the horizontal.
  const attitude = groundAttitude(ground, body, v.x, v.z, v.yaw);
  const surface = attitude ?? (deep ? { pitch: 0, roll: 0, height: g } : undefined);
  if (!surface) return;
  // Bridging a gap (over the slot between two raised leaves, say): the wheels have ground, its middle doesn't. It rolls
  // on as a body until it's over road the tyres alone can follow.
  const under = ground(v.x, v.z);
  if (attitude && Math.abs(under - attitude.height) > BRIDGING) return;
  const relPitch = wrap(v.pitch - surface.pitch);
  const relRoll = wrap(v.roll - surface.roll);
  const face = nearestFace(relPitch, relRoll);
  if (face.off > FACE_NEAR) {
    // Up on an end or a corner and not turning fast: it topples on toward the nearest face. (The corner contacts
    // alone, worked in the car's own angles, let a box teeter there far longer than a real car stays up.)
    const dp = wrap(face.pitch - relPitch);
    const dr = wrap(face.roll - relRoll);
    if (Math.abs(dp) >= Math.abs(dr)) {
      if (Math.abs(v.pitchRate) < TOPPLE_RATE) v.pitchRate += Math.sign(dp) * TOPPLE_ACCEL * dt;
    } else if (Math.abs(v.rollRate) < TOPPLE_RATE) v.rollRate += Math.sign(dr) * TOPPLE_ACCEL * dt;
    return;
  }
  // Coming to rest: its speed into the surface (a car rolling down a slope is going down with it, not into it).
  const pace = Math.hypot(v.speed, v.lateral);
  const into = vy + v.speed * Math.tan(surface.pitch) + v.lateral * Math.tan(surface.roll);
  if (Math.abs(into) > REST_SPEED || Math.abs(pr) > REST_RATE || Math.abs(rr) > REST_RATE) return;
  if (isUpright(face.pitch, face.roll)) {
    // Not yet sitting flat on its wheels, all four of them: gravity and the springs settle it a little more first.
    if (face.off > SPRUNG_PITCH + 0.03) return;
    if (face.pitch === 0 && (wheelsOn & WHEEL_MASK) !== WHEEL_MASK) return;
    if (face.pitch !== 0) {
      // Came down on its wheels end over end: the same pose, said the usual way (facing the other way, level).
      if (pace > REST_SPEED) return;
      v.yaw = wrap(v.yaw + Math.PI);
      v.pitch = wrap(Math.PI - v.pitch);
      v.roll = wrap(v.roll + Math.PI);
      v.speed = -v.speed;
      v.lateral = -v.lateral;
      // Turned round, the surface's pitch is seen from the other end.
      const turned = groundAttitude(ground, body, v.x, v.z, v.yaw) ?? surface;
      v.pitch = wrap(v.pitch - turned.pitch);
      v.roll = wrap(v.roll - turned.roll);
    } else {
      v.pitch = relPitch;
      v.roll = relRoll;
    }
    // Back on its wheels: the tyres take over (still sliding, if it was), the springs settle the rest. From here the
    // pitch and roll are the suspension's, over the road's own slope again.
    v.pitch = Math.fround(clamp(v.pitch, -SPRUNG_PITCH, SPRUNG_PITCH));
    v.roll = Math.fround(clamp(v.roll, -SPRUNG_ROLL, SPRUNG_ROLL));
    v.pitchRate = v.rollRate = 0;
    v.y = Math.fround(under);
    unset(v, 'vy');
    v.sinking = false;
    return;
  }
  if (pace > REST_SPEED || Math.abs(v.spin) > REST_RATE) return;
  // Settled on its side or roof (or on its wheels the wrong way round, end over end): exactly on the face.
  v.pitch = Math.fround(wrap(face.pitch + surface.pitch));
  v.roll = Math.fround(wrap(face.roll + surface.roll));
  v.pitchRate = v.rollRate = 0;
  v.speed = v.lateral = v.spin = 0;
  if (!v.sinking) {
    v.y = Math.fround(ground(v.x, v.z) - BODY_PIVOT - lowestPoint(body, v.pitch, v.roll));
    unset(v, 'vy');
  }
}
