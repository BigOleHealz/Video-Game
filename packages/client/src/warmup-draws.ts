import type * as THREE from 'three/webgpu';
import type { DeferredBuilds, DrawObserver } from './deferred-builds';

/** Keep warm-up clones alive until their own color passes submit, independent of unrelated scenery. */
export class WarmupDraws {
  private roots = new WeakMap<THREE.Object3D, Map<THREE.Object3D, Set<THREE.Material>>>();
  private pending = new Set<Map<THREE.Object3D, Set<THREE.Material>>>();
  private unsubscribe: (() => void) | null = null;
  private stopped = false;

  constructor(private builds: Pick<DeferredBuilds, 'observeDraws'>, private camera: THREE.Camera) {}

  private drawn: DrawObserver = (object, material, camera) => {
    if (camera !== this.camera) return; // Shadows and reflections do not prove the color textures uploaded.
    for (const meshes of this.pending) {
      const materials = meshes.get(object);
      if (!materials) continue;
      materials.delete(material);
      if (!materials.size) meshes.delete(object);
      if (!meshes.size) this.pending.delete(meshes);
    }
    if (!this.pending.size) {
      this.unsubscribe?.();
      this.unsubscribe = null;
    }
  };

  ready(root: THREE.Object3D): boolean {
    if (this.stopped) return true;
    let meshes = this.roots.get(root);
    if (!meshes) {
      meshes = new Map();
      root.traverseVisible((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        const material = mesh.material;
        const materials = Array.isArray(material)
          ? mesh.geometry.groups.map((group) => material[group.materialIndex ?? 0])
          : [material];
        const visible = materials.filter((material): material is THREE.Material => material?.visible === true);
        if (visible.length) meshes!.set(object, new Set(visible));
      });
      this.roots.set(root, meshes);
      if (meshes.size) {
        this.pending.add(meshes);
        if (!this.unsubscribe) {
          this.unsubscribe = this.builds.observeDraws(this.drawn);
          // On an unsupported renderer the normal frame-based warm-up remains available.
          if (!this.unsubscribe) this.dispose();
        }
      }
    }
    return this.stopped || meshes.size === 0;
  }

  dispose(): void {
    this.stopped = true;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.pending.clear();
    this.roots = new WeakMap();
  }
}
