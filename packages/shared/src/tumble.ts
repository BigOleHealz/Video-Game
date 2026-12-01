import { unset } from './shape';
import type { VehicleState } from './vehicle';
import { WATER_LEVEL } from './water';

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
/**
 * Body rates (rad/s) past anything the springs make: a car in the air turning this fast is tumbling, even while it
 * passes through level (a full roll goes through upright in about one tick).
 */
export const TUMBLE_RATE = 2.5;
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
/** Landing this hard (m/s into the ground at a corner) is a crash. */
export const SLAM_SPEED = 4;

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
  return offWheels(v) || (v.vy !== undefined && (Math.abs(v.pitchRate) > TUMBLE_RATE || Math.abs(v.rollRate) > TUMBLE_RATE));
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

/**
 * One step of a tumbling car. `ground` gives the height of the road (or seabed) under it, `move` sweeps the step's
 * travel against the world (the driving model's collide, at the car's height) and `slam` hears hard landings.
 */
export function stepTumble(
  v: VehicleState,
  body: TumbleBody,
  dt: number,
  ground: (x: number, z: number) => number,
  move: (yaw0: number, dx: number, dz: number) => void,
  slam?: SlamHandler,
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
  const deep = g < WATER_LEVEL - FLOAT_DEPTH;
  let dx = 0;
  let dz = 0;
  let contact = false;
  let hardest = 0;
  let hardestCorner = { x: 0, y: 0, z: 0 };
  const hw = body.halfWidth;
  const hl = body.halfLength;
  const total = new Float64Array(CORNERS.length);
  for (let n = 0; n < SUBSTEPS; n++) {
    vy -= TUMBLE_G * h;
    if (deep && v.y + BODY_PIVOT < WATER_LEVEL) {
      // In the water: it slows hard and stops turning, and goes down no faster than it sinks.
      const k = Math.exp(-3 * h);
      wx *= k;
      wz *= k;
      pr *= k;
      rr *= k;
      v.spin *= k;
      vy = Math.max(vy, -SINK_RATE);
    }
    v.y += vy * h;
    v.pitch = wrap(v.pitch + pr * h);
    v.roll = wrap(v.roll + rr * h);
    v.yaw = wrap(v.yaw - v.spin * h);
    dx += wx * h;
    dz += wz * h;
    const sp = Math.sin(v.pitch);
    const cp = Math.cos(v.pitch);
    const sr = Math.sin(v.roll);
    const cr = Math.cos(v.roll);
    const base = v.y + BODY_PIVOT;
    const low = lowestPoint(body, v.pitch, v.roll);
    if (base + low > g + 0.005) continue;
    contact = true;
    // Out of the ground first (position only), then the impulses.
    if (base + low < g) v.y += g - (base + low);
    const pivot = v.y + BODY_PIVOT;
    // The car's frame for the sliding: forward speed and rightward slide.
    const s = Math.sin(v.yaw);
    const c = Math.cos(v.yaw);
    let speed = -s * wx - c * wz;
    let lat = c * wx - s * wz;
    total.fill(0);
    for (let it = 0; it < ITERATIONS; it++) {
      for (let k = 0; k < CORNERS.length; k++) {
        const [sx, top, sz] = CORNERS[k]!;
        const bx = sx * hw;
        const by = top ? CAR_BODY_TOP - BODY_PIVOT : -BODY_PIVOT;
        const bz = sz * hl;
        const q = corner(bx, by, bz, sp, cp, sr, cr);
        if (pivot + q.h > g + 0.01) continue;
        const Hp = q.z2;
        const Hr = -q.x1 * cp;
        const vn = vy + Hp * pr + Hr * rr;
        if (vn >= 0) continue;
        if (it === 0 && -vn > hardest) {
          hardest = -vn;
          hardestCorner = { x: bx, y: by, z: bz };
        }
        const e = it === 0 && -vn > BOUNCE_SPEED ? RESTITUTION : 0;
        const kn = 1 / m + (Hp * Hp) / I.pitch + (Hr * Hr) / I.roll;
        const jn = (-(1 + e) * vn) / kn;
        total[k]! += jn;
        vy += jn / m;
        pr += (jn * Hp) / I.pitch;
        rr += (jn * Hr) / I.roll;
        // Friction at the corner, sideways and along, within the friction cone of what pressed it this step.
        const Zp = -q.h;
        const Zr = q.x1 * sp;
        const vl = lat + q.y1 * rr;
        const vb = -speed + Zp * pr + Zr * rr;
        const kl = 1 / m + (q.y1 * q.y1) / I.roll;
        const kb = 1 / m + (Zp * Zp) / I.pitch + (Zr * Zr) / I.roll;
        let jl = -vl / kl;
        let jb = -vb / kb;
        const most = FRICTION * total[k]!;
        if (!top && cp * cr > WHEELS_DOWN) {
          // Still the right way up, the low corners are its tyres: they grip sideways but roll on along the car, so a
          // car kicked up by its tail runs on over its front wheels rather than digging its nose in and stopping.
          const roll = TYRE_ROLL * total[k]!;
          jb = clamp(jb, -roll, roll);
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
      }
    }
    const damp = Math.exp(-CONTACT_DAMPING * h);
    pr *= damp;
    rr *= damp;
    v.spin -= Math.sign(v.spin) * Math.min(Math.abs(v.spin), SPIN_DRAG * h);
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
  if (!contact) return;
  const face = nearestFace(v.pitch, v.roll);
  if (face.off > FACE_NEAR) {
    // Up on an end or a corner and not turning fast: it topples on toward the nearest face. (The corner contacts
    // alone, worked in the car's own angles, let a box teeter there far longer than a real car stays up.)
    const dp = wrap(face.pitch - v.pitch);
    const dr = wrap(face.roll - v.roll);
    if (Math.abs(dp) >= Math.abs(dr)) {
      if (Math.abs(v.pitchRate) < TOPPLE_RATE) v.pitchRate += Math.sign(dp) * TOPPLE_ACCEL * dt;
    } else if (Math.abs(v.rollRate) < TOPPLE_RATE) v.rollRate += Math.sign(dr) * TOPPLE_ACCEL * dt;
    return;
  }
  // Coming to rest.
  const pace = Math.hypot(v.speed, v.lateral);
  if (Math.abs(vy) > REST_SPEED || Math.abs(pr) > REST_RATE || Math.abs(rr) > REST_RATE) return;
  if (isUpright(face.pitch, face.roll)) {
    // Not yet sitting flat on its wheels: gravity and the corners settle it a little more first.
    if (face.off > SPRUNG_PITCH + 0.03) return;
    if (face.pitch !== 0) {
      // Came down on its wheels end over end: the same pose, said the usual way (facing the other way, level).
      if (pace > REST_SPEED) return;
      v.yaw = wrap(v.yaw + Math.PI);
      v.pitch = wrap(Math.PI - v.pitch);
      v.roll = wrap(v.roll + Math.PI);
      v.speed = -v.speed;
      v.lateral = -v.lateral;
    }
    // Back on its wheels: the tyres take over (still sliding, if it was), the springs settle the rest.
    v.pitch = Math.fround(clamp(v.pitch, -SPRUNG_PITCH, SPRUNG_PITCH));
    v.roll = Math.fround(clamp(v.roll, -SPRUNG_ROLL, SPRUNG_ROLL));
    v.pitchRate = v.rollRate = 0;
    v.y = Math.fround(g);
    unset(v, 'vy');
    v.sinking = false;
    return;
  }
  if (pace > REST_SPEED || Math.abs(v.spin) > REST_RATE) return;
  // Settled on its side or roof (or on its wheels the wrong way round, end over end): exactly on the face.
  v.pitch = Math.fround(wrap(face.pitch));
  v.roll = Math.fround(wrap(face.roll));
  v.pitchRate = v.rollRate = 0;
  v.speed = v.lateral = v.spin = 0;
  if (!v.sinking) {
    v.y = Math.fround(g - BODY_PIVOT - lowestPoint(body, v.pitch, v.roll));
    unset(v, 'vy');
  }
}
