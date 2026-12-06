/**
 * Sawgrass Island's airboat (assets/models/glades/airboat.glb), from "Rascal Mini Airboat" by boatusfoundation
 * (Sketchfab 9059a19d244a424c8bf60a9314743c8e, CC BY 4.0; CREDITS.md). The scan comes stern to -z and 96k triangles,
 * every part on blended materials: this turns it bow to -z, scales it to 4.4 m with the hull's bottom at y 0, reduces it
 * to 14k triangles (import-model.ts) and cuts its materials out instead of blending them (the fan cage's mesh is the
 * only see-through part, and blended it sorts wrong against the water).
 *
 *   tsx src/make-airboat.ts <model.glb> [out.glb]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { importModel } from './import-model';

const [input, output = 'assets/models/glades/airboat.glb'] = process.argv.slice(2);
if (!input) throw new Error('usage: tsx src/make-airboat.ts <model.glb> [out.glb]');

const bytes = await importModel(readFileSync(input), { tris: 14000, error: 0.02, tex: 1024, length: 4.4, rx: 0, ry: 180, rz: 0, ground: true, join: true });
await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.readBinary(bytes);
for (const m of doc.getRoot().listMaterials()) {
  m.setAlphaMode('MASK');
  m.setAlphaCutoff(0.5);
  m.setDoubleSided(true);
}
const out = await io.writeBinary(doc);
writeFileSync(output, out);
console.error(`${output}: ${(out.byteLength / 1024).toFixed(0)} KB`);
