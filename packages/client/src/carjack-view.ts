import * as THREE from 'three/webgpu';
import { CHEETAH, JACK_EJECT, JACK_SPOTS, jackBeats, span } from '@game/shared';
import type { DriverFit } from './seated-pose';
import { reach, riderRig } from './ride-pose';

/**
 * The carjack drawn from its progress (shared carjack.ts): where the thief stands and turns, and how the driver is
 * hauled out of their seat. Everything here is a pure function of the progress and the car's seat, so every client
 * draws the same moment from the same snapshot, and the local thief draws it from their own prediction.
 */

const smooth = (t: number): number => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** The shorter way round from angle `a` to `b`, `t` of the way. */
export function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/** Facing the car's side (its +x), in the car's frame (yaw 0 faces its nose, -z). */
const FACE_CAR = -Math.PI / 2;
/** Facing the open doorway from where the thief hauls. */
const FACE_DOORWAY = Math.atan2(-(JACK_SPOTS.doorway.x - JACK_SPOTS.haul.x), -(JACK_SPOTS.doorway.z - JACK_SPOTS.haul.z));
/** The twist the throw puts into the thief: round toward where the driver goes. */
const FACE_THROW = 0.55;
/** How far into the way in (`enter`) the thief's weight goes onto the seat: from there the seated pose takes over. */
export const SIT_AT = 0.35;
/** Facing at the sill as the hip goes over it: part of the way from side-on to forward. */
const SIT_YAW = -0.7;

export interface ThiefPose {
  /** Feet, in the car's frame (x right, z back), and facing (0 to the car's nose). */
  x: number;
  z: number;
  yaw: number;
  /** The door pull clip's progress (Locomotion.doorPull), or null once they've let go. */
  pull: number | null;
  /** Dropping onto the seat: null until their weight goes onto it, then 0..1 from standing at the sill to sitting at the wheel. */
  sit: number | null;
}

/** Where the thief is at progress `u` through the pull, for a car whose driver's seat is `fit`. */
export function thiefPose(u: number, fit: DriverFit): ThiefPose {
  const b = jackBeats(u);
  const S = JACK_SPOTS;
  let x: number = S.haul.x;
  let z: number = S.haul.z;
  let yaw = FACE_CAR;
  if (u < 0.07) {
    // A lunge to the handle.
    const t = smooth(span(u, 0, 0.07));
    x = lerp(S.haul.x, S.handle.x, t);
    z = lerp(S.haul.z, S.handle.z, t);
  } else if (u < 0.2) {
    // Backing off with the handle as the door swings out, turning to the opening.
    const t = smooth(span(u, 0.07, 0.2));
    x = lerp(S.handle.x, S.haul.x, t);
    z = lerp(S.handle.z, S.haul.z, t);
    yaw = lerpAngle(FACE_CAR, FACE_DOORWAY, t);
  } else if (u < 0.55) {
    yaw = FACE_DOORWAY;
    // The throw: the body wrenches round with the driver, and back.
    if (u > JACK_EJECT - 0.05) yaw = lerpAngle(FACE_DOORWAY, FACE_THROW, Math.sin(Math.PI * span(u, JACK_EJECT - 0.05, 0.55)));
  } else {
    // Into the doorway, square to the car, then ducking in.
    const t = b.step;
    const door = S.doorway;
    x = lerp(S.haul.x, door.x, t);
    z = lerp(S.haul.z, lerp(door.z, fit.hip.z + 0.1, 0.5), t);
    yaw = lerpAngle(FACE_DOORWAY, FACE_CAR, smooth(span(u, 0.55, 0.6)));
    if (b.enter > 0) {
      const e = Math.min(1, b.enter / SIT_AT);
      // Feet to the sill's edge under the hip, turning toward the front as the hip goes over the sill.
      x = lerp(x, -CHEETAH.halfWidth + 0.02, smooth(e));
      z = lerp(z, fit.hip.z + 0.05, smooth(e));
      yaw = lerpAngle(FACE_CAR, SIT_YAW, smooth(e));
    }
  }
  const sit = b.enter >= SIT_AT ? smooth(span(b.enter, SIT_AT, 1)) : null;
  return { x, z, yaw, pull: b.pull, sit };
}

/** A point of a car's frame in the world (flat: the car's yaw only). */
export function carToWorld(car: { x: number; y: number; z: number; yaw: number }, lx: number, lz: number, out: THREE.Vector3): THREE.Vector3 {
  const c = Math.cos(car.yaw);
  const s = Math.sin(car.yaw);
  // Right is (cos, -sin), back is (sin, cos).
  return out.set(car.x + c * lx + s * lz, car.y, car.z - s * lx + c * lz);
}

/** How far the driver has come, and where their hip goes, at progress `u`: the seat to standing just out of the door. */
export interface HaulPose {
  /** The startled flinch, 0..1 (arms up, away from the door). */
  flinch: number;
  /** Seat to standing, 0..1 (eased). */
  haul: number;
  /** The hip joint, in the car's frame. */
  hip: THREE.Vector3;
  /** Facing, in the car's frame: 0 forward, PI/2 out of the driver's door. */
  yaw: number;
}

/**
 * The driver at progress `u`: flinching in the seat as the door comes open, then dragged up over the sill by the collar
 * and turned out of the door, landing on their feet where the server throws them from (JACK_SPOTS.out). `stand` is
 * the height of their hip standing.
 */
export function haulPose(u: number, fit: DriverFit, stand: number, out = new THREE.Vector3()): HaulPose {
  const b = jackBeats(u);
  const h = b.haul;
  const o = JACK_SPOTS.out;
  // A quadratic curve: up and out over the sill, then down onto their feet outside.
  const p0x = fit.hip.x;
  const p0y = fit.hip.y;
  const p0z = fit.hip.z;
  const p1x = -CHEETAH.halfWidth + 0.05;
  const p1y = Math.max(p0y + 0.42, stand + 0.05);
  const p1z = fit.hip.z;
  const p2x = o.x;
  const p2y = stand;
  const p2z = o.z;
  const a = (1 - h) * (1 - h);
  const m = 2 * h * (1 - h);
  const c = h * h;
  out.set(a * p0x + m * p1x + c * p2x, a * p0y + m * p1y + c * p2y, a * p0z + m * p1z + c * p2z);
  // Leaning away from the thief as the door opens, then turned bodily out of the door.
  const yaw = -0.25 * b.flinch * (1 - h) + (Math.PI / 2) * smooth(Math.min(1, h * 1.25));
  return { flinch: b.flinch, haul: h, hip: out, yaw };
}

/** Rocketbox bones above the waist (the thighs hang off the spine, so the spine itself is left out). */
const UPPER = /Spine1|Spine2|Neck|Head|Clavicle|UpperArm|Forearm|Hand|Finger/;

/** A pose sampled from a clip: each bone's rotation, in `DriverHaul.bones` order. */
type Pose = THREE.Quaternion[];

/**
 * One driver being hauled out of a car: their seated pose, a flinch and a stagger sampled once from their clip set,
 * and a blend between them each frame. Lives as long as the haul (the body isn't reused afterwards).
 */
export class DriverHaul {
  readonly bones: THREE.Bone[] = [];
  private seated: Pose;
  private flinchPose: Pose | null = null;
  private haulPose: Pose | null = null;
  private upper: boolean[];
  /** The hip height standing (from the stagger pose once sampled, else a typical adult's). */
  stand = 0.94;
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private hipAt = new THREE.Vector3();
  private yawQ = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  private seatedScale: number;
  private pelvis: THREE.Object3D | null = null;

  constructor(readonly body: THREE.Object3D, readonly dead: boolean) {
    body.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones.push(o as THREE.Bone);
    });
    this.seated = this.bones.map((b) => b.quaternion.clone());
    this.upper = this.bones.map((b) => UPPER.test(b.name));
    this.pelvis = this.bones.find((b) => /Pelvis$/.test(b.name)) ?? this.bones.find((b) => /^Bip01$/.test(b.name)) ?? null;
    this.seatedScale = body.scale.x;
  }

  /** Samples the flinch and the stagger from the body's clip sets (once they've loaded). */
  sample(flinch: THREE.AnimationClip | null, flinchAt: number, stagger: THREE.AnimationClip | null, staggerAt: number): void {
    const mixer = new THREE.AnimationMixer(this.body);
    const take = (clip: THREE.AnimationClip, at: number): Pose => {
      const action = mixer.clipAction(clip);
      action.play();
      action.time = Math.min(at, clip.duration);
      action.setEffectiveWeight(1);
      mixer.update(0);
      const pose = this.bones.map((b) => b.quaternion.clone());
      action.stop();
      return pose;
    };
    const keep = this.bones.map((b) => b.position.clone());
    if (flinch) this.flinchPose = take(flinch, flinchAt);
    if (stagger) {
      this.haulPose = take(stagger, staggerAt);
      // The stagger's own hip height, measured with the body upright at its own scale.
      if (this.pelvis) {
        const s = this.body.scale.x;
        this.body.scale.setScalar(1);
        this.body.position.set(0, 0, 0);
        this.body.quaternion.identity();
        this.body.updateMatrixWorld(true);
        const y = this.pelvis.getWorldPosition(this.v).y;
        if (y > 0.6 && y < 1.3) this.stand = y;
        this.body.scale.setScalar(s);
      }
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(this.body);
    // The clips moved the root bone too: back where the seat put it, so the hip lands where this class puts it.
    this.bones.forEach((b, i) => b.position.copy(keep[i]!));
    this.bones.forEach((b, i) => b.quaternion.copy(this.seated[i]!));
  }

  get sampled(): boolean {
    return this.haulPose !== null;
  }

  /**
   * Poses the body for progress `u`, in the car's frame (the body's parent carries the car). `hipLocal` is where the
   * pelvis sits in the body's own frame (DriversView keeps it as `userData.hip`).
   */
  apply(u: number, fit: DriverFit, hipLocal: THREE.Vector3): void {
    const pose = haulPose(u, fit, this.stand, this.hipAt);
    const flinch = this.dead ? 0 : pose.flinch * (1 - pose.haul);
    // A body that's dead comes out limp: halfway to standing at most.
    const haul = this.dead ? pose.haul * 0.45 : pose.haul;
    for (let i = 0; i < this.bones.length; i++) {
      const q = this.q.copy(this.seated[i]!);
      if (flinch > 0 && this.flinchPose && this.upper[i]) q.slerp(this.flinchPose[i]!, flinch * 0.85);
      if (haul > 0 && this.haulPose) q.slerp(this.haulPose[i]!, haul);
      this.bones[i]!.quaternion.copy(q);
    }
    const scale = lerp(this.seatedScale, 1, pose.haul);
    this.body.scale.setScalar(scale);
    this.body.quaternion.copy(this.yawQ.setFromAxisAngle(this.up, pose.yaw));
    // The root goes where it puts the pelvis on the path.
    this.body.position.copy(pose.hip).sub(this.v.copy(hipLocal).multiplyScalar(scale).applyQuaternion(this.body.quaternion));
    this.body.updateMatrixWorld(true);
  }
}

/** Driver haul progress beyond which the driver is out and the server's person on the street takes over. */
export const HAUL_DONE = JACK_EJECT;

/** Seconds a called-off carjack's door takes to swing shut again. */
const DOOR_LET_GO = 0.45;
/** Snap a car's drawn carjack to the snapshot's when it's this far out of step (a late join, a lost packet). */
const JACK_RESYNC = 0.08;

/**
 * Each carjack's progress as drawn: run on smoothly at real time between the 30 Hz ticks it arrives in, snapping only
 * when it falls well out of step. A carjack that stops before the thief is in lets its door swing shut.
 */
export class JackClock {
  private jacks = new Map<number, { thief: number; u: number; door: number; live: boolean }>();

  constructor(private seconds: number) {}

  /** `targets`: each car being jacked this frame, by car id, with its thief and their progress (0..1). */
  update(targets: ReadonlyMap<number, { thief: number; u: number }>, dt: number): void {
    for (const [car, t] of targets) {
      const j = this.jacks.get(car);
      if (!j || !j.live || j.thief !== t.thief) {
        this.jacks.set(car, { thief: t.thief, u: t.u, door: jackBeats(t.u).door, live: true });
        continue;
      }
      // Never runs past the next tick's progress by more than a tick, and never backwards.
      const next = Math.min(1, j.u + dt / this.seconds);
      j.u = Math.abs(next - t.u) > JACK_RESYNC ? t.u : Math.max(j.u, Math.min(next, t.u + 1.5 / (this.seconds * 30)));
      j.door = jackBeats(j.u).door;
    }
    for (const [car, j] of this.jacks) {
      if (targets.has(car)) continue;
      j.live = false;
      j.door = Math.max(0, j.door - dt / DOOR_LET_GO);
      if (j.door <= 0) this.jacks.delete(car);
    }
  }

  /** The carjack on car `id` drawn this frame: who and how far through, or null. */
  get(id: number): { thief: number; u: number } | null {
    const j = this.jacks.get(id);
    return j?.live ? j : null;
  }

  /** How far open car `id`'s driver's door is drawn, 0..1 (0 when nobody's at it). */
  door(id: number): number {
    return this.jacks.get(id)?.door ?? 0;
  }

  /** Every car whose driver's door is drawn open this frame (a carjack's, or one swinging shut after it), by car id. */
  doors(): Map<number, number> {
    const out = new Map<number, number>();
    for (const [car, j] of this.jacks) out.set(car, j.door);
    return out;
  }

  /** Every carjack in progress (car id, thief, progress). */
  *live(): IterableIterator<{ car: number; thief: number; u: number }> {
    for (const [car, j] of this.jacks) if (j.live) yield { car, thief: j.thief, u: j.u };
  }

  get size(): number {
    return this.jacks.size;
  }

  clear(): void {
    this.jacks.clear();
  }
}

/**
 * Dropping into the seat: the body as it stood at the sill (held from the frame before it sat) blended into the seated
 * pose the vehicle seating puts on it, bone by bone, with the root carried from one to the other.
 */
export class EntryBlend {
  private bones = new WeakMap<THREE.Object3D, THREE.Bone[]>();
  private held = new WeakMap<THREE.Object3D, { pose: THREE.Quaternion[]; at: THREE.Vector3; turn: THREE.Quaternion; scale: number }>();
  private q = new THREE.Quaternion();

  private bonesOf(avatar: THREE.Object3D): THREE.Bone[] {
    let list = this.bones.get(avatar);
    if (!list) {
      list = [];
      avatar.traverse((o) => {
        if ((o as THREE.Bone).isBone) list!.push(o as THREE.Bone);
      });
      this.bones.set(avatar, list);
    }
    return list;
  }

  /** Holds the avatar's pose as it stands (called every frame until it sits). */
  hold(avatar: THREE.Object3D): void {
    const bones = this.bonesOf(avatar);
    const h = this.held.get(avatar) ?? { pose: bones.map(() => new THREE.Quaternion()), at: new THREE.Vector3(), turn: new THREE.Quaternion(), scale: 1 };
    bones.forEach((b, i) => h.pose[i]!.copy(b.quaternion));
    h.at.copy(avatar.position);
    h.turn.copy(avatar.quaternion);
    h.scale = avatar.scale.x;
    this.held.set(avatar, h);
  }

  /** After the seating posed it: `k` (0..1) of the way from the held standing pose to the seated one. */
  blend(avatar: THREE.Object3D, k: number): void {
    const h = this.held.get(avatar);
    if (!h || k >= 1) return;
    const bones = this.bonesOf(avatar);
    bones.forEach((b, i) => b.quaternion.copy(this.q.copy(h.pose[i]!).slerp(b.quaternion, k)));
    avatar.position.lerpVectors(h.at, avatar.position, k);
    avatar.quaternion.copy(this.q.copy(h.turn).slerp(avatar.quaternion, k));
    avatar.scale.setScalar(lerp(h.scale, avatar.scale.x, k));
    avatar.updateMatrixWorld(true);
  }

  /** Forgets an avatar that is no longer getting in. */
  drop(avatar: THREE.Object3D): void {
    this.held.delete(avatar);
  }
}

const shut = {
  hand: new THREE.Vector3(),
  goal: new THREE.Vector3(),
  pole: new THREE.Vector3(),
};

/**
 * How far the thief's left hand has gone from the wheel to the door's pull handle at progress `u`: reaching out as
 * they land in the seat, hauling it shut, and back to the wheel as it slams.
 */
export function doorReach(u: number): number {
  return smooth(span(u, 0.79, 0.85)) * (1 - smooth(span(u, 0.96, 1)));
}

/**
 * The thief, sat at the wheel, reaches out for the open door's pull handle and drags it shut: two-bone IK on the left
 * arm, over the seated pose, toward the handle as the door swings (car frame: `hinge` its hinge line, `door` its
 * outline, `swing` its opening now in rad). `matrix` places the car's frame in the world.
 */
export function pullDoorShut(avatar: THREE.Object3D, matrix: THREE.Matrix4, hinge: { x: number; z: number }, door: { front: number; rear: number; sill: number; top: number }, swing: number, weight: number): void {
  const rig = riderRig(avatar);
  const arm = rig?.arms.L;
  if (!arm || weight <= 0) return;
  // The pull handle: inboard of the skin, about two thirds back along the door, at the armrest.
  const along = (door.rear - door.front) * 0.62;
  const inboard = 0.14;
  const hx = inboard * Math.cos(swing) - along * Math.sin(swing);
  const hz = inboard * Math.sin(swing) + along * Math.cos(swing);
  shut.goal.set(hinge.x + hx, door.sill + (door.top - door.sill) * 0.42, hinge.z + hz).applyMatrix4(matrix);
  arm[2].getWorldPosition(shut.hand);
  shut.goal.lerpVectors(shut.hand, shut.goal, weight);
  // Elbow out and down, toward the door.
  shut.pole.set(-1, -0.6, 0.3).transformDirection(matrix).add(arm[1].getWorldPosition(shut.hand));
  reach(arm, shut.goal, shut.pole);
}

/** How long, s, and how near, m, a person who goes down must be to a carjack's throw to tumble out with its shove. */
const THROW_FOR = 1.5;
const THROW_NEAR = 1.2;

/**
 * Drivers just thrown out of cars (shared jackEject, worked out from the drawn car as the jack passes JACK_EJECT): the
 * person the server puts there tumbles out with the shove instead of folding up on the spot, since a ped's snapshot
 * carries no velocity. Belongs to the world session.
 */
export class JackThrows {
  private list: Array<{ car: number; x: number; z: number; vx: number; vz: number; at: number; taken: boolean }> = [];

  add(car: number, x: number, z: number, vx: number, vz: number, now: number): void {
    this.list.push({ car, x, z, vx, vz, at: now, taken: false });
  }

  /** The shove of a recent throw near (x, z), or null; the throw's driver is drawn from now on. */
  near(x: number, z: number, now: number): { vx: number; vz: number; thrown: true } | null {
    this.list = this.list.filter((t) => now - t.at <= THROW_FOR);
    for (const t of this.list) {
      if (Math.hypot(t.x - x, t.z - z) >= THROW_NEAR) continue;
      t.taken = true;
      return { vx: t.vx, vz: t.vz, thrown: true };
    }
    return null;
  }

  /** Whether the driver thrown out of car `car` is drawn as a person on the street yet. */
  taken(car: number): boolean {
    return this.list.some((t) => t.car === car && t.taken);
  }

  get size(): number {
    return this.list.length;
  }

  clear(): void {
    this.list.length = 0;
  }
}
