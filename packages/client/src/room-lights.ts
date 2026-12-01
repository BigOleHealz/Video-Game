import * as THREE from 'three/webgpu';
import { lights } from 'three/tsl';

/** Room lamps must not change the world's light list when an interior streams in or out. */
export const ROOM_LIGHT_LAYER = 30;

/** Lights only the room's own materials; sunlight remains shared with the outdoor world. */
export class RoomLights {
  readonly node = lights();
  private readonly materials = new Set<THREE.NodeMaterial>();

  constructor(private readonly outdoor: readonly THREE.Light[]) {
    this.node.setLights([...outdoor]);
  }

  setRoom(lamps: readonly THREE.Light[]): void {
    for (const lamp of lamps) lamp.layers.set(ROOM_LIGHT_LAYER);
    this.node.setLights([...this.outdoor, ...lamps]);
    // A material's explicit light node isn't part of the render object's scene-light key.
    for (const material of this.materials) material.needsUpdate = true;
  }

  /** Owned materials stay live (texture uploads and animated properties still update them). */
  own(root: THREE.Object3D): void {
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        const node = material as THREE.NodeMaterial;
        if (!node.isNodeMaterial || !node.lights || this.materials.has(node)) continue;
        node.lightsNode = this.node;
        this.materials.add(node);
        node.addEventListener('dispose', () => this.materials.delete(node));
      }
    });
  }

  /** Asset-library clones share materials: copy those before assigning this room's lamps. */
  shared(root: THREE.Object3D, owned: { dispose(): void }[]): void {
    const copies = new Map<THREE.Material, THREE.Material>();
    root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const copy = (material: THREE.Material): THREE.Material => {
        if (!(material as THREE.NodeMaterial).isNodeMaterial || !(material as THREE.NodeMaterial).lights) return material;
        let result = copies.get(material);
        if (!result) {
          result = material.clone();
          copies.set(material, result);
          owned.push(result);
        }
        return result;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(copy) : copy(mesh.material);
    });
    this.own(root);
  }
}
