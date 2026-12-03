import { describe, expect, it } from 'vitest';
import { Document } from '@gltf-transform/core';
import { MeshoptSimplifier } from 'meshoptimizer';
import { sloppySimplify } from './sloppy-lod';

/** A bumpy n×n grid of triangles, every quad its own four vertices (seams everywhere, as a model's UV islands make). */
function seamedGrid(doc: Document, n: number) {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const v = pos.length / 3;
      for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) pos.push(i + a, Math.sin((i + a) * 0.7) * Math.cos((j + b) * 0.5), j + b);
      idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
  }
  const buffer = doc.createBuffer();
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buffer));
  doc.createMesh().addPrimitive(prim);
  return prim;
}

describe('sloppy far LOD', () => {
  it('thins a seamed mesh the edge-collapsing simplifier cannot, and drops unused vertices', async () => {
    await MeshoptSimplifier.ready;
    const doc = new Document();
    const prim = seamedGrid(doc, 40);
    const before = prim.getIndices()!.getCount() / 3;
    const vertices = prim.getAttribute('POSITION')!.getCount();
    await doc.transform(sloppySimplify(MeshoptSimplifier, 0.1, 0.05));
    const after = prim.getIndices()!.getCount() / 3;
    expect(after).toBeGreaterThan(0);
    expect(after).toBeLessThan(before * 0.35);
    expect(prim.getAttribute('POSITION')!.getCount()).toBeLessThan(vertices);
  });
});
