/**
 * Keep a fraction of the small, separate pieces (crystals, beads) of each primitive in a glb, spread evenly, and drop
 * the rest. For chandeliers whose crystals are thousands of loose 32-triangle shapes that no simplifier can merge.
 *
 *   tsx src/thin-components.ts <in.glb> <out.glb> <keepFraction 0..1> [--min-tris 200] [--only <material-name-regex>]
 *
 * Primitives with fewer than --min-tris triangles are left alone; within the rest, a component (triangles joined by
 * shared positions) is kept when a seeded hash of its index falls under the fraction. Components bigger than 600
 * triangles (arms, stems) always stay.
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';

const [inPath, outPath, keepArg, ...rest] = process.argv.slice(2);
const keep = Number(keepArg);
const minTris = Number(rest[rest.indexOf('--min-tris') + 1] ?? 200) || 200;
const only = rest.includes('--only') ? new RegExp(rest[rest.indexOf('--only') + 1]!, 'i') : null;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inPath!);
for (const prim of doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) {
  const idx = prim.getIndices()!;
  const index = idx.getArray()!;
  const pos = prim.getAttribute('POSITION')!.getArray() as Float32Array;
  const tris = index.length / 3;
  if (tris < minTris || (only && !only.test(prim.getMaterial()?.getName() ?? ''))) continue;
  // Union-find over positions rounded to 0.1 mm.
  const parent = new Map<string, string>();
  const key = (v: number): string => `${Math.round(pos[v * 3]! * 1e4)},${Math.round(pos[v * 3 + 1]! * 1e4)},${Math.round(pos[v * 3 + 2]! * 1e4)}`;
  const find = (k: string): string => {
    let r = k;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let c = k;
    while (c !== r) {
      const n = parent.get(c)!;
      parent.set(c, r);
      c = n;
    }
    return r;
  };
  for (let i = 0; i < index.length; i++) {
    const k = key(index[i]!);
    if (!parent.has(k)) parent.set(k, k);
  }
  for (let t = 0; t < tris; t++) {
    const a = find(key(index[t * 3]!));
    for (const o of [1, 2]) {
      const b = find(key(index[t * 3 + o]!));
      if (a !== b) parent.set(b, a);
    }
  }
  const size = new Map<string, number>();
  for (let t = 0; t < tris; t++) {
    const r = find(key(index[t * 3]!));
    size.set(r, (size.get(r) ?? 0) + 1);
  }
  const order = new Map<string, number>();
  const hash = (n: number): number => {
    let h = (n + 1) * 2654435761;
    h = (h ^ (h >>> 15)) >>> 0;
    return (h % 10000) / 10000;
  };
  const out: number[] = [];
  for (let t = 0; t < tris; t++) {
    const r = find(key(index[t * 3]!));
    if (!order.has(r)) order.set(r, order.size);
    if (size.get(r)! > 600 || hash(order.get(r)!) < keep) out.push(index[t * 3]!, index[t * 3 + 1]!, index[t * 3 + 2]!);
  }
  console.error(`${prim.getMaterial()?.getName()}: ${tris} -> ${out.length / 3} triangles, ${order.size} pieces`);
  idx.setArray(new Uint32Array(out));
}
await doc.transform(prune({ keepLeaves: false }));
await io.write(outPath!, doc);
