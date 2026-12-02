import * as THREE from 'three/webgpu';
import { aimBone, turnBone } from './seated-pose';
import { solveElbow } from './weapons';

/**
 * Someone on fire flailing as they run: both arms thrashing about the head and shoulders, beating at the flames, the
 * body twisting and the head thrown about, over whatever the run clip does. Like the infected pose (infected.ts), it is
 * laid on after the mixer each frame and taken off before the next update, so nothing stacks.
 */

type Side = 'L' | 'R';
interface Rig {
  spine: THREE.Object3D;
  spine1: THREE.Object3D | null;
  head: THREE.Object3D | null;
  arms: Record<Side, [THREE.Object3D, THREE.Object3D, THREE.Object3D] | null>;
  bones: THREE.Object3D[];
  base: THREE.Quaternion[];
  posed: boolean;
}

const rigs = new WeakMap<THREE.Object3D, Rig | null>();

function rigOf(avatar: THREE.Object3D): Rig | null {
  if (rigs.has(avatar)) return rigs.get(avatar)!;
  const get = (name: string): THREE.Object3D | null => avatar.getObjectByName(name) ?? avatar.getObjectByName(name.replace(/_/g, ' ')) ?? null;
  const chain = (a: string, b: string, c: string): [THREE.Object3D, THREE.Object3D, THREE.Object3D] | null => {
    const x = get(a);
    const y = get(b);
    const z = get(c);
    return x && y && z ? [x, y, z] : null;
  };
  const spine = get('Bip01_Spine');
  if (!spine) {
    // Not loaded yet (or a dev capsule): ask again next frame.
    return null;
  }
  const rig: Rig = {
    spine,
    spine1: get('Bip01_Spine1'),
    head: get('Bip01_Head'),
    arms: { L: chain('Bip01_L_UpperArm', 'Bip01_L_Forearm', 'Bip01_L_Hand'), R: chain('Bip01_R_UpperArm', 'Bip01_R_Forearm', 'Bip01_R_Hand') },
    bones: [],
    base: [],
    posed: false,
  };
  for (const b of [rig.spine, rig.spine1, rig.head, ...(rig.arms.L ?? []).slice(0, 2), ...(rig.arms.R ?? []).slice(0, 2)]) {
    if (!b) continue;
    rig.bones.push(b);
    rig.base.push(new THREE.Quaternion());
  }
  rigs.set(avatar, rig);
  return rig;
}

const v = { fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3(), goal: new THREE.Vector3(), pole: new THREE.Vector3() };

/**
 * Where a flailing hand goes at `time` s, as offsets from its shoulder in the body's frame (metres: right, up,
 * forward), for `side` (-1 left, 1 right) and a per-person `seed`. Two beats that never line up, so it thrashes rather
 * than waves; the hands sweep from over the head down past the face and out to the side. Pure, for tests.
 */
export function flailReach(time: number, side: number, seed: number): { right: number; up: number; fwd: number } {
  const p = seed * 1.7 + (side > 0 ? 0 : 2.1);
  const a = Math.sin(time * 9.1 + p);
  const b = Math.sin(time * 5.3 + p * 1.9);
  const c = Math.sin(time * 13.7 + p * 0.7);
  return {
    right: side * (0.22 + 0.2 * b + 0.06 * c),
    up: 0.2 + 0.28 * a + 0.08 * c,
    fwd: 0.18 + 0.16 * b * a + 0.06 * c,
  };
}

/** Puts back the bones poseBurning turned. Call before the mixer update each frame. */
export function unposeBurning(avatar: THREE.Object3D): void {
  const rig = rigs.get(avatar);
  if (!rig?.posed) return;
  rig.bones.forEach((b, i) => b.quaternion.copy(rig.base[i]!));
  rig.posed = false;
}

/** The body went limp (a ragdoll owns the bones now): nothing to put back. */
export function dropBurnPose(avatar: THREE.Object3D): void {
  const rig = rigs.get(avatar);
  if (rig) rig.posed = false;
}

/**
 * Lays the flailing on `avatar` facing `yaw` (forward is -Z turned by it), `time` s into the fire, `seed` to set
 * people apart. Call after the mixer update, and unposeBurning before the next one.
 */
export function poseBurning(avatar: THREE.Object3D, yaw: number, time: number, seed: number): void {
  const rig = rigOf(avatar);
  if (!rig) return;
  rig.bones.forEach((b, i) => rig.base[i]!.copy(b.quaternion));
  rig.posed = true;
  avatar.updateMatrixWorld(true);
  v.fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  v.right.set(-v.fwd.z, 0, v.fwd.x);
  // Doubled up and twisting this way and that, the head thrown about.
  const twist = 0.35 * Math.sin(time * 6.3 + seed) + 0.12 * Math.sin(time * 15.1 + seed * 2.3);
  turnBone(rig.spine, v.up, twist * 0.6);
  turnBone(rig.spine, v.right, -0.12 - 0.08 * Math.sin(time * 7.7 + seed));
  if (rig.spine1) turnBone(rig.spine1, v.up, twist * 0.5);
  if (rig.head) {
    turnBone(rig.head, v.fwd, 0.35 * Math.sin(time * 8.9 + seed * 1.3));
    turnBone(rig.head, v.right, 0.25 * Math.sin(time * 6.1 + seed * 0.7) - 0.15);
  }
  avatar.updateMatrixWorld(true);
  for (const side of ['L', 'R'] as const) {
    const arm = rig.arms[side];
    if (!arm) continue;
    const [upper, fore, hand] = arm;
    const s = side === 'L' ? -1 : 1;
    const shoulder = upper.getWorldPosition(v.a);
    const elbow0 = fore.getWorldPosition(v.b);
    const upperLen = shoulder.distanceTo(elbow0);
    const lowerLen = elbow0.distanceTo(hand.getWorldPosition(v.c));
    const reach = flailReach(time, s, seed);
    v.goal.copy(shoulder).addScaledVector(v.right, reach.right).addScaledVector(v.up, reach.up).addScaledVector(v.fwd, reach.fwd);
    // Keep the hand within the arm's reach, so the elbow bends instead of the arm locking out straight.
    const d = v.goal.distanceTo(shoulder);
    const max = (upperLen + lowerLen) * 0.95;
    if (d > max) v.goal.sub(shoulder).multiplyScalar(max / d).add(shoulder);
    v.pole.copy(v.up).multiplyScalar(-0.4).addScaledVector(v.right, s * 0.8).addScaledVector(v.fwd, -0.2);
    const { elbow } = solveElbow(shoulder, v.goal, upperLen, lowerLen, v.pole);
    aimBone(upper, fore.getWorldPosition(new THREE.Vector3()), elbow);
    aimBone(fore, hand.getWorldPosition(new THREE.Vector3()), v.goal);
  }
}
