import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { attribute, cameraPosition, float, mix, mx_noise_float, normalMap, positionWorld, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { WATER_LEVEL, type CayPool } from '@game/shared';
import type { CayMaterials } from './cays-view';

/**
 * Turtle Rocks' own ground and path materials (the other keys use cays-view.ts's): the same per-vertex cover blend, but
 * its bare rock is weathered ironshore and limestone pavement from Poly Haven's Coral Ground 02 (the `ironshore` set,
 * CC0), its scrub ground is grit and salt-burnt sedge rather than turf, and its tide pools have a wet rim and a weedy
 * floor under the water (cays-landing.ts draws the water).
 */

export interface IronshoreMaps {
  /** The set's colour map, sampled at three scales: 2 m, 6.3 m and 23 m (swap `.value` once it loads). */
  color: THREE.TextureNode[];
  normal: THREE.TextureNode;
}

export function turtleGroundMaterial(
  materials: CayMaterials,
  placeholders: { sand: THREE.Texture; grass: THREE.Texture; rock: THREE.Texture; normal: THREE.Texture },
  pools: readonly CayPool[],
): { material: THREE.MeshStandardNodeMaterial; maps: IronshoreMaps } {
  const sandMap = (materials.sand as THREE.MeshStandardNodeMaterial).map ?? placeholders.sand;
  const grassMap = (materials.grass as THREE.MeshStandardNodeMaterial).map ?? placeholders.grass;
  const p = positionWorld.xz;
  const cover = attribute<'vec4'>('cover', 'vec4');
  // Two scales of noise: the joins between covers wander, and each cover is mottled.
  const n1 = mx_noise_float(vec2(p.x.mul(0.21), p.y.mul(0.21)));
  const n2 = mx_noise_float(vec2(p.x.mul(0.9).add(7), p.y.mul(0.9)));
  // Sand: the lee beach, pale coral sand.
  const sand = texture(sandMap, p.div(3.5)).rgb.mul(vec3(1.02, 0.97, 0.88)).mul(n2.mul(0.06).add(1));
  // Scrub ground: mostly grit and salt-burnt sedge between the thickets, a little dull olive.
  const grassTex = texture(grassMap, p.div(1.7)).rgb;
  const grassLum = grassTex.dot(vec3(0.3, 0.55, 0.15));
  const sedge = mix(vec3(grassLum), grassTex, 0.45).mul(vec3(0.95, 0.9, 0.55));
  const grit = mix(vec3(0.2, 0.16, 0.11), vec3(0.3, 0.24, 0.17), smoothstep(-0.4, 0.5, n2)).mul(grassLum.mul(0.9).add(0.65));
  const scrub = mix(sedge, grit, smoothstep(-0.2, 0.6, n2.add(n1.mul(0.5))).mul(0.4).add(0.45));

  // The rock: Coral Ground 02 (2 m square) at 2 m, then a larger sample turned against it as the view lengthens (the
  // 2 m repeat would show as a grid), and a third at 23 m from a boat or the air.
  const near = texture(placeholders.rock, p.div(2.0));
  const far = texture(placeholders.rock, vec2(p.y.mul(0.8).add(p.x.mul(0.6)), p.x.mul(0.8).sub(p.y.mul(0.6))).div(6.3));
  const farther = texture(placeholders.rock, vec2(p.x.mul(0.5).sub(p.y.mul(0.87)), p.y.mul(0.5).add(p.x.mul(0.87))).div(23));
  const dist = positionWorld.sub(cameraPosition).length();
  const tex = mix(mix(near.rgb, far.rgb, smoothstep(-0.3, 0.6, n1).mul(0.4).max(smoothstep(14, 45, dist).mul(0.85))), farther.rgb, smoothstep(50, 140, dist).mul(0.7));
  const lum = tex.dot(vec3(0.3, 0.55, 0.15));
  // Greyed from the coral's sandy tan to weathered limestone, pits darker than the faces, broad light and dark patches
  // tens of metres across so the flats aren't one even tone, and blackened by the algal crust low down in the spray.
  const macro = mx_noise_float(vec2(p.x.mul(0.035).add(11), p.y.mul(0.035)));
  const grey = mix(vec3(lum), tex, 0.55).mul(vec3(0.8, 0.75, 0.66));
  const face = grey.mul(lum.mul(1.25).add(0.35)).mul(macro.mul(0.14).add(1));
  const spray = smoothstep(WATER_LEVEL + 2.2, WATER_LEVEL + 0.7, positionWorld.y.add(n2.mul(0.3)));
  const rock = mix(face, face.mul(vec3(0.42, 0.41, 0.38)), spray.mul(0.75)).mul(n1.mul(0.08).add(1));
  const relief = texture(placeholders.normal, p.div(2.0));

  // The joins between covers patchy rather than smeared, only where two covers meet.
  const jitter = n1.mul(0.22).mul(cover.x.mul(cover.y).mul(4).clamp(0, 1));
  const rockJitter = n2.mul(0.12).mul(cover.z.mul(float(1).sub(cover.z)).mul(4).clamp(0, 1));
  const w = vec3(cover.x.add(jitter), cover.y.sub(jitter), cover.z.add(rockJitter)).max(0);
  const total = w.x.add(w.y).add(w.z).add(cover.w.max(0)).max(0.001);
  let col = sand.mul(w.x).add(scrub.mul(w.y)).add(rock.mul(w.z.add(cover.w.max(0)))).div(total);
  // Damp and darker in the last few tens of centimetres above the water (and the swash).
  let wet: Node<'float'> = smoothstep(WATER_LEVEL + 0.55, WATER_LEVEL + 0.05, positionWorld.y);
  // The tide pools: a dark wet ring of rock round each (splash and seep), and under the water a floor of dark olive
  // weed and grit.
  let ring: Node<'float'> = float(0);
  let floor: Node<'float'> = float(0);
  const jag = n2.mul(0.25);
  for (const pool of pools) {
    const d = p.sub(vec2(pool.x, pool.z)).length().add(jag);
    ring = ring.max(smoothstep(pool.r * 1.45, pool.r * 0.95, d));
    floor = floor.max(smoothstep(pool.r * 0.95, pool.r * 0.55, d));
  }
  const weed = mix(vec3(0.03, 0.04, 0.025), vec3(0.09, 0.085, 0.055), smoothstep(-0.2, 0.5, n2)).mul(n1.mul(0.2).add(1));
  col = mix(col, weed, floor);
  wet = wet.max(ring.mul(0.8));
  col = col.mul(mix(float(1), float(0.62), wet));

  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  m.colorNode = col;
  m.roughnessNode = mix(mix(float(0.97), float(0.93), w.z.div(total)), float(0.72), wet);
  m.normalNode = normalMap(relief, vec2(w.z.div(total).mul(1.4)));
  m.name = 'cay-ground-ironshore';
  return { material: m, maps: { color: [near, far, farther], normal: relief } };
}

/** Turtle Rocks' path: crushed shell and grit kicked over the limestone, speckled, greyer and only a little paler. */
export function gritTrailMaterial(materials: CayMaterials, sandPlaceholder: THREE.Texture): THREE.MeshStandardNodeMaterial {
  const sandMap = (materials.sand as THREE.MeshStandardNodeMaterial).map ?? sandPlaceholder;
  const p = positionWorld.xz;
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.97, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
  const tex = texture(sandMap, p.div(2.2)).rgb;
  const n = mx_noise_float(vec2(p.x.mul(1.3), p.y.mul(1.3)));
  // Shell bits and dark grit at a few centimetres, so it reads as loose stuff, not a poured strip.
  const speck = mx_noise_float(vec2(p.x.mul(19), p.y.mul(19))).mul(0.5).add(mx_noise_float(vec2(p.x.mul(53).add(3), p.y.mul(53))).mul(0.5));
  m.colorNode = mix(vec3(tex.dot(vec3(0.3, 0.55, 0.15))), tex, 0.5).mul(vec3(0.6, 0.56, 0.49)).mul(speck.mul(0.35).add(1)).mul(n.mul(0.15).add(0.88));
  // Ragged edges: the strip thins out toward its sides by the noise, cut by the alpha test.
  const edge = attribute<'float'>('edge', 'float').abs();
  m.opacityNode = smoothstep(float(1), float(0.55), edge.add(n.mul(0.35)));
  m.alphaTest = 0.5;
  m.name = 'cay-trail-grit';
  return m;
}
