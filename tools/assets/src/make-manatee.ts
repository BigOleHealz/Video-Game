/**
 * One-off: builds assets/models/manatee.glb from yoshi2024-2025's "Carribean Manatee" (CC BY 4.0, see
 * assets/models/manatee-credits.txt). The source is 138k triangles leaning nose-up at about 25°, with its texture split
 * into unrelated charts (the belly is near black). Only the shape is kept:
 *
 * - levelled (the body's long axis, by principal components, laid flat) and turned nose to -Z, 1 m long, centred;
 * - the tail paddle widened to a real West Indian manatee's (about as wide as the body, a flat rounded spoon);
 * - decimated to a budget, texture coordinates and the texture dropped: the client shades the skin itself
 *   (packages/client/src/sea-life/manatee.ts), which also bends the body for the tail stroke along z.
 *
 *   tsx src/make-manatee.ts <source.glb> [tris=6000]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, join, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { importModel } from './import-model';

const source = process.argv[2];
if (!source) throw new Error('usage: make-manatee.ts <source.glb> [tris]');
const tris = Number(process.argv[3] ?? 6000);
const out = resolve(import.meta.dirname, '../../../assets/models/manatee.glb');

/** The long axis's lean in the y-z plane (radians, nose end up is positive), by principal components. */
function lean(positions: Float32Array[]): number {
  let n = 0;
  let my = 0;
  let mz = 0;
  for (const p of positions) for (let i = 0; i < p.length; i += 3) { my += p[i + 1]!; mz += p[i + 2]!; n++; }
  my /= n;
  mz /= n;
  let yy = 0;
  let zz = 0;
  let yz = 0;
  for (const p of positions) for (let i = 0; i < p.length; i += 3) {
    const y = p[i + 1]! - my;
    const z = p[i + 2]! - mz;
    yy += y * y;
    zz += z * z;
    yz += y * z;
  }
  return 0.5 * Math.atan2(2 * yz, zz - yy);
}

await MeshoptSimplifier.ready;
const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.WARN)).registerExtensions(ALL_EXTENSIONS);
const raw = readFileSync(source);

// First pass at full detail, only to measure the lean once the scene graph is baked (nose at -Z after the half turn).
const probe = await io.readBinary(await importModel(raw, { tris: 1e9, error: 0, tex: 64, length: 1, rx: 0, ry: 180, rz: 0, ground: false, join: true }));
const angle = lean(probe.getRoot().listMeshes().flatMap((m) => m.listPrimitives().map((p) => p.getAttribute('POSITION')!.getArray() as Float32Array)));
console.log(`lean ${((angle * 180) / Math.PI).toFixed(1)}°`);

// Levelled: a rotation about x by the lean (atan2 above is the axis's angle from +z towards +y).
const doc = await io.readBinary(await importModel(raw, { tris: 1e9, error: 0, tex: 64, length: 1, rx: 0, ry: 180, rz: 0, ground: false, join: true }));
const root = doc.getRoot();
const c = Math.cos(angle);
const s = Math.sin(angle);
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) {
  prim.setAttribute('TEXCOORD_0', null);
  prim.setMaterial(null);
  const pos = prim.getAttribute('POSITION')!;
  const v = [0, 0, 0];
  for (let i = 0; i < pos.getCount(); i++) {
    pos.getElement(i, v);
    const y = v[1]! * c - v[2]! * s;
    const z = v[1]! * s + v[2]! * c;
    pos.setElement(i, [v[0]!, y, z]);
  }
}
for (const t of root.listTextures()) t.dispose();
for (const m of root.listMaterials()) m.dispose();
const material = doc.createMaterial('manatee-skin').setRoughnessFactor(0.8).setMetallicFactor(0).setBaseColorFactor([0.3, 0.29, 0.27, 1]);
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) prim.setMaterial(material);
await doc.transform(join({ keepNamed: false }), weld(), dedup(), prune());

// Measure again (levelled), then shape the paddle and refit to 1 m along z, centred.
const prims = root.listMeshes().flatMap((m) => m.listPrimitives());
const bounds = (): { min: number[]; max: number[] } => {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const v = [0, 0, 0];
  for (const prim of prims) {
    const pos = prim.getAttribute('POSITION')!;
    for (let i = 0; i < pos.getCount(); i++) {
      pos.getElement(i, v);
      for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a]!, v[a]!); max[a] = Math.max(max[a]!, v[a]!); }
    }
  }
  return { min, max };
};
let b = bounds();
const length = b.max[2]! - b.min[2]!;
const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
// The tail's centre line (y) at each z, so the paddle flattens about it rather than about the body's axis.
for (const prim of prims) {
  const pos = prim.getAttribute('POSITION')!;
  const v = [0, 0, 0];
  for (let i = 0; i < pos.getCount(); i++) {
    pos.getElement(i, v);
    const t = (v[2]! - b.min[2]!) / length; // 0 nose .. 1 tail tip
    // The source's paddle is a narrow spade; a real one fans out to about the body's width just behind the tail stock.
    const fan = smooth(0.8, 0.9, t) * (1 - 0.35 * smooth(0.95, 1, t));
    // The source's barrel is a little slim for an adult West Indian manatee: fuller through the middle.
    const barrel = smooth(0.12, 0.35, t) * (1 - smooth(0.6, 0.78, t));
    v[0] = v[0]! * (1 + 0.45 * fan + 0.12 * barrel);
    // Its tail droops to the belly line: carried a little higher, so the paddle sits nearer the body's axis.
    v[1] = v[1]! + smooth(0.62, 0.92, t) * 0.025 * length;
    pos.setElement(i, v);
  }
}
b = bounds();
const k = 1 / (b.max[2]! - b.min[2]!);
const cx = (b.min[0]! + b.max[0]!) / 2;
const cy = (b.min[1]! + b.max[1]!) / 2;
const cz = (b.min[2]! + b.max[2]!) / 2;
for (const prim of prims) {
  const pos = prim.getAttribute('POSITION')!;
  const v = [0, 0, 0];
  for (let i = 0; i < pos.getCount(); i++) {
    pos.getElement(i, v);
    pos.setElement(i, [(v[0]! - cx) * k, (v[1]! - cy) * k, (v[2]! - cz) * k]);
  }
}

const before = prims.reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION')!.getCount()) / 3, 0);
await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: tris / before, error: 0.004 }), prune());
// Smooth normals, area-weighted (gltf-transform's normals() makes flat ones).
for (const prim of root.listMeshes().flatMap((m) => m.listPrimitives())) {
  const pos = prim.getAttribute('POSITION')!.getArray()!;
  const idx = prim.getIndices()!.getArray()!;
  const n = new Float32Array(pos.length);
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i]! * 3;
    const b2 = idx[i + 1]! * 3;
    const c2 = idx[i + 2]! * 3;
    const ux = pos[b2]! - pos[a]!, uy = pos[b2 + 1]! - pos[a + 1]!, uz = pos[b2 + 2]! - pos[a + 2]!;
    const vx = pos[c2]! - pos[a]!, vy = pos[c2 + 1]! - pos[a + 1]!, vz = pos[c2 + 2]! - pos[a + 2]!;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const o of [a, b2, c2]) { n[o]! += nx; n[o + 1]! += ny; n[o + 2]! += nz; }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) || 1;
    n[i]! /= l; n[i + 1]! /= l; n[i + 2]! /= l;
  }
  prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(n).setBuffer(root.listBuffers()[0]!));
}
const after = root.listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + (p.getIndices()?.getCount() ?? p.getAttribute('POSITION')!.getCount()) / 3, 0);
b = bounds();
console.log(`${before} -> ${after} triangles; size ${b.max.map((x, i) => (x - b.min[i]!).toFixed(3)).join(' x ')}`);
const bytes = await io.writeBinary(doc);
writeFileSync(out, bytes);
console.log(`wrote ${out} (${(bytes.byteLength / 1024).toFixed(0)} KB)`);
