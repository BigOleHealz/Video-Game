/**
 * One-off: builds assets/models/marina-palm-far.glb, the street palm for distances past the near palms, from
 * assets/models/marina-palm.glb. The fronds are loose alpha-tested cards that the ordinary simplifier can't merge, so
 * each primitive keeps a fraction of its fronds whole, and the textures are quartered. Seen from 60 m or more, so it only has to hold the palm's silhouette and colour.
 *
 *   tsx src/make-palm-far.ts [fraction=0.3] [name=marina-palm-far]
 *
 * `tsx src/make-palm-far.ts 0.12 marina-palm-distant` makes the Low tier's distant palm (props.ts PALM_DISTANT_MODEL).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, textureCompress, weld } from '@gltf-transform/functions';
import sharp from 'sharp';

const fraction = Number(process.argv[2] ?? 0.3);
const root = resolve(import.meta.dirname, '../../../assets/models');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.readBinary(readFileSync(resolve(root, 'marina-palm.glb')));
await doc.transform(dedup(), weld());
for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const indices = prim.getIndices();
    const pos = prim.getAttribute('POSITION');
    if (!indices || !pos) continue;
    const before = indices.getCount();
    // The trunk is a handful of triangles: keep what it has.
    if (before < 600) continue;
    // Keep whole fronds (connected pieces) and drop the rest, so the colour and look stay the near palm's.
    const tri = new Uint32Array(indices.getArray()!);
    const parent = new Map<number, number>();
    const find = (v: number): number => {
      let r = v;
      while ((parent.get(r) ?? r) !== r) r = parent.get(r)!;
      parent.set(v, r);
      return r;
    };
    for (let i = 0; i < tri.length; i += 3) {
      const r = find(tri[i]!);
      for (const v of [tri[i + 1]!, tri[i + 2]!]) parent.set(find(v), r);
    }
    const roots = [...new Set([...parent.keys()].map(find))].sort((x, y) => x - y);
    const keep = new Set(roots.filter((_, k) => (k * fraction) % 1 < fraction));
    const out: number[] = [];
    for (let i = 0; i < tri.length; i += 3) if (keep.has(find(tri[i]!))) out.push(tri[i]!, tri[i + 1]!, tri[i + 2]!);
    console.error(`primitive: ${roots.length} pieces, kept ${keep.size}`);
    indices.setArray(new Uint32Array(out));
  }
}
await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [256, 256] }));
const tris = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + (p.getIndices()?.getCount() ?? 0) / 3, 0);
const out = resolve(root, `${process.argv[3] ?? 'marina-palm-far'}.glb`);
writeFileSync(out, await io.writeBinary(doc));
console.error(`${out}: ${tris} triangles`);
