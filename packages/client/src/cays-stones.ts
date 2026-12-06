import * as THREE from 'three/webgpu';
import { float, mix, mx_noise_float, normalMap, normalWorld, positionWorld, smoothstep, texture, uv, vec2, vec3 } from 'three/tsl';
import { turtleReefStones, turtleStones, WATER_LEVEL, type Stone } from '@game/shared';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { AssetLibrary } from './assets';
import { PROFILES, type QualityTier } from './quality';
import { causticLight, throughWater } from './reef/water-light';

/**
 * Turtle Rocks' loose stone drawn (shared world/turtle-rocks.ts): the shore's outcrops and the boulders and karst lumps
 * on the flats, each kind one scanned rock instanced (StoneKind order):
 *
 * - "Beach rock" by stuff scanner (Sketchfab, CC BY 4.0): jagged grey beach rock, its scanned sand cut away.
 * - Namaqualand Boulder 02 and 06 and Stone 01 (Poly Haven, CC0): broken blocks, a boulder, a pitted lump.
 *
 * The scans keep their own detail (colour, normal map) but are graded to one weathered limestone: the brown sandstone
 * ones turned grey-cream, every rock blackened by the algal crust in the spray zone and dark and slick where the sea
 * wets it, as real ironshore is. Shown and hidden with the key's near ground.
 */

export const STONE_MODELS = ['cays/rock-jagged', 'cays/rock-blocks', 'cays/rock-boulder', 'cays/rock-pitted'] as const;
/** How much of each scan's own colour survives the grade (the beach rock is already grey; the rest are sandstone). */
const OWN_COLOUR = [0.5, 0.1, 0.1, 0.15];

/** The limestone grade over a scan's colour map. */
function stoneMaterial(src: THREE.MeshStandardMaterial, own: number): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  const map = src.map;
  const p = positionWorld;
  const n = mx_noise_float(vec2(p.x.mul(0.35), p.z.mul(0.35)));
  const tex = map ? texture(map, uv()).rgb : vec3(0.5, 0.48, 0.43);
  const lum = tex.dot(vec3(0.3, 0.55, 0.15));
  // Sunlit limestone like the flats round it (turtle-ground.ts): buff-cream faces carrying the scan's light and dark, its
  // crevices and pits near black with crust, the undersides and overhangs darker, and a little of the scan's own hue.
  const stone = mix(vec3(0.05, 0.043, 0.034), mix(vec3(0.38, 0.315, 0.215), vec3(0.45, 0.36, 0.235), smoothstep(-0.4, 0.5, n)), smoothstep(0.05, 0.42, lum));
  const base = mix(stone, tex, own).mul(smoothstep(-0.6, 0.7, normalWorld.y).mul(0.45).add(0.55));
  // The spray zone's black crust (cyanobacteria in the pits), a metre and more over the water, patchy.
  const spray = smoothstep(WATER_LEVEL + 2.0, WATER_LEVEL + 0.6, p.y.add(n.mul(0.45)));
  let col = mix(base, base.mul(vec3(0.3, 0.29, 0.27)), spray.mul(0.85));
  // Wet and darker in the swash, a green-brown film under the water.
  const wet = smoothstep(WATER_LEVEL + 0.35, WATER_LEVEL - 0.05, p.y);
  col = mix(col, col.mul(vec3(0.4, 0.43, 0.36)), wet);
  // Down on the reef's spurs: olive algal turf and patches of pink coralline crust over the rock.
  const turfN = mx_noise_float(vec2(p.x.mul(1.3).add(p.y), p.z.mul(1.3)));
  const fine = mx_noise_float(vec2(p.x.mul(6.5), p.z.mul(6.5).add(p.y.mul(6.5))));
  const turf = mix(mix(vec3(0.16, 0.15, 0.06), vec3(0.3, 0.23, 0.1), smoothstep(-0.3, 0.4, turfN)), vec3(0.42, 0.24, 0.26), smoothstep(0.55, 0.75, turfN).mul(0.7));
  col = mix(col, turf.mul(lum.mul(0.6).add(0.7)).mul(fine.mul(0.25).add(1)), smoothstep(WATER_LEVEL - 0.6, WATER_LEVEL - 1.4, p.y));
  m.colorNode = col;
  // Wet rock darker rather than glossy: a slick rim glared under the night sky.
  m.roughnessNode = mix(float(0.93), float(0.78), wet);
  if (src.normalMap) m.normalNode = normalMap(texture(src.normalMap, uv()), vec2(1, 1));
  m.name = 'cay-stone';
  return m;
}

/**
 * The reef's loose lumps (shared turtleReefStones): the scan's light and dark under a crust of olive-brown algal turf,
 * with patches of pink coralline and a paler, cleaner sandy skirt where they sink into the groove sand.
 */
function reefStoneMaterial(src: THREE.MeshStandardMaterial): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  const p = positionWorld;
  const tex = src.map ? texture(src.map, uv()).rgb : vec3(0.5, 0.48, 0.43);
  const lum = tex.dot(vec3(0.3, 0.55, 0.15)).mul(1.8).clamp(0.3, 1.4);
  const n = mx_noise_float(vec2(p.x.mul(1.3).add(p.y), p.z.mul(1.3)));
  const fine = mx_noise_float(vec2(p.x.mul(6.5), p.z.mul(6.5).add(p.y.mul(6.5))));
  const turf = mix(vec3(0.34, 0.31, 0.17), vec3(0.52, 0.42, 0.24), smoothstep(-0.3, 0.4, n));
  const coralline = vec3(0.56, 0.33, 0.35);
  let col = mix(turf, coralline, smoothstep(0.45, 0.7, n).mul(0.75));
  col = col.mul(lum).mul(fine.mul(0.2).add(1));
  // What faces down stays bare and dark; what faces up is thickest with turf.
  col = col.mul(smoothstep(-0.6, 0.6, normalWorld.y).mul(0.35).add(0.65));
  m.colorNode = throughWater(col);
  m.emissiveNode = causticLight(1.2).mul(col).mul(smoothstep(0.2, 0.9, normalWorld.y).mul(0.75).add(0.25));
  if (src.normalMap) m.normalNode = normalMap(texture(src.normalMap, uv()), vec2(1, 1));
  m.name = 'cay-reef-stone';
  return m;
}

export class CayStones {
  private readonly owned: { dispose(): void }[] = [];
  private disposed = false;
  /** Instances drawn (tests). */
  count = 0;

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly tier: QualityTier,
  ) {}

  /** Places the stones into `group` once their models load: the shore's and the flats', and the reef's loose lumps. */
  build(group: THREE.Group, stones: readonly Stone[] = turtleStones(), reef: readonly Stone[] = turtleReefStones()): void {
    this.place(group, stones, (src, kind) => stoneMaterial(src, OWN_COLOUR[kind]!));
    this.place(group, reef, (src) => reefStoneMaterial(src), 'reef');
  }

  private place(group: THREE.Group, stones: readonly Stone[], material: (src: THREE.MeshStandardMaterial, kind: number) => THREE.MeshStandardNodeMaterial, tag = ''): void {
    const a = this.assets;
    if (!a) return;
    const shadows = PROFILES[this.tier].propShadows;
    STONE_MODELS.forEach((id, kind) => {
      const mine = stones.filter((s) => s.kind === kind);
      if (!mine.length || !a.has(id)) return;
      void a
        .gltf(id)
        .then((g: GLTF) => {
          if (this.disposed) return;
          g.scene.updateMatrixWorld(true);
          const m = new THREE.Matrix4();
          const q = new THREE.Quaternion();
          const up = new THREE.Vector3(0, 1, 0);
          g.scene.traverse((o) => {
            const src = o as THREE.Mesh;
            if (!src.isMesh) return;
            const mat = material(src.material as THREE.MeshStandardMaterial, kind);
            const inst = new THREE.InstancedMesh(src.geometry, mat, mine.length);
            mine.forEach((s, i) => {
              inst.setMatrixAt(i, m.compose(new THREE.Vector3(s.x, s.y, s.z), q.setFromAxisAngle(up, s.yaw), new THREE.Vector3(s.scale, s.scale, s.scale)).multiply(src.matrixWorld));
            });
            inst.instanceMatrix.needsUpdate = true;
            inst.computeBoundingSphere();
            inst.name = `cay-stones-${tag}${kind}`;
            inst.castShadow = shadows;
            inst.receiveShadow = true;
            group.add(inst);
            this.owned.push(inst, mat);
            this.count += mine.length;
          });
        })
        .catch(() => undefined);
    });
  }

  dispose(): void {
    this.disposed = true;
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
  }
}
