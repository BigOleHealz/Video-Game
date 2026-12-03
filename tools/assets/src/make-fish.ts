/**
 * Prepare a decimated fish scan as one mesh with one material, which is what the reef's instanced fish need
 * (client/src/reef-fish.ts draws each species as a single InstancedMesh).
 *
 * The ffish.asia scans (CC0 photogrammetry of market fish, Sketchfab) come with a UDIM texture: a row of 1024 px
 * tiles, one material per tile, with UVs running 0..1, 1..2, 2..3 along u. Each primitive's tile is packed into one
 * atlas (a square grid of `--tile` px cells) and its UVs remapped into its cell, then the primitives are joined.
 * The scan also carries a tiny colour-chart card (a dozen triangles under the fish): any primitive with fewer than
 * 40 triangles is dropped.
 *
 *   tsx src/make-fish.ts <in.glb> <out.glb> [--tile 512] [--rough 0.45]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { join, prune } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';

export async function makeFish(input: string, output: string, tile = 512, roughness = 0.45): Promise<{ triangles: number; atlas: number }> {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.readBinary(new Uint8Array(readFileSync(input)));
  const root = doc.getRoot();
  const prims = root.listMeshes().flatMap((m) => m.listPrimitives());
  const tris = (p: (typeof prims)[number]): number => Math.floor((p.getIndices()?.getCount() ?? p.getAttribute('POSITION')!.getCount()) / 3);
  // The colour-chart card (and any other speck).
  const keep = prims.filter((p) => tris(p) >= 40);
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) if (tris(p) < 40) m.removePrimitive(p);
  // One tile per primitive: floor of its smallest u picks the UDIM tile.
  const cells = keep.map((p) => {
    const uv = p.getAttribute('TEXCOORD_0')!;
    let lo = Infinity;
    const v = [0, 0];
    for (let i = 0; i < uv.getCount(); i++) {
      uv.getElement(i, v);
      lo = Math.min(lo, v[0]!);
    }
    return { prim: p, tileU: Math.floor(lo + 1e-4) };
  });
  const n = Math.max(1, Math.ceil(Math.sqrt(cells.length)));
  const tileSize = n === 1 ? Math.max(tile, 1024) : tile;
  const size = n * tileSize;
  const composites: { input: Buffer; left: number; top: number }[] = [];
  for (let i = 0; i < cells.length; i++) {
    const { prim, tileU } = cells[i]!;
    const tex = prim.getMaterial()!.getBaseColorTexture();
    if (!tex) throw new Error('fish primitive has no base colour texture');
    const col = i % n;
    const row = Math.floor(i / n);
    const full = sharp(Buffer.from(tex.getImage()!));
    // The texture is the whole UDIM sheet or one tile; fish scans give one 1024 px image per material.
    composites.push({ input: await full.resize(tileSize, tileSize, { fit: 'fill' }).png().toBuffer(), left: col * tileSize, top: row * tileSize });
    const uv = prim.getAttribute('TEXCOORD_0')!;
    const v = [0, 0];
    for (let k = 0; k < uv.getCount(); k++) {
      uv.getElement(k, v);
      uv.setElement(k, [(Math.min(1, Math.max(0, v[0]! - tileU)) + col) / n, (Math.min(1, Math.max(0, v[1]!)) + row) / n]);
    }
  }
  const atlas = await sharp({ create: { width: size, height: size, channels: 3, background: { r: 128, g: 128, b: 128 } } }).composite(composites).png().toBuffer();
  const material = doc.createMaterial('fish').setRoughnessFactor(roughness).setMetallicFactor(0);
  material.setBaseColorTexture(doc.createTexture('fish-colour').setImage(new Uint8Array(atlas)).setMimeType('image/png'));
  for (const c of cells) c.prim.setMaterial(material);
  await doc.transform(prune({ keepLeaves: false }), join({ keepMeshes: false, keepNamed: false }));
  let triangles = 0;
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) triangles += tris(p);
  writeFileSync(output, await io.writeBinary(doc));
  return { triangles, atlas: size };
}

if (process.argv[1]?.endsWith('make-fish.ts')) {
  const args = process.argv.slice(2);
  const flag = (name: string, fallback: number): number => {
    const i = args.indexOf(`--${name}`);
    return i < 0 ? fallback : Number(args[i + 1]);
  };
  const [input, output] = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) as [string, string];
  const r = await makeFish(input, output, flag('tile', 512), flag('rough', 0.45));
  console.error(`${output}: ${r.triangles} triangles, ${r.atlas} px atlas`);
}
