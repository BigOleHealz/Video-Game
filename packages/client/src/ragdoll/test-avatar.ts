import * as THREE from 'three/webgpu';

/** Bip01 joint positions (model space, metres) from civilian-1, with parents. */
const JOINTS: [string, string | null, [number, number, number]][] = [
  ['Pelvis', null, [0, 0.923, 0]],
  ['Spine', 'Pelvis', [0, 1.044, 0.002]],
  ['L_Thigh', 'Spine', [-0.088, 0.923, 0]],
  ['L_Calf', 'L_Thigh', [-0.104, 0.499, 0.032]],
  ['L_Foot', 'L_Calf', [-0.118, 0.1, 0.063]],
  ['R_Thigh', 'Spine', [0.088, 0.923, 0]],
  ['R_Calf', 'R_Thigh', [0.104, 0.499, 0.032]],
  ['R_Foot', 'R_Calf', [0.118, 0.1, 0.063]],
  ['Spine1', 'Spine', [0, 1.168, 0.004]],
  ['Spine2', 'Spine1', [0, 1.289, 0.018]],
  ['Neck', 'Spine2', [0, 1.454, 0.072]],
  ['Head', 'Neck', [0, 1.522, 0.056]],
  ['L_Clavicle', 'Neck', [-0.077, 1.403, 0.056]],
  ['L_UpperArm', 'L_Clavicle', [-0.172, 1.38, 0.061]],
  ['L_Forearm', 'L_UpperArm', [-0.359, 1.21, 0.063]],
  ['L_Hand', 'L_Forearm', [-0.524, 1.063, -0.031]],
  ['R_Clavicle', 'Neck', [0.077, 1.403, 0.056]],
  ['R_UpperArm', 'R_Clavicle', [0.172, 1.38, 0.061]],
  ['R_Forearm', 'R_UpperArm', [0.359, 1.21, 0.063]],
  ['R_Hand', 'R_Forearm', [0.524, 1.063, -0.031]],
];

/**
 * A skinned stand-in for a Rocketbox avatar. Each bone gets an arbitrary rest rotation (as the
 * real rig's bones have), so the tests show the ragdoll doesn't depend on the rig's bone axes.
 */
export function avatar(seed = 1, centimetres = false): { root: THREE.Group; model: THREE.Group; bones: Map<string, THREE.Bone> } {
  const bones = new Map<string, THREE.Bone>();
  const world = new Map<string, THREE.Matrix4>();
  let r = seed;
  const rand = () => ((r = (r * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (const [name, parent, pos] of JOINTS) {
    const bone = new THREE.Bone();
    bone.name = `Bip01_${name}`;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rand() * 3, rand() * 3, rand() * 3));
    // Like the Rocketbox exports: an armature scaled 0.01 over bones laid out in centimetres.
    const w = new THREE.Matrix4().compose(new THREE.Vector3(...pos).multiplyScalar(centimetres ? 100 : 1), q, new THREE.Vector3(1, 1, 1));
    world.set(name, w);
    const local = parent ? world.get(parent)!.clone().invert().multiply(w) : w;
    local.decompose(bone.position, bone.quaternion, bone.scale);
    if (parent) bones.get(parent)!.add(bone);
    bones.set(name, bone);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 1, 0, 1, 0, 0], 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
  const mesh = new THREE.SkinnedMesh(geometry);
  const model = new THREE.Group();
  const armature = new THREE.Group();
  if (centimetres) armature.scale.setScalar(0.01);
  armature.add(bones.get('Pelvis')!);
  model.add(armature, mesh);
  model.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton([...bones.values()]));
  const root = new THREE.Group();
  root.add(model);
  return { root, model, bones };
}
