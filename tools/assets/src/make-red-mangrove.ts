/**
 * One-off: builds assets/models/cays/red-mangrove.glb, the red mangrove of Mangrove Key's fringe (client/mangrove-key-view.ts),
 * from "Mangrove Tree" by Nice2meetU2 on Sketchfab (CC BY 4.0, see CREDITS.md): a game-ready mangrove on arched prop
 * roots, about 2.9k triangles of bark and 1.2k of leaf cards. This is a conversion, nothing is modelled or repainted:
 *
 * - the mud disc it stands on is dropped (the key's own ground is under it);
 * - the leaf cards get the source's own 4k colour map, which has the leaves' alpha (the Sketchfab glb's copy lost it,
 *   so every card drew as a solid square), at 1024 px, flipped to the glb's UV origin, alpha-tested and double-sided;
 * - it's flattened into world space, sized to `HEIGHT` metres to the top of the canopy, the roots' lowest point at y 0.
 *
 *   tsx src/make-red-mangrove.ts <Sketchfab download dir: model.glb, src/textures/SM_MangroveTree_Color.png>
 */
import { join, resolve } from 'node:path';
import { writeFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { clearNodeTransform, dedup, flatten, prune, textureCompress } from '@gltf-transform/functions';
import sharp from 'sharp';

/** The tree's height to the top of its canopy (m): a tall fringe red mangrove (the game scales each one 0.55 to 1.1). */
const HEIGHT = 7;

const dir = process.argv[2];
if (!dir) throw new Error('usage: make-red-mangrove.ts <download dir>');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(join(dir, 'model.glb'));
const root = doc.getRoot();

// The mud disc under the tree.
for (const n of root.listNodes()) if (n.getName().startsWith('Plane')) n.dispose();
await doc.transform(flatten(), prune());
for (const n of root.listNodes()) if (n.getMesh()) clearNodeTransform(n);

// Size and seat it.
let [minY, maxY, cx, cz, count] = [Infinity, -Infinity, 0, 0, 0];
for (const m of root.listMeshes()) {
  for (const p of m.listPrimitives()) {
    const pos = p.getAttribute('POSITION')!;
    for (let i = 0; i < pos.getCount(); i++) {
      const [x, y, z] = pos.getElement(i, []) as number[];
      minY = Math.min(minY, y!);
      maxY = Math.max(maxY, y!);
      if (m.getName() === 'Object_0') [cx, cz, count] = [cx + x!, cz + z!, count + 1];
    }
  }
}
// Centred on the bark's middle (the trunk), not the canopy's lopsided spread.
[cx, cz] = [cx / count, cz / count];
const k = HEIGHT / (maxY - minY);
const seen = new Set<unknown>();
for (const m of root.listMeshes()) {
  for (const p of m.listPrimitives()) {
    const pos = p.getAttribute('POSITION')!;
    if (seen.has(pos)) continue;
    seen.add(pos);
    for (let i = 0; i < pos.getCount(); i++) {
      const [x, y, z] = pos.getElement(i, []) as number[];
      pos.setElement(i, [(x! - cx) * k, (y! - minY) * k, (z! - cz) * k]);
    }
  }
}

for (const mat of root.listMaterials()) {
  mat.setDoubleSided(true);
  if (mat.getName() === 'T_Mangrove_Leaves') {
    const png = await sharp(join(dir, 'src/textures/SM_MangroveTree_Color.png')).resize(1024, 1024).flip().png().toBuffer();
    mat.getBaseColorTexture()!.setImage(new Uint8Array(png)).setMimeType('image/png');
    mat.setAlphaMode('MASK').setAlphaCutoff(0.5);
    mat.setName('red-mangrove-leaves');
  } else {
    mat.setName('red-mangrove-bark');
  }
}
await doc.transform(dedup(), prune(), textureCompress({ encoder: sharp, resize: [1024, 1024] }));
const out = resolve(import.meta.dirname, '../../../assets/models/cays/red-mangrove.glb');
writeFileSync(out, await io.writeBinary(doc));
console.error(`${out} written: ${(maxY - minY).toFixed(2)} source units tall, scaled by ${k.toFixed(4)}`);
