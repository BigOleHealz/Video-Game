import * as THREE from 'three/webgpu';

/**
 * Draw-call policy for the sun's shadow pass.
 *
 * The shadow pass draws every caster with one depth material, so the material split that the
 * main pass needs (a mesh per kit surface) buys nothing there. A group of static meshes can cast
 * through one merged, position-only proxy instead: the proxy sits on {@link SHADOW_ONLY_LAYER},
 * which the sun's shadow camera renders and the view camera doesn't, and the meshes it stands
 * for stop casting. A streamed cell that cost a shadow draw per material costs one.
 */
export const SHADOW_ONLY_LAYER = 1;

export interface CasterPart {
  position: Float32Array;
  index: Uint32Array | Uint16Array | number[];
}

/** Merges parts into one position-only, welded triangle list (vertices closer than 1 mm become one). */
export function mergeCasters(parts: readonly CasterPart[]): { position: Float32Array; index: Uint32Array } {
  const remap = new Map<string, number>();
  const positions: number[] = [];
  let triangles = 0;
  for (const p of parts) triangles += p.index.length;
  const index = new Uint32Array(triangles);
  let n = 0;
  for (const p of parts) {
    const local = new Int32Array(p.position.length / 3);
    for (let i = 0; i < local.length; i++) {
      const x = p.position[i * 3]!, y = p.position[i * 3 + 1]!, z = p.position[i * 3 + 2]!;
      const key = `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
      let at = remap.get(key);
      if (at === undefined) {
        at = positions.length / 3;
        positions.push(x, y, z);
        remap.set(key, at);
      }
      local[i] = at;
    }
    for (let i = 0; i < p.index.length; i++) index[n++] = local[p.index[i]!]!;
  }
  return { position: new Float32Array(positions), index };
}

/** A mesh that only the shadow camera draws, casting for `parts`. Its geometry is the caller's to dispose. */
export function shadowProxy(parts: readonly CasterPart[], material: THREE.Material): THREE.Mesh {
  const merged = mergeCasters(parts);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(merged.position, 3));
  g.setIndex(new THREE.BufferAttribute(merged.index, 1));
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'shadow-proxy';
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.layers.set(SHADOW_ONLY_LAYER);
  return mesh;
}

/** Lets a shadow camera see shadow-only proxies as well as everything the view camera sees. */
export function enableShadowProxies(shadowCamera: THREE.Camera): void {
  shadowCamera.layers.enable(0);
  shadowCamera.layers.enable(SHADOW_ONLY_LAYER);
}

/**
 * Whether something near `centre` can throw a shadow that shows: true when a sphere of `margin`
 * round it is in the camera's view. Low skips shadows for characters out of view (the shadow box
 * still holds them) since only the stretch of a shadow that falls inside the view can be seen.
 */
export class ViewShadowTest {
  private frustum = new THREE.Frustum();
  private m = new THREE.Matrix4();
  private sphere = new THREE.Sphere();

  /** Call once a frame, after the camera moved. */
  setCamera(camera: THREE.Camera): void {
    camera.updateMatrixWorld();
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m, camera.coordinateSystem);
  }

  inView(centre: THREE.Vector3, margin: number): boolean {
    this.sphere.center.copy(centre);
    this.sphere.radius = margin;
    return this.frustum.intersectsSphere(this.sphere);
  }
}

/** Sets castShadow on `meshes`, if it changed. */
export function setCasting(meshes: readonly THREE.Object3D[], cast: boolean): void {
  for (const m of meshes) if (m.castShadow !== cast) m.castShadow = cast;
}
