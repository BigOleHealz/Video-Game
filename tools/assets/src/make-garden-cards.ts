/**
 * One-off: builds assets/models/props/garden/rose-cards.glb from the textures of the Sketchfab "Rose bush" model
 * (3f97dc47b0fd4b1382f169d2f1d3b309, CC BY, see CREDITS.md). The glb holds no real geometry: two materials the casino
 * garden's instanced foliage reads its textures from, on one unit quad each so the asset pipeline compresses them.
 *   - rose-flower: a photographed rose blossom with alpha.
 *   - rose-leaves: four rose leaf sprigs in a 2 x 2 atlas with alpha.
 *
 *   tsx src/make-garden-cards.ts <rose-bush.glb>
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import sharp from 'sharp';

const input = process.argv[2];
if (!input) throw new Error('usage: make-garden-cards.ts <rose-bush.glb>');
const src = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(input);
const byName = (name: string): Buffer => {
  const mat = src.getRoot().listMaterials().find((m) => m.getName() === name);
  const image = mat?.getBaseColorTexture()?.getImage();
  if (!image) throw new Error(`${name} has no base colour texture`);
  return Buffer.from(image);
};

const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene('garden-cards');
const quad = (name: string, png: Buffer, cutoff: number): void => {
  const material = doc
    .createMaterial(name)
    .setAlphaMode('MASK')
    .setAlphaCutoff(cutoff)
    .setDoubleSided(true)
    .setRoughnessFactor(0.7)
    .setMetallicFactor(0)
    .setBaseColorTexture(doc.createTexture(name).setImage(new Uint8Array(png)).setMimeType('image/png'));
  const prim = doc
    .createPrimitive()
    .setMaterial(material)
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array([0, 1, 2, 0, 2, 3])).setBuffer(buffer))
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0])).setBuffer(buffer))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1])).setBuffer(buffer))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array([0, 1, 1, 1, 1, 0, 0, 0])).setBuffer(buffer));
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
};
quad('rose-flower', await sharp(byName('Flower_quad_5')).resize(512, 512).png().toBuffer(), 0.5);
quad('rose-leaves', await sharp(byName('Leaves_d2x2_4')).resize(512, 512).png().toBuffer(), 0.5);
const out = resolve(import.meta.dirname, '../../../assets/models/props/garden/rose-cards.glb');
writeFileSync(out, await new NodeIO().registerExtensions(ALL_EXTENSIONS).writeBinary(doc));
console.error(`${out} written`);
