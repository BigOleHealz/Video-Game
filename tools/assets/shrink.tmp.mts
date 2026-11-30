import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, textureCompress, weld } from '@gltf-transform/functions';
import sharp from 'sharp';
const [file, size] = [process.argv[2]!, +process.argv[3]!];
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const d = await io.read(file);
await d.transform(dedup(), prune(), textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: [size, size], quality: 85 }));
// keep PNG for textures with alpha? jpeg drops alpha; check materials using alpha
for (const m of d.getRoot().listMaterials()) if (m.getAlphaMode() !== 'OPAQUE') console.log('alpha material', m.getName(), m.getAlphaMode());
await io.write(file, d);
