/**
 * Mirror an already-imported car left to right about its own length axis, for a model whose long axis is X and whose
 * width runs along Z (the police cruiser as imported: the car-fleet turns it to face -Z). Positions, normals,
 * tangents, node translations and winding flip, and the body paint's U flips so the livery text reads the right way round.
 *
 *   tsx src/mirror-model.ts <in.glb> <out.glb>
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const [input, output] = process.argv.slice(2);
if (!input || !output) throw new Error('usage: mirror-model <in.glb> <out.glb>');
const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(input);
const root = doc.getRoot();
for (const node of root.listNodes()) {
  const t = node.getTranslation();
  node.setTranslation([t[0], t[1], -t[2]]);
}
for (const mesh of root.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    for (const [name, w] of [['POSITION', false], ['NORMAL', false], ['TANGENT', true]] as const) {
      const a = prim.getAttribute(name);
      if (!a) continue;
      const tmp = new Array<number>(a.getElementSize()).fill(0);
      for (let i = 0; i < a.getCount(); i++) {
        a.getElement(i, tmp);
        tmp[2] = -tmp[2]!;
        if (w) tmp[3] = -tmp[3]!;
        a.setElement(i, tmp);
      }
    }
    if (/body/i.test(prim.getMaterial()?.getName() ?? '')) {
      const uv = prim.getAttribute('TEXCOORD_0');
      if (uv) for (let i = 0; i < uv.getCount(); i++) {
        const t = [0, 0];
        uv.getElement(i, t);
        uv.setElement(i, [1 - t[0]!, t[1]!]);
      }
    }
    const idx = prim.getIndices();
    if (idx) for (let i = 0; i + 2 < idx.getCount(); i += 3) {
      const b = idx.getScalar(i + 1);
      idx.setScalar(i + 1, idx.getScalar(i + 2));
      idx.setScalar(i + 2, b);
    }
  }
}
await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(output, doc);
