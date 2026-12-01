import * as THREE from 'three/webgpu';
import { solveElbow } from './weapons';

/**
 * A driving pose for a Rocketbox body, built once from its bind pose by turning bones toward
 * world-space goals (no clip needed, so any body in the cast can drive). The body reclines into a
 * low sports seat, knees forward to the pedals, hands at ten and two on the wheel.
 *
 * Every measurement is in the body's own frame: it faces -Z with its feet at y = 0, as the avatars do.
 */

/** Seat recline from upright, rad. Sports seats lie well back; it keeps heads under a low roof. */
const RECLINE = 0.58;
/** Wheel centre from the hip joint, m: forward (-Z) and up. */
const WHEEL_FORWARD = 0.42;
const WHEEL_UP = 0.33;
/** Half the spread of the hands on the rim (ten and two). */
const HAND_SPREAD = 0.19;

const tmp = {
  s: new THREE.Vector3(),
  v0: new THREE.Vector3(),
  v1: new THREE.Vector3(),
  q: new THREE.Quaternion(),
  pq: new THREE.Quaternion(),
  wq: new THREE.Quaternion(),
};

/** Turns `bone` so the direction from it to `childPos` points at `goal` instead (all world space). */
export function aimBone(bone: THREE.Object3D, childPos: THREE.Vector3, goal: THREE.Vector3): void {
  bone.getWorldPosition(tmp.s);
  tmp.v0.subVectors(childPos, tmp.s).normalize();
  tmp.v1.subVectors(goal, tmp.s).normalize();
  tmp.q.setFromUnitVectors(tmp.v0, tmp.v1);
  bone.getWorldQuaternion(tmp.wq).premultiply(tmp.q);
  bone.parent!.getWorldQuaternion(tmp.pq);
  bone.quaternion.copy(tmp.pq.invert().multiply(tmp.wq));
  bone.updateMatrixWorld(true);
}

/** Rotates `bone` by `angle` about a world axis, keeping its position. */
export function turnBone(bone: THREE.Object3D, axis: THREE.Vector3, angle: number): void {
  tmp.q.setFromAxisAngle(axis, angle);
  bone.getWorldQuaternion(tmp.wq).premultiply(tmp.q);
  bone.parent!.getWorldQuaternion(tmp.pq);
  bone.quaternion.copy(tmp.pq.invert().multiply(tmp.wq));
  bone.updateMatrixWorld(true);
}

/**
 * Turns a bone by `angle` about `axis` (world) over the clip's pose, for a pose held frame after frame. The mixer only
 * writes a bone when the clip's value changes, so on a held clip (the idle holds the spine still) the bone still carries
 * last frame's turn: start again from the clip's own rotation then, or the turn would add up frame on frame until the
 * body lay over (a rider on the bars, a driver in the footwell).
 */
export function leanSpine(bone: THREE.Object3D, axis: THREE.Vector3, angle: number): void {
  const ud = bone.userData as { clipQ?: THREE.Quaternion; leanQ?: THREE.Quaternion };
  if (ud.leanQ && ud.clipQ && bone.quaternion.equals(ud.leanQ)) bone.quaternion.copy(ud.clipQ);
  ud.clipQ = (ud.clipQ ?? new THREE.Quaternion()).copy(bone.quaternion);
  turnBone(bone, axis, angle);
  ud.leanQ = (ud.leanQ ?? new THREE.Quaternion()).copy(bone.quaternion);
}

const pos = (o: THREE.Object3D): THREE.Vector3 => o.getWorldPosition(new THREE.Vector3());

/**
 * Poses `model` (at the origin, unrotated) seated at the wheel. Returns the hip joint's position
 * in the model's frame: the point to put on the car's seat. Null when the rig lacks the bones.
 */
export function seatBody(model: THREE.Object3D): THREE.Vector3 | null {
  const get = (name: string): THREE.Object3D | undefined => model.getObjectByName(name) ?? model.getObjectByName(name.replace(/_/g, ' '));
  const pelvis = get('Bip01_Pelvis');
  const spine = get('Bip01_Spine');
  const head = get('Bip01_Head');
  if (!pelvis || !spine || !head) return null;
  model.updateMatrixWorld(true);
  const X = new THREE.Vector3(1, 0, 0);
  // Recline the whole body from the spine up, then look back up the road.
  turnBone(spine, X, RECLINE);
  turnBone(head, X, -RECLINE * 0.75);
  const hip = pos(pelvis);
  for (const side of ['L', 'R'] as const) {
    const sign = side === 'L' ? -1 : 1;
    const thigh = get(`Bip01_${side}_Thigh`);
    const calf = get(`Bip01_${side}_Calf`);
    const foot = get(`Bip01_${side}_Foot`);
    if (thigh && calf && foot) {
      const t = pos(thigh);
      const thighLen = t.distanceTo(pos(calf));
      const calfLen = pos(calf).distanceTo(pos(foot));
      // Thighs forward and a touch up, knees a little apart; shins down and forward to the pedals.
      const knee = t.clone().add(new THREE.Vector3(sign * 0.06, 0.1, -1).normalize().multiplyScalar(thighLen));
      aimBone(thigh, pos(calf), knee);
      const ankle = knee.clone().add(new THREE.Vector3(sign * 0.02, -0.72, -0.7).normalize().multiplyScalar(calfLen));
      aimBone(calf, pos(foot), ankle);
    }
    const upper = get(`Bip01_${side}_UpperArm`);
    const fore = get(`Bip01_${side}_Forearm`);
    const hand = get(`Bip01_${side}_Hand`);
    if (upper && fore && hand) {
      const shoulder = pos(upper);
      const upperLen = shoulder.distanceTo(pos(fore));
      const foreLen = pos(fore).distanceTo(pos(hand));
      const grip = new THREE.Vector3(hip.x + sign * HAND_SPREAD, hip.y + WHEEL_UP, hip.z - WHEEL_FORWARD);
      // Elbows drop down and out, as on a wheel.
      const { elbow } = solveElbow(shoulder, grip, upperLen, foreLen, new THREE.Vector3(sign * 0.7, -1, 0.2));
      aimBone(upper, pos(fore), elbow);
      aimBone(fore, pos(hand), grip);
    }
  }
  model.updateMatrixWorld(true);
  return pos(pelvis);
}

/** The top of a head above its bone, m (Rocketbox heads are about 22 cm tall, the bone at their base). */
const HEAD_TOP = 0.2;
/** Headroom kept between the top of a head and the roof, m. */
export const HEADROOM = 0.04;

/** The furthest a body leans back beyond `RECLINE` to keep its head under a low roof, rad. */
export const MAX_LEAN = 0.5;

/**
 * Leans a body posed by `seatBody` further back (or forward again) so that its total extra lean is `lean` rad: a tall
 * driver in a low car slouches into the seat. The hip stays put. Remembers the lean on the model, so it can be redone.
 */
export function leanBody(model: THREE.Object3D, lean: number): void {
  const spine = model.getObjectByName('Bip01_Spine') ?? model.getObjectByName('Bip01 Spine');
  const head = model.getObjectByName('Bip01_Head') ?? model.getObjectByName('Bip01 Head');
  const now = (model.userData.lean as number | undefined) ?? 0;
  const delta = lean - now;
  if (!spine || !head || Math.abs(delta) < 1e-6) return;
  const X = new THREE.Vector3(1, 0, 0);
  turnBone(spine, X, delta);
  turnBone(head, X, -delta * 0.75);
  model.userData.lean = lean;
}

/** How far the top of the head of a body posed by `seatBody` stands above its hip, m (the body is at the origin, unscaled). */
export function headRise(model: THREE.Object3D, hip: THREE.Vector3): number {
  const head = model.getObjectByName('Bip01_Head') ?? model.getObjectByName('Bip01 Head');
  if (!head) return 0;
  model.updateMatrixWorld(true);
  // In the model's own frame, so it holds wherever the body has been put and however it is scaled.
  const top = model.worldToLocal(pos(head));
  return top.y - hip.y + HEAD_TOP;
}

/**
 * The scale that puts the top of a seated head `HEADROOM` under the roof: 1 when it already clears. `seatY` is the
 * hip's height in the car, `rise` the head's height above the hip (`headRise`), `roofY` the roof top. A body is never
 * shrunk past `floor`, so a very low roof leaves a head close to the headliner rather than a doll at the wheel.
 */
export function fitToRoof(seatY: number, rise: number, roofY: number, floor = 0.8): number {
  if (rise <= 0) return 1;
  return Math.min(1, Math.max(floor, (roofY - HEADROOM - seatY) / rise));
}

/**
 * Slumps a body posed by `seatBody` dead at the wheel: the trunk folds forward off the seatback onto the wheel, the head
 * drops forward and rolls to one side (`side` +1 or -1), and the arms slide off the rim into the lap. Once only.
 */
export function slumpBody(model: THREE.Object3D, side = 1): void {
  if (model.userData.slumped) return;
  const get = (name: string): THREE.Object3D | undefined => model.getObjectByName(name) ?? model.getObjectByName(name.replace(/_/g, ' '));
  const spine = get('Bip01_Spine');
  const neck = get('Bip01_Neck');
  const head = get('Bip01_Head');
  if (!spine || !head) return;
  const X = new THREE.Vector3(1, 0, 0);
  const Z = new THREE.Vector3(0, 0, 1);
  model.updateMatrixWorld(true);
  turnBone(spine, X, -SLUMP_FORWARD);
  turnBone(spine, Z, side * 0.12);
  if (neck) turnBone(neck, X, -0.35);
  turnBone(head, X, -0.55);
  turnBone(head, Z, side * 0.45);
  for (const s of ['L', 'R'] as const) {
    const upper = get(`Bip01_${s}_UpperArm`);
    const fore = get(`Bip01_${s}_Forearm`);
    // Arms hang: the upper arm swings down off the wheel, the forearm drops to the thigh.
    if (upper) turnBone(upper, X, -0.7);
    if (fore) turnBone(fore, X, -0.5);
  }
  model.updateMatrixWorld(true);
  model.userData.slumped = true;
}

/** How far the trunk folds forward when a driver slumps dead, rad (the seated recline is undone and then some). */
const SLUMP_FORWARD = RECLINE + 0.35;

/** Takes the head off a seated body (a killing headshot): the head bone scaled to nothing. */
export function beheadBody(model: THREE.Object3D): void {
  const head = model.getObjectByName('Bip01_Head') ?? model.getObjectByName('Bip01 Head');
  if (head) head.scale.setScalar(0.001);
  model.userData.headless = true;
}
