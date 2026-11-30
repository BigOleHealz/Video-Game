/**
 * Prepare a downloaded RIGGED character for assets/models/: keep the skeleton and skin weights, drop animations and
 * lamps, strip the numeric suffixes the Sketchfab/Mixamo export adds to bone names (`mixamorig:Hips_64` becomes
 * `mixamorig:Hips`), join primitives that share a material, decimate to a triangle budget and re-encode textures.
 * Companion to import-model.ts, which bakes skins away. Nothing is modelled or repainted.
 *
 *   tsx src/import-rigged.ts <in.glb> <out.glb> [--tris 14000] [--tex 512]
 */
import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, join, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const args = process.argv.slice(2);
const [input, output] = args;
if (!input || !output) throw new Error('usage: import-rigged.ts <in.glb> <out.glb> [--tris N] [--tex px]');
const opt = (name: string, fallback: number): number => {
  const i = args.indexOf(name);
  return i >= 0 ? Number(args[i + 1]) : fallback;
};
const triBudget = opt('--tris', 14000);
const texSize = opt('--tex', 512);

await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
doc.setLogger(new Logger(Logger.Verbosity.WARN));
const root = doc.getRoot();

for (const anim of root.listAnimations()) anim.dispose();
for (const skin of root.listSkins()) for (const j of skin.listJoints()) j.setName(j.getName().replace(/_\d+$/, ''));

await doc.transform(dedup(), weld(), join({ keepMeshes: false, keepNamed: false }), prune());
let tris = 0;
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) tris += (p.getIndices()?.getCount() ?? 0) / 3;
if (tris > triBudget) {
  await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: triBudget / tris, error: 0.1, lockBorder: false }));
}
await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [texSize, texSize], quality: 80 }), prune());

let after = 0;
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) after += (p.getIndices()?.getCount() ?? 0) / 3;
await io.write(output, doc);
console.log(`${output}: ${Math.round(tris)} -> ${Math.round(after)} triangles, ${root.listMaterials().length} materials, ${root.listSkins()[0]?.listJoints().length ?? 0} joints`);
