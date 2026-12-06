/**
 * Sawgrass Island's wading birds (assets/models/glades/egret.glb, heron.glb): sourced scans standing at rest, nothing
 * modelled or repainted (CREDITS.md). This turns each bill to -z, scales it to the species' standing height with its
 * feet at y 0, centred over them, reduces it to a triangle budget with 1024 px textures (import-model.ts), and takes the
 * metal out of its material (the scans ship metallic 1, which mirrors the sky on white feathers).
 *
 *   tsx src/make-wading-bird.ts <model.glb> <out.glb> <height m> [tris=3000] [error=0.05]  (raise the error for a dense scan that stalls above the budget)
 *
 * egret: "Great egret" by faerbogdan99 (Sketchfab 90724aa379644f95bc1542b565232fa1), 0.95 m.
 * heron: "Great blue heron Чапля північна" by faerbogdan99 (Sketchfab 52cffc22bf2441468739ac3ba6d599aa), 1.15 m.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { importModel } from './import-model';
import { sloppySimplify } from './sloppy-lod';

const [input, output, height, budget = '3000', error = '0.05'] = process.argv.slice(2);
/** A clustered vertex this dark (summed linear RGB) above the legs sampled a gutter, or a sliver of the plates' dark undersides. */
const GUTTER = Number(process.env.GUTTER ?? 0.25);
if (!input || !output || !height) throw new Error('usage: tsx src/make-wading-bird.ts <model.glb> <out.glb> <height m> [tris]');

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const raw = readFileSync(input);

/**
 * Taubin smoothing (a shrink step, then an inflate step) of the body above the legs: the clustered plates fold over one
 * another in creases, which shade as black slivers; a few passes lay them flat without thinning the neck.
 */
function relax(doc: Awaited<ReturnType<typeof io.readBinary>>, passes = 4): void {
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
    const pos = p.getAttribute('POSITION')!;
    const idx = p.getIndices()!.getArray()!;
    const n = pos.getCount();
    const v = Array.from({ length: n }, (_, i) => pos.getElement(i, [0, 0, 0]));
    // Vertices at one place (a UV seam) move together: neighbours are gathered per place.
    const place = v.map((q) => q.map((c) => Math.round(c * 2000)).join(','));
    const nb = new Map<string, Set<string>>();
    for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) {
      const a = place[idx[t + k]!]!;
      if (!nb.has(a)) nb.set(a, new Set());
      nb.get(a)!.add(place[idx[t + ((k + 1) % 3)]!]!).add(place[idx[t + ((k + 2) % 3)]!]!);
    }
    const at = new Map<string, number[]>();
    for (let i = 0; i < n; i++) at.set(place[i]!, v[i]!);
    const top = Math.max(...v.map((q) => q[1]!));
    for (let pass = 0; pass < passes * 2; pass++) {
      const k = pass % 2 === 0 ? 0.5 : -0.53;
      const next = new Map<string, number[]>();
      for (const [key, q] of at) {
        const around = [...(nb.get(key) ?? [])].map((o) => at.get(o)!);
        if (q[1]! < top * 0.4 || !around.length) {
          next.set(key, q);
          continue;
        }
        const mean = [0, 1, 2].map((c) => around.reduce((s, o) => s + o[c]!, 0) / around.length);
        next.set(key, q.map((c, j) => c + k * (mean[j]! - c)));
      }
      for (const [key, q] of next) at.set(key, q);
    }
    for (let i = 0; i < n; i++) pos.setElement(i, at.get(place[i]!)!);
  }
}

/** Smooth vertex normals from the faces round each position (the clustered scan's own normals no longer fit it). */
function smoothNormals(doc: Awaited<ReturnType<typeof io.readBinary>>): void {
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
    const pos = p.getAttribute('POSITION')!;
    const idx = p.getIndices()!.getArray()!;
    const key = (i: number) => pos.getElement(i, [0, 0, 0]).map((v) => Math.round(v * 2000)).join(',');
    const sums = new Map<string, number[]>();
    const a = [0, 0, 0], b = [0, 0, 0], c = [0, 0, 0];
    for (let t = 0; t < idx.length; t += 3) {
      pos.getElement(idx[t]!, a);
      pos.getElement(idx[t + 1]!, b);
      pos.getElement(idx[t + 2]!, c);
      const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
      const v = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
      const n = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
      for (let k = 0; k < 3; k++) {
        const s = sums.get(key(idx[t + k]!)) ?? [0, 0, 0];
        sums.set(key(idx[t + k]!), [s[0]! + n[0]!, s[1]! + n[1]!, s[2]! + n[2]!]);
      }
    }
    const nor = doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos.getCount() * 3));
    for (let i = 0; i < pos.getCount(); i++) {
      const s = sums.get(key(i)) ?? [0, 1, 0];
      const l = Math.hypot(s[0]!, s[1]!, s[2]!) || 1;
      nor.setElement(i, [s[0]! / l, s[1]! / l, s[2]! / l]);
    }
    p.setAttribute('NORMAL', nor);
    p.setAttribute('TANGENT', null);
  }
}

/**
 * The clustered scan's texture coordinates land some vertices on its atlas's black gutters (black streaks down a white
 * egret): its colours go to the vertices instead, each sampled from the texture where it lies, and a dark sample above
 * the legs, a gutter's, takes its neighbours' colour. The textures go (the normal map belonged to the merged plates).
 */
async function bakeColours(doc: Awaited<ReturnType<typeof io.readBinary>>): Promise<void> {
  for (const mat of doc.getRoot().listMaterials()) {
    const tex = mat.getBaseColorTexture();
    if (!tex) continue;
    const { data, info } = await sharp(Buffer.from(tex.getImage()!)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const texel = (u: number, v: number): number[] => {
      const x = Math.min(info.width - 1, Math.max(0, Math.floor((u - Math.floor(u)) * info.width)));
      const y = Math.min(info.height - 1, Math.max(0, Math.floor((v - Math.floor(v)) * info.height)));
      const o = (y * info.width + x) * 3;
      // sRGB to linear (glTF vertex colours are linear).
      return [data[o]!, data[o + 1]!, data[o + 2]!].map((c) => Math.pow(c / 255, 2.2));
    };
    for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
      if (p.getMaterial() !== mat) continue;
      const pos = p.getAttribute('POSITION')!;
      const uv = p.getAttribute('TEXCOORD_0')!;
      const idx = p.getIndices()!.getArray()!;
      const n = pos.getCount();
      const col = Array.from({ length: n }, (_, i) => texel(...(uv.getElement(i, [0, 0]) as [number, number])));
      const top = Math.max(...Array.from({ length: n }, (_, i) => pos.getElement(i, [0, 0, 0])[1]!));
      const bad = (i: number) => pos.getElement(i, [0, 0, 0])[1]! > top * 0.45 && col[i]!.reduce((a, b) => a + b, 0) < GUTTER;
      const nb: number[][] = Array.from({ length: n }, () => []);
      for (let t = 0; t < idx.length; t += 3) for (let k = 0; k < 3; k++) nb[idx[t + k]!]!.push(idx[t + ((k + 1) % 3)]!, idx[t + ((k + 2) % 3)]!);
      for (let pass = 0; pass < 6; pass++) for (let i = 0; i < n; i++) {
        if (!bad(i)) continue;
        const good = nb[i]!.filter((j) => !bad(j));
        if (good.length) col[i] = [0, 1, 2].map((c) => good.reduce((s, j) => s + col[j]![c]!, 0) / good.length);
      }
      const colours = doc.createAccessor().setType('VEC3').setArray(new Float32Array(col.flat()));
      p.setAttribute('COLOR_0', colours);
      p.setAttribute('TEXCOORD_0', null);
    }
    mat.setBaseColorTexture(null).setNormalTexture(null).setOcclusionTexture(null);
  }
}

/** Every vertex of a document, flat. */
function points(doc: Awaited<ReturnType<typeof io.readBinary>>): number[][] {
  const out: number[][] = [];
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
    const a = p.getAttribute('POSITION')!;
    for (let i = 0; i < a.getCount(); i++) out.push(a.getElement(i, [0, 0, 0]));
  }
  return out;
}

// Which way the bill points: the standing bird is tallest at its head, which (with the bill) reaches ahead of its feet.
// A coarse probe, upright (the scans stand +y up), finds the bill's tip against the feet's middle.
const probe = points(await io.readBinary(await importModel(raw, { tris: 20000, error: 0.05, tex: 64, length: 1, rx: 0, ry: 0, rz: 0, ground: true, join: true })));
const ys = probe.map((p) => p[1]!).sort((a, b) => a - b);
const top = ys[Math.floor(ys.length * 0.93)]!;
const low = ys[Math.floor(ys.length * 0.03)]!;
const mean = (sel: number[][]) => [sel.reduce((s, p) => s + p[0]!, 0) / sel.length, sel.reduce((s, p) => s + p[2]!, 0) / sel.length] as const;
const [fx, fz] = mean(probe.filter((p) => p[1]! <= low));
// The bill's tip: of the top tenth, the point reaching farthest out from over the feet.
const tip = probe.filter((p) => p[1]! >= top).reduce((a, p) => (Math.hypot(p[0]! - fx, p[2]! - fz) > Math.hypot(a[0]! - fx, a[2]! - fz) ? p : a));
const [hx, hz] = [tip[0]!, tip[2]!];
// Turning by ry about +y takes the head's offset (hx - fx, hz - fz) to -z.
const ry = (Math.atan2(hx - fx, hz - fz) * 180) / Math.PI + 180;
console.error(`bill bearing: turning ${ry.toFixed(0)}°`);

// `length` sets the longest side: the bird standing is taller than it is long, so that's its height.
const bytes = await importModel(raw, { tris: Number(budget), error: Number(error), tex: 1024, length: Number(height), rx: 0, ry, rz: 0, ground: true, join: true });
const doc = await io.readBinary(bytes);
// A dense scan's feathers are thousands of loose plates the edge-collapsing simplifier can't merge (the egret stalls at
// 24k of 1.2M): the rest of the way it's clustered on a grid instead.
const count = () => doc.getRoot().listMeshes().reduce((n, m) => n + m.listPrimitives().reduce((k, p) => k + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0);
if (count() > Number(budget) * 1.2) {
  await MeshoptSimplifier.ready;
  // Clustered to a few times the budget (welding the plates into one skin), then collapsed the rest of the way.
  await doc.transform(sloppySimplify(MeshoptSimplifier, (Number(budget) * 4) / count(), 0.05), weld());
  await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Number(budget) / count(), error: 0.05 }));
  relax(doc);
  smoothNormals(doc);
  await bakeColours(doc);
}
for (const m of doc.getRoot().listMaterials()) {
  m.setMetallicFactor(0);
  m.setMetallicRoughnessTexture(null);
  m.setRoughnessFactor(0.85);
}
// Centred over its feet (import-model centres the bounding box, which the bill and tail pull about).
const feet = points(doc).filter((p) => p[1]! < Number(height) * 0.04);
const [cx, cz] = mean(feet);
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
  const a = p.getAttribute('POSITION')!;
  for (let i = 0; i < a.getCount(); i++) {
    const v = a.getElement(i, [0, 0, 0]);
    a.setElement(i, [v[0]! - cx, v[1]!, v[2]! - cz]);
  }
}
await doc.transform(prune());
const out = await io.writeBinary(doc);
writeFileSync(output, out);
let tris = 0;
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? 0) / 3;
console.error(`${output}: ${tris} triangles, ${(out.byteLength / 1024).toFixed(0)} KB`);
