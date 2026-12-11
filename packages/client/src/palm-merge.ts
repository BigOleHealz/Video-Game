import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, float, floor, frontFacing, int, materialColor, select, texture, uv } from 'three/tsl';
import { toFloatGeometry } from './car-fleet';

/** The side of each layer of the merged palm's colour maps (px): the lighter palms' own maps are 256 px or smaller. */
const LAYER = 256;

/** What {@link mergePalm} builds: the palm as one geometry and one material. All three are the caller's to dispose. */
export interface MergedPalm {
  geometry: THREE.BufferGeometry;
  material: THREE.MeshStandardNodeMaterial;
  map: THREE.DataArrayTexture;
}

/**
 * One of the lighter palm models (`marina-palm-far`, `marina-palm-distant`) as a single draw, not one per sub-mesh (four:
 * trunk, fronds, base and husk, each with its own colour map): the sub-meshes baked into one geometry, each vertex tagged
 * with its sub-mesh, and their colour maps stacked as the layers of one array texture, so each keeps wrapping as it did
 * (the trunk repeats nine times up its length). Each layer keeps its own material's alpha cut-out (only the fronds have
 * one) and sidedness (only the husk is two-sided). The look is the model's; the cost is a quarter of the draws.
 *
 * Returns null when the model isn't that simple (a compressed map can't be read back to stack, a sub-mesh has a normal
 * map or its own colour, roughness or metalness): the caller then draws it a sub-mesh at a time as before.
 */
export function mergePalm(scene: THREE.Object3D): MergedPalm | null {
  scene.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  if (!meshes.length || meshes.length > 8) return null;
  const materials = meshes.map((m) => m.material as THREE.MeshStandardMaterial);
  const first = materials[0]!;
  for (const m of materials) {
    if (Array.isArray(m) || !m.map || m.normalMap || m.roughnessMap || m.emissiveMap || m.transparent || m.vertexColors) return null;
    if (!readable(m.map.image)) return null;
    if (!m.color.equals(first.color) || m.roughness !== first.roughness || m.metalness !== first.metalness) return null;
  }
  // The layers, each map drawn at LAYER x LAYER (a narrow strip stretched: its uvs are relative, so it samples the same).
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = LAYER;
  const g2d = canvas.getContext('2d', { willReadFrequently: true });
  if (!g2d) return null;
  const data = new Uint8Array(LAYER * LAYER * 4 * materials.length);
  materials.forEach((m, k) => {
    g2d.clearRect(0, 0, LAYER, LAYER);
    g2d.drawImage(m.map!.image as CanvasImageSource, 0, 0, LAYER, LAYER);
    data.set(g2d.getImageData(0, 0, LAYER, LAYER).data, k * LAYER * LAYER * 4);
  });
  const map = new THREE.DataArrayTexture(data, LAYER, LAYER, materials.length);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  // glTF maps aren't flipped; nor are these rows (the canvas reads top row first, as the image's own texture did).
  map.flipY = false;
  map.anisotropy = first.map!.anisotropy;
  map.needsUpdate = true;

  const parts = meshes.map((mesh, k) => {
    const g = toFloatGeometry(mesh.geometry).applyMatrix4(mesh.matrixWorld);
    const n = g.getAttribute('position').count;
    g.setAttribute('palmLayer', new THREE.Float32BufferAttribute(new Float32Array(n).fill(k), 1));
    return g;
  });
  const geometry = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  if (!geometry) {
    map.dispose();
    return null;
  }
  geometry.computeBoundingSphere();

  const layer = floor(attribute('palmLayer', 'float').add(0.5));
  const sample = texture(map, uv()).depth(int(layer));
  // Per layer: its alpha cut-out (0 where it has none: the map's alpha is ignored) and whether its back faces draw.
  let cutoff: THREE.Node = float(0);
  let twoSided: THREE.Node = float(0);
  materials.forEach((m, k) => {
    const here = layer.equal(k);
    if (m.alphaTest > 0) cutoff = select(here, float(m.alphaTest), cutoff);
    if (m.side === THREE.DoubleSide) twoSided = select(here, float(1), twoSided);
  });
  const material = new THREE.MeshStandardNodeMaterial({ color: first.color, roughness: first.roughness, metalness: first.metalness, side: THREE.DoubleSide });
  material.name = 'palm-merged';
  material.colorNode = sample.rgb.mul(materialColor);
  // A pixel under its layer's cut-off, or the back of a one-sided layer, is dropped (alphaTest below is the bar).
  const kept = select(sample.a.lessThan(cutoff as THREE.Node<'float'>), float(0), float(1));
  material.opacityNode = select(frontFacing.or((twoSided as THREE.Node<'float'>).greaterThan(0.5)), kept, float(0));
  material.alphaTest = 0.5;
  return { geometry, material, map };
}

/** Whether a texture's image can be drawn onto a canvas (decoded pixels, not compressed blocks). */
function readable(image: unknown): boolean {
  if (!image || typeof image !== 'object') return false;
  if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) return true;
  if (typeof HTMLImageElement !== 'undefined' && image instanceof HTMLImageElement) return true;
  if (typeof HTMLCanvasElement !== 'undefined' && image instanceof HTMLCanvasElement) return true;
  if (typeof OffscreenCanvas !== 'undefined' && image instanceof OffscreenCanvas) return true;
  return false;
}
