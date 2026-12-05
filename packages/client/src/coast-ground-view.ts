import * as THREE from 'three/webgpu';
import type { CoastMesh, Land } from '@game/shared';
import { coastGround } from './coast-ground';

interface CoastSlot { land: Land; far: THREE.Mesh; near: THREE.Mesh | null }

/** Cheap silhouettes stay visible; detailed terrain triangles are made only on approach and released on departure. */
export class CoastGroundView {
  readonly group = new THREE.Group();
  private readonly slots: CoastSlot[];

  constructor(lands: readonly Land[], private readonly material: (land: Land) => THREE.Material,
    private readonly nearDistance = 260, private readonly releaseDistance = 340,
    private readonly prebuilt?: (land: Land) => CoastMesh | undefined) {
    if (!(releaseDistance > nearDistance)) throw new Error('coast LOD release distance must exceed near distance');
    this.group.name = 'coast-terrain';
    this.slots = lands.filter((l) => l.coast).map((land) => {
      const far = new THREE.Mesh(coastGround(land, 20), material(land));
      far.name = `coast-far-${land.name}`;
      far.receiveShadow = true;
      this.group.add(far);
      return { land, far, near: null };
    });
  }

  update(x: number, z: number): void {
    for (const slot of this.slots) {
      const l = slot.land;
      const distance = Math.hypot(Math.max(l.west - x, 0, x - l.east), Math.max(l.north - z, 0, z - l.south));
      if (!slot.near && distance <= this.nearDistance) {
        slot.near = new THREE.Mesh(coastGround(l, 4, this.prebuilt?.(l)), this.material(l));
        slot.near.name = `coast-near-${l.name}`;
        slot.near.receiveShadow = true;
        this.group.add(slot.near);
        slot.far.visible = false;
      } else if (slot.near && distance >= this.releaseDistance) {
        this.group.remove(slot.near);
        slot.near.geometry.dispose();
        slot.near = null;
        slot.far.visible = true;
      }
    }
  }

  get activeNear(): number { return this.slots.filter((s) => !!s.near).length; }

  dispose(): void {
    for (const slot of this.slots) {
      slot.far.geometry.dispose();
      slot.near?.geometry.dispose();
    }
    this.group.clear();
  }
}
