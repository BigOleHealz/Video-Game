import * as THREE from 'three/webgpu';
import { abs, attribute, bumpMap, cameraPosition, cameraViewMatrix, normalLocal, positionLocal, vec4, float, min, mix, mx_noise_float, normalWorld, positionWorld, pow, smoothstep, step, vec2, vec3 } from 'three/tsl';
import type { PalmCayTextures } from './palm-cay-look';
import type { AssetLibrary } from './assets';
import { causticLight, caustics } from './reef/water-light';
import { SunbreakDetail, type SunbreakDetailMaterials } from './sunbreak-props-view';
import {
  cayNaturalHeight, nearSunbreak, PALM_CAY, SUNBREAK_SEEN, sunbreakDark, sunbreakSeenFromOutside, sunbreakPlan, sunbreakTileBox,
  sunbreakTileMesh, sunbreakTiles, sunbreakTileSteps, WATER_LEVEL, type SunbreakMeshes, sunbreakFlood, sunbreakLayout,
} from '@game/shared';

/**
 * The Sunbreak Caves drawn (shared world/sunbreak.ts): the rock (walls, roof, floor and a rim round each opening, the
 * key's own ground drawn with holes there), and the sea water lying on the floor. The labyrinth is big, so it's drawn
 * in tiles (shared sunbreakTiles): the ones round an opening build once the camera comes within BUILD_RANGE and show
 * with Palm Cay's near ground; the rest build a few slices a frame round the camera and show only when it could see
 * into the caves.
 *
 * The rock is dry limestone (caveRockMaterial): Poly Haven rock and grit sets, calcite streaks, algal crust near the
 * openings, dark and wet down at the pools' waterline. Stalactites, flowstone and fallen blocks (sourced scans, CREDITS.md)
 * stand where world/sunbreak-props.ts puts them, in the same material. The roof casts
 * shadows, so the sun reaches in only through the openings; how far in the camera is dims the daylight
 * (World.setCaveDark, by sunbreakDark).
 */

/** How near (m) the openings' tiles build (they show with the key's top), and the inside tiles build, show and go. */
const BUILD_RANGE = 260;
const INSIDE_BUILD = 70;
const INSIDE_SHOW = 34;
/** How far (m) the rock seen from out on the key's top (round the openings) draws. */
const OUTSIDE_SHOW = 160;
const INSIDE_DROP = 120;
/** Within this (m) of an opening the camera may see in, so the inside tiles near it show. */
const OPENING_SEEN = 25;
/** The grid (m) the water lying in the caves is laid on. */
const WATER_CELL = 0.6;
/** The longest quad of water, in cells. */
const WATER_RUN = 6;
/** Rock lower than this (world y) is the flooded level's; and how near a sump (m) the camera sees down it. */
const FLOOD_TOP = WATER_LEVEL - 2;
const SUMP_SEEN = 9;
/** Time (ms) a frame may spend building. */
const BUDGET_MS = 3;
const ground = (x: number, z: number): number => cayNaturalHeight(PALM_CAY, x, z);

/**
 * The limestone material. Walls and roof: Poly Haven's rock face projected three ways, toned to a sea cave's limestone
 * (cream-grey, white calcite streaking down, dark algal crust round the openings where light reaches); the floor: coral
 * grit and shell; the lip round each opening: the key's own coral rock at the ground's scale, so the join doesn't show.
 * `daylight` (0 at night, 1 by day) drives the warm light bounced in off sunlit rock and sand.
 */
export function caveRockMaterial(tex: PalmCayTextures, daylight: THREE.UniformNode<'float', number>, instanced = false): THREE.MeshStandardNodeMaterial {
  const w = pow(abs(normalWorld), vec3(4));
  const weights = w.div(w.x.add(w.y).add(w.z));
  const p = positionWorld.div(2.5);
  const tri = tex.node('cave-rock', p.zy).rgb.mul(weights.x).add(tex.node('cave-rock', p.xz).rgb.mul(weights.y)).add(tex.node('cave-rock', p.xy).rgb.mul(weights.z));
  const lum = tri.dot(vec3(0.3, 0.55, 0.15));
  const at = positionWorld;
  // Limestone: the rock face's light and shade over cream-grey, a little of its own colour kept.
  const tone = mx_noise_float(vec3(at.x.mul(0.3), at.y.mul(0.08), at.z.mul(0.3)));
  const base = mix(vec3(0.17, 0.15, 0.12), vec3(0.66, 0.6, 0.5), lum.mul(1.35).clamp(0, 1));
  let rock = mix(base, base.mul(tri.div(lum.max(0.05))), 0.3);
  rock = rock.mul(mix(vec3(1.04, 1.0, 0.92), vec3(0.93, 0.94, 0.95), smoothstep(-0.3, 0.4, tone)));
  // Calcite: pale streaks running down the walls (noise stretched along y), whiter than the rock.
  const streak = smoothstep(0.3, 0.7, mx_noise_float(vec3(at.x.mul(2.6), at.y.mul(0.12), at.z.mul(2.6)).add(9)));
  rock = mix(rock, vec3(0.72, 0.69, 0.62).mul(lum.mul(0.5).add(0.75)), streak.mul(0.28));
  // Bedding: the limestone was laid down in beds, so faint bands run level round the walls (warped a little).
  const bed = mx_noise_float(vec3(at.x.mul(0.06), at.y.mul(1.6).add(mx_noise_float(at.xz.mul(0.09)).mul(0.9)), at.z.mul(0.06)).add(31));
  rock = rock.mul(mix(vec3(0.86, 0.84, 0.8), vec3(1.06, 1.03, 0.97), smoothstep(-0.35, 0.35, bed)));
  // Iron and manganese: rust-orange stains bleeding down from cracks, and sooty black flecks lower down.
  const rust = smoothstep(0.42, 0.75, mx_noise_float(vec3(at.x.mul(1.3), at.y.mul(0.09), at.z.mul(1.3)).add(17))).mul(smoothstep(0.0, 0.5, mx_noise_float(at.mul(0.18).add(5))));
  rock = mix(rock, vec3(0.4, 0.22, 0.1).mul(lum.mul(0.6).add(0.5)), rust.mul(0.42));
  const soot = smoothstep(0.55, 0.8, mx_noise_float(at.mul(1.9).add(41))).mul(smoothstep(WATER_LEVEL + 1.6, WATER_LEVEL + 0.4, at.y));
  rock = mix(rock, vec3(0.05, 0.045, 0.04), soot.mul(0.6));
  // Seeps: films of water running down the walls in streaks, darker and glossy (the torch catches them).
  const seep = smoothstep(0.35, 0.7, mx_noise_float(vec3(at.x.mul(3.1), at.y.mul(0.2), at.z.mul(3.1)).add(23))).mul(smoothstep(-0.2, 0.3, mx_noise_float(at.mul(0.3).add(3))));
  rock = rock.mul(float(1).sub(seep.mul(0.28)));
  // (Instanced props: worked out from where they are, never the key's top.)
  const cave = instanced ? vec2(sunbreakSkyNode(), 0) : attribute<'vec2'>('sky', 'vec2');
  // Dark algal crust (phytokarst) where the light from an opening reaches, patchy, green-tinged where it's brightest.
  const crust = cave.x.mul(smoothstep(0.1, 0.6, mx_noise_float(at.mul(0.55).add(4)))).mul(float(1).sub(cave.y));
  rock = mix(rock, mix(vec3(0.1, 0.105, 0.09), vec3(0.09, 0.13, 0.06), cave.x.mul(cave.x)).mul(lum.add(0.6)), crust.mul(0.55));
  // The floor: coral grit and shell, warmer, and a slope's worth of it lying on any ledge.
  const floor = smoothstep(0.55, 0.85, normalWorld.y);
  const gritTex = tex.node('coral-grit', at.xz.div(2)).rgb;
  const gritLum = gritTex.dot(vec3(0.3, 0.55, 0.15));
  let grit = mix(vec3(gritLum), gritTex, 0.6).mul(vec3(1.06, 1.0, 0.9)).mul(mx_noise_float(at.xz.mul(0.4)).mul(0.1).add(0.95));
  // Down in the flooded level the floors are fine pale silt, the walls darker (a manganese coat).
  const drowned = smoothstep(WATER_LEVEL - 2.2, WATER_LEVEL - 3.2, at.y);
  grit = mix(grit, vec3(0.36, 0.33, 0.28).mul(mx_noise_float(at.xz.mul(0.7)).mul(0.08).add(0.96)), drowned);
  rock = rock.mul(float(1).sub(drowned.mul(0.3)));
  // Damp: the floors hold water in broad dark patches (clay and silt washed in), and drier, paler grit between them,
  // with a few shallow puddles in the hollows that shine in a torch.
  const dampN = mx_noise_float(at.xz.mul(0.32).add(57)).add(mx_noise_float(at.xz.mul(1.1)).mul(0.35));
  // (Dry ground only: under the pools' water a glossy floor mirrored the sky white through it.)
  const above = smoothstep(WATER_LEVEL + 0.05, WATER_LEVEL + 0.25, at.y);
  const damp = smoothstep(-0.05, 0.45, dampN).mul(above);
  const puddle = smoothstep(0.62, 0.72, dampN).mul(above);
  grit = mix(grit, grit.mul(vec3(0.5, 0.46, 0.41)), damp.mul(0.75));
  grit = mix(grit, vec3(0.06, 0.055, 0.05), puddle.mul(0.6));
  let color = mix(rock, grit, floor.mul(0.9));
  // The lip round each opening is the key's top, drawn as the key's own coral rock (palm-cay-ground.ts, same scale).
  // (Flat or steep: the bluff's face round the sea notch's arch is the key's ground too.)
  const top = cave.y;
  // As palm-cay-ground.ts blends it (two scales by the same noise), so the rim matches the ground round it.
  const ln1 = mx_noise_float(vec2(at.x.mul(0.21), at.z.mul(0.21)));
  const ln3 = mx_noise_float(vec2(at.x.mul(0.055).add(11), at.z.mul(0.055)));
  const lipTex = mix(tex.node('ironshore', at.xz.div(3)).rgb, tex.node('ironshore', vec2(at.z, at.x.negate()).div(7.3)).rgb, smoothstep(-0.35, 0.35, ln3.add(ln1.mul(0.5))));
  color = mix(color, lipTex.mul(vec3(0.82, 0.8, 0.76)), top);
  // Dark and wet just over the pools' water, with a pale salt line at the high-water mark.
  const wet = smoothstep(WATER_LEVEL + 0.25, WATER_LEVEL + 0.02, at.y);
  const salt = smoothstep(0.06, 0.0, abs(at.y.sub(WATER_LEVEL + 0.32))).mul(float(1).sub(floor)).mul(float(1).sub(drowned));
  color = color.mul(float(1).sub(wet.mul(0.45))).add(vec3(0.07, 0.07, 0.065).mul(salt));
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  m.colorNode = color;
  // Glossy where water stands or runs (the pools' edges, the seeps, damp floors), matte where it's dry.
  m.roughnessNode = float(0.9).sub(wet.mul(0.4)).sub(seep.mul(0.42)).sub(floor.mul(damp.mul(0.3).add(puddle.mul(0.55)).add(0.08))).clamp(0.08, 0.95);
  // Fine detail: a second, smaller scale of the rock face for the bump, so the walls don't go soft up close.
  const fine = tex.node('cave-rock', p.zy.mul(3.1)).r.mul(weights.x).add(tex.node('cave-rock', p.xz.mul(3.1)).r.mul(weights.y)).add(tex.node('cave-rock', p.xy.mul(3.1)).r.mul(weights.z));
  const bumpLum = mix(mix(lum.add(fine.mul(0.35)), gritTex.dot(vec3(0.3, 0.55, 0.15)).mul(float(1).sub(puddle)), floor), lipTex.dot(vec3(0.3, 0.55, 0.15)), top);
  // Walls and roof: the rock face's own normal map, projected three ways at two scales (whiteout blend), so the surface
  // reads as cracked, ledged stone instead of a smooth skin over the mesh. The floor and the lip keep the bump.
  const strength = float(1.25).sub(drowned.mul(0.4));
  const rockNormal = triplanarNormal(tex, positionWorld.div(2.5), weights, strength)
    .add(triplanarNormal(tex, positionWorld.div(0.7), weights, strength.mul(0.55)))
    .normalize();
  const bumped = bumpMap(bumpLum, float(0.85).sub(drowned.mul(0.3)));
  const walls = float(1).sub(floor).mul(float(1).sub(top));
  const rockView = (cameraViewMatrix.mul(vec4(rockNormal, 0)) as unknown as THREE.Node<'vec4'>).xyz.normalize();
  // Crevices: where the map's surface turns away from the wall's own, the rock is in a crack or under a ledge, and the
  // light bounced round the cave (the sky term and the warm bounce, which don't follow the normal) reaches less of it.
  const facing = rockNormal.dot(normalWorld).clamp(0, 1);
  const cavity = mix(float(1), smoothstep(0.55, 0.97, facing).mul(0.6).add(0.4), walls);
  m.colorNode = color.mul(cavity);
  m.normalNode = mix(bumped as unknown as THREE.Node<'vec3'>, rockView, walls).normalize();
  if (!instanced) {
    // Break up the mesh's soft, rounded shape: the walls and roof pushed in and out along their normals by a few
    // centimetres to a couple of decimetres (knobs, flutes, small ledges), never the floor anyone stands on, the key's
    // top round an opening (it meets the ground mesh) or the rock at the waterline (it meets the pools' water).
    const lp = positionLocal;
    const knobs = mx_noise_float(lp.mul(0.9).add(3)).mul(0.13)
      .add(mx_noise_float(vec3(lp.x.mul(2.4), lp.y.mul(0.8), lp.z.mul(2.4)).add(11)).mul(0.06))
      .add(mx_noise_float(lp.mul(5.5)).mul(0.025));
    const away = smoothstep(0.12, 0.45, abs(lp.y.sub(WATER_LEVEL)));
    const upright = float(1).sub(smoothstep(0.55, 0.85, normalLocal.y));
    m.positionNode = lp.add(normalLocal.mul(knobs.mul(away).mul(upright).mul(float(1).sub(top))));
  }
  // The sky lights only what it can see ('sky'.x per vertex: 1 at the openings, down to 0 deep in), and a floor under
  // the roof sees even less of the blue dome than the walls do.
  const sky = cave.x;
  const under = floor.mul(float(1).sub(cave.y));
  // (A loose rock stands out in the room, where the shader's sky term reads brighter than the wall's: less of it.)
  const loose = instanced ? mix(float(0.7), float(0.45), smoothstep(0.2, 0.9, normalWorld.y)) : float(1);
  m.aoNode = mix(mix(float(0.06), float(1), sky), sky.mul(sky).mul(0.45).add(0.06), under).mul(cavity).mul(loose);
  // By day, sunlight that came in through an opening bounces off the sunlit floor and walls: warm, falling off with the
  // distance from the light (the blue sky fill above is all the dome gives).
  const bounce = sky.mul(float(1).sub(cave.y)).mul(daylight);
  // The pools: daylight through their rippled surface throws a moving web of caustics on the rock under the water, and
  // the surface throws it back up, fainter, onto the walls and roof just over it. Only where the sky reaches.
  const pool = smoothstep(WATER_LEVEL - 0.02, WATER_LEVEL - 0.15, at.y).mul(float(1).sub(drowned));
  const overPool = smoothstep(WATER_LEVEL + 1.6, WATER_LEVEL + 0.15, at.y).mul(smoothstep(WATER_LEVEL, WATER_LEVEL + 0.06, at.y)).mul(float(1).sub(floor));
  const ripples = causticLight(1.6).mul(pool).add(vec3(1.0, 0.97, 0.9).mul(caustics(2.2)).mul(overPool).mul(0.7));
  m.emissiveNode = color.mul(cavity).mul(cavity).mul(vec3(1.0, 0.86, 0.66)).mul(bounce.mul(0.4))
    .add(color.mul(ripples).mul(sky).mul(daylight).mul(float(1).sub(top)));
  m.name = instanced ? 'sunbreak rock props' : 'sunbreak rock';
  return m;
}

/**
 * A world-space normal from `tex`'s cave-rock normal map projected along the three axes at `p` (metres over the tile),
 * blended by `weights` with the whiteout method (the map's slopes added to the surface's own), `strength` scaling them.
 */
function triplanarNormal(tex: PalmCayTextures, p: THREE.Node<'vec3'>, weights: THREE.Node<'vec3'>, strength: THREE.Node<'float'>): THREE.Node<'vec3'> {
  const n = normalWorld;
  const sample = (uv: THREE.Node<'vec2'>) => {
    const t = tex.normalNode('cave-rock', uv).xyz.mul(2).sub(1);
    return vec3(t.x.mul(strength), t.y.mul(strength), t.z);
  };
  const tx = sample(p.zy);
  const ty = sample(p.xz);
  const tz = sample(p.xy);
  const wx = vec3(tx.z.abs().mul(n.x), tx.y.add(n.y), tx.x.add(n.z));
  const wy = vec3(ty.x.add(n.x), ty.z.abs().mul(n.y), ty.y.add(n.z));
  const wz = vec3(tz.x.add(n.x), tz.y.add(n.y), tz.z.abs().mul(n.z));
  return wx.mul(weights.x).add(wy.mul(weights.y)).add(wz.mul(weights.z)).normalize();
}

/**
 * How much sky an instanced prop sees, worked out in the shader from where it is (a mesh's 'sky' attribute can't be
 * per instance): as sunbreakDark, by the distance to the nearest skylight or way in, and none in the flooded level.
 */
export function sunbreakSkyNode(): THREE.Node<'float'> {
  const l = sunbreakLayout();
  const at = positionWorld.xz;
  let near: THREE.Node<'float'> = float(1e4);
  for (const s of l.skylights) near = min(near, at.sub(vec2(s.x, s.z)).length().sub(s.r));
  for (const e of l.entrances) near = min(near, at.sub(vec2(e.x, e.z)).length().sub(9));
  const dark = smoothstep(-1, 2, near).mul(0.5).add(smoothstep(3, 12, near).mul(0.5));
  return float(1).sub(dark).mul(step(WATER_LEVEL - 2.5, positionWorld.y));
}

/**
 * The head torch's spill: in the dark, a formation near the camera that the torch is behind (one hanging between the
 * camera and the player) would draw pitch black against the lit wall. A real lamp's beam scatters off the walls round
 * it; this gives what's within a few metres of the camera a faint glow of that, none where the sky lights the cave.
 */
function torchSpill(sky: THREE.Node<'float'>): THREE.Node<'float'> {
  return smoothstep(12, 3, positionWorld.distance(cameraPosition)).mul(float(1).sub(sky)).mul(0.18);
}

/**
 * The calcite of the formations (stalactites, stalagmites, flowstone): cream to white, banded by its growth, wet and
 * glossy where water runs down it, and lit like the rock round it (its 'sky' term per instance).
 */
export function caveFormationMaterial(tex: PalmCayTextures, daylight: THREE.UniformNode<'float', number>): THREE.MeshStandardNodeMaterial {
  const w = pow(abs(normalWorld), vec3(4));
  const weights = w.div(w.x.add(w.y).add(w.z));
  const p = positionWorld.div(0.9);
  const lum = tex.node('cave-rock', p.zy).r.mul(weights.x).add(tex.node('cave-rock', p.xz).r.mul(weights.y)).add(tex.node('cave-rock', p.xy).r.mul(weights.z));
  const at = positionWorld;
  // Growth rings round the formation, fine and uneven; and its tint: white calcite to honey where iron got in.
  const rings = mx_noise_float(vec3(at.x.mul(0.5), at.y.mul(9), at.z.mul(0.5))).mul(0.5).add(0.5);
  const tint = smoothstep(-0.4, 0.6, mx_noise_float(at.mul(0.35).add(13)));
  // (Toned to sit with the walls once their rock texture and crevice shading are in: pale calcite read as plaster.)
  const base = mix(vec3(0.3, 0.225, 0.145), vec3(0.3, 0.185, 0.085), tint);
  let color = base.mul(lum.mul(0.8).add(0.45)).mul(rings.mul(0.18).add(0.86));
  // Mud and soot splashed up the lower part of whatever stands on the floor, and grime in the hollows.
  const grime = smoothstep(WATER_LEVEL + 1.4, WATER_LEVEL + 0.2, at.y).mul(smoothstep(-0.2, 0.5, mx_noise_float(at.mul(1.4).add(29))));
  color = mix(color, color.mul(vec3(0.42, 0.38, 0.33)), grime.mul(0.7));
  // Drowned formations wear the flooded level's dark coat.
  const drowned = smoothstep(WATER_LEVEL - 2.2, WATER_LEVEL - 3.2, at.y);
  color = mix(color, color.mul(vec3(0.5, 0.5, 0.47)), drowned);
  const runs = smoothstep(0.2, 0.7, mx_noise_float(vec3(at.x.mul(4), at.y.mul(0.4), at.z.mul(4)).add(7)));
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0 });
  m.colorNode = color;
  // Mostly matte (a glossy formation mirrored the outdoor sky's light grey-white); wet and shining only where water runs.
  m.roughnessNode = float(0.8).sub(runs.mul(0.32)).add(drowned.mul(0.1));
  m.normalNode = bumpMap(lum.add(rings.mul(0.3)), float(0.6));
  const sky = sunbreakSkyNode();
  // (Less sky than the walls round it get: a formation stands out in the room, where the per-instance sky term reads
  // brighter than the wall's, which is looked up a little way out from the rock.)
  // Faces turned up to the roof (flowstone's broad tops) see the blue dome far less than the bare figure says: the roof
  // is over them, and only the opening's patch of sky reaches. Sides and undersides keep a little more of the bounce.
  const up = smoothstep(0.2, 0.9, normalWorld.y);
  m.aoNode = mix(float(0.05), mix(float(0.42), float(0.22), up), sky);
  m.emissiveNode = color.mul(vec3(1.0, 0.86, 0.66)).mul(sky.mul(sky).mul(daylight).mul(0.06)).add(color.mul(torchSpill(sky)));
  m.name = 'sunbreak formation';
  return m;
}

/** Calcite crystals and soda straws: clear-ish, honey-white, very smooth faces that glint in a torch's beam. */
export function caveCrystalMaterial(daylight: THREE.UniformNode<'float', number>): THREE.MeshStandardNodeMaterial {
  const at = positionWorld;
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.12, metalness: 0 });
  const tint = smoothstep(-0.5, 0.7, mx_noise_float(at.mul(2.2)));
  const color = mix(vec3(0.88, 0.86, 0.8), vec3(0.8, 0.68, 0.48), tint.mul(0.6));
  m.colorNode = color;
  // Facets catch the light at different angles: the roughness varies a little face to face.
  m.roughnessNode = float(0.08).add(mx_noise_float(at.mul(9)).abs().mul(0.18));
  const sky = sunbreakSkyNode();
  m.aoNode = mix(float(0.1), float(1), sky);
  m.emissiveNode = color.mul(vec3(1.0, 0.86, 0.66)).mul(sky.mul(daylight).mul(0.35)).add(color.mul(torchSpill(sky)));
  m.name = 'sunbreak calcite';
  return m;
}

/** Tree roots come down through the rock: dark wet bark, fibrous, paler and thinner-skinned toward their tips. */
export function caveRootMaterial(daylight: THREE.UniformNode<'float', number>): THREE.MeshStandardNodeMaterial {
  const at = positionWorld;
  const fibre = mx_noise_float(vec3(at.x.mul(14), at.y.mul(0.8), at.z.mul(14))).mul(0.5).add(0.5);
  const patch = smoothstep(-0.3, 0.5, mx_noise_float(at.mul(1.4).add(3)));
  const color = mix(vec3(0.13, 0.085, 0.055), vec3(0.34, 0.25, 0.17), patch.mul(0.6)).mul(fibre.mul(0.35).add(0.75));
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.7, metalness: 0 });
  m.colorNode = color;
  m.roughnessNode = float(0.85).sub(fibre.mul(0.25));
  m.normalNode = bumpMap(fibre, float(0.5));
  const sky = sunbreakSkyNode();
  m.aoNode = mix(float(0.08), float(1), sky);
  m.emissiveNode = color.mul(sky.mul(daylight).mul(0.35));
  m.name = 'sunbreak roots';
  return m;
}

interface Tile {
  ti: number;
  tk: number;
  /** Holds an opening's rim: seen from the key's top, so drawn whenever the key is. */
  opening: boolean;
  cx: number;
  cz: number;
  half: number;
  /** The rock seen from out on the key's top (round the openings), and the rest, seen only from inside. */
  mesh: THREE.Mesh | null;
  inner: THREE.Mesh | null;
  /** The flooded level's rock (under the labyrinth's floors): only drawn with the camera down in it or by a sump. */
  flood: THREE.Mesh | null;
  water: THREE.Mesh | null;
  build: Generator<void, SunbreakMeshes> | null;
  /** Built (even if there's nothing of it to draw), and whether there was nothing. */
  done: boolean;
  empty: boolean;
  /** Its inside was dropped (far off), its outside kept. */
  outsideOnly: boolean;
}

export class SunbreakView {
  readonly group = new THREE.Group();
  private readonly tiles: Tile[];
  private building: Tile | null = null;
  /** Formations, roots, rubble, daylight shafts, drips, bats and the dive line (sunbreak-props-view.ts). */
  readonly detail: SunbreakDetail | null;
  private lastUpdate = 0;
  private readonly owned: { dispose(): void }[] = [];
  private disposed = false;
  private at = { x: 0, y: 0, z: 0 };
  /** The flooded level's air pockets' still water, seen from below (and from the air over it). */
  private readonly pockets: THREE.Mesh;

  constructor(
    private readonly rock: THREE.Material,
    private readonly poolMaterial: THREE.Material,
    private readonly cell: number,
    /** How far round each opening the key's top is drawn (cays-view.ts caveRim). */
    private readonly rim: number,
    assets: AssetLibrary | null = null,
    low = false,
    detail: { materials: SunbreakDetailMaterials; daylight: THREE.UniformNode<'float', number> } | null = null,
  ) {
    this.group.name = 'sunbreak caves';
    this.detail = detail ? new SunbreakDetail(assets, detail.materials, ground, low, detail.daylight) : null;
    if (this.detail) this.group.add(this.detail.group);
    // The pockets' water: a dark mirror, a little see-through, both sides (a diver comes up under it).
    const pocketMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x0b2a30, roughness: 0.32, metalness: 0.1, transparent: true, opacity: 0.82, side: THREE.DoubleSide, depthWrite: false });
    const discs = sunbreakFlood().pockets.map((p) => new THREE.CircleGeometry(p.radius + 0.5, 32).rotateX(-Math.PI / 2).translate(p.x, p.surface, p.z));
    const merged = new THREE.BufferGeometry();
    {
      const pos: number[] = [];
      const idx: number[] = [];
      for (const d of discs) {
        const base = pos.length / 3;
        pos.push(...(d.getAttribute('position').array as Float32Array));
        for (const i of d.index!.array) idx.push(base + i);
        d.dispose();
      }
      merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      merged.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      merged.setIndex(idx);
    }
    this.pockets = new THREE.Mesh(merged, pocketMaterial);
    this.pockets.name = 'sunbreak air pockets';
    this.pockets.visible = false;
    this.group.add(this.pockets);
    this.owned.push(merged, pocketMaterial);
    this.tiles = sunbreakTiles(cell, rim).map((t) => {
      const box = sunbreakTileBox(cell, t.ti, t.tk);
      return { ...t, cx: (box.x0 + box.x1) / 2, cz: (box.z0 + box.z1) / 2, half: (box.x1 - box.x0) / 2, mesh: null, inner: null, flood: null, water: null, build: null, done: false, empty: false, outsideOnly: false };
    });
  }

  /** Every opening's tile is up (the key's top can be drawn with its holes). */
  get ready(): boolean {
    return this.tiles.every((t) => !t.opening || t.done);
  }

  /** Triangles of the rock and water drawn now. */
  get triangles(): number {
    let n = 0;
    for (const t of this.tiles) {
      for (const m of [t.mesh, t.inner, t.flood]) if (m?.visible) n += m.geometry.index!.count / 3;
      if (t.water?.visible) n += t.water.geometry.getAttribute('position').count / 3;
    }
    return n;
  }

  /** Tiles up, of all the caves' tiles. */
  get tileCounts(): { built: number; shown: number; all: number } {
    return { built: this.tiles.filter((t) => t.done).length, shown: this.tiles.filter((t) => t.mesh?.visible || t.inner?.visible || t.flood?.visible).length, all: this.tiles.length };
  }

  private distance(t: Tile, x: number, z: number): number {
    return Math.hypot(Math.max(0, Math.abs(x - t.cx) - t.half), Math.max(0, Math.abs(z - t.cz) - t.half));
  }

  /** Whether the camera could see into the caves (in them, under the key's top, or by an opening). */
  private looking(x: number, y: number, z: number): boolean {
    return sunbreakSeenFromOutside(x, z, OPENING_SEEN) || (nearSunbreak(x, z) && y < ground(x, z) - 0.2);
  }

  private wanted(t: Tile, x: number, z: number): boolean {
    const d = this.distance(t, x, z);
    // An opening's tile kept only for its outside is built again (whole) once the camera comes near enough for inside.
    return d < INSIDE_BUILD ? !t.done || t.outsideOnly : t.opening && d < BUILD_RANGE && !t.done;
  }

  /** Builds a slice of the rock round the camera, and shows what can be seen. */
  update(x: number, z: number, y = 0): void {
    if (this.disposed) return;
    this.at = { x, y, z };
    const looking = this.looking(x, y, z);
    // Down in the flooded level, or by a sump looking down its shaft.
    const drowned = y < WATER_LEVEL - 0.3 || sunbreakFlood().sumps.some((s) => Math.hypot(s.x - x, s.z - z) < SUMP_SEEN);
    // The detail shows from inside (or looking in at an opening); the drowned part only from down there.
    const now = performance.now();
    const dt = this.lastUpdate ? Math.min(0.1, (now - this.lastUpdate) / 1000) : 0;
    this.lastUpdate = now;
    this.detail?.update(x, y, z, looking && y > WATER_LEVEL - 2, looking && drowned, dt);
    this.pockets.visible = looking && y < WATER_LEVEL - 2 && sunbreakFlood().pockets.some((p) => Math.hypot(p.x - x, p.z - z) < INSIDE_SHOW);
    // Deep in the caves (under the key's top and away from every opening) nothing past the rock round about can be seen.
    const deep = looking && !sunbreakSeenFromOutside(x, z, OPENING_SEEN);
    for (const t of this.tiles) {
      if (!t.done) continue;
      const d = this.distance(t, x, z);
      const near = d < INSIDE_SHOW;
      const outside = !deep && d < OUTSIDE_SHOW;
      if (t.mesh) t.mesh.visible = near || outside;
      if (t.inner) t.inner.visible = near && looking;
      if (t.flood) t.flood.visible = near && looking && drowned;
      if (t.water) t.water.visible = near ? looking || t.opening : outside && t.opening;
      // Far from the camera a tile's inside goes again (the labyrinth is too big to keep it all); a tile with nothing
      // seen from outside goes altogether.
      if (d > INSIDE_DROP && (t.inner || !t.opening)) this.drop(t, t.opening);
    }
    const end = performance.now() + BUDGET_MS;
    while (performance.now() < end) {
      if (!this.building) {
        let best: Tile | null = null;
        let bestD = Infinity;
        for (const t of this.tiles) {
          if (!this.wanted(t, x, z)) continue;
          // Openings first (the key's top has holes until they're up), then the nearest.
          const d = this.distance(t, x, z) - (t.opening ? 1000 : 0);
          if (d < bestD) {
            best = t;
            bestD = d;
          }
        }
        if (!best) return;
        this.building = best;
        best.build = sunbreakTileSteps(this.cell, best.ti, best.tk, ground, this.rim);
      }
      const t = this.building;
      const step = t.build!.next();
      if (step.done) {
        this.building = null;
        t.build = null;
        this.place(t, step.value);
      }
    }
  }

  /** Builds everything wanted round the camera now (tests and screenshots). */
  finish(): void {
    if (this.disposed) return;
    const { x, y, z } = this.at;
    for (const t of this.tiles) {
      if (!this.wanted(t, x, z)) continue;
      if (this.building === t) this.building = null;
      this.place(t, sunbreakTileMesh(this.cell, t.ti, t.tk, ground, this.rim));
    }
    this.update(x, z, y);
  }

  /** Frees a tile's inside (and, unless `keepOutside`, all of it: it's built again when wanted). */
  private drop(t: Tile, keepOutside = false): void {
    if (keepOutside && t.inner) t.outsideOnly = true;
    for (const m of keepOutside ? [t.inner, t.flood] : [t.mesh, t.inner, t.flood, t.water]) {
      if (!m) continue;
      m.geometry.dispose();
      m.removeFromParent();
    }
    t.inner = t.flood = null;
    if (!keepOutside) {
      t.mesh = t.water = null;
      t.done = false;
    }
  }

  private place(t: Tile, m: SunbreakMeshes): void {
    this.drop(t);
    t.done = true;
    t.outsideOnly = false;
    t.empty = !m.drawn.indices.length;
    if (t.empty) return;
    // Each face goes with the outside (seen from the key's top) if any of its corners is near an opening.
    const reach = this.rim + SUNBREAK_SEEN;
    const p = m.drawn.positions;
    const out: number[] = [];
    const inn: number[] = [];
    const drowned: number[] = [];
    const seen = new Map<number, boolean>();
    const seenAt = (v: number): boolean => {
      let s = seen.get(v);
      if (s === undefined) seen.set(v, (s = sunbreakSeenFromOutside(p[v * 3]!, p[v * 3 + 2]!, reach)));
      return s;
    };
    const idx = m.drawn.indices;
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i]!, idx[i + 1]!, idx[i + 2]!];
      // Under the labyrinth's floors and their rock: the flooded level (its own mesh, drawn only from down there).
      if (Math.max(p[a * 3 + 1]!, p[b * 3 + 1]!, p[c * 3 + 1]!) < FLOOD_TOP) drowned.push(a, b, c);
      else (seenAt(a) || seenAt(b) || seenAt(c) ? out : inn).push(a, b, c);
    }
    // The ground under the tile on a 1 m grid (looking it up for every vertex is slow: a walk round the coast each).
    const g0x = t.cx - t.half - 2;
    const g0z = t.cz - t.half - 2;
    const gn = Math.ceil(t.half * 2) + 5;
    const grid = new Float32Array(gn * gn);
    for (let k = 0; k < gn; k++) for (let i = 0; i < gn; i++) grid[k * gn + i] = ground(g0x + i, g0z + k);
    const near = (x: number, z: number): number => {
      const fx = Math.min(gn - 1.001, Math.max(0, x - g0x));
      const fz = Math.min(gn - 1.001, Math.max(0, z - g0z));
      const [i, k] = [Math.floor(fx), Math.floor(fz)];
      const [u, w] = [fx - i, fz - k];
      const at = (a: number, b: number) => grid[b * gn + a]!;
      return (at(i, k) * (1 - u) + at(i + 1, k) * u) * (1 - w) + (at(i, k + 1) * (1 - u) + at(i + 1, k + 1) * u) * w;
    };
    t.mesh = out.length ? this.rockMesh(m, out, near, `sunbreak rock ${t.ti},${t.tk}`) : null;
    t.inner = inn.length ? this.rockMesh(m, inn, near, `sunbreak inside ${t.ti},${t.tk}`) : null;
    t.flood = drowned.length ? this.rockMesh(m, drowned, near, `sunbreak flooded ${t.ti},${t.tk}`) : null;
    // No sun reaches down there: it neither casts nor takes shadows (most of the caverns' cost would be the shadow passes).
    if (t.flood) t.flood.castShadow = t.flood.receiveShadow = false;
    t.water = this.waterOf(t, near);
    for (const o of [t.mesh, t.inner, t.flood, t.water]) if (o) {
      o.visible = false;
      this.group.add(o);
    }
  }

  /** A mesh of the tile's rock for the faces `faces` (its vertices packed down to those they use). */
  private rockMesh(m: SunbreakMeshes, faces: number[], near: (x: number, z: number) => number, name: string): THREE.Mesh {
    const remap = new Map<number, number>();
    const index = new Uint32Array(faces.length);
    for (let i = 0; i < faces.length; i++) {
      const v = faces[i]!;
      let n = remap.get(v);
      if (n === undefined) remap.set(v, (n = remap.size));
      index[i] = n;
    }
    const count = remap.size;
    const position = new Float32Array(count * 3);
    const normal = new Float32Array(count * 3);
    // How much sky each vertex sees: looked up a little way out from the rock into the cave (along its normal), so a
    // wall or the roof under the rock reads the cave, not the key's top. And (second) whether it's the key's top, the
    // lip round an opening, drawn as the key's own limestone.
    const sky = new Float32Array(count * 2);
    for (const [v, n] of remap) {
      for (let e = 0; e < 3; e++) {
        position[n * 3 + e] = m.drawn.positions[v * 3 + e]!;
        normal[n * 3 + e] = m.normals[v * 3 + e]!;
      }
      const [x, y, z] = [position[n * 3]!, position[n * 3 + 1]!, position[n * 3 + 2]!];
      // (Down in the flooded level no sky reaches at all.)
      sky[n * 2] = y < WATER_LEVEL - 2.5 ? 0 : 1 - sunbreakDark(x + normal[n * 3]! * 0.7, z + normal[n * 3 + 2]! * 0.7, near);
      sky[n * 2 + 1] = y > near(x, z) - 0.25 ? 1 : 0;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    g.setAttribute('sky', new THREE.BufferAttribute(sky, 2));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.rock);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.visible = false;
    return mesh;
  }

  /**
   * The sea water lying on the floor in the tile (pools and the shallow galleries): still, dark and opaque, a little
   * over the sea's level (the bay's own surface runs under the key and would mirror the open sky). Runs of cells
   * along x merged into one quad each.
   */
  private waterOf(t: Tile, near: (x: number, z: number) => number): THREE.Mesh | null {
    const step = WATER_CELL;
    const y = WATER_LEVEL + 0.12;
    const pos: number[] = [];
    const x0 = t.cx - t.half;
    const z0 = t.cz - t.half;
    const n = Math.round((t.half * 2) / step);
    for (let k = 0; k < n; k++) {
      const z = z0 + (k + 0.5) * step;
      let run = -1;
      for (let i = 0; i <= n; i++) {
        const x = x0 + (i + 0.5) * step;
        let wet = false;
        if (i < n && nearSunbreak(x, z)) {
          const p = sunbreakPlan(x, z);
          // Reach a little up the basin's sides: the rising rock covers the sheet's edge, so no gap is left between
          // them for the bay's own surface (which runs under the key, sky-blue) to show through as slivers (#907).
          wet = p.wall < 0.8 && p.floor < WATER_LEVEL + 0.45;
        }
        if (wet && run < 0) run = i;
        // (Runs end every few metres, so the sky the water sees can change along a gallery.)
        if (run >= 0 && (!wet || i - run >= WATER_RUN)) {
          const [xa, xb, za, zb] = [x0 + run * step, x0 + i * step, z0 + k * step, z0 + (k + 1) * step];
          pos.push(xa, y, za, xa, y, zb, xb, y, zb, xa, y, za, xb, y, zb, xb, y, za);
          run = wet ? i : -1;
        }
      }
    }
    if (!pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    // How much sky the water sees, like the rock's 'sky': lit like the floor round it.
    const sky = new Float32Array((pos.length / 3) * 2);
    // Second value: how deep the water stands over the floor there (m), for the depth tint.
    for (let v = 0; v < pos.length / 3; v++) {
      const vx = pos[v * 3]!;
      const vz = pos[v * 3 + 2]!;
      sky[v * 2] = 1 - sunbreakDark(vx, vz, near);
      sky[v * 2 + 1] = nearSunbreak(vx, vz) ? Math.min(3, Math.max(0, y - sunbreakPlan(vx, vz).floor)) : 0;
    }
    g.setAttribute('sky', new THREE.BufferAttribute(sky, 2));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.poolMaterial);
    mesh.name = `sunbreak water ${t.ti},${t.tk}`;
    mesh.renderOrder = 1;
    mesh.visible = false;
    return mesh;
  }

  dispose(): void {
    this.disposed = true;
    this.detail?.dispose();
    for (const t of this.tiles) this.drop(t);
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
    this.group.removeFromParent();
  }
}
