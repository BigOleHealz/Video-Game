import type { Animation, Document, Node } from '@gltf-transform/core';
import { Matrix4, Quaternion, Vector3 } from 'three';

/**
 * Retargets Quaternius UAL clips (65-bone UE-style skeleton) onto the 14-bone
 * rig our kept characters use (see assets/animations/README.md).
 *
 * Limbs: each target segment swings from its rest direction (straight down) to
 * the source segment's world direction. No twist, which the target rig can't
 * show anyway. Torso, head and feet: the source bone's world rotation change
 * from its bind pose is applied to the target bone. The pelvis bob moves the
 * body root up and down, scaled to the target's hip height. The body root never
 * rotates: its pivot is at the feet, so pelvis tilt would swing the whole body.
 */

export interface Pose {
  pos: Vector3;
  quat: Quaternion;
}

export type SkeletonPose = Map<string, Pose>;

/** Target bone → how to drive it. */
type Rule =
  | { kind: 'segment'; from: string; to: string }
  | { kind: 'delta'; source: string };

export const TARGET_RULES: Record<string, Rule> = {
  spine: { kind: 'delta', source: 'spine_03' },
  head: { kind: 'delta', source: 'Head' },
  Leftarm: { kind: 'segment', from: 'upperarm_l', to: 'lowerarm_l' },
  Leftforearm: { kind: 'segment', from: 'lowerarm_l', to: 'hand_l' },
  Rightarm: { kind: 'segment', from: 'upperarm_r', to: 'lowerarm_r' },
  Rightforearm: { kind: 'segment', from: 'lowerarm_r', to: 'hand_r' },
  Leftleg: { kind: 'segment', from: 'thigh_l', to: 'calf_l' },
  Leftknee: { kind: 'segment', from: 'calf_l', to: 'foot_l' },
  Leftankle: { kind: 'delta', source: 'foot_l' },
  Rightleg: { kind: 'segment', from: 'thigh_r', to: 'calf_r' },
  Rightknee: { kind: 'segment', from: 'calf_r', to: 'foot_r' },
  Rightankle: { kind: 'delta', source: 'foot_r' },
};

/** The target rig: name, parent, rest translation (rotations are identity). From civilian-2.glb. */
export const TARGET_RIG: { name: string; parent: string | null; t: [number, number, number] }[] = [
  { name: 'body', parent: null, t: [0, 0, 0] },
  { name: 'spine', parent: 'body', t: [0, 1.01, 0] },
  { name: 'upper', parent: 'spine', t: [0, -1.01, 0] },
  { name: 'head', parent: 'upper', t: [0, 1.525, 0] },
  { name: 'Leftarm', parent: 'upper', t: [-0.203, 1.447, 0] },
  { name: 'Leftforearm', parent: 'Leftarm', t: [0, -0.275, 0] },
  { name: 'Rightarm', parent: 'upper', t: [0.203, 1.447, 0] },
  { name: 'Rightforearm', parent: 'Rightarm', t: [0, -0.275, 0] },
  { name: 'Leftleg', parent: 'body', t: [-0.108, 0.975, 0] },
  { name: 'Leftknee', parent: 'Leftleg', t: [0, -0.405, 0] },
  { name: 'Leftankle', parent: 'Leftknee', t: [0, -0.395, 0] },
  { name: 'Rightleg', parent: 'body', t: [0.108, 0.975, 0] },
  { name: 'Rightknee', parent: 'Rightleg', t: [0, -0.405, 0] },
  { name: 'Rightankle', parent: 'Rightknee', t: [0, -0.395, 0] },
];

const DOWN = new Vector3(0, -1, 0);
/** Our characters face -Z (their left hand is at -X). */
const TARGET_FORWARD = new Vector3(0, 0, -1);
const TARGET_HIP_HEIGHT = 0.975;

/** Samples a node's local TRS at time t (linear / slerp), falling back to its rest TRS. */
function localAt(node: Node, channels: Map<Node, Map<string, { times: Float32Array; values: Float32Array }>>, t: number): Matrix4 {
  const tracks = channels.get(node);
  const pos = new Vector3(...node.getTranslation());
  const quat = new Quaternion(...node.getRotation());
  const scale = new Vector3(...node.getScale());
  if (tracks) {
    for (const [path, track] of tracks) {
      const { times, values } = track;
      let i = 0;
      while (i < times.length - 2 && times[i + 1]! <= t) i++;
      const t0 = times[i]!;
      const t1 = times[Math.min(i + 1, times.length - 1)]!;
      const a = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 0;
      const j = Math.min(i + 1, times.length - 1);
      if (path === 'rotation') {
        const q0 = new Quaternion().fromArray(values, i * 4);
        const q1 = new Quaternion().fromArray(values, j * 4);
        quat.copy(q0.slerp(q1, a));
      } else {
        const v0 = new Vector3().fromArray(values, i * 3);
        const v1 = new Vector3().fromArray(values, j * 3);
        (path === 'translation' ? pos : scale).copy(v0.lerp(v1, a));
      }
    }
  }
  return new Matrix4().compose(pos, quat, scale);
}

/** World pose of every node in the source document at time t (pass no animation for the bind pose). */
export function sourcePose(doc: Document, animation: Animation | null, t: number): SkeletonPose {
  const channels = new Map<Node, Map<string, { times: Float32Array; values: Float32Array }>>();
  for (const channel of animation?.listChannels() ?? []) {
    const node = channel.getTargetNode();
    const sampler = channel.getSampler();
    if (!node || !sampler) continue;
    const input = sampler.getInput()?.getArray();
    const output = sampler.getOutput()?.getArray();
    if (!input || !output) continue;
    if (!channels.has(node)) channels.set(node, new Map());
    channels.get(node)!.set(channel.getTargetPath() as string, { times: input as Float32Array, values: output as Float32Array });
  }
  const pose: SkeletonPose = new Map();
  const visit = (node: Node, parent: Matrix4): void => {
    const world = parent.clone().multiply(localAt(node, channels, t));
    const pos = new Vector3();
    const quat = new Quaternion();
    world.decompose(pos, quat, new Vector3());
    pose.set(node.getName(), { pos, quat });
    for (const child of node.listChildren()) visit(child, world);
  };
  for (const scene of doc.getRoot().listScenes()) for (const node of scene.listChildren()) visit(node, new Matrix4());
  return pose;
}

/** Yaw rotation that turns the source character's facing into ours. */
export function facingAlignment(bind: SkeletonPose): Quaternion {
  const foot = bind.get('foot_l')!.pos;
  const ball = bind.get('ball_l')!.pos;
  const forward = ball.clone().sub(foot).setY(0).normalize();
  const angle = Math.atan2(forward.x, forward.z) - Math.atan2(TARGET_FORWARD.x, TARGET_FORWARD.z);
  return new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -angle);
}

export interface RetargetedFrame {
  /** Local rotation per target bone. */
  rotations: Map<string, Quaternion>;
  /** Body root translation (vertical bob). */
  bodyOffset: Vector3;
}

export function retargetFrame(frame: SkeletonPose, bind: SkeletonPose, align: Quaternion): RetargetedFrame {
  const alignInv = align.clone().invert();
  const world = new Map<string, Quaternion>();
  for (const bone of TARGET_RIG) {
    const rule = TARGET_RULES[bone.name];
    let q: Quaternion;
    if (!rule) q = world.get(bone.parent ?? '')?.clone() ?? new Quaternion();
    else if (rule.kind === 'segment') {
      const d = frame.get(rule.to)!.pos.clone().sub(frame.get(rule.from)!.pos).normalize().applyQuaternion(align);
      q = new Quaternion().setFromUnitVectors(DOWN, d);
    } else {
      const now = frame.get(rule.source)!.quat;
      const rest = bind.get(rule.source)!.quat;
      // World-space change from bind, expressed in our facing frame.
      const delta = now.clone().multiply(rest.clone().invert());
      q = align.clone().multiply(delta).multiply(alignInv);
    }
    world.set(bone.name, q);
  }
  const rotations = new Map<string, Quaternion>();
  for (const bone of TARGET_RIG) {
    const parentWorld = bone.parent ? world.get(bone.parent)! : new Quaternion();
    rotations.set(bone.name, parentWorld.clone().invert().multiply(world.get(bone.name)!));
  }
  const pelvisRest = bind.get('pelvis')!.pos;
  const pelvisNow = frame.get('pelvis')!.pos;
  const scale = TARGET_HIP_HEIGHT / pelvisRest.y;
  const bodyOffset = new Vector3(0, (pelvisNow.y - pelvisRest.y) * scale, 0);
  return { rotations, bodyOffset };
}

/** Forward kinematics on the target rig: world position of each bone. */
export function targetWorldPositions(frame: RetargetedFrame): Map<string, Vector3> {
  const out = new Map<string, Vector3>();
  const worldRot = new Map<string, Quaternion>();
  for (const bone of TARGET_RIG) {
    const local = frame.rotations.get(bone.name) ?? new Quaternion();
    const t = new Vector3(...bone.t);
    if (!bone.parent) {
      out.set(bone.name, t.add(frame.bodyOffset));
      worldRot.set(bone.name, local.clone());
      continue;
    }
    const pr = worldRot.get(bone.parent)!;
    out.set(bone.name, out.get(bone.parent)!.clone().add(t.applyQuaternion(pr)));
    worldRot.set(bone.name, pr.clone().multiply(local));
  }
  return out;
}

/**
 * How fast the ground moves under the stance foot, in m/s, for an in-place
 * clip on the target rig. Playback rate = travel speed / this, so feet don't slide.
 */
export function groundSpeed(frames: RetargetedFrame[], dt: number): number {
  let sum = 0;
  let count = 0;
  for (let i = 1; i < frames.length; i++) {
    const a = targetWorldPositions(frames[i - 1]!);
    const b = targetWorldPositions(frames[i]!);
    const la = a.get('Leftankle')!;
    const ra = a.get('Rightankle')!;
    const stance = la.y < ra.y ? 'Leftankle' : 'Rightankle';
    const before = a.get(stance)!;
    const after = b.get(stance)!;
    sum += Math.abs(after.z - before.z) / dt;
    count++;
  }
  return count ? sum / count : 0;
}
