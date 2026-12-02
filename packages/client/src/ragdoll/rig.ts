import * as THREE from 'three/webgpu';

/** Collision groups in the ragdoll world: membership in the high 16 bits, filter in the low 16. */
export const GROUP = { world: 0x1, car: 0x2, torso: 0x4, arm: 0x8, leg: 0x10 } as const;
const FILTERS: Record<'torso' | 'arm' | 'leg', number> = {
  // Arms rest against the body instead of sinking into it. Legs skip the body and each other:
  // the thighs start overlapping at the hips, and contacts there would only make them jitter.
  torso: GROUP.world | GROUP.car | GROUP.arm,
  arm: GROUP.world | GROUP.car | GROUP.torso,
  leg: GROUP.world | GROUP.car,
};
export const groups = (kind: 'torso' | 'arm' | 'leg'): number => (GROUP[kind] << 16) | FILTERS[kind];

/** Per-axis angle limits (radians) about the character's right (X), up (Y) and back (Z) axes, measured from the bind pose. */
type BallLimits = readonly [readonly [number, number], readonly [number, number], readonly [number, number]];

export type JointDef =
  | { kind: 'ball'; limits: BallLimits }
  /** A hinge that bends the part from its bind-pose direction toward `bend` (model space), up to `max`. */
  | { kind: 'hinge'; bend: readonly [number, number, number]; max: number };

export interface PartDef {
  name: string;
  bone: string;
  /** Where the capsule ends: another bone's origin (pushed on by `extend` metres), a point straight up, or across two bones (the hips). */
  end: { bone: string; extend?: number } | { up: number } | { across: readonly [string, string] };
  radius: number;
  /** kg; the parts add up to about 75. */
  mass: number;
  parent: string | null;
  joint?: JointDef;
  kind: 'torso' | 'arm' | 'leg';
  /** A foot box on the end of the shin, from this bone forward. */
  foot?: string;
}

const B = (s: string): string => `Bip01_${s}`;
const side = (s: 'L' | 'R', name: string): string => B(`${s}_${name}`);

function limb(s: 'L' | 'R'): PartDef[] {
  // Abduction is rotation about +Z away from the body: negative for the left side (at -X), positive for the right.
  const out = (a: number, b: number): readonly [number, number] => (s === 'L' ? [-a, b] : [-b, a]);
  return [
    { name: `${s}thigh`, bone: side(s, 'Thigh'), end: { bone: side(s, 'Calf') }, radius: 0.075, mass: 9, parent: 'pelvis', kind: 'leg', joint: { kind: 'ball', limits: [[-0.45, 1.8], [-0.5, 0.5], out(0.8, 0.25)] } },
    { name: `${s}calf`, bone: side(s, 'Calf'), end: { bone: side(s, 'Foot') }, radius: 0.055, mass: 4.5, parent: `${s}thigh`, kind: 'leg', foot: side(s, 'Foot'), joint: { kind: 'hinge', bend: [0, 0, 1], max: 2.4 } },
  ];
}

function arm(s: 'L' | 'R'): PartDef[] {
  return [
    { name: `${s}upperarm`, bone: side(s, 'UpperArm'), end: { bone: side(s, 'Forearm') }, radius: 0.055, mass: 2.5, parent: 'chest', kind: 'arm', joint: { kind: 'ball', limits: [[-1.6, 1.6], [-1, 1], [-1.4, 1.4]] } },
    { name: `${s}forearm`, bone: side(s, 'Forearm'), end: { bone: side(s, 'Hand'), extend: 0.12 }, radius: 0.045, mass: 1.8, parent: `${s}upperarm`, kind: 'arm', joint: { kind: 'hinge', bend: [0, 0, -1], max: 2.5 } },
  ];
}

/**
 * Bodies for the Rocketbox Bip01 rig, parents before children in the bone hierarchy (the thighs
 * hang off Bip01 Spine, so the abdomen comes before them). Bones in between (clavicles, Spine2,
 * neck, hands, feet, fingers) ride along in whatever pose they had when the body went limp.
 */
export const PARTS: readonly PartDef[] = [
  { name: 'pelvis', bone: B('Pelvis'), end: { across: [side('L', 'Thigh'), side('R', 'Thigh')] }, radius: 0.12, mass: 11, parent: null, kind: 'torso' },
  { name: 'abdomen', bone: B('Spine'), end: { bone: B('Spine1') }, radius: 0.12, mass: 9, parent: 'pelvis', kind: 'torso', joint: { kind: 'ball', limits: [[-0.5, 0.6], [-0.4, 0.4], [-0.35, 0.35]] } },
  ...limb('L'),
  ...limb('R'),
  { name: 'chest', bone: B('Spine1'), end: { bone: B('Neck') }, radius: 0.14, mass: 15, parent: 'abdomen', kind: 'torso', joint: { kind: 'ball', limits: [[-0.4, 0.5], [-0.35, 0.35], [-0.3, 0.3]] } },
  { name: 'head', bone: B('Head'), end: { up: 0.2 }, radius: 0.095, mass: 5, parent: 'chest', kind: 'torso', joint: { kind: 'ball', limits: [[-0.8, 0.6], [-1, 1], [-0.5, 0.5]] } },
  ...arm('L'),
  ...arm('R'),
];

/**
 * A quadruped: the dogs (assets/models/dog/pitbull.glb, a 52-joint rig facing +Z, about 2 model units to the top of the
 * head; the view scales it). Parts keep the people's names in the people's order (hind legs as the legs, front legs as
 * the arms), so the gore that takes a person's limb takes a dog's leg, and impacts and shots that pick parts by index
 * find the same kind of part. Sizes are in model units (the model is scaled down about 3.5 times to a real pit bull).
 * Axes in the bind pose: X is the dog's left, Y up, Z forward.
 */
function dogLegs(s: 'L' | 'R'): PartDef[] {
  return [
    { name: `${s}thigh`, bone: `backRump_${s}_${s === 'L' ? '038' : '02'}`, end: { bone: `backHip_${s}_${s === 'L' ? '039' : '03'}` }, radius: 0.16, mass: 2.2, parent: 'pelvis', kind: 'leg', joint: { kind: 'ball', limits: [[-1, 1.2], [-0.3, 0.3], [-0.5, 0.5]] } },
    { name: `${s}calf`, bone: `backHip_${s}_${s === 'L' ? '039' : '03'}`, end: { bone: `backAnkle_${s}_${s === 'L' ? '041' : '00'}` }, radius: 0.1, mass: 1.1, parent: `${s}thigh`, kind: 'leg', joint: { kind: 'hinge', bend: [0, 0, -1], max: 1.6 } },
  ];
}
function dogFrontLegs(s: 'L' | 'R'): PartDef[] {
  const hip = s === 'L' ? 'frontHip_L_034' : 'frontHip_R_018';
  const knee = s === 'L' ? 'frontKnee_L_035' : 'frontKnee_R_019';
  const ankle = s === 'L' ? 'frontAnkle_L_036' : 'frontAnkle_R_020';
  return [
    { name: `${s}upperarm`, bone: hip, end: { bone: knee }, radius: 0.15, mass: 1.6, parent: 'chest', kind: 'arm', joint: { kind: 'ball', limits: [[-1, 1], [-0.3, 0.3], [-0.5, 0.5]] } },
    { name: `${s}forearm`, bone: knee, end: { bone: ankle, extend: 0.1 }, radius: 0.09, mass: 0.8, parent: `${s}upperarm`, kind: 'arm', joint: { kind: 'hinge', bend: [0, 0, -1], max: 1.8 } },
  ];
}
const SPINE: BallLimits = [[-0.35, 0.35], [-0.35, 0.35], [-0.25, 0.25]];
export const DOG_PARTS: readonly PartDef[] = [
  { name: 'pelvis', bone: 'Root_M_01', end: { bone: 'Spine1_M_014' }, radius: 0.42, mass: 6, parent: null, kind: 'torso' },
  { name: 'abdomen', bone: 'Spine1_M_014', end: { bone: 'Chest_M_016' }, radius: 0.42, mass: 5, parent: 'pelvis', kind: 'torso', joint: { kind: 'ball', limits: SPINE } },
  ...dogLegs('L'),
  ...dogLegs('R'),
  { name: 'chest', bone: 'Chest_M_016', end: { bone: 'NeckPart2_M_024' }, radius: 0.4, mass: 7, parent: 'abdomen', kind: 'torso', joint: { kind: 'ball', limits: SPINE } },
  { name: 'head', bone: 'Head_M_026', end: { bone: 'joint1_028', extend: 0.05 }, radius: 0.22, mass: 3, parent: 'chest', kind: 'torso', joint: { kind: 'ball', limits: [[-0.9, 0.7], [-0.9, 0.9], [-0.4, 0.4]] } },
  ...dogFrontLegs('L'),
  ...dogFrontLegs('R'),
];

/**
 * Which bodies a rig has, and how to read its bind pose. `ref` names a joint that never animates, for a rig whose bind
 * pose is in other units than the model (the dog's skeleton is in centimetres under scaled nodes, its mesh isn't): the
 * bind pose is read through that joint instead of the mesh. `lie` is how a body first seen dead lies: on its back (a
 * person) or on its side (a dog).
 */
export interface RigSpec {
  parts: readonly PartDef[];
  ref?: string;
  lie: 'back' | 'side';
}
export const HUMAN_RIG: RigSpec = { parts: PARTS, lie: 'back' };
export const DOG_RIG: RigSpec = { parts: DOG_PARTS, ref: '_rootJoint', lie: 'side' };

/** The rig for a skeleton: the dog's by its root joint's name, else a person's. */
export function rigSpecFor(bones: readonly THREE.Bone[]): RigSpec {
  return bones.some((b) => b.name === 'Root_M_01') ? DOG_RIG : HUMAN_RIG;
}

/** A part's body in bind-pose model space: where its collider sits relative to the bone origin. */
export interface RigPart {
  def: PartDef;
  index: number;
  parent: number;
  bone: THREE.Bone;
  /** The bone's bind-pose rotation in model space. Body rotation = bone world rotation × restInv. */
  rest: THREE.Quaternion;
  restInv: THREE.Quaternion;
  /** Capsule in the body frame (model axes in the bind pose), model units. */
  capsule: { center: THREE.Vector3; rotation: THREE.Quaternion; halfHeight: number; radius: number };
  foot?: { center: THREE.Vector3; half: THREE.Vector3 };
  /** Hinge axis in the body frame. */
  axis?: THREE.Vector3;
  /** The bone's local position as loaded (the pelvis's standing height: the in-place clips only rotate it). */
  local: THREE.Vector3;
}

export interface Rig {
  model: THREE.Object3D;
  parts: RigPart[];
  spec: RigSpec;
}

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Finds the ragdoll bones on a loaded character and works out each body from the bind pose, so
 * the result doesn't depend on whatever the animation was doing. Null when the model isn't the
 * Bip01 rig (a dev capsule, or a character from another source).
 */
export function buildRig(model: THREE.Object3D): Rig | null {
  let mesh: THREE.SkinnedMesh | null = null;
  model.traverse((o) => {
    if (!mesh && (o as THREE.SkinnedMesh).isSkinnedMesh) mesh = o as THREE.SkinnedMesh;
  });
  if (!mesh) return null;
  const skinned: THREE.SkinnedMesh = mesh;
  const skeleton = skinned.skeleton;
  const spec = rigSpecFor(skeleton.bones);
  model.updateWorldMatrix(true, true);
  // Bind pose, in model space: model⁻¹ × mesh × bindMatrix⁻¹ × boneInverse⁻¹ (or through a joint that never moves).
  const ref = spec.ref ? skeleton.bones.findIndex((b) => b.name === spec.ref) : -1;
  const toModel = ref >= 0
    ? model.matrixWorld.clone().invert().multiply(skeleton.bones[ref]!.matrixWorld).multiply(skeleton.boneInverses[ref]!)
    : model.matrixWorld.clone().invert().multiply(skinned.matrixWorld).multiply(skinned.bindMatrixInverse);
  const restOf = (name: string): THREE.Matrix4 | null => {
    const i = skeleton.bones.findIndex((b) => b.name === name);
    if (i < 0) return null;
    return toModel.clone().multiply(skeleton.boneInverses[i]!.clone().invert());
  };
  const position = (m: THREE.Matrix4): THREE.Vector3 => new THREE.Vector3().setFromMatrixPosition(m);
  const parts: RigPart[] = [];
  for (const def of spec.parts) {
    const bone = skeleton.bones.find((b) => b.name === def.bone);
    const rest = restOf(def.bone);
    if (!bone || !rest) return null;
    const origin = position(rest);
    const q = new THREE.Quaternion();
    rest.decompose(new THREE.Vector3(), q, new THREE.Vector3());
    let a: THREE.Vector3;
    let b: THREE.Vector3;
    if ('across' in def.end) {
      const l = restOf(def.end.across[0]);
      const r = restOf(def.end.across[1]);
      if (!l || !r) return null;
      a = position(l).sub(origin);
      b = position(r).sub(origin);
    } else if ('up' in def.end) {
      a = new THREE.Vector3(0, def.radius * 0.6, 0);
      b = new THREE.Vector3(0, def.end.up - def.radius * 0.6, 0);
    } else {
      const e = restOf(def.end.bone);
      if (!e) return null;
      const end = position(e).sub(origin);
      if (def.end.extend) end.addScaledVector(end.clone().normalize(), def.end.extend);
      // Limbs start one radius out from the joint, so the round cap ends at it instead of overlapping the parent.
      a = def.parent ? end.clone().normalize().multiplyScalar(Math.min(def.radius, end.length() * 0.3)) : new THREE.Vector3();
      b = def.parent ? end.clone().sub(end.clone().normalize().multiplyScalar(def.radius * 0.5)) : end;
    }
    const seg = b.clone().sub(a);
    const length = Math.max(1e-3, seg.length());
    const part: RigPart = {
      def,
      index: parts.length,
      parent: def.parent ? parts.findIndex((p) => p.def.name === def.parent) : -1,
      bone,
      local: bone.position.clone(),
      rest: q.clone(),
      restInv: q.clone().invert(),
      capsule: { center: a.clone().add(b).multiplyScalar(0.5), rotation: new THREE.Quaternion().setFromUnitVectors(UP, seg.clone().divideScalar(length)), halfHeight: Math.max(0.005, length / 2), radius: def.radius },
    };
    if (def.joint?.kind === 'hinge') {
      const bend = new THREE.Vector3(...def.joint.bend);
      part.axis = seg.clone().normalize().cross(bend).normalize();
    }
    if (def.foot) {
      const f = restOf(def.foot);
      if (f) {
        // From the ankle forward (-Z) to the toes, sitting on the sole.
        const ankle = position(f).sub(origin);
        part.foot = { center: ankle.clone().add(new THREE.Vector3(0, -0.045, -0.06)), half: new THREE.Vector3(0.05, 0.04, 0.12) };
      }
    }
    parts.push(part);
  }
  return { model, parts, spec };
}
