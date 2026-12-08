import * as THREE from 'three/webgpu';

/** One component of a vertex attribute, denormalized (the pipeline quantizes positions and UVs). */
export function component(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number, c: number): number {
  return c === 0 ? a.getX(i) : c === 1 ? a.getY(i) : c === 2 ? a.getZ(i) : a.getW(i);
}

/**
 * A plain float copy of a geometry (positions, normals, UVs), so it can be transformed and cut:
 * the built models store quantized, normalized attributes that a scale would clip.
 */
export function toFloat(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const a = geometry.getAttribute(name);
    if (!a) continue;
    const data = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) data[i * a.itemSize + c] = component(a, i, c);
    out.setAttribute(name, new THREE.BufferAttribute(data, a.itemSize));
  }
  if (geometry.index) out.setIndex(Array.from(geometry.index.array));
  return out;
}
