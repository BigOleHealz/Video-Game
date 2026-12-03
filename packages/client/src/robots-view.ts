import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DroneKind, DroneState, ROBOT_BODY, ROBOT_SIT_TICKS, TICK_DT, type Drone } from '@game/shared';
import { LEGS, RobotGait, legIk } from './robot-gait';

/**
 * Robot dogs (shared robot.ts) as drawn: everyone's from the snapshot, and the pilot's own as their client predicts it.
 *
 * The model is built here from simple solids (no brand, no download): a squat armoured body in olive drab with a
 * tubular roll cage, four legs with their actuators at the hips and knees and rubber feet, and on its back a turret:
 * a belt-fed light machine gun in a cradle, an ammunition box feeding it from the left, a sensor head on a post at the
 * right, smoke tubes and two whip antennas. It is one skinned mesh with every part bound rigidly to one bone, so a
 * robot is a single draw (and its shadow) however its legs move. The legs are posed by two-bone IK each frame from
 * robot-gait.ts.
 */

/** Bones, by index. Each leg has three: its hip (swings it out), its thigh and its shin. */
const BODY = 0;
const TURRET = 1;
const GUN = 2;
const legBone = (leg: number, part: 0 | 1 | 2): number => 3 + leg * 3 + part;

/** Where the hips hang under the body's middle (m). */
const HIP_Y = -0.03;
/** The turret's base on top of the body. */
const TURRET_AT = { x: 0, y: ROBOT_BODY.halfHeight, z: ROBOT_BODY.turretZ };

/** Bind-pose offsets of each bone from its parent, and its parent. Bind pose: legs hanging straight down. */
function boneLayout(): { parent: number; at: [number, number, number] }[] {
  const out: { parent: number; at: [number, number, number] }[] = [];
  out[BODY] = { parent: -1, at: [0, 0, 0] };
  out[TURRET] = { parent: BODY, at: [TURRET_AT.x, TURRET_AT.y, TURRET_AT.z] };
  out[GUN] = { parent: TURRET, at: [0, ROBOT_BODY.trunnion, 0] };
  LEGS.forEach((l, i) => {
    out[legBone(i, 0)] = { parent: BODY, at: [l.x * ROBOT_BODY.hipX, HIP_Y, l.z * ROBOT_BODY.hipZ] };
    out[legBone(i, 1)] = { parent: legBone(i, 0), at: [l.x * (ROBOT_BODY.legX - ROBOT_BODY.hipX), 0, 0] };
    out[legBone(i, 2)] = { parent: legBone(i, 1), at: [0, -ROBOT_BODY.thigh, 0] };
  });
  return out;
}

/** A bone's bind position in the model (the sum of its chain's offsets). */
function bindAt(layout: ReturnType<typeof boneLayout>, bone: number): [number, number, number] {
  let x = 0;
  let y = 0;
  let z = 0;
  for (let b = bone; b >= 0; b = layout[b]!.parent) {
    x += layout[b]!.at[0];
    y += layout[b]!.at[1];
    z += layout[b]!.at[2];
  }
  return [x, y, z];
}

const OLIVE = 0x484d37;
const OLIVE_DARK = 0x363a2a;
const GREY = 0x2e3033;
const STEEL = 0x55585b;
const BLACK = 0x141516;
const RUBBER = 0x0d0d0d;
const TAN = 0x6b6648;
const SENSOR = 0x1c232b;
const GLASS = 0x2e4a66;

/** The robot's geometry, every part painted and bound to its bone. Built once, shared by every robot. */
export function robotGeometry(): THREE.BufferGeometry {
  const layout = boneLayout();
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, hex: number, bone: number, x = 0, y = 0, z = 0): void => {
    const at = bindAt(layout, bone);
    g.translate(at[0] + x, at[1] + y, at[2] + z);
    const flat = g.index ? g.toNonIndexed() : g;
    if (flat !== g) g.dispose();
    const n = flat.attributes.position!.count;
    const c = new THREE.Color(hex);
    const colors = new Float32Array(n * 3);
    const index = new Uint16Array(n * 4);
    const weight = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      colors.set([c.r, c.g, c.b], i * 3);
      index[i * 4] = bone;
      weight[i * 4] = 1;
    }
    flat.deleteAttribute('uv');
    flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    flat.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(index, 4));
    flat.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weight, 4));
    parts.push(flat);
  };
  const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
  /** A tube along x (axis 'x'), y or z. */
  const tube = (r: number, len: number, axis: 'x' | 'y' | 'z', seg = 10): THREE.BufferGeometry => {
    const g = new THREE.CylinderGeometry(r, r, len, seg);
    if (axis === 'x') g.rotateZ(Math.PI / 2);
    if (axis === 'z') g.rotateX(Math.PI / 2);
    return g;
  };
  const B = ROBOT_BODY;
  const L = B.halfLength;
  const W = B.halfWidth;
  const H = B.halfHeight;

  // The body: an armoured box, a raised deck, sloped nose and tail plates, darker side panels and the batteries' hatch.
  add(box(W * 2, H * 2, L * 1.7), OLIVE, BODY);
  add(box(W * 2 - 0.04, 0.025, L * 1.6), OLIVE_DARK, BODY, 0, H + 0.012, 0);
  for (const s of [-1, 1]) {
    // Nose and tail, sloped in.
    add(box(W * 2, H * 1.6, 0.16).rotateX(s * -0.5), OLIVE, BODY, 0, -0.01, s * (L * 0.85 + 0.035));
    // Side panels with a recessed vent strip.
    add(box(0.012, H * 1.3, L * 1.25), OLIVE_DARK, BODY, s * (W + 0.004), 0, 0);
    for (let k = -2; k <= 2; k++) add(box(0.006, 0.012, 0.09), BLACK, BODY, s * (W + 0.012), 0.035, k * 0.11);
    // The hips' side housings, either side at front and back, and the knee-height bump stops.
    for (const z of [-1, 1]) {
      add(tube(0.058, 0.13, 'z', 14), GREY, BODY, s * (B.hipX + 0.035), HIP_Y, z * B.hipZ);
      add(tube(0.04, 0.02, 'z', 12), STEEL, BODY, s * (B.hipX + 0.035), HIP_Y, z * (B.hipZ + 0.075));
    }
    // The roll cage: a rail along each upper edge, posts down to the body, and a hoop over the nose and the tail.
    add(tube(0.011, L * 2.05, 'z', 8), STEEL, BODY, s * (W + 0.03), H + 0.07, 0);
    for (const z of [-0.36, -0.08, 0.2, 0.42]) add(tube(0.01, 0.08, 'y', 8), STEEL, BODY, s * (W + 0.03), H + 0.03, z);
    add(tube(0.011, W * 2 + 0.06, 'x', 8), STEEL, BODY, 0, H + 0.07, s * L * 1.02);
    add(tube(0.011, 0.14, 'y', 8).rotateX(s * 0.45), STEEL, BODY, W + 0.03, H + 0.01, s * (L * 1.02 + 0.03));
    add(tube(0.011, 0.14, 'y', 8).rotateX(s * 0.45), STEEL, BODY, -(W + 0.03), H + 0.01, s * (L * 1.02 + 0.03));
    // A bumper bar low across the nose and tail.
    add(tube(0.014, W * 2 + 0.02, 'x', 10), BLACK, BODY, 0, -H + 0.015, s * (L * 0.95 + 0.04));
  }
  // The front's sensors: a stereo camera pair and a lidar puck on the nose; tail lights.
  for (const x of [-0.09, 0.09]) add(tube(0.018, 0.02, 'z', 12), GLASS, BODY, x, 0.02, -(L * 0.95 + 0.04));
  add(tube(0.035, 0.03, 'y', 16), BLACK, BODY, 0, H + 0.03, -L * 0.62);
  add(tube(0.03, 0.012, 'y', 16), GLASS, BODY, 0, H + 0.05, -L * 0.62);
  for (const x of [-0.12, 0.12]) add(box(0.04, 0.015, 0.008), 0x8a1a12, BODY, x, 0.03, L * 0.95 + 0.045);

  // The turret: a ring, the gun's mount, the ammunition box on its left and the sensor head on its right.
  add(tube(0.15, 0.035, 'y', 20), GREY, TURRET, 0, 0.018, 0);
  add(box(0.24, 0.12, 0.3), OLIVE, TURRET, 0, 0.095, 0.02);
  add(box(0.2, 0.03, 0.26), OLIVE_DARK, TURRET, 0, 0.17, 0.02);
  // The cradle's side plates rising to the trunnion.
  for (const s of [-1, 1]) add(box(0.016, 0.16, 0.12), GREY, TURRET, s * 0.06, 0.24, 0);
  // Ammo box, its lid and catches.
  add(box(0.13, 0.15, 0.24), TAN, TURRET, -0.2, 0.15, 0.03);
  add(box(0.14, 0.02, 0.25), OLIVE_DARK, TURRET, -0.2, 0.235, 0.03);
  add(box(0.02, 0.03, 0.04), BLACK, TURRET, -0.27, 0.2, 0.03);
  // Sensor head on its post: a camera block with a dome on top and two lenses.
  add(tube(0.022, 0.2, 'y', 10), GREY, TURRET, 0.18, 0.2, 0.06);
  add(box(0.1, 0.12, 0.12), SENSOR, TURRET, 0.18, 0.36, 0.05);
  add(new THREE.SphereGeometry(0.058, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), SENSOR, TURRET, 0.18, 0.42, 0.05);
  add(tube(0.03, 0.02, 'z', 14), BLACK, TURRET, 0.18, 0.37, -0.02);
  add(tube(0.022, 0.012, 'z', 14), GLASS, TURRET, 0.18, 0.37, -0.033);
  add(tube(0.012, 0.012, 'z', 10), GLASS, TURRET, 0.205, 0.325, -0.016);
  // Smoke tubes, three, at the turret's left front.
  for (let k = 0; k < 3; k++) add(tube(0.022, 0.09, 'z', 10).rotateX(-0.5), GREY, TURRET, -0.16 + k * 0.045, 0.2 + (k % 2) * 0.012, -0.16);
  // Two whip antennas at the back.
  for (const s of [-1, 1]) add(tube(0.004, 0.42, 'y', 5), BLACK, TURRET, s * 0.09, 0.36, 0.15);

  // The gun: receiver, feed cover, sight, barrel with its heat shield, flash hider, and the belt coming up from the box.
  const muzzle = B.barrel;
  const rise = B.barrelRise;
  add(box(0.07, 0.09, 0.36), BLACK, GUN, 0, rise, 0.0);
  add(box(0.075, 0.025, 0.2), GREY, GUN, 0, rise + 0.055, -0.02);
  add(box(0.04, 0.045, 0.09), BLACK, GUN, 0, rise + 0.09, 0.02);
  add(tube(0.012, 0.014, 'z', 10), GLASS, GUN, 0, rise + 0.095, -0.03);
  add(tube(0.026, 0.28, 'z', 10), STEEL, GUN, 0, rise, -0.31);
  add(tube(0.014, muzzle - 0.26, 'z', 10), BLACK, GUN, 0, rise, -(0.18 + (muzzle - 0.26) / 2));
  add(tube(0.019, 0.07, 'z', 10), BLACK, GUN, 0, rise, -(muzzle - 0.035));
  add(box(0.012, 0.06, 0.012), BLACK, GUN, 0, rise - 0.035, -0.46);
  add(box(0.05, 0.03, 0.05), BLACK, GUN, 0, rise - 0.055, 0.12);
  // The belt: a run of links from the receiver's left down towards the ammo box (it rides with the gun).
  for (let k = 0; k < 5; k++) add(box(0.032, 0.012, 0.03).rotateZ(0.6), 0x8a7a3a, GUN, -0.05 - k * 0.022, rise - 0.01 - k * 0.022, 0.0);

  // The legs: a hip actuator, the thigh with its knee motor, the shin, and a rubber foot.
  LEGS.forEach((l, i) => {
    const s = l.x;
    add(tube(0.06, 0.06, 'x', 16), GREY, legBone(i, 1), 0, 0, 0);
    add(tube(0.03, 0.065, 'x', 12), STEEL, legBone(i, 1), s * 0.035, 0, 0);
    add(box(0.055, B.thigh + 0.02, 0.085), OLIVE, legBone(i, 1), 0, -B.thigh / 2, 0);
    add(box(0.06, B.thigh * 0.55, 0.04), OLIVE_DARK, legBone(i, 1), 0, -B.thigh * 0.45, 0.04);
    add(tube(0.042, 0.075, 'x', 14), GREY, legBone(i, 2), 0, 0, 0);
    add(tube(0.022, 0.08, 'x', 10), STEEL, legBone(i, 2), s * 0.01, 0, 0);
    // The shin tapers to the foot.
    const shin = new THREE.CylinderGeometry(0.026, 0.017, B.shin - 0.02, 8).scale(1, 1, 1.35);
    add(shin, GREY, legBone(i, 2), 0, -B.shin / 2, 0);
    add(box(0.035, B.shin * 0.45, 0.03), OLIVE_DARK, legBone(i, 2), 0, -B.shin * 0.3, -0.03);
    add(new THREE.SphereGeometry(B.foot, 12, 8), RUBBER, legBone(i, 2), 0, -B.shin, 0);
  });
  const merged = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  merged.computeBoundingSphere();
  // Room for the legs to move and the gun to swing round.
  merged.boundingSphere!.radius = 1.3;
  return merged;
}

/** One robot as drawn. */
interface View {
  mesh: THREE.SkinnedMesh;
  bones: THREE.Bone[];
  gait: RobotGait;
  drone: Drone;
  state: DroneState;
  x: number;
  y: number;
  z: number;
  heading: number;
  /** The turret's yaw in the world and the guns' elevation, as drawn. */
  turret: number;
  aim: number;
  /** 0 sitting, 1 standing. */
  stand: number;
  seen: number;
  smokeAt: number;
}

/** Seeded per robot: a wreck lies the same way for everyone. */
function seeded(id: number, k: number): number {
  const s = Math.sin(id * 12.9898 + k * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** The pilot's own robot this frame, as predicted. */
export interface OwnRobot {
  id: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  yaw: number;
  aim: number;
  vx: number;
  vz: number;
}

export class RobotsView {
  readonly group = new THREE.Group();
  /** Built on the first robot seen (nothing to download: it's made here). */
  private geometry: THREE.BufferGeometry | null = null;
  private material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15 });
  private views = new Map<number, View>();
  private own: OwnRobot | null = null;
  private clock = 0;
  private bodyInverse = new THREE.Matrix4();
  private tmp = new THREE.Vector3();
  /** The floor's height near (x, z) for its feet (the client's ground ray). */
  ground: (x: number, z: number, near: number) => number = (_x, _z, near) => near;
  /** A wreck's smoke, the blast as it's wrecked, sparks where a round hits it, and each footfall (x, y, z, which leg). */
  onSmoke?: (x: number, y: number, z: number) => void;
  onCrash?: (x: number, y: number, z: number) => void;
  onHit?: (x: number, y: number, z: number) => void;
  onStep?: (x: number, y: number, z: number, id: number) => void;

  constructor() {
    this.group.name = 'robots';
  }

  /** The robot dogs in a new snapshot (other drones are DronesView's). */
  sync(drones: readonly Drone[]): void {
    const live = new Set<number>();
    for (const d of drones) {
      if (d.kind !== DroneKind.Robot) continue;
      live.add(d.id);
      let v = this.views.get(d.id);
      if (!v) v = this.add(d);
      if (d.health < v.drone.health && d.state !== DroneState.Wrecked) this.onHit?.(v.x, v.y + 0.7, v.z);
      if (d.state === DroneState.Wrecked && v.state !== DroneState.Wrecked) this.onCrash?.(v.x, v.y + 0.5, v.z);
      v.drone = d;
      v.state = d.state;
      v.seen = this.clock;
    }
    for (const [id, v] of this.views) {
      if (live.has(id)) continue;
      this.remove(id, v);
    }
  }

  private remove(id: number, v: View): void {
    this.group.remove(v.mesh);
    v.mesh.skeleton.dispose();
    this.views.delete(id);
  }

  private add(d: Drone): View {
    this.geometry ??= robotGeometry();
    const layout = boneLayout();
    const bones = layout.map((b, i) => {
      const bone = new THREE.Bone();
      bone.name = `robot-${i}`;
      bone.position.set(...b.at);
      return bone;
    });
    layout.forEach((b, i) => {
      if (b.parent >= 0) bones[b.parent]!.add(bones[i]!);
    });
    const mesh = new THREE.SkinnedMesh(this.geometry, this.material);
    mesh.name = `robot-${d.id}`;
    mesh.castShadow = true;
    mesh.add(bones[BODY]!);
    mesh.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(bones));
    this.group.add(mesh);
    const sitting = d.state !== DroneState.Flying;
    const v: View = { mesh, bones, gait: new RobotGait(), drone: d, state: d.state, x: d.x, y: d.y, z: d.z, heading: d.heading ?? d.yaw, turret: d.yaw, aim: d.aim ?? 0, stand: sitting ? 0 : 1, seen: this.clock, smokeAt: 0 };
    this.views.set(d.id, v);
    return v;
  }

  /** The pilot's own robot this frame, from their prediction (null when not walking one). */
  setOwn(own: OwnRobot | null): void {
    this.own = own;
  }

  list(): Drone[] {
    return [...this.views.values()].map((v) => v.drone);
  }

  /** Where a robot is drawn now: its body and the gait (tests, screenshots, the pilot's camera). */
  drawn(id: number): { x: number; y: number; z: number; heading: number; turret: number; aim: number; stand: number; body: { x: number; y: number; z: number; pitch: number; roll: number }; feet: { x: number; y: number; z: number; swinging: boolean }[]; phase: number; steps: number } | undefined {
    const v = this.views.get(id);
    if (!v) return undefined;
    const b = v.gait.body;
    return { x: v.x, y: v.y, z: v.z, heading: v.heading, turret: v.turret, aim: v.aim, stand: v.stand, body: { x: b.x, y: b.y, z: b.z, pitch: b.pitch, roll: b.roll }, feet: v.gait.feet.map((f) => ({ x: f.x, y: f.y, z: f.z, swinging: f.swinging })), phase: v.gait.phase, steps: v.gait.steps };
  }

  /** The muzzle of a robot's gun as drawn, into `out`; false if there's no such robot. */
  muzzle(id: number, out: THREE.Vector3): boolean {
    const v = this.views.get(id);
    if (!v) return false;
    v.bones[GUN]!.updateWorldMatrix(true, false);
    out.set(0, ROBOT_BODY.barrelRise, -ROBOT_BODY.barrel).applyMatrix4(v.bones[GUN]!.matrixWorld);
    return true;
  }

  /** The point the pilot's camera follows: the turret's trunnion as drawn. */
  trunnion(id: number, out: THREE.Vector3): boolean {
    const v = this.views.get(id);
    if (!v) return false;
    v.bones[GUN]!.updateWorldMatrix(true, false);
    out.setFromMatrixPosition(v.bones[GUN]!.matrixWorld);
    return true;
  }

  /** The sensor head's lens as drawn (the gun camera's eye), into `out`. */
  sensor(id: number, out: THREE.Vector3): boolean {
    const v = this.views.get(id);
    if (!v) return false;
    v.bones[TURRET]!.updateWorldMatrix(true, false);
    out.set(0.18, 0.37, -0.05).applyMatrix4(v.bones[TURRET]!.matrixWorld);
    return true;
  }

  /** Once a frame. */
  update(dt: number): void {
    this.clock += dt;
    for (const [id, v] of this.views) {
      const d = v.drone;
      const own = this.own && this.own.id === id ? this.own : null;
      let vx = d.vx;
      let vz = d.vz;
      const walking = d.state === DroneState.Flying;
      if (own) {
        v.x = own.x;
        v.y = own.y;
        v.z = own.z;
        v.heading = own.heading;
        v.turret = own.yaw;
        v.aim = own.aim;
        vx = own.vx;
        vz = own.vz;
      } else {
        // Carried on along its velocity since the snapshot, then eased to (the gait smooths what's left).
        const ahead = walking ? Math.min(0.2, this.clock - v.seen) : 0;
        if (!walking) vx = vz = 0;
        const k = Math.min(1, dt * 12);
        v.x += (d.x + vx * ahead - v.x) * k;
        v.y += (d.y - v.y) * k;
        v.z += (d.z + vz * ahead - v.z) * k;
        if (Math.hypot(d.x - v.x, d.z - v.z) > 3) {
          v.x = d.x;
          v.y = d.y;
          v.z = d.z;
        }
        v.heading += wrap((d.heading ?? d.yaw) - v.heading) * Math.min(1, dt * 12);
        v.turret += wrap(d.yaw - v.turret) * Math.min(1, dt * 14);
        v.aim += ((d.aim ?? 0) - v.aim) * Math.min(1, dt * 14);
      }
      // Standing up to walk, folding down when let go.
      const stand = walking ? 1 : 0;
      const rate = dt / (ROBOT_SIT_TICKS * TICK_DT);
      v.stand = stand > v.stand ? Math.min(1, v.stand + rate) : Math.max(0, v.stand - rate);
      if (d.state === DroneState.Wrecked) this.wreck(id, v, dt);
      else {
        v.gait.update({ x: v.x, y: v.y, z: v.z, heading: v.heading, vx, vz, dt, stand: v.stand, ground: this.ground });
        for (const leg of v.gait.landed) {
          const f = v.gait.feet[leg]!;
          this.onStep?.(f.x, f.y, f.z, id);
        }
      }
      this.pose(v);
    }
  }

  /** A wreck: down on its belly, tipped over the way its id says, legs splayed, the turret slewed, smoking. */
  private wreck(id: number, v: View, dt: number): void {
    const g = v.gait;
    const b = g.body;
    const floor = this.ground(v.x, v.z, v.y);
    b.x = v.x;
    b.z = v.z;
    b.yaw = v.heading;
    b.y += (floor + 0.14 - b.y) * Math.min(1, dt * 6);
    b.pitch += ((seeded(id, 1) - 0.5) * 0.3 - b.pitch) * Math.min(1, dt * 6);
    b.roll += ((seeded(id, 2) < 0.5 ? -1 : 1) * (0.25 + seeded(id, 3) * 0.2) - b.roll) * Math.min(1, dt * 6);
    v.turret = v.heading + (seeded(id, 4) - 0.5) * 2.4;
    v.aim = -0.35;
    const c = Math.cos(v.heading);
    const s = Math.sin(v.heading);
    g.feet.forEach((f, i) => {
      // Out wide from the hips, flat on the ground.
      const l = LEGS[i]!;
      const lx = l.x * 0.5;
      const lz = l.z * 0.52;
      f.x = v.x + c * lx + s * lz;
      f.z = v.z - s * lx + c * lz;
      f.y = this.ground(f.x, f.z, floor);
      f.swinging = false;
    });
    v.smokeAt -= dt;
    if (v.smokeAt <= 0) {
      v.smokeAt = 0.12;
      this.onSmoke?.(v.x, b.y + 0.3, v.z);
    }
  }

  /** Lays the bones out for the gait's body and feet: the body's attitude, the turret and the legs by IK. */
  private pose(v: View): void {
    const b = v.gait.body;
    const m = v.mesh;
    m.position.set(b.x, b.y, b.z);
    m.rotation.set(b.pitch, b.yaw, b.roll, 'YXZ');
    m.updateMatrixWorld(false);
    v.bones[TURRET]!.rotation.y = wrap(v.turret - b.yaw);
    v.bones[GUN]!.rotation.x = v.aim;
    this.bodyInverse.copy(m.matrixWorld).invert();
    const B = ROBOT_BODY;
    v.gait.feet.forEach((f, i) => {
      const l = LEGS[i]!;
      // The foot's ball centre, in the body's own frame, from the leg's top (the thigh's pivot).
      const p = this.tmp.set(f.x, f.y + B.foot, f.z).applyMatrix4(this.bodyInverse);
      const rx = p.x - l.x * B.legX;
      const ry = p.y - HIP_Y;
      const rz = p.z - l.z * B.hipZ;
      // Swung out at the hip to the foot's side, then the thigh and knee in that plane.
      const abduct = Math.atan2(rx, -ry);
      const down = Math.hypot(rx, ry);
      const { hip, knee } = legIk(-rz, down, B.thigh, B.shin);
      v.bones[legBone(i, 0)]!.rotation.set(0, 0, abduct);
      v.bones[legBone(i, 1)]!.rotation.set(hip, 0, 0);
      v.bones[legBone(i, 2)]!.rotation.set(knee, 0, 0);
    });
  }

  dispose(): void {
    for (const [id, v] of this.views) this.remove(id, v);
    this.geometry?.dispose();
    this.geometry = null;
    this.material.dispose();
  }
}
