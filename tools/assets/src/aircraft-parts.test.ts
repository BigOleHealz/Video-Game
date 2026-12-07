import { Document } from '@gltf-transform/core';
import { describe, expect, it } from 'vitest';
import { prepareAirframe } from './aircraft-parts';

describe('prepared aircraft', () => {
  it('cuts the transformed indexed model and keeps each material, UV and rotor pivot', async () => {
    const doc = new Document();
    const buf = doc.createBuffer();
    const mat = doc.createMaterial('livery');
    const uv = doc.createAccessor().setBuffer(buf).setType('VEC2').setArray(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]));
    const pos = doc.createAccessor().setBuffer(buf).setType('VEC3').setArray(new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 0, 1, 3, 0, 0, 3, 1]));
    const indices = doc.createAccessor().setBuffer(buf).setType('SCALAR').setArray(new Uint16Array([0, 1, 2, 3, 4, 5]));
    const prim = doc.createPrimitive().setMaterial(mat).setIndices(indices).setAttribute('POSITION', pos).setAttribute('TEXCOORD_0', uv);
    const scene = doc.createScene().addChild(doc.createNode().setTranslation([2, 0, 0]).setMesh(doc.createMesh().addPrimitive(prim)));
    await prepareAirframe(doc, { asset: 'test', gear: [], doors: [], rotors: [{ rev: 1, cut: { hub: [2, 3, 0], axis: 'y', radius: 2, band: 0.1 } }] });
    expect(scene.getExtras().airframePivots).toEqual([[2, 3, 0]]);
    expect(scene.listChildren().map((n) => n.getExtras().airframePart)).toEqual([0, 1]);
    for (const node of scene.listChildren()) {
      const part = node.getMesh()!.listPrimitives()[0]!;
      const rotor = node.getExtras().airframePart === 1;
      expect(part.getMaterial()).toBe(mat);
      expect(Array.from(part.getAttribute('POSITION')!.getArray()!)).toEqual(rotor ? [0, 0, 0, 1, 0, 0, 0, 0, 1] : [2, 0, 0, 3, 0, 0, 2, 0, 1]);
      expect(Array.from(part.getAttribute('TEXCOORD_0')!.getArray()!)).toEqual([0, 0, 1, 0, 0, 1]);
    }
  });
});
