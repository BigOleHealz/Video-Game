/**
 * One-off: builds assets/models/seabed/*.glb, the animals on the seabed and around the shipwreck, from CC0 and CC BY
 * Sketchfab sources (see each model's -credits.txt and CREDITS.md). Run with a directory holding the downloaded
 * sources, named by id (`<id>.glb`):
 *
 *   tsx src/make-seabed-life.ts <sources-dir> [id...]
 *
 * Every model is baked to one mesh and turned so its nose is at -Z, +Y up, resting on y = 0, `length` metres along its
 * longest axis (the client scales it to the species' real size). The scans carry things that aren't the animal, so each
 * is cleaned first: separate pieces smaller than a quarter of the main one (the colour-calibration charts in the
 * Smithsonian-style scans) and, for the lobster, the display board it was scanned on. Then it's reduced to a budget.
 * Turtles and the rest are static: the client bends and flaps them in the vertex shader.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Logger, NodeIO, type Document, type Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, simplify, weld } from '@gltf-transform/functions';
import sharp from 'sharp';
import { MeshoptSimplifier } from 'meshoptimizer';
import { importModel } from './import-model';

interface Job {
  id: string;
  tris: number;
  tex: number;
  /** Turn about y, degrees, so the nose points to -Z. */
  ry: number;
  /** Drop triangles whose highest vertex is below this fraction of the height (a scanning board). */
  slab?: number;
  /** Keep only the largest piece, not every piece within a quarter of it. */
  single?: boolean;
  /** Bake the colour texture into vertex colours (a scan whose texture islands are too fragmented to simplify across). */
  bake?: boolean;
  /** Most simplification error, relative to the model's size (default 0.05). */
  error?: number;
}

const JOBS: Job[] = [
  { id: 'loggerhead', tris: 3700, tex: 512, ry: 180 },
  { id: 'spiny-lobster', tris: 3200, tex: 512, ry: 90, slab: 0.22 },
  { id: 'blue-crab', tris: 3200, tex: 0, ry: 180 },
  { id: 'hermit-crab', tris: 2200, tex: 512, ry: 90, single: true, bake: true },
  { id: 'cushion-star', tris: 1200, tex: 0, ry: 0 },
];

const dir = process.argv[2];
if (!dir) throw new Error('usage: make-seabed-life.ts <sources-dir> [id...]');
const only = process.argv.slice(3);
const out = resolve(import.meta.dirname, '../../../assets/models/seabed');
mkdirSync(out, { recursive: true });

await MeshoptSimplifier.ready;
const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.WARN)).registerExtensions(ALL_EXTENSIONS);

/** Triangles of a primitive as index triples (into its own vertices). */
function triangles(prim: Primitive): Uint32Array {
  const idx = prim.getIndices();
  const n = idx ? idx.getCount() : prim.getAttribute('POSITION')!.getCount();
  const t = new Uint32Array(n);
  for (let i = 0; i < n; i++) t[i] = idx ? idx.getScalar(i) : i;
  return t;
}

/** Drops pieces and the slab from every primitive of the (single-mesh) document. */
function clean(doc: Document, job: Job): void {
  const prims = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives());
  // Union-find over welded positions across all primitives, so a piece split by material is still one piece.
  const key = (x: number, y: number, z: number) => `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
  const ids = new Map<string, number>();
  const parent: number[] = [];
  const find = (a: number): number => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]!]!;
    return a;
  };
  const vertexIds = prims.map((p) => {
    const pos = p.getAttribute('POSITION')!;
    const v = [0, 0, 0];
    const out = new Uint32Array(pos.getCount());
    for (let i = 0; i < out.length; i++) {
      pos.getElement(i, v);
      const k = key(v[0]!, v[1]!, v[2]!);
      let id = ids.get(k);
      if (id === undefined) {
        id = parent.length;
        parent.push(id);
        ids.set(k, id);
      }
      out[i] = id;
    }
    return out;
  });
  const tris = prims.map(triangles);
  tris.forEach((t, p) => {
    for (let i = 0; i < t.length; i += 3) {
      const a = find(vertexIds[p]![t[i]!]!);
      parent[find(vertexIds[p]![t[i + 1]!]!)] = a;
      parent[find(vertexIds[p]![t[i + 2]!]!)] = a;
    }
  });
  // Each piece's bounding diagonal.
  const lo = new Map<number, number[]>();
  const hi = new Map<number, number[]>();
  prims.forEach((p, pi) => {
    const pos = p.getAttribute('POSITION')!;
    const v = [0, 0, 0];
    for (const i of tris[pi]!) {
      pos.getElement(i, v);
      const c = find(vertexIds[pi]![i]!);
      const l = lo.get(c) ?? [Infinity, Infinity, Infinity];
      const h = hi.get(c) ?? [-Infinity, -Infinity, -Infinity];
      for (let a = 0; a < 3; a++) {
        l[a] = Math.min(l[a]!, v[a]!);
        h[a] = Math.max(h[a]!, v[a]!);
      }
      lo.set(c, l);
      hi.set(c, h);
    }
  });
  const diag = new Map<number, number>();
  for (const [c, l] of lo) diag.set(c, Math.hypot(...hi.get(c)!.map((x, a) => x - l[a]!)));
  const biggest = Math.max(...diag.values());
  const keepPiece = (c: number) => (job.single ? diag.get(c) === biggest : diag.get(c)! >= biggest * 0.25);
  // The slab: measured against the kept pieces' height.
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [c, l] of lo) if (keepPiece(c)) {
    minY = Math.min(minY, l[1]!);
    maxY = Math.max(maxY, hi.get(c)![1]!);
  }
  const slabTop = minY + (maxY - minY) * (job.slab ?? 0);
  let dropped = 0;
  prims.forEach((p, pi) => {
    const pos = p.getAttribute('POSITION')!;
    const v = [0, 0, 0];
    const t = tris[pi]!;
    const kept: number[] = [];
    for (let i = 0; i < t.length; i += 3) {
      const c = find(vertexIds[pi]![t[i]!]!);
      let top = -Infinity;
      for (let k = 0; k < 3; k++) {
        pos.getElement(t[i + k]!, v);
        top = Math.max(top, v[1]!);
      }
      if (!keepPiece(c) || top < slabTop) {
        dropped++;
        continue;
      }
      kept.push(t[i]!, t[i + 1]!, t[i + 2]!);
    }
    const indices = doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(kept));
    p.setIndices(indices);
  });
  console.log(`  cleaned: ${diag.size} pieces, dropped ${dropped} triangles`);
}

/** Sample each primitive's colour texture (blurred to 96 px) at its vertices into COLOR_0, then drop the texture coordinates and the texture. */
async function bakeColours(doc: Document): Promise<void> {
  const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const material = prim.getMaterial();
      const tex = material?.getBaseColorTexture();
      const uv = prim.getAttribute('TEXCOORD_0');
      if (!material || !tex || !uv) continue;
      const size = 96;
      const { data } = await sharp(Buffer.from(tex.getImage()!)).resize(size, size, { fit: 'fill', kernel: 'cubic' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      const count = uv.getCount();
      const colours = new Float32Array(count * 3);
      const t = [0, 0];
      for (let i = 0; i < count; i++) {
        uv.getElement(i, t);
        const x = Math.min(size - 1, Math.max(0, Math.floor((t[0]! - Math.floor(t[0]!)) * size)));
        const y = Math.min(size - 1, Math.max(0, Math.floor((t[1]! - Math.floor(t[1]!)) * size)));
        for (let c = 0; c < 3; c++) colours[i * 3 + c] = srgbToLinear(data[(y * size + x) * 3 + c]! / 255);
      }
      prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(colours));
      prim.setAttribute('TEXCOORD_0', null);
      material.setBaseColorTexture(null).setBaseColorFactor([1, 1, 1, 1]);
    }
  }
}

/**
 * Merges vertices that share a position (a scan's texture seams stop the simplifier collapsing across them), averaging
 * their colours, reduces with the permissive flag and recomputes smooth normals.
 */
function weldAndReduce(doc: Document, target: number): void {
  const prims = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives());
  const total = prims.reduce((n, p) => n + p.getIndices()!.getCount() / 3, 0);
  for (const p of prims) {
    const pos = p.getAttribute('POSITION')!;
    const col = p.getAttribute('COLOR_0');
    const ids = new Map<string, number>();
    const remap = new Uint32Array(pos.getCount());
    const P: number[] = [];
    const C: number[] = [];
    const N: number[] = [];
    const v = [0, 0, 0];
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v);
      const k = `${Math.round(v[0]! * 1e5)},${Math.round(v[1]! * 1e5)},${Math.round(v[2]! * 1e5)}`;
      let id = ids.get(k);
      if (id === undefined) {
        id = P.length / 3;
        ids.set(k, id);
        P.push(v[0]!, v[1]!, v[2]!);
        C.push(0, 0, 0);
        N.push(0);
      }
      remap[i] = id;
      if (col) {
        col.getElement(i, v);
        for (let c = 0; c < 3; c++) C[id * 3 + c] = C[id * 3 + c]! + v[c]!;
        N[id] = N[id]! + 1;
      }
    }
    for (let i = 0; i < N.length; i++) for (let c = 0; c < 3; c++) C[i * 3 + c] = C[i * 3 + c]! / Math.max(1, N[i]!);
    const tri = Uint32Array.from(p.getIndices()!.getArray() as ArrayLike<number>, (i) => remap[i]!);
    const positions = Float32Array.from(P);
    const share = tri.length / 3 / total;
    const [reduced] = MeshoptSimplifier.simplify(tri, positions, 3, Math.min(tri.length, Math.max(60, Math.round(target * share)) * 3), 0.3, ['Permissive']);
    // Compact the vertices the reduced mesh still uses.
    const used = new Map<number, number>();
    const cp: number[] = [];
    const cc: number[] = [];
    const idx = new Uint32Array(reduced.length);
    reduced.forEach((vi, k) => {
      let n = used.get(vi);
      if (n === undefined) {
        n = cp.length / 3;
        used.set(vi, n);
        cp.push(positions[vi * 3]!, positions[vi * 3 + 1]!, positions[vi * 3 + 2]!);
        cc.push(C[vi * 3]!, C[vi * 3 + 1]!, C[vi * 3 + 2]!);
      }
      idx[k] = n;
    });
    const nor = new Float32Array(cp.length);
    for (let t = 0; t < idx.length; t += 3) {
      const [a, b, c] = [idx[t]! * 3, idx[t + 1]! * 3, idx[t + 2]! * 3];
      const e1 = [cp[b]! - cp[a]!, cp[b + 1]! - cp[a + 1]!, cp[b + 2]! - cp[a + 2]!];
      const e2 = [cp[c]! - cp[a]!, cp[c + 1]! - cp[a + 1]!, cp[c + 2]! - cp[a + 2]!];
      const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
      for (const o of [a, b, c]) for (let k = 0; k < 3; k++) nor[o + k] = nor[o + k]! + n[k]!;
    }
    for (let i = 0; i < nor.length; i += 3) {
      const l = Math.hypot(nor[i]!, nor[i + 1]!, nor[i + 2]!) || 1;
      nor[i] = nor[i]! / l;
      nor[i + 1] = nor[i + 1]! / l;
      nor[i + 2] = nor[i + 2]! / l;
    }
    p.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(Float32Array.from(cp)));
    p.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(nor));
    p.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(Float32Array.from(cc)));
    p.setIndices(doc.createAccessor().setType('SCALAR').setArray(idx));
  }
}

for (const job of JOBS) {
  if (only.length && !only.includes(job.id)) continue;
  const raw = readFileSync(resolve(dir, `${job.id}.glb`));
  // Full detail first (baked, joined, turned, grounded, 1 m), cleaned, then reduced to the budget.
  const bytes = await importModel(raw, { tris: 1e9, error: 0, tex: job.tex || 64, length: 1, rx: 0, ry: job.ry, rz: 0, ground: true, join: true });
  const doc = await io.readBinary(bytes);
  clean(doc, job);
  if (job.bake) await bakeColours(doc);
  await doc.transform(prune());
  const root = doc.getRoot();
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) p.setAttribute('TANGENT', null);
  if (job.bake) weldAndReduce(doc, job.tris);
  else await doc.transform(weld(), dedup());
  let count = 0;
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) count += p.getIndices()!.getCount() / 3;
  if (!job.bake && count > job.tris) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: job.tris / count, error: job.error ?? 0.05, lockBorder: false }));
  await doc.transform(prune());
  // Re-ground and re-fit: cleaning and reducing moved the bounds.
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  const v = [0, 0, 0];
  const prims = root.listMeshes().flatMap((m) => m.listPrimitives());
  for (const p of prims) {
    const pos = p.getAttribute('POSITION')!;
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v);
      for (let a = 0; a < 3; a++) {
        lo[a] = Math.min(lo[a]!, v[a]!);
        hi[a] = Math.max(hi[a]!, v[a]!);
      }
    }
  }
  const k = 1 / Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!);
  for (const p of prims) {
    const pos = p.getAttribute('POSITION')!;
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v);
      pos.setElement(i, [(v[0]! - (lo[0]! + hi[0]!) / 2) * k, (v[1]! - lo[1]!) * k, (v[2]! - (lo[2]! + hi[2]!) / 2) * k]);
    }
  }
  let final = 0;
  for (const p of prims) final += p.getIndices()!.getCount() / 3;
  const file = resolve(out, `${job.id}.glb`);
  writeFileSync(file, await io.writeBinary(doc));
  console.log(`${job.id}: ${final} triangles, size ${((hi[0]! - lo[0]!) * k).toFixed(2)} x ${((hi[1]! - lo[1]!) * k).toFixed(2)} x ${((hi[2]! - lo[2]!) * k).toFixed(2)}`);
}
