import type * as THREE from 'three/webgpu';

/**
 * The layer for meshes that read the frame behind them (`viewportSharedTexture`: heat shimmer and the like). Only the
 * main camera draws it.
 *
 * Every renderer pass that draws such a mesh copies the frame into the one texture the whole renderer shares for it,
 * at that pass's size. Drawn in the water's reflection (0.35 to 0.6 of the screen) as well as the main view, the copy
 * swapped the texture between two sizes twice a frame, destroying the one the main view's commands still used. WebGPU
 * then refused the whole submit ("Destroyed texture used in a submit"), so the picture froze while everything else ran:
 * the F-35 hovering with its heat shimmer over the runway by the bay, 2026-12-01.
 */
export const SCREEN_ONLY_LAYER = 6;

/** Keeps a frame-reading mesh to the main camera: off every other camera's layers and out of the reflection. */
export function screenOnly(mesh: THREE.Object3D): void {
  mesh.userData.screenOnly = true;
  mesh.layers.set(SCREEN_ONLY_LAYER);
}

export function isScreenOnly(object: THREE.Object3D): boolean {
  return object.userData.screenOnly === true;
}
