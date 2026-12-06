import * as THREE from 'three/webgpu';
import { abs, float, fract, fwidth, materialColor, max, mix, mx_noise_float, positionWorld, smoothstep, vec2, vec3 } from 'three/tsl';

type Vec2Node = THREE.Node<'vec2'>;
type FloatNode = THREE.Node<'float'>;

/** Two octaves of world-space noise in about -1..1: patches tens of metres across, broken up a little finer. */
function patches(p: Vec2Node, scale: number, seed: number): FloatNode {
  const a = mx_noise_float(p.mul(scale).add(seed));
  const b = mx_noise_float(p.mul(scale * 3.3).add(seed * 2.1));
  return a.mul(0.7).add(b.mul(0.3));
}

/**
 * Grass with the patchiness real turf has: drier straw-coloured stretches, lusher darker ones, tens of metres across.
 * A tiling texture alone averages out to one flat green from any height, so the airport island, the keys' grass and
 * the city's lawns read as painted card from the air. Same textures (no download or memory), one more shader.
 */
export function variedGrass(base: THREE.Material): THREE.MeshStandardNodeMaterial {
  const m = (base as THREE.MeshStandardNodeMaterial).clone();
  m.name = `${base.name}-varied`;
  const p = positionWorld.xz;
  const v = patches(p, 0.022, 3.1);
  const dry = vec3(1.28, 1.14, 0.74);
  const lush = vec3(0.7, 0.84, 0.68);
  m.colorNode = materialColor.mul(mix(lush, dry, smoothstep(-0.5, 0.5, v)));
  return m;
}

/** Concrete slabs of an airport apron (m), and their sawn joints' width. */
export const APRON_SLAB = 7.5;
const JOINT = 0.05;

/**
 * An airport apron: concrete laid in slabs with dark sawn joints, weathered in patches (tyre and oil staining). The
 * city's paving-stone texture read as a giant plaza from the air.
 */
export function apronConcrete(base: THREE.Material): THREE.MeshStandardNodeMaterial {
  const m = (base as THREE.MeshStandardNodeMaterial).clone();
  m.name = `${base.name}-apron`;
  const p = positionWorld.xz;
  // Distance (m) to the nearest joint on each axis, and how much ground a pixel covers there.
  const toJoint = abs(fract(p.div(APRON_SLAB).sub(0.5)).sub(0.5)).mul(APRON_SLAB);
  const fw = max(fwidth(p.x), fwidth(p.y));
  const line = (d: FloatNode) => float(1).sub(smoothstep(JOINT, fw.add(JOINT), d));
  // Joints fade where they'd be thinner than a pixel, instead of shimmering.
  const joints = max(line(toJoint.x), line(toJoint.y)).mul(smoothstep(0.5, 0.12, fw));
  const stain = smoothstep(0.1, 0.8, patches(p, 0.03, 7.7));
  // Each slab a shade off its neighbours, as poured concrete is.
  const slab = mx_noise_float(vec2(p.div(APRON_SLAB).floor()).mul(0.91).add(1.3)).mul(0.05);
  const tone = float(0.86).add(slab).sub(stain.mul(0.16)).sub(joints.mul(0.45));
  m.colorNode = materialColor.mul(vec3(tone, tone, tone.mul(0.985)));
  return m;
}
