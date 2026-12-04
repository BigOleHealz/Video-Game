import * as THREE from 'three/webgpu';
import { sampleCoast, type TropicalIslandPlan } from '@game/shared';
import type { QualityTier } from '../quality';

/** Palm-specific scenery only. Shared coast ground, beach, water and cliff stay with the integrator. */
export class PalmCayView {
  readonly group = new THREE.Group();
  readonly palmCount: number;
  private readonly far = new THREE.Group();
  private readonly near = new THREE.Group();
  private readonly owned: (THREE.BufferGeometry | THREE.Material)[] = [];
  private readonly centre: { x: number; z: number };

  constructor(plan: TropicalIslandPlan, tier: QualityTier) {
    if (!plan.land.coast || !plan.land.terrainHeight) throw new Error('Palm Cay view needs shared coast and terrain');
    const coast = plan.land.coast;
    const height = plan.land.terrainHeight;
    this.centre = { x: (plan.land.west + plan.land.east) / 2, z: (plan.land.north + plan.land.south) / 2 };
    this.group.name = 'Palm Cay scenery';
    this.group.add(this.far, this.near);
    const limits = { low: { palms: 55, shrubs: 55 }, medium: { palms: 90, shrubs: 115 }, high: { palms: 125, shrubs: 175 } }[tier];
    let seed = 0x78c0ffee;
    const random = (): number => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let v = Math.imul(seed ^ (seed >>> 15), seed | 1);
      v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
      return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
    };
    const onTrail = (x: number, z: number): boolean => {
      for (let i = 1; i < plan.walkRoute.length; i++) {
        const a = plan.walkRoute[i - 1]!;
        const b = plan.walkRoute[i]!;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
        if (Math.hypot(x - a.x - dx * t, z - a.z - dz * t) < 4) return true;
      }
      return false;
    };
    const cave = plan.pois.filter((p) => p.kind === 'cave-dry' || p.kind === 'cave-sea');
    const palm: { x: number; y: number; z: number; h: number; yaw: number; lean: number }[] = [];
    const shrubs: { x: number; y: number; z: number; size: number; yaw: number }[] = [];
    for (let x = plan.land.west + 8; x < plan.land.east - 8; x += 8) for (let z = plan.land.north + 8; z < plan.land.south - 8; z += 8) {
      const px = x + (random() - 0.5) * 6;
      const pz = z + (random() - 0.5) * 6;
      const shore = sampleCoast(coast, px, pz);
      const inland = -shore.distance;
      if (inland < 9 || onTrail(px, pz) || cave.some((p) => Math.hypot(px - p.x, pz - p.z) < 10)) continue;
      const lush = (Math.sin(px * 0.043) + Math.cos(pz * 0.038) + 2) / 4;
      if (palm.length < limits.palms && inland > 16 && random() < (0.075 + 0.14 * lush))
        palm.push({ x: px, y: height(px, pz), z: pz, h: 5.5 + random() * 3, yaw: random() * Math.PI * 2, lean: (random() - 0.5) * 0.15 });
      else if (shrubs.length < limits.shrubs && random() < 0.13)
        shrubs.push({ x: px, y: height(px, pz), z: pz, size: 0.55 + random() * 0.7, yaw: random() * Math.PI * 2 });
    }
    this.palmCount = palm.length;

    const trunkGeometry = new THREE.CylinderGeometry(0.115, 0.22, 1, tier === 'low' ? 5 : 7, 1);
    const frondGeometry = new THREE.BufferGeometry();
    frondGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0, -0.45, 0.12, -1.35, 0, -0.24, -3.15,
      0, 0, 0, 0, -0.24, -3.15, 0.45, 0.12, -1.35,
    ], 3));
    frondGeometry.computeVertexNormals();
    const trunkMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x756c55, roughness: 0.94 });
    const leafMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x54704a, roughness: 0.84, side: THREE.DoubleSide });
    const shrubGeometry = new THREE.IcosahedronGeometry(1, tier === 'high' ? 1 : 0);
    const shrubMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x42694c, roughness: 0.96 });
    this.owned.push(trunkGeometry, frondGeometry, shrubGeometry, trunkMaterial, leafMaterial, shrubMaterial);
    const trunks = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, palm.length);
    const leaves = new THREE.InstancedMesh(frondGeometry, leafMaterial, palm.length * 7);
    const under = new THREE.InstancedMesh(shrubGeometry, shrubMaterial, shrubs.length);
    trunks.name = 'Palm Cay varied trunks';
    leaves.name = 'Palm Cay fronds';
    under.name = 'Palm Cay sea grape and understory';
    const matrix = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scale = new THREE.Vector3();
    palm.forEach((p, i) => {
      q.setFromEuler(new THREE.Euler(p.lean, p.yaw, p.lean * 0.55));
      matrix.compose(pos.set(p.x, p.y + p.h / 2, p.z), q, scale.set(1, p.h, 1));
      trunks.setMatrixAt(i, matrix);
      for (let f = 0; f < 7; f++) {
        q.setFromEuler(new THREE.Euler(-0.03, p.yaw + f * Math.PI * 2 / 7, 0));
        matrix.compose(pos.set(p.x + p.lean * p.h * 0.3, p.y + p.h, p.z), q, scale.setScalar(0.8 + (f % 3) * 0.12));
        leaves.setMatrixAt(i * 7 + f, matrix);
      }
    });
    shrubs.forEach((p, i) => {
      q.setFromEuler(new THREE.Euler(0, p.yaw, 0));
      matrix.compose(pos.set(p.x, p.y + p.size * 0.5, p.z), q, scale.set(p.size * 1.3, p.size * 0.75, p.size));
      under.setMatrixAt(i, matrix);
    });
    trunks.castShadow = leaves.castShadow = tier !== 'low';
    this.far.add(trunks, leaves);
    this.near.add(under);
    this.update(this.centre.x, this.centre.z);
  }

  /** Distant palms read from the bridge; clutter appears only near the shore walk. */
  update(cameraX: number, cameraZ: number): void {
    const d = Math.hypot(cameraX - this.centre.x, cameraZ - this.centre.z);
    this.far.visible = d < 900;
    this.near.visible = d < 250;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const resource of this.owned) resource.dispose();
    this.group.clear();
  }
}
