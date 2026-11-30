import * as THREE from 'three/webgpu';

/** Seconds a character takes to dry off after leaving the water. */
export const DRY_TIME = 30;
/** Fully soaked: albedo darkened by this much, roughness scaled down by this much. */
const DARKEN = 0.35;
const GLOSS = 0.6;

interface Soaked {
  wet: number;
  /** Per-character copies of the shared materials, and the originals to put back. */
  swaps: { mesh: THREE.Mesh; original: THREE.Material; copy: THREE.MeshStandardMaterial; color: THREE.Color; roughness: number }[];
}

/**
 * Wet characters: darker and glossier while in the water, drying off over half a minute.
 * Avatars share their model's materials, so a character gets its own copies only while it's wet, and
 * the originals go back once dry. Copies are the same material type, so no new shaders compile.
 */
export class Wetness {
  private soaked = new Map<number, Soaked>();

  /** Wetness of a character, 0..1 (for tests). */
  level(id: number): number {
    return this.soaked.get(id)?.wet ?? 0;
  }

  update(id: number, avatar: THREE.Object3D, inWater: boolean, dt: number): void {
    let s = this.soaked.get(id);
    if (!s) {
      if (!inWater) return;
      s = { wet: 0, swaps: [] };
      this.soaked.set(id, s);
    }
    s.wet = inWater ? 1 : Math.max(0, s.wet - dt / DRY_TIME);
    if (s.wet === 0) {
      this.remove(id);
      return;
    }
    if (!s.swaps.length) {
      avatar.traverse((o) => {
        const mesh = o as THREE.Mesh;
        const original = mesh.material as THREE.MeshStandardMaterial | undefined;
        if (!mesh.isMesh || Array.isArray(original) || !original?.isMeshStandardMaterial) return;
        const copy = original.clone();
        mesh.material = copy;
        s.swaps.push({ mesh, original, copy, color: original.color.clone(), roughness: original.roughness });
      });
    }
    for (const w of s.swaps) {
      w.copy.color.copy(w.color).multiplyScalar(1 - DARKEN * s.wet);
      w.copy.roughness = w.roughness * (1 - GLOSS * s.wet);
    }
  }

  /** Puts a character's own materials back (dry, gone, or rebuilt). */
  remove(id: number): void {
    const s = this.soaked.get(id);
    if (!s) return;
    for (const w of s.swaps) {
      if (w.mesh.material === w.copy) w.mesh.material = w.original;
      w.copy.dispose();
    }
    this.soaked.delete(id);
  }

  dispose(): void {
    for (const id of [...this.soaked.keys()]) this.remove(id);
  }
}
