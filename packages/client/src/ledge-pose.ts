import * as THREE from 'three/webgpu';
import { LedgeKind, type Ledge } from '@game/shared';
import { solveElbow } from './weapons';
import { aimBone } from './seated-pose';

/**
 * Hands on the ledge. The climb clips are a wall climb, with the hands reaching high over the head; on a ledge at
 * chest height they belong on its top. While the body takes its weight on the ledge (from the grab until it's up over
 * the edge) each hand is drawn to a point on the top just behind the face, a shoulder's width apart, with two-bone IK
 * over whatever the clips did. Call after the mixer update, and unposeLedgeHands before the next one.
 */
interface Rig {
  arms: [THREE.Object3D, THREE.Object3D, THREE.Object3D][];
  bones: THREE.Object3D[];
  base: THREE.Quaternion[];
  posed: boolean;
}

const rigs = new WeakMap<THREE.Object3D, Rig | null>();

function rigOf(avatar: THREE.Object3D): Rig | null {
  const known = rigs.get(avatar);
  if (known !== undefined) return known;
  const get = (name: string): THREE.Object3D | null => avatar.getObjectByName(name) ?? avatar.getObjectByName(name.replace(/_/g, ' ')) ?? null;
  const arms: Rig['arms'] = [];
  for (const side of ['L', 'R']) {
    const a = get(`Bip01_${side}_UpperArm`);
    const b = get(`Bip01_${side}_Forearm`);
    const c = get(`Bip01_${side}_Hand`);
    if (a && b && c) arms.push([a, b, c]);
  }
  const rig = arms.length === 2 ? { arms, bones: arms.flatMap(([a, b]) => [a, b]), base: [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()], posed: false } : null;
  rigs.set(avatar, rig);
  return rig;
}

/** How much the hands are on the ledge `t` (0..1) through a move of LedgeKind `kind`: on from the grab until the body is over the edge. */
export function ledgeHandWeight(t: number, kind: number): number {
  const [on, off] = kind === LedgeKind.Onto ? [0.12, 0.78] : kind === LedgeKind.Over ? [0.08, 0.62] : [0.1, 0.72];
  const ramp = 0.1;
  return Math.max(0, Math.min(1, (t - on) / ramp, (off - t) / ramp));
}

const v = { fwd: new THREE.Vector3(), right: new THREE.Vector3(), goal: new THREE.Vector3(), hand: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3(), pole: new THREE.Vector3() };
/** Half the spread of the hands on the ledge (m), and how far back from the face they grip it. */
const GRIP_HALF = 0.22;
const GRIP_BACK = 0.08;

/** Draws the hands of `avatar`, `t` through a move of LedgeKind `kind` over `ledge` facing `yaw`, onto the ledge's top. */
export function poseLedgeHands(avatar: THREE.Object3D, ledge: Ledge, kind: number, yaw: number, t: number): void {
  const w = ledgeHandWeight(t, kind);
  if (w <= 0) return;
  const rig = rigOf(avatar);
  if (!rig) return;
  rig.bones.forEach((b, i) => rig.base[i]!.copy(b.quaternion));
  rig.posed = true;
  avatar.updateMatrixWorld(true);
  v.fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  v.right.set(-v.fwd.z, 0, v.fwd.x);
  // The ledge's top: a move over a thin one aims the feet a hand above it.
  const top = kind === LedgeKind.Onto ? ledge.top : ledge.top - 0.1;
  const back = ledge.reach - GRIP_BACK;
  rig.arms.forEach(([upper, fore, hand], i) => {
    const sign = i === 0 ? -1 : 1;
    const shoulder = upper.getWorldPosition(v.a);
    const elbow0 = fore.getWorldPosition(v.b);
    const upperLen = shoulder.distanceTo(elbow0);
    const lowerLen = elbow0.distanceTo(hand.getWorldPosition(v.hand));
    v.goal.set(ledge.x - v.fwd.x * back + v.right.x * sign * GRIP_HALF, top + 0.03, ledge.z - v.fwd.z * back + v.right.z * sign * GRIP_HALF);
    v.goal.lerpVectors(v.hand, v.goal, w);
    // Elbows out and back, as when pushing up on a wall top.
    v.pole.copy(v.right).multiplyScalar(sign).addScaledVector(v.fwd, -0.6);
    v.pole.y = -0.3;
    const { elbow } = solveElbow(shoulder, v.goal, upperLen, lowerLen, v.pole);
    aimBone(upper, fore.getWorldPosition(new THREE.Vector3()), elbow);
    aimBone(fore, hand.getWorldPosition(new THREE.Vector3()), v.goal);
  });
}

/** Puts back the bones poseLedgeHands turned (three's mixer only rewrites a bone whose keyframed value changes). */
export function unposeLedgeHands(avatar: THREE.Object3D): void {
  const rig = rigs.get(avatar);
  if (!rig?.posed) return;
  rig.bones.forEach((b, i) => b.quaternion.copy(rig.base[i]!));
  rig.posed = false;
}
