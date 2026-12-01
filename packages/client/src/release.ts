import type * as THREE from 'three/webgpu';

/**
 * Frees what the renderer keeps for a dropped object whose geometry and materials are shared (a
 * clone of a loaded model, or meshes built on shared parts): its skeletons, and the renderer's
 * per-object state. The WebGPU renderer keeps a render object for every mesh it has drawn and
 * forgets it only when the mesh, its geometry or its material sends `dispose`. Shared geometry and
 * materials never do, so without this every person or gun that ever left view stayed in memory,
 * whole skeleton and all, reachable from the shared material's listeners.
 */
export function releaseClone(root: THREE.Object3D): void {
  root.traverse((o) => {
    (o as THREE.SkinnedMesh).skeleton?.dispose();
    (o as unknown as THREE.EventDispatcher<{ dispose: object }>).dispatchEvent({ type: 'dispose' });
  });
}
