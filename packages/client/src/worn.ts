import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { color, dot, float, floor, fract, materialColor, mix, positionWorld, sin, smoothstep, texture, uv, vec3 } from 'three/tsl';

/**
 * Clothes worn by living outdoors, for the people of the camp under the highway on Cayo Pilar: a street body's own
 * clothes, faded by the sun and washed out, with dust and dirt worked in from the ground up and darker wear where
 * hands and knees go. The face and hair (the head material) are left as they are: these are people, not a costume.
 *
 * Like the infected skin (infected.ts), a node material is built once from each body material and shared by everyone
 * wearing that body here; the owner (PedestrianView) frees them with the view.
 */

/** Smooth value noise in 0..1 over 3-D space (no textures). */
function vnoise(p: Node<'vec3'>) {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(float(3).sub(f.mul(2)));
  const h = (x: number, y: number, z: number) => fract(sin(dot(i.add(vec3(x, y, z)), vec3(12.9898, 78.233, 37.719))).mul(43758.5453));
  const x0 = mix(mix(h(0, 0, 0), h(1, 0, 0), u.x), mix(h(0, 1, 0), h(1, 1, 0), u.x), u.y);
  const x1 = mix(mix(h(0, 0, 1), h(1, 0, 1), u.x), mix(h(0, 1, 1), h(1, 1, 1), u.x), u.y);
  return mix(x0, x1, u.z);
}

/** A Rocketbox avatar is about this tall (m): the bands below are shares of it. */
const BODY_HEIGHT = 1.75;

/** Whether a body material is the head's (face, hair, eyes) or its alpha cards (lashes): left untouched. Rocketbox names them `<id>_head` and `<id>_opacity`. */
export const isHeadMaterial = (m: THREE.Material): boolean => /_(head|opacity)$/i.test(m.name);

/** The worn version of a body material, built once per source into `cache`. */
export function wornMaterial(source: THREE.Material, cache: Map<THREE.Material, THREE.Material>): THREE.Material {
  if (isHeadMaterial(source)) return source;
  const hit = cache.get(source);
  if (hit) return hit;
  const src = source as THREE.MeshStandardMaterial;
  const m = new THREE.MeshStandardNodeMaterial({ map: src.map, normalMap: src.normalMap, roughness: src.roughness, metalness: src.metalness, side: src.side, transparent: src.transparent, alphaTest: src.alphaTest });
  m.name = src.name;
  m.color = new THREE.Color(1, 1, 1);
  const base = src.map ? texture(src.map).rgb.mul(color(src.color)) : vec3(src.color.r, src.color.g, src.color.b);
  // Faded: half way to its own grey, warmed a touch towards dust, a little darker.
  const grey = dot(base, vec3(0.3, 0.59, 0.11));
  const faded = mix(base, vec3(grey), 0.45).mul(vec3(0.95, 0.92, 0.85)).mul(0.86);
  const h = positionWorld.y.div(BODY_HEIGHT);
  const q = vec3(uv().x.mul(8), uv().y.mul(8), 0.5);
  const n1 = vnoise(q);
  const n2 = vnoise(q.mul(2.7).add(vec3(3.1, 7.7, 1.3)));
  // Dust and dirt from the ground up: heavy on shoes and trouser hems, fading out by the waist.
  const dirt = smoothstep(0.55, 0.05, h).mul(n1.mul(0.6).add(0.4));
  // Wear: blotchy darker patches over the clothes (grease, damp, ground-in dirt), small enough to read only up close.
  const wear = smoothstep(0.55, 0.75, n2.mul(0.6).add(n1.mul(0.4))).mul(0.45);
  let out = mix(faded, vec3(0.2, 0.17, 0.13), dirt.mul(0.55));
  out = out.mul(float(1).sub(wear.mul(0.35)));
  m.colorNode = out.mul(materialColor.rgb);
  m.roughnessNode = float(0.9);
  cache.set(source, m);
  return m;
}

/** Dresses a body in worn clothes, in place (materials shared through `cache`). */
export function wear(model: THREE.Object3D, cache: Map<THREE.Material, THREE.Material>): void {
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map((x) => wornMaterial(x, cache)) : wornMaterial(mesh.material, cache);
  });
}
