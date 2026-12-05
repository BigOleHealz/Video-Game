import * as THREE from 'three/webgpu';
import { attribute, bumpMap, float, mix, mx_noise_float, positionWorld, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { WATER_LEVEL } from '@game/shared';
import type { PalmCayTextures } from './palm-cay-look';

/**
 * Palm Cay's ground: a low limestone key, not a lawn. Under the scrub and hammock the ground is dry leaf litter (sea grape
 * and buttonwood), with sparse salt-burnt grass in the open and coral grit between; the bare rock is weathered coral
 * limestone, pitted and dark, its edge following the rock's own pits rather than a smooth blob; the beach is the kit's
 * sand. Blended by the same per-vertex cover as the other keys (cays-view.ts coverAt). The caves' rims (cays-cave.ts) use
 * the same coral rock at the same 3 m scale and tone, so the join round each opening doesn't show.
 */
export function palmGroundMaterial(sandMap: THREE.Texture, grassMap: THREE.Texture, tex: PalmCayTextures): THREE.MeshStandardNodeMaterial {
  const p = positionWorld.xz;
  const cover = attribute<'vec4'>('cover', 'vec4');
  const n1 = mx_noise_float(vec2(p.x.mul(0.21), p.y.mul(0.21)));
  const n2 = mx_noise_float(vec2(p.x.mul(0.9).add(7), p.y.mul(0.9)));
  const n3 = mx_noise_float(vec2(p.x.mul(0.055).add(11), p.y.mul(0.055)));
  // Sand: pale coral sand.
  const sandTex = texture(sandMap, p.div(3.5)).rgb;
  const sand = sandTex.mul(vec3(1.02, 0.97, 0.88)).mul(n2.mul(0.06).add(1));
  // The scrub's floor: leaf litter, browned and greyed toward sea grape and buttonwood litter rather than autumn orange.
  const litterTex = tex.node('leaf-litter', p.div(1.6)).rgb;
  const litterLum = litterTex.dot(vec3(0.3, 0.55, 0.15));
  const litter = mix(vec3(litterLum), litterTex, 0.62).mul(vec3(0.86, 0.88, 0.66)).mul(n2.mul(0.08).add(0.95));
  // Sparse salt-burnt grass in the open, broken patches of it.
  const grassTex = texture(grassMap, p.div(1.7)).rgb;
  const grassLum = grassTex.dot(vec3(0.3, 0.55, 0.15));
  const grass = mix(vec3(grassLum), grassTex, 0.45).mul(vec3(1.05, 0.98, 0.62));
  const grassy = smoothstep(-0.05, 0.5, n3.add(n1.mul(0.4))).mul(0.7);
  // Coral grit between: pale grey-tan.
  const grit = tex.node('coral-grit', p.div(2)).rgb.mul(vec3(0.7, 0.66, 0.56));
  let scrub = mix(litter, grass, grassy);
  scrub = mix(scrub, grit, smoothstep(0.45, 0.85, n2.add(n1.mul(0.6))).mul(0.3));
  // Coral limestone, as the caves' rims.
  // Two scales of the rock, blended by noise, so its 3 m tile doesn't repeat along the shore.
  const rockTex = mix(tex.node('ironshore', p.div(3)).rgb, tex.node('ironshore', vec2(p.y, p.x.negate()).div(7.3)).rgb, smoothstep(-0.35, 0.35, n3.add(n1.mul(0.5))));
  const rockLum = rockTex.dot(vec3(0.3, 0.55, 0.15));
  const rock = rockTex.mul(vec3(0.82, 0.8, 0.76));
  // Mangrove mud (Palm Cay has none, kept for the cover's fourth share).
  const mud = mix(vec3(0.13, 0.12, 0.09), vec3(0.22, 0.19, 0.13), smoothstep(-0.3, 0.5, n2));
  // Where sand meets scrub the join wanders; the rock's edge follows its own pits (sand and litter fill the hollows).
  const jitter = n1.mul(0.22).mul(cover.x.mul(cover.y).mul(4).clamp(0, 1));
  const rockShare = smoothstep(0.32, 0.68, cover.z.add(rockLum.sub(0.45).mul(0.9)).add(n2.mul(0.08)));
  const w = vec3(cover.x.add(jitter), cover.y.sub(jitter), rockShare.mul(cover.z.mul(4).clamp(0, 1))).max(0);
  const wm = cover.w.max(0);
  const rest = float(1).sub(w.z);
  const soft = w.x.add(w.y).add(wm).max(0.001);
  let col = sand.mul(w.x).add(scrub.mul(w.y)).add(mud.mul(wm)).div(soft).mul(rest).add(rock.mul(w.z));
  // Damp and darker in the last few tens of centimetres above the water.
  const wet = smoothstep(WATER_LEVEL + 0.55, WATER_LEVEL + 0.05, positionWorld.y);
  col = col.mul(mix(float(1), float(0.62), wet));
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  m.colorNode = col;
  m.roughnessNode = mix(float(0.96), float(0.45), wet);
  m.normalNode = bumpMap(mix(litterLum.mul(0.5), rockLum, w.z), float(0.5));
  m.name = 'palm-cay-ground';
  return m;
}
