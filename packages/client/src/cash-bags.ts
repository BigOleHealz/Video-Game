import * as THREE from 'three/webgpu';
import { MAX_DROPS_PER_SNAPSHOT, type CashDrop } from '@game/shared';

/**
 * Bags of cash on the ground, from the server's per-client list: one instanced draw call. The bag
 * is a procedural duffel (a capsule body and a strap) until a CC0 bag model is in the pipeline. It
 * bobs and turns slowly so it reads as a pickup at street distance.
 */
export class CashBags {
  readonly mesh: THREE.InstancedMesh;
  private strap: THREE.InstancedMesh;
  private drops: CashDrop[] = [];
  private time = 0;
  private matrix = new THREE.Matrix4();
  private quat = new THREE.Quaternion();
  private pos = new THREE.Vector3();
  private scale = new THREE.Vector3(1, 1, 1);
  private up = new THREE.Vector3(0, 1, 0);
  private body = new THREE.CapsuleGeometry(0.15, 0.36, 4, 10).rotateZ(Math.PI / 2).scale(1, 0.9, 0.85);
  private ring = new THREE.TorusGeometry(0.13, 0.018, 6, 16, Math.PI).translate(0, 0.12, 0);
  private bodyMat = new THREE.MeshStandardNodeMaterial({ color: 0x1f2b22, roughness: 0.92, metalness: 0 });
  private strapMat = new THREE.MeshStandardNodeMaterial({ color: 0x111111, roughness: 0.7, metalness: 0.1 });

  constructor() {
    this.mesh = new THREE.InstancedMesh(this.body, this.bodyMat, MAX_DROPS_PER_SNAPSHOT);
    this.strap = new THREE.InstancedMesh(this.ring, this.strapMat, MAX_DROPS_PER_SNAPSHOT);
    for (const m of [this.mesh, this.strap]) {
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = true;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    }
    this.mesh.name = 'cash-bags';
    this.mesh.add(this.strap);
  }

  get count(): number {
    return this.drops.length;
  }

  get list(): readonly CashDrop[] {
    return this.drops;
  }

  /** The bags in the latest snapshot. */
  set(drops: CashDrop[]): void {
    this.drops = drops;
  }

  update(dt: number): void {
    this.time += dt;
    const n = Math.min(this.drops.length, MAX_DROPS_PER_SNAPSHOT);
    for (let i = 0; i < n; i++) {
      const d = this.drops[i]!;
      // Each bag gets its own phase from its id, so a pile doesn't move in lockstep.
      const t = this.time + d.id * 0.37;
      this.quat.setFromAxisAngle(this.up, t * 1.2);
      this.pos.set(d.x, d.y + 0.2 + Math.sin(t * 2.4) * 0.05, d.z);
      this.matrix.compose(this.pos, this.quat, this.scale);
      this.mesh.setMatrixAt(i, this.matrix);
      this.strap.setMatrixAt(i, this.matrix);
    }
    this.mesh.count = this.strap.count = n;
    this.mesh.instanceMatrix.needsUpdate = this.strap.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.strap.dispose();
    this.body.dispose();
    this.ring.dispose();
    this.bodyMat.dispose();
    this.strapMat.dispose();
  }
}
