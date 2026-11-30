import * as THREE from 'three/webgpu';
import { RideKind } from '@game/shared';
import { aimBone, leanSpine, turnBone } from './seated-pose';
import { solveElbow } from './weapons';
import { CRANK, CRANK_Y, DECK_TOP } from './ride-view';

/**
 * Riders' poses, set over the idle clip each frame by turning bones toward goals (the way the drivers are seated, but
 * live): on a board side-on, knees bent over the trucks, arms out for balance, the back foot pushing when they push;
 * on a bike sat on the saddle, leaning to the bars, feet going round on the pedals. No clips needed, so any body in
 * the cast can ride.
 */

/** A board rider stands side-on: facing this far right of the way the board points (regular stance, left foot forward). */
export const STANCE = 1.3;
/** Feet from the board's middle along it, and the ankle over the grip tape. */
const FOOT_SPREAD = 0.2;
const ANKLE = 0.075;
/** The saddle's top (bike frame), where the pelvis sits, and the grips. */
const SADDLE = { y: 0.99, z: 0.19 };
const GRIPS = { x: 0.25, y: 0.99, z: -0.36 };
const PEDAL_OUT = 0.11;

type Side = 'L' | 'R';
export interface Rig {
  pelvis: THREE.Object3D;
  spine: THREE.Object3D;
  head: THREE.Object3D | null;
  legs: Record<Side, [THREE.Object3D, THREE.Object3D, THREE.Object3D] | null>;
  arms: Record<Side, [THREE.Object3D, THREE.Object3D, THREE.Object3D] | null>;
  /** The middle finger's root, to turn a hand round a grip. */
  fingers: Record<Side, THREE.Object3D | null>;
}

const rigs = new WeakMap<THREE.Object3D, Rig | null>();

/** An avatar's Bip01 bones for posing over its clips (null until the model is in). */
export function riderRig(avatar: THREE.Object3D): Rig | null {
  if (rigs.has(avatar)) return rigs.get(avatar)!;
  const get = (name: string): THREE.Object3D | undefined => avatar.getObjectByName(name) ?? avatar.getObjectByName(name.replace(/_/g, ' '));
  const chain = (a: string, b: string, c: string): [THREE.Object3D, THREE.Object3D, THREE.Object3D] | null => {
    const x = get(a);
    const y = get(b);
    const z = get(c);
    return x && y && z ? [x, y, z] : null;
  };
  const pelvis = get('Bip01_Pelvis');
  const spine = get('Bip01_Spine');
  // Not loaded yet (a dev capsule, or the model still on its way): try again next frame.
  if (!pelvis || !spine) return null;
  const rig: Rig = {
    pelvis,
    spine,
    head: get('Bip01_Head') ?? null,
    legs: { L: chain('Bip01_L_Thigh', 'Bip01_L_Calf', 'Bip01_L_Foot'), R: chain('Bip01_R_Thigh', 'Bip01_R_Calf', 'Bip01_R_Foot') },
    arms: { L: chain('Bip01_L_UpperArm', 'Bip01_L_Forearm', 'Bip01_L_Hand'), R: chain('Bip01_R_UpperArm', 'Bip01_R_Forearm', 'Bip01_R_Hand') },
    fingers: { L: get('Bip01_L_Finger2') ?? null, R: get('Bip01_R_Finger2') ?? null },
  };
  rigs.set(avatar, rig);
  return rig;
}

const v = {
  a: new THREE.Vector3(),
  b: new THREE.Vector3(),
  c: new THREE.Vector3(),
  goal: new THREE.Vector3(),
  pole: new THREE.Vector3(),
  axis: new THREE.Vector3(),
};
const pos = (o: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 => o.getWorldPosition(out);

/** Two-bone IK: the joint chain [root, mid, end] reaches `goal`, bending toward `pole`. */
export function reach(chain: [THREE.Object3D, THREE.Object3D, THREE.Object3D], goal: THREE.Vector3, pole: THREE.Vector3): void {
  const [root, mid, end] = chain;
  const r = pos(root, new THREE.Vector3());
  const m = pos(mid, new THREE.Vector3());
  const upper = r.distanceTo(m);
  const lower = m.distanceTo(pos(end, v.c));
  const { elbow } = solveElbow(r, goal, upper, lower, pole);
  aimBone(root, m, elbow);
  aimBone(mid, pos(end, v.c), goal);
}

/** What a rider is doing this frame. */
export interface RiderFrame {
  kind: number;
  /** The ride's place (on the ground, or the deck's underside) and the way it points. */
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Knee bend for a landing or the air, 0..1, and the bars or lean, -1..1. */
  bend: number;
  steer: number;
  /** A board rider pushing: the stroke's phase (rad), or null when coasting. */
  stroke: number | null;
  /** A bike's crank angle (rad). */
  crank: number;
}

/** Where to stand the avatar before the pose: side-on over the deck, or square on the bike. */
export function riderPlacement(f: RiderFrame): { x: number; y: number; z: number; yaw: number } {
  if (f.kind === RideKind.Bike) return { x: f.x, y: f.y, z: f.z, yaw: f.yaw };
  return { x: f.x, y: f.y + DECK_TOP - 0.17 - f.bend * 0.16, z: f.z, yaw: f.yaw - STANCE };
}

/** Poses a rider's avatar (placed with riderPlacement, its clips already applied for the frame). */
export function poseRider(avatar: THREE.Object3D, f: RiderFrame): void {
  const rig = riderRig(avatar);
  if (!rig) return;
  avatar.updateMatrixWorld(true);
  const fx = -Math.sin(f.yaw);
  const fz = -Math.cos(f.yaw);
  // The ride's right (its +X turned by yaw).
  const rx = Math.cos(f.yaw);
  const rz = -Math.sin(f.yaw);
  if (f.kind === RideKind.Bike) {
    // Sit the pelvis on the saddle: move the whole body there, then lean to the bars.
    const p = pos(rig.pelvis, v.a);
    avatar.position.x += f.x + fx * -SADDLE.z - p.x;
    avatar.position.z += f.z + fz * -SADDLE.z - p.z;
    avatar.position.y += f.y + SADDLE.y - p.y;
    avatar.updateMatrixWorld(true);
    // Over the idle clip, which holds the spine still: leanSpine starts each frame from the clip's rotation.
    leanSpine(rig.spine, v.axis.set(rx, 0, rz), -0.42);
    const bbX = f.x - fx * 0.02;
    const bbZ = f.z - fz * 0.02;
    for (const side of ['L', 'R'] as const) {
      const s = side === 'R' ? 1 : -1;
      const leg = rig.legs[side];
      if (leg) {
        // Right pedal at the crank angle, left opposite; the ankle a little above it, knees forward and a touch out.
        const up = Math.cos(f.crank) * CRANK * s;
        const back = -Math.sin(f.crank) * CRANK * s;
        v.goal.set(bbX + rx * PEDAL_OUT * s - fx * back, f.y + CRANK_Y + up + 0.06, bbZ + rz * PEDAL_OUT * s - fz * back);
        reach(leg, v.goal, v.pole.set(fx + rx * 0.15 * s, 0.2, fz + rz * 0.15 * s));
      }
      const arm = rig.arms[side];
      if (arm) {
        const turn = f.steer * 0.05 * s;
        v.goal.set(f.x + rx * GRIPS.x * s - fx * (GRIPS.z - turn), f.y + GRIPS.y, f.z + rz * GRIPS.x * s - fz * (GRIPS.z - turn));
        reach(arm, v.goal, v.pole.set(rx * s * 0.6, -1, rz * s * 0.6));
      }
    }
    return;
  }
  // A board: feet over the trucks (left foot to the nose), knees bent toward the toe side.
  const facingX = -Math.sin(f.yaw - STANCE);
  const facingZ = -Math.cos(f.yaw - STANCE);
  const deck = f.y + DECK_TOP + ANKLE;
  for (const side of ['L', 'R'] as const) {
    const leg = rig.legs[side];
    if (!leg) continue;
    const along = side === 'L' ? FOOT_SPREAD : -FOOT_SPREAD;
    if (side === 'R' && f.stroke !== null) {
      // Pushing: the back foot steps off to the heel side of the board and sweeps back along the ground.
      const sweep = Math.sin(f.stroke);
      const lift = Math.max(0, Math.cos(f.stroke)) * 0.08;
      v.goal.set(f.x - fx * (0.05 + 0.3 * sweep) - facingX * 0.2, f.y + ANKLE + lift, f.z - fz * (0.05 + 0.3 * sweep) - facingZ * 0.2);
    } else v.goal.set(f.x + fx * along, deck, f.z + fz * along);
    reach(leg, v.goal, v.pole.set(facingX, 0.1, facingZ));
  }
  // Arms out for balance, more in a lean.
  for (const side of ['L', 'R'] as const) {
    const arm = rig.arms[side];
    if (!arm) continue;
    const s = side === 'L' ? 1 : -1;
    turnBone(arm[0], v.axis.set(facingX, 0, facingZ), s * (0.55 + Math.abs(f.steer) * 0.25 + f.bend * 0.2));
  }
}
