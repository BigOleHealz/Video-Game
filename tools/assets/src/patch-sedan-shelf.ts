/**
 * One-off patch of the prepared sedan (assets/models/traffic-sedan.glb): the original has no parcel shelf, so through
 * the rear window the boot's spare wheel and bare shell showed. Adds an upward-facing trim-black panel under the rear
 * glass (built car frame: nose -Z, road y = 0), the way prep-car's `fill` does for a source model.
 *
 *   tsx src/patch-sedan-shelf.ts ../../assets/models/traffic-sedan.glb
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const file = process.argv[2]!;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(file);
if (doc.getRoot().listNodes().some((n) => n.getName() === 'Body_shelf')) throw new Error('already patched');
const mat = doc.getRoot().listMaterials().find((m) => m.getName() === 'Sedan_Trim')!;
const [x0, x1, y, z0, z1] = [-0.72, 0.72, 1.02, 1.25, 1.9];
const buffer = doc.getRoot().listBuffers()[0] ?? null;
const acc = (type: 'VEC3' | 'VEC2' | 'SCALAR', a: Float32Array | Uint32Array) => doc.createAccessor().setType(type).setArray(a).setBuffer(buffer);
const prim = doc
  .createPrimitive()
  .setMaterial(mat)
  .setAttribute('POSITION', acc('VEC3', new Float32Array([x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1])))
  .setAttribute('NORMAL', acc('VEC3', new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0])))
  .setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(8)))
  .setIndices(acc('SCALAR', new Uint32Array([0, 2, 1, 0, 3, 2])));
doc.getRoot().listScenes()[0]!.addChild(doc.createNode('Body_shelf').setMesh(doc.createMesh('shelf').addPrimitive(prim)));
await io.write(file, doc);
