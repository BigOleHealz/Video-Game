import * as THREE from 'three/webgpu';
import { aimBone, turnBone } from './seated-pose';
import { solveElbow } from './weapons';
import { bootGoal, gripWeight, lean, poseWeight } from './stomp-view';

/**
 * The head-stomp's body, laid over whatever the clips do: both hands down on the dog's scruff, the trunk folded over
 * it, then the right boot up over its head and down on it (stomp-view.ts has the timing). Like the burning pose
 * (burn-pose.ts) it is applied after the mixer each frame and taken off before the next update, so nothing stacks, and
 * eased in and out by a weight so the body comes out of its clip and back into it.
 */

type Chain = [THREE.Object3D, THREE.Object3D, THREE.Object3D];
interface Rig {
  spine: THREE.Object3D;
  spine1: THREE.Object3D | null;
  head: THREE.Object3D | null;
  arms: { L: Chain | null; R: Chain | null };
  leg: Chain | null;
  /** The bones the pose moves, parents first, with the rotation each had before it. */
  bones: THREE.Object3D[];
  base: THREE.Quaternion[];
  posed: boolean;
}

const rigs = new WeakMap<THREE.Object3D, Rig | null>();

function rigOf(avatar: THREE.Object3D): Rig | null {
  if (rigs.has(avatar)) return rigs.get(avatar)!;
  const get = (name: string): THREE.Object3D | null => avatar.getObjectByName(name) ?? avatar.getObjectByName(name.replace(/_/g, ' ')) ?? null;
  const chain = (a: string, b: string, c: string): Chain | null => {
    const x = get(a);
    const y = get(b);
    const z = get(c);
    return x && y && z ? [x, y, z] : null;
  };
  const spine = get('Bip01_Spine');
  // Not loaded yet (or a dev capsule): ask again next frame.
  if (!spine) return null;
  const rig: Rig = {
    spine,
    spine1: get('Bip01_Spine1'),
    head: get('Bip01_Head'),
    arms: { L: chain('Bip01_L_UpperArm', 'Bip01_L_Forearm', 'Bip01_L_Hand'), R: chain('Bip01_R_UpperArm', 'Bip01_R_Forearm', 'Bip01_R_Hand') },
    leg: chain('Bip01_R_Thigh', 'Bip01_R_Calf', 'Bip01_R_Foot'),
    bones: [],
    base: [],
    posed: false,
  };
  const all = [rig.spine, rig.spine1, rig.head, ...(rig.arms.L ?? []).slice(0, 2), ...(rig.arms.R ?? []).slice(0, 2), ...(rig.leg ?? []).slice(0, 3)];
  for (const b of all) {
    if (!b) continue;
    rig.bones.push(b);
    rig.base.push(new THREE.Quaternion());
  }
  rigs.set(avatar, rig);
  return rig;
}

const v = {
  fwd: new THREE.Vector3(),
  right: new THREE.Vector3(),
  up: new THREE.Vector3(0, 1, 0),
  a: new THREE.Vector3(),
  b: new THREE.Vector3(),
  c: new THREE.Vector3(),
  goal: new THREE.Vector3(),
  pole: new THREE.Vector3(),
  child: new THREE.Vector3(),
  ground: new THREE.Vector3(),
};
const slerped = new THREE.Quaternion();

/** Puts back the bones poseStomp turned. Call before the mixer update each frame. */
export function unposeStomp(avatar: THREE.Object3D): void {
  const rig = rigs.get(avatar);
  if (!rig?.posed) return;
  rig.bones.forEach((b, i) => b.quaternion.copy(rig.base[i]!));
  rig.posed = false;
}

/** The body went limp (a ragdoll owns the bones now): nothing to put back. */
export function dropStompPose(avatar: THREE.Object3D): void {
  const rig = rigs.get(avatar);
  if (rig) rig.posed = false;
}

/**
 * Lays the stomp on `avatar` (heading `yaw`, forward is -Z turned by it), `t` s into it, over the dog's scruff at
 * `dog` (world). Call after the mixer update, and unposeStomp before the next one. Returns the world position of the
 * stomping boot's ankle (for tests and the camera), or null without the rig.
 */
export function poseStomp(avatar: THREE.Object3D, yaw: number, t: number, dog: THREE.Vector3): THREE.Vector3 | null {
  const rig = rigOf(avatar);
  const weight = poseWeight(t);
  if (!rig || weight <= 0.001) return null;
  rig.bones.forEach((b, i) => rig.base[i]!.copy(b.quaternion));
  rig.posed = true;
  avatar.updateMatrixWorld(true);
  avatar.getWorldPosition(v.ground);
  v.fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  v.right.set(-v.fwd.z, 0, v.fwd.x);
  // Folded over (negative about their right is forward), the head kept up to watch what's under it.
  const fold = lean(t);
  turnBone(rig.spine, v.right, -fold * 0.6);
  if (rig.spine1) turnBone(rig.spine1, v.right, -fold * 0.5);
  if (rig.head) turnBone(rig.head, v.right, fold * 0.55);
  avatar.updateMatrixWorld(true);
  // The boot: knee forward, the ankle to where the stomp has it.
  let ankle: THREE.Vector3 | null = null;
  if (rig.leg) {
    const [thigh, calf, foot] = rig.leg;
    const hip = thigh.getWorldPosition(v.a);
    const knee0 = calf.getWorldPosition(v.b);
    const upperLen = hip.distanceTo(knee0);
    const lowerLen = knee0.distanceTo(foot.getWorldPosition(v.c));
    const g = bootGoal(t);
    v.goal.copy(v.ground).addScaledVector(v.fwd, g.fwd).addScaledVector(v.up, g.up).addScaledVector(v.right, g.right);
    const d = v.goal.distanceTo(hip);
    const max = (upperLen + lowerLen) * 0.98;
    if (d > max) v.goal.sub(hip).multiplyScalar(max / d).add(hip);
    v.pole.copy(v.fwd).multiplyScalar(0.9).addScaledVector(v.up, 0.25);
    const { elbow } = solveElbow(hip, v.goal, upperLen, lowerLen, v.pole);
    aimBone(thigh, calf.getWorldPosition(v.child.set(0, 0, 0)), elbow);
    aimBone(calf, foot.getWorldPosition(v.child.set(0, 0, 0)), v.goal);
    ankle = v.goal.clone();
  }
  // The hands: on the dog's neck, either side of it, while it's held.
  const grip = gripWeight(t);
  if (grip > 0.01) {
    for (const side of ['L', 'R'] as const) {
      const arm = rig.arms[side];
      if (!arm) continue;
      const [upper, fore, hand] = arm;
      const s = side === 'L' ? -1 : 1;
      const shoulder = upper.getWorldPosition(v.a);
      const elbow0 = fore.getWorldPosition(v.b);
      const upperLen = shoulder.distanceTo(elbow0);
      const lowerLen = elbow0.distanceTo(hand.getWorldPosition(v.c));
      v.goal.copy(dog).addScaledVector(v.right, s * 0.1);
      const d = v.goal.distanceTo(shoulder);
      const max = (upperLen + lowerLen) * 0.98;
      if (d > max) v.goal.sub(shoulder).multiplyScalar(max / d).add(shoulder);
      v.pole.copy(v.up).multiplyScalar(-0.3).addScaledVector(v.right, s * 0.9).addScaledVector(v.fwd, -0.3);
      const { elbow } = solveElbow(shoulder, v.goal, upperLen, lowerLen, v.pole);
      aimBone(upper, fore.getWorldPosition(v.child.set(0, 0, 0)), elbow);
      aimBone(fore, hand.getWorldPosition(v.child.set(0, 0, 0)), v.goal);
    }
  }
  // Ease the whole pose in and out of the clip's own.
  rig.bones.forEach((b, i) => {
    slerped.copy(rig.base[i]!).slerp(b.quaternion, weight);
    b.quaternion.copy(slerped);
  });
  avatar.updateMatrixWorld(true);
  return ankle;
}
