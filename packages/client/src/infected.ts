import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { aimBone, turnBone } from './seated-pose';
import { solveElbow } from './weapons';
import { color, dot, float, floor, fract, materialColor, mix, positionWorld, sin, smoothstep, texture, uv, vec3 } from 'three/tsl';

/** Smooth value noise in 0..1 over 3-D space, from a hash of the lattice corners (no textures; its range is known). */
function vnoise(p: Node<'vec3'>) {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(float(3).sub(f.mul(2)));
  const h = (x: number, y: number, z: number) => fract(sin(dot(i.add(vec3(x, y, z)), vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
  const x0 = mix(mix(h(0, 0, 0), h(1, 0, 0), u.x), mix(h(0, 1, 0), h(1, 1, 0), u.x), u.y);
  const x1 = mix(mix(h(0, 0, 1), h(1, 0, 1), u.x), mix(h(0, 1, 1), h(1, 1, 1), u.x), u.y);
  return mix(x0, x1, u.z);
}

/**
 * The infected: a skin treatment (grey-green, blood and dirt, ripped cloth) and a body pose (stooped, arms reaching,
 * head lolling, lunging when it bites), over the street bodies and their walk clips.
 *
 * The skin is a node material built from each body material once and shared by every infected wearing that body, so a
 * horde costs the same materials as the street does. Blood, dirt and rips come from noise over the mesh's own
 * coordinates, so they need no textures and follow the body as it moves.
 */

/** Height of a body in its own units: Rocketbox avatars are about 1.75 m. The bands below are fractions of it. */
const BODY_HEIGHT = 1.75;

const cache = new WeakMap<THREE.Material, THREE.Material>();

/** The sickly version of a body material (shared: asking again for the same source gives the same material). */
export function infectedMaterial(source: THREE.Material): THREE.Material {
  const hit = cache.get(source);
  if (hit) return hit;
  const src = source as THREE.MeshStandardMaterial;
  const m = new THREE.MeshStandardNodeMaterial({ map: src.map, normalMap: src.normalMap, roughness: src.roughness, metalness: src.metalness, side: src.side, transparent: src.transparent, alphaTest: src.alphaTest });
  // The material's own colour is a tint over the whole skin, white unless something darkens it (a body charring:
  // burn-view.ts gives it a copy with a darker colour, the same shader).
  m.color = new THREE.Color(1, 1, 1);
  const base = src.map ? texture(src.map).rgb.mul(color(src.color)) : vec3(src.color.r, src.color.g, src.color.b);
  // Drained: pull the colour most of the way to its grey, then into a sickly green-grey, and darken it. Strong enough
  // that a crowd of them reads as the infected from 30 m and more, where blood and rips are too small to see: the
  // street's bright shirts go to one grimy olive-grey.
  const grey = dot(base, vec3(0.3, 0.59, 0.11));
  const drained = mix(base, vec3(grey), 0.78).mul(vec3(0.74, 0.9, 0.6)).mul(0.72);
  // Height above the street as a share of a body (zombies stand on the ground), and noise over the body texture's own
  // coordinates: smooth within each patch of the skin or clothes, and it needs nothing else about the mesh.
  const h = positionWorld.y.div(BODY_HEIGHT);
  const q = vec3(uv().x.mul(9), uv().y.mul(9), 0.5);
  const n1 = vnoise(q);
  const n2 = vnoise(q.mul(2.3).add(vec3(7.3, 1.7, 3.1)));
  const n3 = vnoise(q.mul(4.7).add(vec3(1.9, 5.2, 9.4)));
  // Blood: blotches down the chest and arms, and heavy over the face and neck.
  const chest = smoothstep(0.4, 0.5, h).mul(smoothstep(0.9, 0.84, h));
  const face = smoothstep(0.86, 0.9, h);
  // The chest blotches are big enough to carry at a distance: a dark soaked bib from the chin down.
  const blood = smoothstep(0.5, 0.58, n1.mul(0.65).add(n2.mul(0.35))).mul(chest).add(smoothstep(0.38, 0.5, n3.mul(0.6).add(n2.mul(0.4))).mul(face)).clamp(0, 1);
  // Dirt creeping up from the feet.
  const dirt = smoothstep(0.5, 0.0, h).mul(n2.mul(0.5).add(0.5));
  // Rips: patches of the clothes worn through to pale skin.
  const rip = smoothstep(0.66, 0.72, n3.mul(0.5).add(n1.mul(0.5))).mul(smoothstep(0.85, 0.75, h)).mul(smoothstep(0.08, 0.2, h));
  let out = mix(drained, vec3(0.66, 0.7, 0.6), rip.mul(0.7));
  out = mix(out, vec3(0.16, 0.12, 0.08), dirt.mul(0.7));
  out = mix(out, vec3(0.42, 0.02, 0.025), blood.mul(0.92));
  m.colorNode = out.mul(materialColor.rgb);
  // Wet and dull where it is bloody: lower the roughness a little there.
  m.roughnessNode = float(0.85).sub(blood.mul(0.3));
  cache.set(source, m);
  return m;
}

/** Gives a body the infected skin in place (the materials are shared, so nothing is cloned or needs freeing per body). */
export function infect(model: THREE.Object3D): void {
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(infectedMaterial) : infectedMaterial(mesh.material);
  });
}

/** Frees the shared skins (when the pedestrian view goes). */
export function disposeInfected(sources: Iterable<THREE.Material>): void {
  for (const s of sources) cache.get(s)?.dispose();
}

type Side = 'L' | 'R';
interface Rig {
  spine: THREE.Object3D;
  spine1: THREE.Object3D | null;
  head: THREE.Object3D | null;
  arms: Record<Side, [THREE.Object3D, THREE.Object3D, THREE.Object3D] | null>;
  /** Every bone the pose turns, and each one's rotation as the clips left it before the pose (restored by unposeInfected). */
  bones: THREE.Object3D[];
  base: THREE.Quaternion[];
  /** Whether the bones carry the pose now (and `base` holds what to put back). */
  posed: boolean;
}

const rigs = new WeakMap<THREE.Object3D, Rig | null>();

function rigOf(avatar: THREE.Object3D): Rig | null {
  const known = rigs.get(avatar);
  if (known) return known;
  const get = (name: string): THREE.Object3D | null => avatar.getObjectByName(name) ?? avatar.getObjectByName(name.replace(/_/g, ' ')) ?? null;
  const chain = (a: string, b: string, c: string): [THREE.Object3D, THREE.Object3D, THREE.Object3D] | null => {
    const x = get(a);
    const y = get(b);
    const z = get(c);
    return x && y && z ? [x, y, z] : null;
  };
  const spine = get('Bip01_Spine');
  if (!spine) return null;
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

const v = { fwd: new THREE.Vector3(), right: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), a: new THREE.Vector3(), b: new THREE.Vector3(), goal: new THREE.Vector3(), pole: new THREE.Vector3() };

/** What the pose needs each frame. */
export interface InfectedFrame {
  /** The way the body faces (the snapshot yaw: forward is -Z turned by it). */
  yaw: number;
  /** Seconds, and a per-zombie offset so a crowd doesn't sway in step. */
  time: number;
  seed: number;
  /** 0..1: how far into a lunge it is (0 when not lunging). */
  lunge: number;
  /** A runner stoops further and keeps its arms lower. */
  running: boolean;
}

/**
 * Puts back the bones poseInfected turned, as the clips left them. Call before the mixer update each frame: three's
 * mixer only writes a bone when its keyframed value changes, so on a clip that holds a bone still (the idle holds the
 * spine) the pose would stack frame on frame, folding the body flat and then over.
 */
export function unposeInfected(avatar: THREE.Object3D): void {
  const rig = rigs.get(avatar);
  if (!rig?.posed) return;
  rig.bones.forEach((b, i) => b.quaternion.copy(rig.base[i]!));
  rig.posed = false;
}

/** The body went limp (a ragdoll owns the bones now): there's no pose to put back when it gets up. */
export function dropInfectedPose(avatar: THREE.Object3D): void {
  const rig = rigs.get(avatar);
  if (rig) rig.posed = false;
}

/**
 * Poses `avatar` as one of the infected, over whatever the walk clip did this frame: stooped, head lolling, and both
 * arms reaching out ahead, snapping further out in a lunge. Call after the mixer update, and unposeInfected before
 * the next one. A body whose rig isn't loaded yet is left alone.
 */
export function poseInfected(avatar: THREE.Object3D, f: InfectedFrame): void {
  const rig = rigOf(avatar);
  if (!rig) return;
  rig.bones.forEach((b, i) => rig.base[i]!.copy(b.quaternion));
  rig.posed = true;
  avatar.updateMatrixWorld(true);
  v.fwd.set(-Math.sin(f.yaw), 0, -Math.cos(f.yaw));
  v.right.set(v.fwd.z, 0, -v.fwd.x);
  const sway = Math.sin(f.time * 1.7 + f.seed * 5.3);
  const lean = (f.running ? 0.5 : 0.44) + f.lunge * 0.25 + sway * 0.05;
  turnBone(rig.spine, v.right, lean * 0.6);
  if (rig.spine1) turnBone(rig.spine1, v.right, lean * 0.4);
  // A lurching stagger: the trunk rolls side to side, lopsided to one side per zombie, which reads as "wrong" from far
  // further off than the face does.
  const roll = Math.sin(f.time * 2.6 + f.seed * 4.1) * 0.13 + (f.seed % 3 === 0 ? 0.1 : f.seed % 3 === 1 ? -0.1 : 0);
  turnBone(rig.spine, v.fwd, roll * (1 - f.lunge));
  if (rig.head) {
    // The head hangs to one side and lolls, and snaps up at the victim in a lunge.
    turnBone(rig.head, v.fwd, 0.36 * Math.sin(f.time * 1.1 + f.seed * 2.1) + (f.seed % 2 ? 0.32 : -0.32));
    turnBone(rig.head, v.right, -0.2 - f.lunge * 0.3);
  }
  const reachOut = (f.running ? 0.42 : 0.62) + f.lunge * 0.35;
  for (const side of ['L', 'R'] as const) {
    const arm = rig.arms[side];
    if (!arm) continue;
    const [upper, fore, hand] = arm;
    const sign = side === 'L' ? -1 : 1;
    const shoulder = upper.getWorldPosition(v.a);
    const elbow0 = fore.getWorldPosition(v.b);
    const upperLen = shoulder.distanceTo(elbow0);
    const lowerLen = elbow0.distanceTo(hand.getWorldPosition(v.goal));
    const bob = Math.sin(f.time * 2.3 + f.seed * 3.1 + (side === 'L' ? 0 : 1.4)) * 0.05;
    // Arms held out near shoulder height, the classic silhouette; one in four lets its weaker arm sag lower.
    const sag = (f.seed % 4 === 0 && side === 'L') || (f.seed % 4 === 2 && side === 'R') ? -0.3 : 0;
    v.goal.copy(shoulder).addScaledVector(v.fwd, reachOut + lowerLen * 0.4).addScaledVector(v.right, sign * 0.12).addScaledVector(v.up, -0.02 + sag + bob + f.lunge * 0.12);
    v.pole.copy(v.up).multiplyScalar(-1).addScaledVector(v.right, sign * 0.6);
    const { elbow } = solveElbow(shoulder, v.goal, upperLen, lowerLen, v.pole);
    aimBone(upper, fore.getWorldPosition(new THREE.Vector3()), elbow);
    aimBone(fore, hand.getWorldPosition(new THREE.Vector3()), v.goal);
  }
}
