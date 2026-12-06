/**
 * One-off: builds assets/models/whale-shark.glb from CanYuTsai's "Whale Shark 3D Model" (CC BY 4.0, see
 * assets/models/whale-shark-credits.txt), a sculpt with the real animal's head: broad and flat, the wide straight mouth
 * across the front, small eyes low behind its corners, gill slits and the ridges along the back. Its texture is a pale
 * grey that three can't read (spec-gloss), so only the shape is kept, and the skin is shaded in game
 * (packages/client/src/sea-life/whale-shark.ts). This script:
 *
 * - turns it nose to -Z, 1 m long, centred on its bounds;
 * - widens the front half and flattens the top of the head (the sculpt's is a little domed and narrow);
 * - reduces it to a triangle budget, drops the texture coordinates and the material, and smooths the normals;
 * - bakes four numbers per vertex into COLOR_0 for the shader: ambient occlusion (R: the mouth, the gill slits and
 *   the eye sockets go dark), the angle round the body from the top (G, 0 on the back to 1 on the belly), how much of a
 *   fin it is (B, measured by how thin the shape is there) and whether that fin is a pectoral (A).
 *
 *   tsx src/make-whale-shark.ts <source.glb> [tris=9000]
 */
import { writeFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { importModel } from './import-model';

const source = process.argv[2];
if (!source) throw new Error('usage: make-whale-shark.ts <source.glb> [tris]');
const tris = Number(process.argv[3] ?? 9000);
/** How much wider the front half is made, and how much of the head's height above the lips is taken off. */
const WIDEN = 0.12;
const FLATTEN = 0.16;
function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}
const out = resolve(import.meta.dirname, '../../../assets/models/whale-shark.glb');

await MeshoptSimplifier.ready;
const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.WARN)).registerExtensions(ALL_EXTENSIONS);
const doc = await io.readBinary(await importModel(readFileSync(source), { tris: 1e9, error: 0, tex: 64, length: 1, rx: 0, ry: 180, rz: 0, ground: false, join: true }));
const root = doc.getRoot();
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
  for (const s of prim.listSemantics()) if (s !== 'POSITION') prim.setAttribute(s, null);
  prim.setMaterial(null);
}
for (const t of root.listTextures()) t.dispose();
for (const m of root.listMaterials()) m.dispose();
for (const e of root.listExtensionsUsed()) e.dispose();
const material = doc.createMaterial('whale-shark-skin').setRoughnessFactor(0.62).setMetallicFactor(0).setBaseColorFactor([0.23, 0.29, 0.35, 1]);
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) prim.setMaterial(material);
await doc.transform(weld(), dedup(), prune());
const before = root.listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + p.getIndices()!.getCount() / 3, 0);
await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, tris / before), error: 0.002 }), prune());

const prims = root.listMeshes().flatMap((m) => m.listPrimitives());
if (prims.length !== 1) throw new Error(`expected one primitive, got ${prims.length}`);
const prim = prims[0]!;
const pos = prim.getAttribute('POSITION')!.getArray() as Float32Array;
const idx = prim.getIndices()!.getArray()!;
const nv = pos.length / 3;
const nt = idx.length / 3;
console.log(`${before} → ${nt} triangles, ${nv} vertices`);

// Centred on its bounds, exactly 1 long down z.
{
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < nv; i++) for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a]!, pos[i * 3 + a]!); max[a] = Math.max(max[a]!, pos[i * 3 + a]!); }
  const k = 1 / (max[2]! - min[2]!);
  for (let i = 0; i < nv; i++) for (let a = 0; a < 3; a++) pos[i * 3 + a] = (pos[i * 3 + a]! - (min[a]! + max[a]!) / 2) * k;
  console.log(`size ${((max[0]! - min[0]!) * k).toFixed(3)} x ${((max[1]! - min[1]!) * k).toFixed(3)} x 1`);
}

// The sculpt's head is a little domed and narrow, and its trunk slim, for a whale shark: the real head is broad and
// flat-topped, wider than it's deep, with the mouth straight across its front. Widen the front half (fading out down
// the tail) and flatten the head above the lips (below them it's already flat). The game's eye and lip constants
// (packages/client/src/sea-life/whale-shark.ts MODEL_EYE, MOUTH_Y) are measured after this.
{
  const LIPS = -0.022;
  for (let i = 0; i < nv; i++) {
    const z = pos[i * 3 + 2]!;
    const y = pos[i * 3 + 1]!;
    const head = 1 - smoothstep(-0.36, -0.2, z);
    pos[i * 3] = pos[i * 3]! * (1 + WIDEN * (1 - smoothstep(-0.1, 0.25, z)));
    if (y > LIPS) pos[i * 3 + 1] = LIPS + (y - LIPS) * (1 - FLATTEN * head);
  }
}

// Smooth normals, area weighted.
const normal = new Float32Array(nv * 3);
for (let i = 0; i < idx.length; i += 3) {
  const [a, b, c] = [idx[i]! * 3, idx[i + 1]! * 3, idx[i + 2]! * 3];
  const e1 = [pos[b]! - pos[a]!, pos[b + 1]! - pos[a + 1]!, pos[b + 2]! - pos[a + 2]!];
  const e2 = [pos[c]! - pos[a]!, pos[c + 1]! - pos[a + 1]!, pos[c + 2]! - pos[a + 2]!];
  const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
  for (const v of [a, b, c]) for (let k = 0; k < 3; k++) normal[v + k]! += n[k]!;
}
for (let i = 0; i < nv; i++) {
  const l = Math.hypot(normal[i * 3]!, normal[i * 3 + 1]!, normal[i * 3 + 2]!) || 1;
  for (let k = 0; k < 3; k++) normal[i * 3 + k]! /= l;
}

// A bounding volume hierarchy over the triangles, for the rays below.
type Box = { min: number[]; max: number[]; left?: Box; right?: Box; tris?: number[] };
const centroid = (t: number, a: number): number => (pos[idx[t * 3]! * 3 + a]! + pos[idx[t * 3 + 1]! * 3 + a]! + pos[idx[t * 3 + 2]! * 3 + a]!) / 3;
function build(list: number[]): Box {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const t of list) for (let v = 0; v < 3; v++) for (let a = 0; a < 3; a++) {
    const x = pos[idx[t * 3 + v]! * 3 + a]!;
    min[a] = Math.min(min[a]!, x);
    max[a] = Math.max(max[a]!, x);
  }
  if (list.length <= 6) return { min, max, tris: list };
  const axis = [0, 1, 2].reduce((best, a) => (max[a]! - min[a]! > max[best]! - min[best]! ? a : best), 0);
  const sorted = list.slice().sort((p, q) => centroid(p, axis) - centroid(q, axis));
  const half = sorted.length >> 1;
  return { min, max, left: build(sorted.slice(0, half)), right: build(sorted.slice(half)) };
}
const tree = build(Array.from({ length: nt }, (_, i) => i));

/** Distance to the first triangle hit from o along unit d (up to `far`), skipping triangles that touch vertex `skip`. */
function cast(o: number[], d: number[], far: number, skip: number): number {
  let best = far;
  const inv = d.map((x) => 1 / (x || 1e-12));
  const stack: Box[] = [tree];
  while (stack.length) {
    const box = stack.pop()!;
    let t0 = 0;
    let t1 = best;
    for (let a = 0; a < 3; a++) {
      let n = (box.min[a]! - o[a]!) * inv[a]!;
      let f = (box.max[a]! - o[a]!) * inv[a]!;
      if (n > f) [n, f] = [f, n];
      t0 = Math.max(t0, n);
      t1 = Math.min(t1, f);
    }
    if (t0 > t1) continue;
    if (box.tris) {
      for (const t of box.tris) {
        const ia = idx[t * 3]!;
        const ib = idx[t * 3 + 1]!;
        const ic = idx[t * 3 + 2]!;
        if (ia === skip || ib === skip || ic === skip) continue;
        const A = [pos[ia * 3]!, pos[ia * 3 + 1]!, pos[ia * 3 + 2]!];
        const e1 = [pos[ib * 3]! - A[0]!, pos[ib * 3 + 1]! - A[1]!, pos[ib * 3 + 2]! - A[2]!];
        const e2 = [pos[ic * 3]! - A[0]!, pos[ic * 3 + 1]! - A[1]!, pos[ic * 3 + 2]! - A[2]!];
        const p = [d[1]! * e2[2]! - d[2]! * e2[1]!, d[2]! * e2[0]! - d[0]! * e2[2]!, d[0]! * e2[1]! - d[1]! * e2[0]!];
        const det = e1[0]! * p[0]! + e1[1]! * p[1]! + e1[2]! * p[2]!;
        if (Math.abs(det) < 1e-14) continue;
        const s = [o[0]! - A[0]!, o[1]! - A[1]!, o[2]! - A[2]!];
        const u = (s[0]! * p[0]! + s[1]! * p[1]! + s[2]! * p[2]!) / det;
        if (u < 0 || u > 1) continue;
        const q = [s[1]! * e1[2]! - s[2]! * e1[1]!, s[2]! * e1[0]! - s[0]! * e1[2]!, s[0]! * e1[1]! - s[1]! * e1[0]!];
        const v = (d[0]! * q[0]! + d[1]! * q[1]! + d[2]! * q[2]!) / det;
        if (v < 0 || u + v > 1) continue;
        const dist = (e2[0]! * q[0]! + e2[1]! * q[1]! + e2[2]! * q[2]!) / det;
        if (dist > 1e-5 && dist < best) best = dist;
      }
    } else stack.push(box.left!, box.right!);
  }
  return best;
}

const P = (i: number): number[] => [pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!];
const N = (i: number): number[] => [normal[i * 3]!, normal[i * 3 + 1]!, normal[i * 3 + 2]!];

// Thickness: straight in through the skin to the far side. A fin is a few centimetres thick, the body tens.
const thick = new Float32Array(nv);
for (let i = 0; i < nv; i++) {
  const n = N(i);
  thick[i] = cast(P(i), n.map((x) => -x), 0.2, i);
}
const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
// The head's lips and the snout are thin too, but nothing ahead of the pectorals is a fin.
const fin = new Float32Array(nv);
for (let i = 0; i < nv; i++) fin[i] = (1 - smooth(0.016, 0.04, thick[i]!)) * smooth(-0.32, -0.27, pos[i * 3 + 2]!);
// Spread it over the fins' neighbours (a few rounds of averaging along the edges) so the root blends.
{
  const sum = new Float32Array(nv);
  const count = new Float32Array(nv);
  for (let round = 0; round < 2; round++) {
    sum.fill(0);
    count.fill(0);
    for (let i = 0; i < idx.length; i += 3) for (let k = 0; k < 3; k++) {
      const a = idx[i + k]!;
      for (let j = 0; j < 3; j++) { sum[a]! += fin[idx[i + j]!]!; count[a]!++; }
    }
    for (let i = 0; i < nv; i++) fin[i] = Math.max(fin[i]!, sum[i]! / count[i]!);
  }
}

// The body's centre line (the middle of its section, fins left out), for the angle round it.
const BINS = 64;
const lo = new Float32Array(BINS).fill(Infinity);
const hi = new Float32Array(BINS).fill(-Infinity);
const bin = (z: number): number => Math.max(0, Math.min(BINS - 1, Math.floor((z + 0.5) * BINS)));
for (let i = 0; i < nv; i++) {
  if (fin[i]! > 0.3) continue;
  const b = bin(pos[i * 3 + 2]!);
  lo[b] = Math.min(lo[b]!, pos[i * 3 + 1]!);
  hi[b] = Math.max(hi[b]!, pos[i * 3 + 1]!);
}
const centre = new Float32Array(BINS);
for (let b = 0; b < BINS; b++) {
  let s = 0;
  let w = 0;
  for (let k = -3; k <= 3; k++) {
    const j = b + k;
    if (j < 0 || j >= BINS || !Number.isFinite(lo[j]!)) continue;
    s += (lo[j]! + hi[j]!) / 2;
    w++;
  }
  centre[b] = w ? s / w : 0;
}

// Ambient occlusion: cosine-weighted rays over the hemisphere, near hits only (it's the creases that matter).
const RAYS = 64;
const REACH = 0.05;
const ao = new Float32Array(nv);
let seed = 12345;
const rand = (): number => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
for (let i = 0; i < nv; i++) {
  const n = N(i);
  const t1 = Math.abs(n[0]!) < 0.9 ? [0, -n[2]!, n[1]!] : [-n[2]!, 0, n[0]!];
  const l1 = Math.hypot(t1[0]!, t1[1]!, t1[2]!);
  const u = t1.map((x) => x / l1);
  const v = [n[1]! * u[2]! - n[2]! * u[1]!, n[2]! * u[0]! - n[0]! * u[2]!, n[0]! * u[1]! - n[1]! * u[0]!];
  const o = P(i).map((x, k) => x + n[k]! * 1e-4);
  let open = 0;
  for (let r = 0; r < RAYS; r++) {
    const a = rand() * Math.PI * 2;
    const s = Math.sqrt(rand());
    const c = Math.sqrt(1 - s * s);
    const d = [0, 1, 2].map((k) => u[k]! * Math.cos(a) * s + v[k]! * Math.sin(a) * s + n[k]! * c);
    const hit = cast(o, d, REACH, i);
    open += hit >= REACH ? 1 : hit / REACH;
  }
  ao[i] = open / RAYS;
}

const colour = new Float32Array(nv * 4);
for (let i = 0; i < nv; i++) {
  const [x, y, z] = P(i) as [number, number, number];
  const ang = Math.atan2(Math.abs(x), y - centre[bin(z)]!) / Math.PI;
  // A pectoral: a fin out to the side and below the centre line (the dorsals, the anal fin and the tail are in the middle).
  const pect = fin[i]! * smooth(0.04, 0.07, Math.abs(x)) * (y < centre[bin(z)]! ? 1 : 0) * (z < 0 ? 1 : 0);
  colour.set([ao[i]!, ang, fin[i]!, pect], i * 4);
}
prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(normal).setBuffer(root.listBuffers()[0]!));
prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC4').setArray(colour).setBuffer(root.listBuffers()[0]!));

const stats = (a: Float32Array): string => `${Math.min(...a).toFixed(3)}..${Math.max(...a).toFixed(3)}`;
console.log(`thickness ${stats(thick)}, fin verts ${fin.filter((f) => f > 0.5).length}, ao ${stats(ao)}`);
writeFileSync(out, await io.writeBinary(doc));
console.log(`wrote ${out}`);
