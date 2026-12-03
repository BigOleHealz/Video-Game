import * as THREE from 'three/webgpu';
import { JET_BOOST_SPEED } from '@game/shared';

/** The most the body leans into its flight (rad), reached at full boost speed. */
export const JET_MAX_LEAN = 0.32;
/** How fast the lean follows the velocity (1/s): snapshot speeds step, and the body shouldn't twitch with them. */
const LEAN_RATE = 5;

/**
 * The lean a flyer's body takes for its horizontal velocity: toward where it's going, more the faster, as a vector
 * (x, z) in the world whose length is the angle (rad). Pure, for tests.
 */
export function jetLean(vx: number, vz: number): { x: number; z: number } {
  const speed = Math.hypot(vx, vz);
  if (speed < 0.05) return { x: 0, z: 0 };
  const angle = JET_MAX_LEAN * Math.min(1, speed / JET_BOOST_SPEED);
  return { x: (vx / speed) * angle, z: (vz / speed) * angle };
}

/** One step of the drawn lean toward `target`, frame-rate independent. Pure, for tests. */
export function easeLean(current: { x: number; z: number }, target: { x: number; z: number }, dt: number): { x: number; z: number } {
  const k = 1 - Math.exp(-LEAN_RATE * Math.min(dt, 0.1));
  return { x: current.x + (target.x - current.x) * k, z: current.z + (target.z - current.z) * k };
}

const axis = new THREE.Vector3();
const lean = new THREE.Quaternion();
const parent = new THREE.Quaternion();
const local = new THREE.Quaternion();

/**
 * The jetpack's flying pose on top of the clips: the body upright, hanging under the pack with its legs down (the
 * jump's air frame, held, set in main.ts), tilted at the hips toward where it's flying. Turning the pelvis bone turns
 * everything on it (spine, legs, arms) about the hips. After landing the lean eases back out. Per world session;
 * `clear()` with it.
 *
 * The mixer only rewrites a bone whose keyframe value changes, and the held air frame never changes, so the clips
 * don't reset the pelvis each frame: `unpose()` must put the bone back before they run, or each frame's lean stacks
 * on the last and the body tumbles end over end.
 */
export class JetPose {
  private readonly leans = new Map<number, { x: number; z: number }>();
  private readonly pelvises = new WeakMap<THREE.Object3D, THREE.Bone | null>();
  /** The pelvis each flyer's lean last turned, and its rotation before that, to put back. */
  private readonly posed = new Map<number, { bone: THREE.Bone; base: THREE.Quaternion }>();

  /** Before the clips run: puts back the rotation last frame's lean turned the pelvis from. */
  unpose(id: number): void {
    const p = this.posed.get(id);
    if (!p) return;
    p.bone.quaternion.copy(p.base);
    this.posed.delete(id);
  }

  /** After the clips and before anything placed from the bones (the pack, the guns' IK). */
  apply(id: number, avatar: THREE.Object3D, flying: boolean, vx: number, vz: number, dt: number): void {
    const was = this.leans.get(id);
    if (!flying && !was) return;
    const now = easeLean(was ?? { x: 0, z: 0 }, flying ? jetLean(vx, vz) : { x: 0, z: 0 }, dt);
    const angle = Math.hypot(now.x, now.z);
    if (!flying && angle < 0.005) {
      this.leans.delete(id);
      return;
    }
    this.leans.set(id, now);
    if (angle < 1e-4) return;
    let pelvis = this.pelvises.get(avatar);
    if (pelvis === undefined) {
      pelvis = (avatar.getObjectByName('Bip01_Pelvis') as THREE.Bone | undefined) ?? null;
      this.pelvises.set(avatar, pelvis);
    }
    if (!pelvis?.parent) return;
    this.unpose(id);
    this.posed.set(id, { bone: pelvis, base: pelvis.quaternion.clone() });
    // Tipping the top toward the velocity: about the horizontal axis at right angles to it (up × v).
    axis.set(now.z / angle, 0, -now.x / angle);
    lean.setFromAxisAngle(axis, angle);
    pelvis.parent.updateWorldMatrix(true, false);
    pelvis.parent.getWorldQuaternion(parent);
    // In the parent's frame: local' = P⁻¹ · lean · P · local.
    pelvis.quaternion.premultiply(local.copy(parent).invert().multiply(lean).multiply(parent));
  }

  remove(id: number): void {
    this.unpose(id);
    this.leans.delete(id);
  }

  clear(): void {
    for (const id of [...this.posed.keys()]) this.unpose(id);
    this.leans.clear();
  }
}
