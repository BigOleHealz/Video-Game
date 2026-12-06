import * as THREE from 'three/webgpu';
import { attribute, bumpMap, float, mix, mx_noise_float, positionWorld, smoothstep, texture, time, vec2, vec3 } from 'three/tsl';
import { WATER_LEVEL, type CayPool } from '@game/shared';
import type { PalmCayTextures } from './palm-cay-look';
import { poolWallColor } from './cays-pools';

/**
 * Palm Cay's ground: a low limestone key, not a lawn. Under the scrub and hammock the ground is dry leaf litter (sea grape
 * and buttonwood), with sparse salt-burnt grass in the open and coral grit between; the bare rock is weathered coral
 * limestone, pitted and dark, its edge following the rock's own pits rather than a smooth blob; the beach is the kit's
 * sand. Blended by the same per-vertex cover as the other keys (cays-view.ts coverAt). The caves' rims (cays-cave.ts) use
 * the same coral rock at the same 3 m scale and tone, so the join round each opening doesn't show.
 */
export function palmGroundMaterial(sandMap: THREE.Texture, grassMap: THREE.Texture, tex: PalmCayTextures, pools: readonly CayPool[] = []): THREE.MeshStandardNodeMaterial {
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
  // The litter photo's light and dark leaves tile into a paver-like pattern at walking distance: a third of its contrast off,
  // with a slower wander of drier and darker drifts over it instead.
  const litterSoft = mix(vec3(0.34, 0.27, 0.18), mix(vec3(litterLum), litterTex, 0.55), 0.8);
  const litter = litterSoft.mul(vec3(0.84, 0.78, 0.6)).mul(n2.mul(0.08).add(n3.mul(0.12)).add(0.9));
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
  // The beach's shore, from the water up (the foreshore runs about 1 in 8 from the waterline up to the coast at y 0):
  // - the swash zone, the last few metres the waves run up: sand soaked dark and glossy;
  // - above it damp sand drying back to pale, its edge wandering;
  // - a lacy line of foam where the last wave's run-up stops, creeping up and back;
  // - the wrack line at the high-water mark just behind the coast: a broken drift of dried sargassum, dark brown and
  //   bronze, with bleached bits of shell and sea grass among it.
  // On the ironshore only the darkening applies (the rock is wet, not sandy).
  const y = positionWorld.y;
  const wl = float(WATER_LEVEL);
  const sandy = w.x.mul(rest);
  const wander = n1.mul(0.12).add(n2.mul(0.05));
  const soaked = smoothstep(wl.add(0.5), wl.add(0.08), y.add(wander));
  const damp = smoothstep(0.14, -0.45, y.add(wander.mul(1.5)));
  // Wet sand is darker and a little browner (water fills the grains' gaps): about half the dry albedo when soaked.
  const wetCol = col.mul(mix(mix(float(1), float(0.62), damp), float(0.42), soaked)).mul(mix(vec3(1), vec3(0.96, 0.93, 0.86), damp));
  col = wetCol;
  // Under the water this ground's last cells (those reaching over the waterline) meet the seabed's own sand mesh along
  // the field's staircase (cays-view.ts groundBuild): there the soaked beach turns to the seabed's clean coral sand, or
  // the join shows as dark saw teeth along the shore from a boat or the air.
  const submerged = smoothstep(wl.sub(0.02), wl.sub(0.45), y).mul(sandy);
  col = mix(col, vec3(0.43, 0.4, 0.31), submerged);
  // The swash line: thin bubbly foam along the top of the run-up, lapping up and back every few seconds.
  const lap = time.mul(0.55).add(n3.mul(6)).sin().mul(0.06).add(time.mul(0.23).add(n1.mul(3)).sin().mul(0.03));
  const swashY = wl.add(0.1).add(lap);
  const lace = smoothstep(0.1, 0.45, mx_noise_float(vec2(p.x.mul(2.3), p.y.mul(2.3)).add(time.mul(0.05))).add(n2.mul(0.4)));
  const swash = smoothstep(0.07, 0.0, y.sub(swashY).abs()).mul(lace).mul(sandy).mul(0.8);
  col = mix(col, vec3(0.78, 0.8, 0.8), swash);
  // The wrack line: a band a few metres up the beach behind the coast, broken into clumps and gaps.
  const wrackBand = smoothstep(0.12, 0.15, y.add(n1.mul(0.03))).mul(smoothstep(0.27, 0.2, y.add(n1.mul(0.03))));
  const clumps = smoothstep(-0.25, 0.2, mx_noise_float(vec2(p.x.mul(0.7).add(31), p.y.mul(0.7))).add(n3.mul(0.3)));
  const bits = smoothstep(0.25, 0.6, mx_noise_float(vec2(p.x.mul(6.5), p.y.mul(6.5))));
  const wrack = wrackBand.mul(clumps).mul(bits.mul(0.6).add(0.4)).mul(sandy).mul(smoothstep(0.55, 0.85, cover.x));
  const weed = mix(vec3(0.07, 0.05, 0.025), vec3(0.24, 0.16, 0.06), smoothstep(-0.2, 0.6, mx_noise_float(vec2(p.x.mul(3.1).add(5), p.y.mul(3.1)))));
  col = mix(col, weed, wrack);
  // Bleached shell and coral bits strewn along it.
  const shell = smoothstep(0.62, 0.7, mx_noise_float(vec2(p.x.mul(9.7).add(13), p.y.mul(9.7)))).mul(wrackBand).mul(sandy);
  col = mix(col, vec3(0.86, 0.83, 0.76), shell.mul(0.7));
  // The tide pools (north horn): a dark wet ring of splashed rock round each, and under the water a floor of dark olive
  // weed and grit (as Turtle Rocks' pools, turtle-ground.ts).
  let ring: THREE.Node<'float'> = float(0);
  let floor: THREE.Node<'float'> = float(0);
  for (const pool of pools) {
    const d = p.sub(vec2(pool.x, pool.z)).length().add(n2.mul(0.25));
    ring = ring.max(smoothstep(pool.r * 1.45, pool.r * 0.95, d));
    floor = floor.max(smoothstep(pool.r * 0.95, pool.r * 0.55, d));
  }
  const pweed = mix(vec3(0.03, 0.04, 0.025), vec3(0.09, 0.085, 0.055), smoothstep(-0.2, 0.5, n2)).mul(n1.mul(0.2).add(1));
  col = mix(col, pweed, floor).mul(mix(float(1), float(0.6), ring.mul(0.8)));
  col = poolWallColor(col, (uv) => tex.node('ironshore', uv).rgb, pools);
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  m.colorNode = col;
  // Under the thickets the floor is shaded from the open sky (only a little of it gets through the leaves): without
  // this the dull litter took the sky's blue and read as grey concrete.
  m.aoNode = mix(float(1), float(0.72), w.y.mul(rest));
  // Glossy where soaked (it catches the sky low down), matte once dry; foam and weed matte; the rock just damp.
  m.roughnessNode = mix(mix(mix(float(0.96), float(0.78), damp), float(0.68), soaked.mul(float(1).sub(swash))).max(wrack.mul(0.95)), float(0.7), ring.mul(0.8)).max(submerged.mul(0.95));
  m.normalNode = bumpMap(mix(litterLum.mul(0.5), rockLum, w.z).add(wrack.mul(0.35)), float(0.5));
  m.name = 'palm-cay-ground';
  return m;
}

/**
 * Palm Cay's loop trail: a footpath trodden through the coppice, not a strip of beach sand. Compacted coral grit, pale
 * grey-tan and finely specked, worn a little darker down its middle, with fallen leaves drifting in from the edges so it
 * fades into the litter either side rather than ending on a hard bright line. Same ribbon as every key's trail
 * (cays-view.ts trailRibbon, its `edge` running -1 to 1 across).
 */
export function palmTrailMaterial(tex: PalmCayTextures): THREE.MeshStandardNodeMaterial {
  const p = positionWorld.xz;
  const edge = attribute<'float'>('edge', 'float').abs();
  const n = mx_noise_float(vec2(p.x.mul(1.3), p.y.mul(1.3)));
  const n2 = mx_noise_float(vec2(p.x.mul(0.35).add(17), p.y.mul(0.35)));
  const speck = mx_noise_float(vec2(p.x.mul(19), p.y.mul(19))).mul(0.5).add(mx_noise_float(vec2(p.x.mul(53).add(3), p.y.mul(53))).mul(0.5));
  const grit = tex.node('coral-grit', p.div(1.8)).rgb.mul(vec3(0.66, 0.62, 0.54)).mul(speck.mul(0.3).add(1));
  // Worn darker and smoother down the middle where most feet go.
  const worn = smoothstep(0.7, 0.1, edge.add(n.mul(0.2)));
  const path = grit.mul(mix(float(1), float(0.86), worn)).mul(n2.mul(0.1).add(0.95));
  // Leaf litter blown in from the sides (and in drifts across it), as the ground beside it.
  const litterTex = tex.node('leaf-litter', p.div(1.6)).rgb;
  const litter = mix(vec3(litterTex.dot(vec3(0.3, 0.55, 0.15))), litterTex, 0.62).mul(vec3(0.86, 0.88, 0.66));
  const drift = smoothstep(0.35, 0.95, edge.add(n.mul(0.3)).add(n2.mul(0.25)));
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.97, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
  m.colorNode = mix(path, litter, drift);
  m.normalNode = bumpMap(speck.mul(0.15).add(drift.mul(litterTex.dot(vec3(0.3, 0.55, 0.15))).mul(0.4)), float(0.4));
  m.opacityNode = smoothstep(float(1), float(0.6), edge.add(n.mul(0.3)));
  m.alphaTest = 0.5;
  m.name = 'palm-cay-trail';
  return m;
}
