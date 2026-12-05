import * as THREE from 'three/webgpu';
import { float, mix, mx_noise_float, normalMap, positionWorld, smoothstep, texture, uv, vec2, vec3 } from 'three/tsl';
import { turtleReefStones, turtleStones, WATER_LEVEL, type Stone } from '@game/shared';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { AssetLibrary } from './assets';
import { PROFILES, type QualityTier } from './quality';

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
  // Grey-cream limestone carrying the scan's light and dark, with a little of its own hue.
  const stone = mix(vec3(0.1, 0.095, 0.085), vec3(0.42, 0.39, 0.33), lum.mul(1.7).clamp(0, 1));
  const base = mix(stone, tex, own);
  // The spray zone's black crust (cyanobacteria in the pits), a metre and more over the water, patchy.
  const spray = smoothstep(WATER_LEVEL + 1.9, WATER_LEVEL + 0.5, p.y.add(n.mul(0.45)));
  let col = mix(base, base.mul(vec3(0.34, 0.33, 0.3)), spray.mul(0.8));
  // Wet and darker in the swash, a green-brown film under the water.
  const wet = smoothstep(WATER_LEVEL + 0.35, WATER_LEVEL - 0.05, p.y);
  col = mix(col, col.mul(vec3(0.42, 0.46, 0.38)), wet);
  // Down on the reef's spurs: olive algal turf and patches of pink coralline crust over the rock.
  const turfN = mx_noise_float(vec2(p.x.mul(1.3).add(p.y), p.z.mul(1.3)));
  const fine = mx_noise_float(vec2(p.x.mul(6.5), p.z.mul(6.5).add(p.y.mul(6.5))));
  const turf = mix(mix(vec3(0.12, 0.13, 0.065), vec3(0.2, 0.17, 0.1), smoothstep(-0.3, 0.4, turfN)), vec3(0.3, 0.19, 0.2), smoothstep(0.55, 0.75, turfN).mul(0.6));
  col = mix(col, turf.mul(lum.mul(0.6).add(0.7)).mul(fine.mul(0.25).add(1)), smoothstep(WATER_LEVEL - 0.6, WATER_LEVEL - 1.4, p.y).mul(0.85));
  m.colorNode = col;
  m.roughnessNode = mix(float(0.93), float(0.4), wet);
  if (src.normalMap) m.normalNode = normalMap(texture(src.normalMap, uv()), vec2(1, 1));
  m.name = 'cay-stone';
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

  /** Places the stones into `group` once their models load. */
  build(group: THREE.Group, stones: readonly Stone[] = [...turtleStones(), ...turtleReefStones()]): void {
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
            const mat = stoneMaterial(src.material as THREE.MeshStandardMaterial, OWN_COLOUR[kind]!);
            const inst = new THREE.InstancedMesh(src.geometry, mat, mine.length);
            mine.forEach((s, i) => {
              inst.setMatrixAt(i, m.compose(new THREE.Vector3(s.x, s.y, s.z), q.setFromAxisAngle(up, s.yaw), new THREE.Vector3(s.scale, s.scale, s.scale)).multiply(src.matrixWorld));
            });
            inst.instanceMatrix.needsUpdate = true;
            inst.computeBoundingSphere();
            inst.name = `cay-stones-${kind}`;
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
