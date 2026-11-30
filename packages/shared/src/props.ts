import { BEACH_SETS, BEACH_UMBRELLA, LOUNGER, loungerAt } from './leisure/beach';
import { HARBOR_BEACH } from './world/city';
import { onLand, type BlockLayout, type Land } from './world/block';
import { beachGround, WATER_LEVEL } from './water';
import { createRng } from './rng';
import { TICK_HZ } from './constants';

/**
 * Knockable props: light street and beach furniture that a vehicle knocks flying instead of stopping at.
 *
 * What's synced is only whether each prop stands, and for a knocked one the tick it was hit and the push it took.
 * Everything after that (the tumble, where it comes to rest) is a pure function of those, so every client draws
 * the same thing without the server simulating it. A knocked prop has no collision until it stands again.
 *
 * To add a kind (bins, signs, hydrants, lamp posts): a PROP_KINDS entry with its collider and tumble body, and its
 * placements in knockableProps(). The client draws each prop from a vertex range of a merged mesh (props-mesh.ts).
 */

export const PropKind = { Lounger: 0, Umbrella: 1 } as const;
export type PropKind = (typeof PropKind)[keyof typeof PropKind];

export interface PropKindSpec {
  /** The collider while standing: a box this size, its centre `cy` above the ground. */
  hx: number;
  hy: number;
  hz: number;
  cy: number;
  /** How much of the car's speed it keeps knocking one over (1 = none lost). */
  keep: number;
  /** How fast it leaves, as a share of the car's speed. Light things fly further. */
  launch: number;
  /** The tumbling body: centre of mass above the foot, half sizes for its inertia, and the points that meet the ground (relative to the centre of mass). */
  com: number;
  inertia: readonly [number, number, number];
  contacts: readonly (readonly [number, number, number])[];
  /** Rotation axis sign: a lounger tips away from the car; a pole struck at its foot flips its top back over it. */
  tip: 1 | -1;
  /** Long, low things roll onto their side about their long axis (local x) at least this fast (rad/s). */
  roll?: number;
}

const loungerContacts = (): [number, number, number][] => {
  const [hx, hz] = [LOUNGER.length / 2, LOUNGER.width / 2];
  const com = LOUNGER.height * 0.7;
  const out: [number, number, number][] = [];
  // Feet, seat corners, and the raised back's top edge (at the head, -x).
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) out.push([sx * hx, -com, sz * hz], [sx * hx, LOUNGER.height - com, sz * hz]);
  for (const sz of [-1, 1]) out.push([-hx + 0.55, LOUNGER.height + 0.4 - com, sz * hz]);
  return out;
};

const umbrellaContacts = (): [number, number, number][] => {
  const { height: H, radius: R } = BEACH_UMBRELLA;
  const com = H * 0.62;
  const rim = H - 0.42;
  const out: [number, number, number][] = [[0, -com, 0], [0, H - com, 0]];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    out.push([Math.cos(a) * R, rim - com, Math.sin(a) * R]);
  }
  return out;
};

export const PROP_KINDS: Readonly<Record<PropKind, PropKindSpec>> = {
  [PropKind.Lounger]: {
    hx: LOUNGER.length / 2,
    hy: LOUNGER.height / 2,
    hz: LOUNGER.width / 2,
    cy: LOUNGER.height / 2,
    keep: 0.9,
    launch: 0.95,
    com: LOUNGER.height * 0.7,
    inertia: [0.06, 0.4, 0.34],
    contacts: loungerContacts(),
    tip: 1,
    roll: 5,
  },
  [PropKind.Umbrella]: {
    hx: 0.04,
    hy: BEACH_UMBRELLA.height / 2,
    hz: 0.04,
    cy: BEACH_UMBRELLA.height / 2,
    keep: 0.96,
    launch: 1.1,
    com: BEACH_UMBRELLA.height * 0.62,
    inertia: [0.55, 0.45, 0.55],
    contacts: umbrellaContacts(),
    tip: -1,
  },
};

/** One knockable prop where it stands: its foot on the ground at (x, z), turned by `yaw` (0 faces -Z, like everything else). */
export interface KnockableProp {
  id: number;
  kind: PropKind;
  x: number;
  z: number;
  yaw: number;
}

/** A knocked prop: the tick it was hit and the horizontal push it took (m/s). */
export interface Knock {
  at: number;
  vx: number;
  vz: number;
}

/** A car closing faster than this (m/s) knocks a prop over: any real push. Below it the prop is a resting contact. */
export const PROP_KNOCK_SPEED = 0.05;
/** Fastest a knocked prop leaves (m/s, horizontal). */
export const PROP_MAX_LAUNCH = 11;
/** A knocked prop stands up again once this long has passed (45 s)... */
export const PROP_RESPAWN_TICKS = 45 * TICK_HZ;
/** ...and nobody is within this far (m) of where it stood or where it lies, so nobody sees it pop back. */
export const PROP_RESPAWN_CLEAR = 80;
/** ...and no vehicle is parked over its spot. */
export const PROP_RESPAWN_VEHICLE_CLEAR = 3.5;

/**
 * Every knockable prop on this layout, in a fixed order (the order is the wire id). Harbor Key beach's sunbed rows:
 * each set's two loungers, then its umbrella.
 */
export function knockableProps(layout: BlockLayout): KnockableProp[] {
  const out: KnockableProp[] = [];
  if (layout.lands.some((l) => l.name === HARBOR_BEACH.name)) {
    for (const set of BEACH_SETS) {
      for (const i of [0, 1]) {
        const l = loungerAt(set, i);
        out.push({ id: out.length, kind: PropKind.Lounger, x: l.x, z: l.z, yaw: l.yaw });
      }
      out.push({ id: out.length, kind: PropKind.Umbrella, x: set.x, z: set.z, yaw: set.yaw });
    }
  }
  return out;
}

/**
 * The push a prop takes from a car moving at (cvx, cvz) whose contact normal (on the prop, facing the car) is
 * (nx, nz): along the car's travel, faster than the car for light things, plus a shove off the contact face.
 */
export function knockPush(kind: PropKind, cvx: number, cvz: number, nx: number, nz: number, into: number): { vx: number; vz: number } {
  const spec = PROP_KINDS[kind];
  let vx = cvx * spec.launch - nx * into * 0.25;
  let vz = cvz * spec.launch - nz * into * 0.25;
  const s = Math.hypot(vx, vz);
  if (s > PROP_MAX_LAUNCH) {
    vx *= PROP_MAX_LAUNCH / s;
    vz *= PROP_MAX_LAUNCH / s;
  }
  // On the wire's centimetre grid, so a predicted knock and the server's tumble the same.
  return { vx: Math.round(vx * 100) / 100, vz: Math.round(vz * 100) / 100 };
}

/**
 * Which props stand and which are down, for one simulation (a room's, or a client's prediction). Bumps `revision`
 * on every change.
 */
export class PropField {
  readonly props: readonly KnockableProp[];
  readonly knocked = new Map<number, Knock>();
  revision = 0;

  constructor(layout: BlockLayout) {
    this.props = knockableProps(layout);
  }

  isStanding(id: number): boolean {
    return !this.knocked.has(id);
  }

  /** Knocks a standing prop. Returns false if it was already down. */
  knock(id: number, knock: Knock): boolean {
    if (this.knocked.has(id) || !this.props[id]) return false;
    this.knocked.set(id, knock);
    this.revision++;
    return true;
  }

  /** Stands a knocked prop up again. Returns false if it was standing. */
  restore(id: number): boolean {
    if (!this.knocked.delete(id)) return false;
    this.revision++;
    return true;
  }

  /**
   * A client takes the server's word: what the server has down is down (with the server's push, unless this client
   * already knocked it itself), and what the server has standing stands, except a knock this client predicted in
   * the last `grace` ticks, which the server's next state will confirm. Returns the props whose standing changed.
   */
  applyServer(knocked: readonly ({ id: number } & Knock)[], now: number, grace: number): { down: number[]; up: number[] } {
    const down: number[] = [];
    const up: number[] = [];
    const server = new Set<number>();
    for (const k of knocked) {
      if (!this.props[k.id]) continue;
      server.add(k.id);
      if (!this.knocked.has(k.id)) {
        this.knocked.set(k.id, { at: k.at, vx: k.vx, vz: k.vz });
        down.push(k.id);
      }
    }
    for (const [id, k] of this.knocked) {
      if (server.has(id) || now - k.at < grace) continue;
      this.knocked.delete(id);
      up.push(id);
    }
    if (down.length || up.length) this.revision++;
    return { down, up };
  }
}

/** Ground height under a tumbling prop: the land's top, a beach's slope into the water, or the bay floor. */
export function propGround(lands: readonly Land[], x: number, z: number): number {
  const beach = beachGround(lands, x, z);
  if (beach !== undefined) return beach;
  return onLand({ lands: lands as Land[] }, x, z) ? 0 : -9;
}

/** A prop's pose: its foot's position and its rotation (a quaternion). */
export interface PropPose {
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

/** Tumbles are sampled at this rate (Hz) and run at most this long (s) before they're called settled. */
const SAMPLE_HZ = 30;
const MAX_TUMBLE = 7;
const SUBSTEPS = 4;
const GRAVITY = 9.81;
const RESTITUTION = 0.25;
const FRICTION = 0.7;

/**
 * A knocked prop's whole tumble, sampled at 30 Hz from the hit until it comes to rest: a rigid body (gravity, spin,
 * ground contacts with bounce and friction) started from the prop's standing pose and the push it took. Pure and
 * deterministic for the same prop and knock, so every client draws the same tumble and the same resting place.
 * Each sample is the foot's position and rotation, 7 floats; the last one is the resting pose.
 */
export function simulateTumble(prop: KnockableProp, knock: Knock, ground: (x: number, z: number) => number): Float32Array {
  const spec = PROP_KINDS[prop.kind];
  const rng = createRng(((prop.id + 1) * 0x9e3779b1) ^ knock.at);
  const speed = Math.hypot(knock.vx, knock.vz);
  const [dx, dz] = speed > 1e-6 ? [knock.vx / speed, knock.vz / speed] : [-Math.sin(prop.yaw), -Math.cos(prop.yaw)];
  const base = ground(prop.x, prop.z);
  // State: centre of mass, velocity, rotation, angular velocity (world).
  let [px, py, pz] = [prop.x, base + spec.com, prop.z];
  let [vx, vy, vz] = [knock.vx, Math.min(6.5, speed * 0.28 + (rng.next() - 0.5) * 0.4), knock.vz];
  let [qx, qy, qz, qw] = [0, Math.sin(prop.yaw / 2), 0, Math.cos(prop.yaw / 2)];
  // Tipping: about up × travel (the top goes with the push), harder the faster it's hit, with some random twirl.
  // Up × travel = (0,1,0) × (dx,0,dz) = (dz, 0, -dx).
  const tipRate = spec.tip * Math.min(9, 1.6 + speed * 0.55);
  let [wx, wy, wz] = [dz * tipRate, (rng.next() - 0.5) * Math.min(6, 0.5 + speed * 0.35), -dx * tipRate];
  if (spec.roll) {
    // A long, low thing (a lounger) rolls over onto its side about its long axis, whichever way it was hit: towards
    // the push's side, or either way when it's hit end-on.
    const [ax, az] = [Math.cos(prop.yaw), -Math.sin(prop.yaw)];
    const across = dx * -az + dz * ax;
    const side = Math.abs(across) > 0.2 ? Math.sign(across) : rng.next() < 0.5 ? -1 : 1;
    const roll = side * Math.min(8, spec.roll + speed * 0.1);
    wx = wx * 0.3 + ax * roll;
    wz = wz * 0.3 + az * roll;
  }
  // It pivots up off whatever it stands on rather than spinning a foot down into the ground: lift the centre of mass
  // as fast as the spin would drive the lowest-going foot down.
  {
    const [c, sn] = [Math.cos(prop.yaw), Math.sin(prop.yaw)];
    let sink = 0;
    for (const p of spec.contacts) {
      if (p[1] > -spec.com + 0.05) continue;
      const [rx, rz] = [p[0] * c + p[2] * sn, -p[0] * sn + p[2] * c];
      sink = Math.min(sink, vy + (wz * rx - wx * rz));
    }
    vy -= sink;
  }
  const [ix, iy, iz] = spec.inertia;
  const dt = 1 / (SAMPLE_HZ * SUBSTEPS);
  const frames: number[] = [];
  let still = 0;
  const rot = (x: number, y: number, z: number): [number, number, number] => {
    // v' = q v q*
    const tx = 2 * (qy * z - qz * y);
    const ty = 2 * (qz * x - qx * z);
    const tz = 2 * (qx * y - qy * x);
    return [x + qw * tx + (qy * tz - qz * ty), y + qw * ty + (qz * tx - qx * tz), z + qw * tz + (qx * ty - qy * tx)];
  };
  const unrot = (x: number, y: number, z: number): [number, number, number] => {
    const [cx, cy, cz] = [-qx, -qy, -qz];
    const tx = 2 * (cy * z - cz * y);
    const ty = 2 * (cz * x - cx * z);
    const tz = 2 * (cx * y - cy * x);
    return [x + qw * tx + (cy * tz - cz * ty), y + qw * ty + (cz * tx - cx * tz), z + qw * tz + (cx * ty - cy * tx)];
  };
  // World inverse inertia times a world vector: R I⁻¹ Rᵀ v.
  const invI = (x: number, y: number, z: number): [number, number, number] => {
    const [bx, by, bz] = unrot(x, y, z);
    return rot(bx / ix, by / iy, bz / iz);
  };
  const push = () => {
    // The foot (the pose's origin) is com below the centre of mass, in the body's frame.
    const [ox, oy, oz] = rot(0, -spec.com, 0);
    frames.push(px + ox, py + oy, pz + oz, qx, qy, qz, qw);
  };
  push();
  for (let frame = 1; frame <= SAMPLE_HZ * MAX_TUMBLE; frame++) {
    for (let s = 0; s < SUBSTEPS; s++) {
      // In the water it sinks slowly, slowed hard.
      const wet = py < WATER_LEVEL;
      vy -= (wet ? GRAVITY * 0.15 : GRAVITY) * dt;
      if (wet) {
        const d = Math.exp(-dt * 3);
        vx *= d;
        vy *= d;
        vz *= d;
        wx *= d;
        wy *= d;
        wz *= d;
      }
      px += vx * dt;
      py += vy * dt;
      pz += vz * dt;
      // q += 0.5 * (w, 0) * q * dt
      const [ax, ay, az, aw] = [
        0.5 * dt * (wx * qw + wy * qz - wz * qy),
        0.5 * dt * (wy * qw + wz * qx - wx * qz),
        0.5 * dt * (wz * qw + wx * qy - wy * qx),
        0.5 * dt * (-wx * qx - wy * qy - wz * qz),
      ];
      qx += ax;
      qy += ay;
      qz += az;
      qw += aw;
      const n = Math.hypot(qx, qy, qz, qw);
      qx /= n;
      qy /= n;
      qz /= n;
      qw /= n;
      const floor = ground(px, pz);
      let deepest = 0;
      for (const c of spec.contacts) {
        const [rx, ry, rz] = rot(c[0], c[1], c[2]);
        const depth = floor - (py + ry);
        if (depth <= 0) continue;
        deepest = Math.max(deepest, depth);
        // Velocity of the contact point: v + w × r.
        const cvx = vx + (wy * rz - wz * ry);
        const cvy = vy + (wz * rx - wx * rz);
        const cvz = vz + (wx * ry - wy * rx);
        if (cvy >= 0) continue;
        // Normal impulse along +Y: j = -(1+e) vn / (1/m + n·((I⁻¹ (r×n)) × r)), unit mass.
        const [kx, , kz] = invI(-rz, 0, rx); // r × (0,1,0) = (-rz, 0, rx)
        const ny = 1 + ((kz * rx) - (kx * rz)); // ((I⁻¹(r×n)) × r)·n
        const j = (-(1 + (cvy < -1 ? RESTITUTION : 0)) * cvy) / ny;
        // Friction against the sliding velocity, capped by the friction cone.
        const st = Math.hypot(cvx, cvz);
        let [fx, fz] = [0, 0];
        if (st > 1e-6) {
          const [tx, tz] = [-cvx / st, -cvz / st];
          // Effective mass along the tangent.
          const [cx, cy2, cz] = [ry * tz - 0, rz * tx - rx * tz, 0 - ry * tx]; // r × t, t = (tx, 0, tz)
          const [mx, my, mz] = invI(cx, cy2, cz);
          const along = 1 + ((my * rz - mz * ry) * tx + (mx * ry - my * rx) * tz);
          const jt = Math.min(FRICTION * j, st / along);
          fx = tx * jt;
          fz = tz * jt;
        }
        const [Jx, Jy, Jz] = [fx, j, fz];
        vx += Jx;
        vy += Jy;
        vz += Jz;
        // w += I⁻¹ (r × J)
        const [dwx, dwy, dwz] = invI(ry * Jz - rz * Jy, rz * Jx - rx * Jz, rx * Jy - ry * Jx);
        wx += dwx;
        wy += dwy;
        wz += dwz;
      }
      if (deepest > 0) {
        py += deepest;
        // Sand drags at whatever touches it, so a prop comes to rest rather than skating; and once it's nearly
        // still it settles quickly instead of creeping on its contacts.
        const slow = Math.hypot(vx, vy, vz) < 0.4 && Math.hypot(wx, wy, wz) < 0.8;
        const drag = Math.exp(-dt * (slow ? 10 : 2.2));
        vx *= drag;
        vz *= drag;
        const spinDrag = Math.exp(-dt * (slow ? 10 : 2.5));
        wx *= spinDrag;
        wy *= spinDrag;
        wz *= spinDrag;
      }
    }
    push();
    // Nearly still for a third of a second: asleep where it lies.
    const moving = Math.hypot(vx, vy, vz) > 0.25 || Math.hypot(wx, wy, wz) > 0.5;
    still = moving ? 0 : still + 1;
    if (still >= SAMPLE_HZ / 3) break;
  }
  return new Float32Array(frames);
}

/** Where a tumble is `seconds` after the hit (the resting pose once it's over). Writes into `out`. */
export function tumblePose(frames: Float32Array, seconds: number, out: PropPose): PropPose {
  const count = frames.length / 7;
  const t = Math.max(0, seconds) * SAMPLE_HZ;
  const i = Math.min(count - 1, Math.floor(t));
  const j = Math.min(count - 1, i + 1);
  const f = i === j ? 0 : t - i;
  const a = i * 7;
  const b = j * 7;
  const lerp = (k: number) => frames[a + k]! + (frames[b + k]! - frames[a + k]!) * f;
  out.x = lerp(0);
  out.y = lerp(1);
  out.z = lerp(2);
  // Short-way nlerp between neighbouring samples is plenty at 30 Hz.
  const sign = frames[a + 3]! * frames[b + 3]! + frames[a + 4]! * frames[b + 4]! + frames[a + 5]! * frames[b + 5]! + frames[a + 6]! * frames[b + 6]! < 0 ? -1 : 1;
  let qx = frames[a + 3]! + (sign * frames[b + 3]! - frames[a + 3]!) * f;
  let qy = frames[a + 4]! + (sign * frames[b + 4]! - frames[a + 4]!) * f;
  let qz = frames[a + 5]! + (sign * frames[b + 5]! - frames[a + 5]!) * f;
  let qw = frames[a + 6]! + (sign * frames[b + 6]! - frames[a + 6]!) * f;
  const n = Math.hypot(qx, qy, qz, qw) || 1;
  qx /= n;
  qy /= n;
  qz /= n;
  qw /= n;
  out.qx = qx;
  out.qy = qy;
  out.qz = qz;
  out.qw = qw;
  return out;
}

/** How long a tumble runs (s) before it's at rest. */
export const tumbleLength = (frames: Float32Array): number => (frames.length / 7 - 1) / SAMPLE_HZ;
