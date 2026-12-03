import * as THREE from 'three/webgpu';
import { CoralKind, WATER_LEVEL, waterClarity, type OutcropGrowth } from '@game/shared';
import { SEE_THROUGH } from '../underwater';
import { softMaterial } from './reef-view';
import { seaFan, seaFanTexture, seaRod, tubeSponge } from './soft-corals';

/** How the outcrops' life is drawn on a tier: how far out, and whether it shows through the surface from above. */
export interface GrowthQuality {
  range: number;
  fromAbove: boolean;
}
export function growthQuality(tier: 'low' | 'medium' | 'high', refraction: boolean): GrowthQuality {
  if (tier === 'low') return { range: 26, fromAbove: false };
  if (tier === 'medium') return { range: 40, fromAbove: refraction };
  return { range: 52, fromAbove: refraction };
}

/** The kinds that grow on outcrops, with how many seeded variants of each are built. */
const KINDS: [CoralKind, number][] = [
  [CoralKind.SeaFan, 2],
  [CoralKind.SeaRod, 2],
  [CoralKind.TubeSponge, 3],
];
/** The camera moves this far (m) before the drawn set is picked again. */
const REPICK = 4;

interface Batch {
  mesh: THREE.InstancedMesh;
  pieces: number[];
}

/**
 * Sea fans, sea rods and tube sponges on the outcrops across the open floor (shared seabedOutcrops): one instanced
 * mesh per kind and variant, holding the pieces within range of the camera. Built on the first dive, drawn only under
 * water (or low over clear water on tiers that see the bottom).
 */
export class SeabedGrowth {
  readonly group = new THREE.Group();
  private batches: Batch[] = [];
  private matrices: THREE.Matrix4[];
  private built = false;
  private last = new THREE.Vector2(Infinity, Infinity);
  private materials: THREE.Material[] = [];
  private texture: THREE.Texture | null = null;
  drawn = 0;

  constructor(
    private readonly growth: readonly OutcropGrowth[],
    private readonly quality: GrowthQuality,
  ) {
    this.group.name = 'seabed growth';
    this.group.visible = false;
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    this.matrices = growth.map((g) => new THREE.Matrix4().compose(new THREE.Vector3(g.x, g.y, g.z), q.setFromAxisAngle(up, g.yaw), new THREE.Vector3(g.scale, g.scale, g.scale)));
  }

  update(camera: THREE.Camera): void {
    const c = camera.position;
    const visible = c.y < WATER_LEVEL || (this.quality.fromAbove && c.y < WATER_LEVEL + 25 && waterClarity(c.x, c.z) > SEE_THROUGH);
    this.group.visible = visible;
    if (!visible) return;
    if (!this.built) this.build();
    if (Math.hypot(c.x - this.last.x, c.z - this.last.y) < REPICK) return;
    this.last.set(c.x, c.z);
    const r2 = this.quality.range ** 2;
    let drawn = 0;
    for (const b of this.batches) {
      let n = 0;
      for (const i of b.pieces) {
        const g = this.growth[i]!;
        if ((g.x - c.x) ** 2 + (g.z - c.z) ** 2 > r2) continue;
        b.mesh.setMatrixAt(n++, this.matrices[i]!);
      }
      b.mesh.count = n;
      b.mesh.instanceMatrix.needsUpdate = true;
      drawn += n;
    }
    this.drawn = drawn;
  }

  private build(): void {
    this.built = true;
    this.texture = seaFanTexture();
    for (const [kind, variants] of KINDS) {
      const material = softMaterial(kind, kind === CoralKind.SeaFan ? this.texture : null);
      this.materials.push(material);
      const ofKind = this.growth.map((g, i) => (g.kind === kind ? i : -1)).filter((i) => i >= 0);
      for (let v = 0; v < variants; v++) {
        const pieces = ofKind.filter((_, k) => k % variants === v);
        if (!pieces.length) continue;
        // Seeds apart from the reefs' own (101 + kind * 31 + variant * 7), so outcrops grow their own shapes.
        const seed = 503 + kind * 37 + v * 11;
        const geometry = kind === CoralKind.SeaFan ? seaFan(seed) : kind === CoralKind.SeaRod ? seaRod(seed) : tubeSponge(seed);
        const mesh = new THREE.InstancedMesh(geometry, material, pieces.length);
        mesh.name = `seabed-growth-${kind}-${v}`;
        mesh.count = 0;
        mesh.frustumCulled = false;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.group.add(mesh);
        this.batches.push({ mesh, pieces });
      }
    }
  }

  dispose(): void {
    for (const b of this.batches) {
      b.mesh.geometry.dispose();
      b.mesh.dispose();
    }
    for (const m of this.materials) m.dispose();
    this.texture?.dispose();
    this.batches = [];
    this.group.clear();
  }
}
