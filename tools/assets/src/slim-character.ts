/**
 * Two steps around building a Rocketbox character headless in Blender (tools/rig):
 *
 *   decode <in.glb> <out.glb>  the codepawl GLB, readable by Blender's glTF importer (no meshopt, no quantization,
 *                              PNG textures)
 *   slim <in.glb> <out.glb>    a Blender export cut to the roster's sizes: 1024 colour maps as JPEG, 512 hair as PNG
 *                              (its alpha is the strands), no normal or other maps, the roster's roughness
 *
 * Run: pnpm --filter @game/assets exec tsx src/slim-character.ts slim in.glb out.glb
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, prune } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const [step, inp, out] = process.argv.slice(2);
if (!inp || !out || (step !== 'decode' && step !== 'slim')) throw new Error('usage: slim-character.ts decode|slim <in.glb> <out.glb>');
const doc = await io.read(inp);

if (step === 'decode') {
  await doc.transform(dequantize());
  for (const t of doc.getRoot().listTextures()) t.setImage(new Uint8Array(await sharp(Buffer.from(t.getImage()!)).png().toBuffer())).setMimeType('image/png');
  for (const e of doc.getRoot().listExtensionsUsed()) if (/meshopt|webp|quantization/.test(e.extensionName)) e.dispose();
} else {
  for (const m of doc.getRoot().listMaterials()) {
    m.setNormalTexture(null).setOcclusionTexture(null).setMetallicRoughnessTexture(null).setEmissiveTexture(null);
    m.setRoughnessFactor(0.62).setMetallicFactor(0).setDoubleSided(true);
    const hair = m.getName().endsWith('_opacity');
    m.setAlphaMode(hair ? 'MASK' : 'OPAQUE').setAlphaCutoff(0.5);
    const t = m.getBaseColorTexture();
    if (!t) continue;
    const img = sharp(Buffer.from(t.getImage()!)).resize(hair ? 512 : 1024, hair ? 512 : 1024);
    t.setImage(new Uint8Array(hair ? await img.png().toBuffer() : await img.jpeg({ quality: 90 }).toBuffer())).setMimeType(hair ? 'image/png' : 'image/jpeg');
  }
  await doc.transform(prune());
}
await io.write(out, doc);
