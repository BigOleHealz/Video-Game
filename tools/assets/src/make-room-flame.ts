/**
 * One-off: builds assets/models/fx/room-flame.glb, the flame atlas a burning building's rooms draw with (client/fx.ts
 * cellFire), from Kenney's Particle Pack (CC0, see CREDITS.md): flame_01..04, four wispy licks of real fire, packed
 * 2 x 2 at 256 px into one texture on a single quad (the game only reads the texture).
 *
 * Alpha is the sprite's brightness, lifted a little so the licks have body; each image is flipped upside down in its cell
 * because glTF textures aren't flipped on load (v = 1, a quad's top, reads the cell's last row: the flame's tip).
 *
 *   tsx src/make-room-flame.ts <kenney_particle_pack dir with flame_01.png .. flame_04.png>
 */
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';

const dir = process.argv[2];
if (!dir) throw new Error('usage: make-room-flame.ts <kenney particle pack dir>');
const CELL = 256;
const SIZE = CELL * 2;
const atlas = new Uint8Array(SIZE * SIZE * 4);
for (let k = 0; k < 4; k++) {
  const { data } = await sharp(join(dir, `flame_0${k + 1}.png`)).resize(CELL, CELL).flip().toColourspace('b-w').raw().toBuffer({ resolveWithObject: true });
  const ox = (k % 2) * CELL;
  const oy = Math.floor(k / 2) * CELL;
  for (let y = 0; y < CELL; y++) {
    for (let x = 0; x < CELL; x++) {
      const lum = data[y * CELL + x]! / 255;
      // Faded to nothing in the cell's outer pixels, so no edge shows when mipmaps blend neighbours.
      const edge = Math.min(x, y, CELL - 1 - x, CELL - 1 - y);
      const a = Math.min(1, lum * 1.5) ** 0.85 * Math.min(1, edge / 6);
      const i = ((oy + y) * SIZE + ox + x) * 4;
      atlas[i] = atlas[i + 1] = atlas[i + 2] = Math.round(Math.min(1, lum * 1.2) * 255);
      atlas[i + 3] = Math.round(a * 255);
    }
  }
}
const doc = new Document();
const buffer = doc.createBuffer();
const png = await sharp(Buffer.from(atlas), { raw: { width: SIZE, height: SIZE, channels: 4 } }).png().toBuffer();
const material = doc.createMaterial('room-flame').setAlphaMode('BLEND').setDoubleSided(true).setMetallicFactor(0);
material.setBaseColorTexture(doc.createTexture('room-flame').setImage(new Uint8Array(png)).setMimeType('image/png'));
const prim = doc
  .createPrimitive()
  .setMaterial(material)
  .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array([0, 1, 2, 0, 2, 3])).setBuffer(buffer))
  .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0])).setBuffer(buffer))
  .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array([0, 1, 1, 1, 1, 0, 0, 0])).setBuffer(buffer));
doc.createScene('room-flame').addChild(doc.createNode('room-flame').setMesh(doc.createMesh('room-flame').addPrimitive(prim)));
if (process.env.ATLAS_PNG) writeFileSync(process.env.ATLAS_PNG, png);
const out = resolve(import.meta.dirname, '../../../assets/models/fx/room-flame.glb');
writeFileSync(out, await new NodeIO().writeBinary(doc));
console.error(`${out} written`);
