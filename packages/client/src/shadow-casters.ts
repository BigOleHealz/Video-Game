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

/**
 * Concatenates parts into one position-only triangle list. Plain copies, no welding: this runs on the
 * main thread whenever a cell streams in, and hashing every vertex cost a frame hitch (~250 ms per 500k).
 */
export function mergeCasters(parts: readonly CasterPart[]): { position: Float32Array; index: Uint32Array } {
  let verts = 0;
  let indices = 0;
  for (const p of parts) {
    verts += p.position.length;
    indices += p.index.length;
  }
  const position = new Float32Array(verts);
  const index = new Uint32Array(indices);
  let v = 0;
  let n = 0;
  for (const p of parts) {
    position.set(p.position, v);
    const base = v / 3;
    for (let i = 0; i < p.index.length; i++) index[n++] = base + p.index[i]!;
    v += p.position.length;
  }
  return { position, index };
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

/** A Rocketbox character's alpha-card mesh (eyelashes, hair fringes, beards): its material is named `<model>_opacity`. */
export const isCardMesh = (o: THREE.Object3D): boolean => {
  const mesh = o as THREE.Mesh;
  if (!mesh.isMesh) return false;
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return mats.every((m) => m.name.endsWith('_opacity'));
};

/**
 * Turns a character's meshes into sun-shadow casters. `cards` false (Low) leaves the alpha-card mesh out: it is a
 * third shadow draw per person, and lashes and fringes vanish into the body's and head's shadow at Low's map size.
 */
export function castCharacterShadows(model: THREE.Object3D, cards: boolean): void {
  model.traverse((o) => { o.castShadow = cards || !isCardMesh(o); });
}
