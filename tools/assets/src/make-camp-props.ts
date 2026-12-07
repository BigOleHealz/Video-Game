/**
 * The smuggler's camp's props (Sawgrass Island, client glades-camp-view.ts), from Sketchfab (CC BY 4.0, see CREDITS.md):
 *   barrel     sunboxgames' "Rusty and Oil Stained Oil Barrel": its two unused UV sets dropped.
 *   footlocker shadersingh's "Old Foot Locker/Trunk": its 25 hardware meshes given one plain brass material, joined, welded and cut to
 *              about 3,500 triangles (it sits in the shack's corner), textures halved, re-centred on its base, nose of the lid to -Z.
 *   sign       PolyDavid's "No Tresspassing Sign": as is (the client stands it up and nails it to a post).
 *
 *   tsx src/make-camp-props.ts <barrel.glb> <footlocker.glb> <sign.glb> <out dir>
 */
import { NodeIO, type Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { center, flatten, getBounds, join, prune, simplify, textureCompress, weld, dedup } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { join as path } from 'node:path';

const [barrel, footlocker, sign, out] = process.argv.slice(2);
if (!barrel || !footlocker || !sign || !out) throw new Error('usage: make-camp-props.ts <barrel> <footlocker> <sign> <out dir>');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready;

const dropUvs = (doc: Document) => {
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) for (const k of ['TEXCOORD_1', 'TEXCOORD_2', 'TEXCOORD_3']) p.setAttribute(k, null);
};

{
  const doc = await io.read(barrel);
  dropUvs(doc);
  await doc.transform(prune());
  await io.write(path(out, 'barrel.glb'), doc);
}
{
  const doc = await io.read(footlocker);
  dropUvs(doc);
  // The hardware (corners, clips, locks: 24 meshes, 18 textures) shares one plain worn-brass material; only the box keeps its maps.
  const brass = doc.createMaterial('footlocker-hardware').setBaseColorFactor([0.32, 0.22, 0.12, 1]).setMetallicFactor(0.6).setRoughnessFactor(0.55);
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) if (!/locker_box/i.test(p.getMaterial()?.getName() ?? '')) p.setMaterial(brass);
  await doc.transform(dedup(), flatten(), join(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.12, error: 0.002 }), center({ pivot: 'below' }), textureCompress({ encoder: sharp, resize: [512, 512] }), prune());
  const b = getBounds(doc.getRoot().listScenes()[0]!);
  console.log('footlocker', b.min.map((v) => v.toFixed(3)), b.max.map((v) => v.toFixed(3)));
  await io.write(path(out, 'footlocker.glb'), doc);
}
{
  const doc = await io.read(sign);
  await doc.transform(prune());
  await io.write(path(out, 'no-trespassing.glb'), doc);
}
