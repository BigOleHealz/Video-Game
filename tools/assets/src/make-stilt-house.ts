/**
 * The smuggler's camp shack (Sawgrass Island, glades-camp.ts) from iGauravRajput's "Rustic Stilt House" (Sketchfab
 * 83591383b9fb4286aeb2d288c94df6ad, CC BY 4.0): drops the three UV sets nothing samples (WebGPU's vertex buffer limit)
 * and sets metalness to 0 (the MR map's blue channel is already black; the factor was 1). Units stay the model's:
 * shared glades-camp.ts measures its walls in them and the client scales it there.
 *
 *   tsx src/make-stilt-house.ts <model.glb> <out.glb>
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';

const [src, out] = process.argv.slice(2);
if (!src || !out) throw new Error('usage: make-stilt-house.ts <model.glb> <out.glb>');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(src);
for (const mesh of doc.getRoot().listMeshes()) {
  for (const p of mesh.listPrimitives()) for (const k of ['TEXCOORD_1', 'TEXCOORD_2', 'TEXCOORD_3']) p.setAttribute(k, null);
  mesh.setName('stilt-house');
}
for (const m of doc.getRoot().listMaterials()) m.setMetallicFactor(0).setName('stilt-house');
await doc.transform(prune());
await io.write(out, doc);
