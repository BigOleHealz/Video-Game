import * as THREE from 'three/webgpu';
import { poolWallColor } from './cays-pools';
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
  const grit = mix(vec3(0.13, 0.1, 0.065), vec3(0.22, 0.17, 0.11), smoothstep(-0.4, 0.5, n2)).mul(grassLum.mul(0.9).add(0.65));
  const scrub = mix(sedge, grit, smoothstep(-0.2, 0.6, n2.add(n1.mul(0.5))).mul(0.4).add(0.45));

  // The rock: Coral Ground 02 (2 m square) at 2 m, then a larger sample turned against it as the view lengthens (the
  // 2 m repeat would show as a grid), and a third at 23 m from a boat or the air.
  const near = texture(placeholders.rock, p.div(2.0));
  const far = texture(placeholders.rock, vec2(p.y.mul(0.8).add(p.x.mul(0.6)), p.x.mul(0.8).sub(p.y.mul(0.6))).div(6.3));
  const farther = texture(placeholders.rock, vec2(p.x.mul(0.5).sub(p.y.mul(0.87)), p.y.mul(0.5).add(p.x.mul(0.87))).div(23));
  const dist = positionWorld.sub(cameraPosition).length();
  const tex = mix(mix(near.rgb, far.rgb, smoothstep(-0.3, 0.6, n1).mul(0.4).max(smoothstep(14, 45, dist).mul(0.85))), farther.rgb, smoothstep(50, 140, dist).mul(0.7));
  // (Past ~10 m the two blended samples average each other's pits away: their contrast is stretched back.)
  const lum = tex.dot(vec3(0.3, 0.55, 0.15)).sub(0.19).mul(smoothstep(8, 40, dist).mul(0.6).add(1)).add(0.19);
  // Limestone pavement, sunlit: the coral's pale crust read as the rock's faces (light grey-cream, some weathered greyer
  // and some fresher buff, in patches tens of metres across) and its dark gritty patches as the hollows between them,
  // some holding tan grit and shell, some just deep pits in shadow.
  const faceMask = smoothstep(0.11, 0.25, lum);
  const macro = mx_noise_float(vec2(p.x.mul(0.035).add(11), p.y.mul(0.035)));
  const patch = mx_noise_float(vec2(p.x.mul(0.12).add(3), p.y.mul(0.12).sub(5)));
  const cream = mix(vec3(0.335, 0.272, 0.172), vec3(0.4, 0.305, 0.172), smoothstep(-0.45, 0.55, patch.add(macro.mul(0.6))));
  // Weathered grey patches, a few metres across, greyer and darker than the fresher rock round them.
  const weathered = smoothstep(0.05, 0.6, patch.mul(0.7).add(n1.mul(0.5)));
  const fresh = cream.mul(lum.mul(1.9).add(0.52)).mul(macro.mul(0.12).add(1));
  const faces = mix(fresh, vec3(fresh.dot(vec3(0.3, 0.55, 0.15))).mul(vec3(0.8, 0.765, 0.7)), weathered.mul(0.8));
  const hollow = mix(vec3(0.3, 0.205, 0.105), vec3(0.13, 0.112, 0.088), smoothstep(-0.1, 0.6, n2.add(patch.mul(0.6)))).mul(lum.mul(1.5).add(0.78));
  const dry = mix(hollow, faces, faceMask);
  // The spray zone's black crust (cyanobacteria) in a band along the coast, a metre or two above the water and ragged by
  // the noise: there the faces go dark grey and the pits black; a little higher, only the pits have blackened.
  const sprayY = positionWorld.y.add(n2.mul(0.35)).add(n1.mul(0.45));
  const spray = smoothstep(WATER_LEVEL + 2.1, WATER_LEVEL + 1.0, sprayY);
  const crust = mix(vec3(0.03, 0.027, 0.022), vec3(0.135, 0.12, 0.1).mul(lum.mul(1.4).add(0.6)), faceMask.mul(faceMask));
  const pitCrust = smoothstep(WATER_LEVEL + 2.5, WATER_LEVEL + 1.7, sprayY).mul(float(1).sub(faceMask)).mul(0.65);
  const rock = mix(dry, crust, spray.max(pitCrust)).mul(n1.mul(0.05).add(1));
  const relief = texture(placeholders.normal, p.div(2.0));

  // The joins between covers patchy rather than smeared, only where two covers meet.
  const jitter = n1.mul(0.22).mul(cover.x.mul(cover.y).mul(4).clamp(0, 1));
  const rockJitter = n2.mul(0.12).mul(cover.z.mul(float(1).sub(cover.z)).mul(4).clamp(0, 1));
  const w = vec3(cover.x.add(jitter), cover.y.sub(jitter), cover.z.add(rockJitter)).max(0);
  const total = w.x.add(w.y).add(w.z).add(cover.w.max(0)).max(0.001);
  // The limestone shows through the scrub's thin soil in patches, its pits and edges and all.
  const scrubGround = mix(scrub, rock, smoothstep(0.0, 0.45, n2.mul(0.7).add(lum.sub(0.19).mul(2))).mul(0.6));
  let col = sand.mul(w.x).add(scrubGround.mul(w.y)).add(rock.mul(w.z.add(cover.w.max(0)))).div(total);
  // Damp and darker in the last few tens of centimetres above the water (and the swash).
  let wet: Node<'float'> = smoothstep(WATER_LEVEL + 0.55, WATER_LEVEL + 0.05, positionWorld.y);
  // The tide pools: a ragged lip of crusted rock round each, its edge following the rock's own pits (the texture's
  // light and dark), a narrow wet band at the water, and under the water a floor of dark weed and grit.
  let lip: Node<'float'> = float(0);
  let band: Node<'float'> = float(0);
  let floor: Node<'float'> = float(0);
  const jag = n2.mul(0.22).add(lum.sub(0.2).mul(1.6));
  for (const pool of pools) {
    const d = p.sub(vec2(pool.x, pool.z)).length().add(jag);
    lip = lip.max(smoothstep(pool.r * 1.36, pool.r * 1.28, d));
    band = band.max(smoothstep(pool.r * 1.1, pool.r * 1.0, d));
    floor = floor.max(smoothstep(pool.r * 0.96, pool.r * 0.8, d));
  }
  col = mix(col, mix(crust, col, faceMask.mul(0.45)), lip.mul(0.85));
  // Dark olive and brown weed over most of the floor, pale coral grit and shell showing through in patches.
  const weed = mix(mix(vec3(0.025, 0.035, 0.016), vec3(0.09, 0.075, 0.035), smoothstep(-0.2, 0.5, n2)), vec3(0.3, 0.25, 0.17), smoothstep(0.15, 0.4, n1.add(lum.sub(0.2)))).mul(lum.mul(2).add(0.6));
  col = mix(col, weed, floor);
  col = poolWallColor(col, (uv) => texture(placeholders.rock, uv).rgb, pools);
  wet = wet.max(band.mul(0.9));
  // Wet rock darkens far more than it shines (a glossy rim glared under the night sky).
  col = col.mul(mix(float(1), float(0.55), wet));
  // Under the water the ground's last cells (those reaching over the waterline) meet the seabed's own sand mesh along the
  // field's staircase (cays-view.ts groundBuild): the beach turns to the seabed's sand there, as Palm Cay's does, or the
  // join shows as pale saw teeth along the lee beach from the air.
  // (The rock too: Turtle Rocks' shore drops a metre or more within one cell, so its rock cells reach well under.)
  const submerged = smoothstep(WATER_LEVEL - 0.02, WATER_LEVEL - 0.45, positionWorld.y);
  col = mix(col, vec3(0.43, 0.4, 0.31), submerged);

  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  m.colorNode = col;
  m.roughnessNode = mix(mix(float(0.97), float(1), w.z.div(total)), float(0.8), wet);
  m.normalNode = normalMap(relief, vec2(w.z.div(total).mul(1.8)));
  m.name = 'cay-ground-ironshore';
  return { material: m, maps: { color: [near, far, farther], normal: relief } };
}

/**
 * Turtle Rocks' path: crushed shell and grit kicked over the limestone, speckled, only a little paler than the rock. Its
 * colour is the coral-grit set (Poly Haven Coral Mud 01, also the Sunbreak Caves' floor), from `grit(uv)`.
 */
export function gritTrailMaterial(grit: (uv: Node<'vec2'>) => THREE.TextureNode): THREE.MeshStandardNodeMaterial {
  const p = positionWorld.xz;
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.97, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
  const tex = grit(p.div(2.0)).rgb;
  const n = mx_noise_float(vec2(p.x.mul(1.3), p.y.mul(1.3)));
  // Crushed shell and coral grit: warm buff, a shade paler than the rock either side, with white shell bits and dark grit
  // at a few centimetres (faded out with distance, where they'd only shimmer; the strip then reads as its average).
  const near = smoothstep(26, 8, positionWorld.sub(cameraPosition).length());
  const speck = mx_noise_float(vec2(p.x.mul(19), p.y.mul(19))).mul(0.5).add(mx_noise_float(vec2(p.x.mul(53).add(3), p.y.mul(53))).mul(0.5));
  const base = mix(vec3(tex.dot(vec3(0.3, 0.55, 0.15))), tex, 0.85).mul(vec3(1.08, 0.95, 0.74)).mul(n.mul(0.14).add(0.92));
  const shell = mix(base, vec3(0.62, 0.58, 0.5), smoothstep(0.32, 0.48, speck).mul(near));
  m.colorNode = mix(shell, vec3(0.07, 0.06, 0.05), smoothstep(-0.3, -0.45, speck).mul(near).mul(0.85));
  // Ragged edges: the strip thins out toward its sides by the noise, cut by the alpha test.
  const edge = attribute<'float'>('edge', 'float').abs();
  m.opacityNode = smoothstep(float(1), float(0.55), edge.add(n.mul(0.35)));
  m.alphaTest = 0.5;
  m.name = 'cay-trail-grit';
  return m;
}
