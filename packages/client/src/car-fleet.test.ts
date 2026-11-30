import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CHEETAH } from '@game/shared';
import { CarFleet, toFloatGeometry } from './car-fleet';

/** A box mesh stored the way the asset pipeline writes it: int16 normalized positions, int8 normals, the node scale undoing the quantization. */
function quantizedBox(name: string, w: number, h: number, d: number, at: THREE.Vector3): THREE.Mesh {
  const src = new THREE.BoxGeometry(w, h, d);
  const scale = Math.max(w, h, d) / 2;
  const pos = src.getAttribute('position');
  const q = new Int16Array(pos.count * 3);
  for (let i = 0; i < pos.count * 3; i++) q[i] = Math.round(((pos.array[i] as number) / scale) * 32767);
  const nrm = src.getAttribute('normal');
  const n = new Int8Array(nrm.count * 3);
  for (let i = 0; i < nrm.count * 3; i++) n[i] = Math.round((nrm.array[i] as number) * 127);
  const g = new THREE.BufferGeometry();
  g.setIndex(src.index);
  g.setAttribute('position', new THREE.BufferAttribute(q, 3, true));
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3, true));
  const mat = new THREE.MeshStandardMaterial();
  mat.name = name;
  const mesh = new THREE.Mesh(g, mat);
  mesh.scale.setScalar(scale);
  mesh.position.copy(at);
  return mesh;
}

describe('car fleet', () => {
  it('dequantizes indexed int16 positions to floats', () => {
    const mesh = quantizedBox('x', 4, 1, 2, new THREE.Vector3());
    const g = toFloatGeometry(mesh.geometry);
    expect(g.index).toBeNull();
    expect(g.getAttribute('position').array).toBeInstanceOf(Float32Array);
    g.computeBoundingBox();
    expect(g.boundingBox!.max.x).toBeCloseTo(1, 3); // 2 m half-length over a node scale of 2
  });

  it('keeps a quantized car whole when baking it into instanced parts', () => {
    // Body and wheels at different node scales, as in the built Cheetah.
    const model = new THREE.Group();
    model.add(quantizedBox('Cheetah_Body', 4.4, 1.1, 1.9, new THREE.Vector3(0, 0.75, 0)));
    for (const [x, z] of [[1.4, 0.85], [1.4, -0.85], [-1.4, 0.85], [-1.4, -0.85]] as const) {
      model.add(quantizedBox('Cheetah_Chrome', 0.65, 0.65, 0.25, new THREE.Vector3(x, 0.325, z)));
    }
    const fleet = new CarFleet(4, new THREE.MeshBasicMaterial());
    fleet.setModel(model);

    const box = new THREE.Box3();
    let verts = 0;
    for (const child of fleet.group.children) {
      const mesh = child as THREE.InstancedMesh;
      if (mesh.material instanceof THREE.MeshBasicMaterial) continue; // placeholder
      mesh.geometry.computeBoundingBox();
      box.union(mesh.geometry.boundingBox!);
      verts += mesh.geometry.getAttribute('position').count;
    }
    expect(verts).toBe(5 * 36);
    const size = box.getSize(new THREE.Vector3());
    // Fitted to the collision box: length along z, sitting on y = 0, nothing torn or wrapped.
    expect(size.z).toBeCloseTo(CHEETAH.halfLength * 2, 2);
    expect(size.x).toBeCloseTo((CHEETAH.halfLength * 2 * 1.95) / 4.4, 2); // wheels stick out past the body
    expect(box.min.y).toBeCloseTo(0, 3);
    expect(box.max.y).toBeCloseTo((CHEETAH.halfLength * 2 * 1.3) / 4.4, 2);
    fleet.dispose();
  });
});
