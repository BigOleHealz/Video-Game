/**
 * One-off: builds the deep-sea giants' bodies from CC BY sculpts on Sketchfab (credits in assets/models/*-credits.txt
 * and CREDITS.md). The sperm whale keeps only its shape, its skin shaded in game (packages/client/src/sea-life/whales.ts), like
 * the whale shark's (make-whale-shark.ts, whose bakes this repeats).
 *
 * - humpback: "High-Poly Humbpack Whale" by K9239. Its painted skin is kept (colour and normal maps: the throat's
 *   pleats, the knobbed flippers, the head's tubercles), with its barnacle clusters thinned; its body, sculpted
 *   mid-stroke with the tail bent down, is straightened behind the flippers so the game can flex it.
 * - sperm-whale: "Sperm Whale" by amongusgamer (Bluh), a wrinkled-skin sculpt.
 * (The giant squid used to be built here too, with its arms stretched out; it's now built in game with posable arms,
 * packages/client/src/sea-life/giant-squid.ts. The squid options below are left for reference.)
 *
 * Each comes out nose (the squid: mantle tip) to -Z, 1 unit long, centred on its bounds, reduced to a triangle budget,
 * with smooth normals and four numbers per vertex in COLOR_0 for the shader:
 *
 * - R: ambient occlusion (1 open .. 0 shut in);
 * - G: the angle round the body from the back (0) to the belly (1);
 * - B: whales: how much of a fin it is, halved (0..0.5), plus 1 on an eye; squid: how far out along the arms (0 on the
 *   mantle and head .. 1 at the tips);
 * - A: whales: whether that fin is a flipper (pectoral); squid: how much of the mantle's fin it is, halved, plus 1 on an eye.
 *
 *   tsx src/make-whale.ts <humpback|sperm-whale> <source.glb> [tris]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, simplify, simplifyPrimitive, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { importModel } from './import-model';

interface Species {
  rx: number;
  ry: number;
  tris: number;
  /** Materials dropped from the source. */
  drop: string[];
  /** Materials whose vertices are eyes. */
  eyes: string[];
  /** Straighten the spine (the centre line of the side view) to a level line. */
  straighten: boolean;
  /**
   * Keep the source's painted skin: its texture coordinates, colour map and normal map (the throat's pleats, the
   * flippers' knobs) come through at `texSize`, and the shader draws on top of them instead of painting from scratch.
   */
  keepSkin?: { texSize: number; /** Triangle share kept of these materials' primitives (small parts: barnacles). */ thin: Record<string, number> };
  /** Squid: the arms (past `armsFrom`, a share of the length from the mantle tip) are drawn out by `stretch`. */
  armsFrom?: number;
  stretch?: number;
}

const SPECIES: Record<string, Species> = {
  humpback: { rx: 0, ry: -90, tris: 22000, drop: [], eyes: ['eye_mat'], straighten: true, keepSkin: { texSize: 1024, thin: { hujitubo1: 0.3 } } },
  'sperm-whale': { rx: 0, ry: 180, tris: 9000, drop: [], eyes: ['Material.003', 'Material.004'], straighten: false },
};

const [kind, source, trisArg] = process.argv.slice(2);
const spec = SPECIES[kind ?? ''];
if (!spec || !source) throw new Error('usage: make-whale.ts <humpback|sperm-whale> <source.glb> [tris]');
const tris = Number(trisArg ?? spec.tris);
const out = resolve(import.meta.dirname, `../../../assets/models/${kind}.glb`);
const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

await MeshoptSimplifier.ready;
const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.WARN)).registerExtensions(ALL_EXTENSIONS);
const doc = await io.readBinary(await importModel(readFileSync(source), { tris: 1e9, error: 0, tex: spec.keepSkin?.texSize ?? 64, length: 1, rx: spec.rx, ry: spec.ry, rz: 0, ground: false, join: true, drop: spec.drop }));
const root = doc.getRoot();
// Which primitives are eyes, by their material, before the materials go.
const eyePrims = new Set(root.listMeshes().flatMap((m) => m.listPrimitives()).filter((p) => spec.eyes.includes(p.getMaterial()?.getName() ?? '')));
const skin = spec.keepSkin;
// The source's skin maps (every material shares one atlas), kept before the materials go.
const skinMaps = skin ? root.listMaterials().find((m) => m.getBaseColorTexture()) : undefined;
const baseImage = skinMaps?.getBaseColorTexture();
const normalImage = skinMaps?.getNormalTexture();
const keep = new Set(skin ? ['POSITION', 'TEXCOORD_0'] : ['POSITION']);
for (const mesh of root.listMeshes()) for (const prim of mesh.listPrimitives()) for (const s of prim.listSemantics()) if (!keep.has(s)) prim.setAttribute(s, null);
await doc.transform(weld(), dedup());
const before = root.listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + p.getIndices()!.getCount() / 3, 0);
if (skin) {
  // The body to the budget (less what the thinned small parts keep), each small part by its own share.
  const prims = root.listMeshes().flatMap((m) => m.listPrimitives());
  const share = (p: (typeof prims)[number]): number | undefined => skin.thin[p.getMaterial()?.getName() ?? ''];
  const count = (p: (typeof prims)[number]): number => p.getIndices()!.getCount() / 3;
  const small = prims.filter((p) => share(p) !== undefined && !eyePrims.has(p)).reduce((n, p) => n + count(p) * share(p)!, 0);
  const bodyTris = prims.filter((p) => share(p) === undefined && !eyePrims.has(p)).reduce((n, p) => n + count(p), 0);
  const ratio = Math.min(1, Math.max(0.05, (tris - small) / bodyTris));
  for (const p of prims) {
    if (eyePrims.has(p)) continue;
    simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: share(p) ?? ratio, error: share(p) !== undefined ? 0.01 : 0.002, lockBorder: true });
  }
} else await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, tris / before), error: 0.004 }));

// Merge every primitive into one, flagging the eyes' vertices (the node transforms are already baked by importModel).
const posList: number[] = [];
const idxList: number[] = [];
const eyeList: number[] = [];
const uvList: number[] = [];
for (const node of root.listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const m = node.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const p = prim.getAttribute('POSITION')!;
    const uv = prim.getAttribute('TEXCOORD_0');
    const base = posList.length / 3;
    const v = [0, 0, 0];
    const w = [0, 0];
    for (let i = 0; i < p.getCount(); i++) {
      p.getElement(i, v);
      if (skin) {
        if (uv) uv.getElement(i, w);
        uvList.push(uv ? w[0]! : 0, uv ? w[1]! : 0);
      }
      posList.push(m[0]! * v[0]! + m[4]! * v[1]! + m[8]! * v[2]! + m[12]!, m[1]! * v[0]! + m[5]! * v[1]! + m[9]! * v[2]! + m[13]!, m[2]! * v[0]! + m[6]! * v[1]! + m[10]! * v[2]! + m[14]!);
      eyeList.push(eyePrims.has(prim) ? 1 : 0);
    }
    const ix = prim.getIndices()!.getArray()!;
    for (let i = 0; i < ix.length; i++) idxList.push(ix[i]! + base);
  }
}
const pos = new Float32Array(posList);
const idx = new Uint32Array(idxList);
const eye = new Float32Array(eyeList);
const uvs = new Float32Array(uvList);
const nv = pos.length / 3;
const nt = idx.length / 3;
console.log(`${before} → ${nt} triangles, ${nv} vertices, ${eye.filter((e) => e > 0).length} eye vertices`);

function normalise(): void {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < nv; i++) for (let a = 0; a < 3; a++) { min[a] = Math.min(min[a]!, pos[i * 3 + a]!); max[a] = Math.max(max[a]!, pos[i * 3 + a]!); }
  const k = 1 / (max[2]! - min[2]!);
  for (let i = 0; i < nv; i++) for (let a = 0; a < 3; a++) pos[i * 3 + a] = (pos[i * 3 + a]! - (min[a]! + max[a]!) / 2) * k;
  console.log(`size ${((max[0]! - min[0]!) * k).toFixed(3)} x ${((max[1]! - min[1]!) * k).toFixed(3)} x 1`);
}
normalise();

/** The side view's centre line: per bin along z, the middle of the body's height (only near the midline, so flippers and arms don't pull it), smoothed. */
function centreLine(bins: number, halfWidth: number, passes: number): Float32Array {
  const lo = new Float32Array(bins).fill(Infinity);
  const hi = new Float32Array(bins).fill(-Infinity);
  for (let i = 0; i < nv; i++) {
    if (Math.abs(pos[i * 3]!) > halfWidth || eye[i]) continue;
    const b = Math.max(0, Math.min(bins - 1, Math.floor((pos[i * 3 + 2]! + 0.5) * bins)));
    lo[b] = Math.min(lo[b]!, pos[i * 3 + 1]!);
    hi[b] = Math.max(hi[b]!, pos[i * 3 + 1]!);
  }
  let c = new Float32Array(bins);
  for (let b = 0; b < bins; b++) c[b] = Number.isFinite(lo[b]!) ? (lo[b]! + hi[b]!) / 2 : NaN;
  // Fill gaps from neighbours.
  for (let b = 0; b < bins; b++) if (Number.isNaN(c[b]!)) c[b] = b > 0 ? c[b - 1]! : 0;
  for (let pass = 0; pass < passes; pass++) {
    const n = new Float32Array(bins);
    for (let b = 0; b < bins; b++) n[b] = (c[Math.max(0, b - 1)]! + c[b]! * 2 + c[Math.min(bins - 1, b + 1)]!) / 4;
    c = n;
  }
  return c;
}

// Straighten: each point is moved from the bent spine to a level one, keeping its distance along the spine and its
// offset square to it.
if (spec.straighten) {
  const BINS = 48;
  const c = centreLine(BINS, spec.armsFrom ? 0.08 : 0.05, 6);
  // Whales: the flippers hang far below the spine, and bent with it they'd shear flat like sheets. So the front, as
  // far back as the flippers reach, is held rigid and only the body behind is straightened, along a smooth fitted curve
  // (level where it leaves the front, a cubic behind) with each point moved from its nearest point on that curve:
  // the binned line's kinks fold the skin into dents.
  if (!spec.armsFrom) {
    let reach = -0.5;
    for (let i = 0; i < nv; i++) if (Math.abs(pos[i * 3]!) > 0.08 && pos[i * 3 + 2]! < 0.3) reach = Math.max(reach, pos[i * 3 + 2]!);
    const zh = reach + 0.03;
    const binZ = (b: number): number => (b + 0.5) / BINS - 0.5;
    // Least squares for y = c0 + a u² + b u³ (u = z - zh) over the bins behind zh, c0 the line where it leaves the front.
    const h = Math.max(0, Math.min(BINS - 1, Math.round((zh + 0.5) * BINS - 0.5)));
    const c0 = c[h]!;
    let s22 = 0, s23 = 0, s33 = 0, r2 = 0, r3 = 0;
    for (let b = h; b < BINS; b++) {
      const u = binZ(b) - zh;
      if (u <= 0) continue;
      const u2 = u * u, u3 = u2 * u, r = c[b]! - c0;
      s22 += u2 * u2; s23 += u2 * u3; s33 += u3 * u3; r2 += r * u2; r3 += r * u3;
    }
    const det = s22 * s33 - s23 * s23;
    const qa = det ? (r2 * s33 - r3 * s23) / det : 0;
    const qb = det ? (s22 * r3 - s23 * r2) / det : 0;
    const curve = (z: number): number => { const u = Math.max(0, z - zh); return c0 + qa * u * u + qb * u * u * u; };
    const slopeAt = (z: number): number => { const u = Math.max(0, z - zh); return 2 * qa * u + 3 * qb * u * u; };
    // Arc length from zh along the curve, tabulated.
    const STEPS = 400;
    const arc = new Float32Array(STEPS + 1);
    for (let k = 0; k < STEPS; k++) {
      const za = zh + (k + 0.5) * (0.5 - zh + 0.05) / STEPS;
      arc[k + 1] = arc[k]! + Math.hypot(1, slopeAt(za)) * (0.5 - zh + 0.05) / STEPS;
    }
    const arcAt = (z: number): number => {
      const f = Math.max(0, Math.min(STEPS - 1e-3, ((z - zh) / (0.5 - zh + 0.05)) * STEPS));
      const k = Math.floor(f);
      return arc[k]! + (arc[k + 1]! - arc[k]!) * (f - k);
    };
    if (process.env.WHALE_DEBUG) console.log(`flippers reach z ${reach.toFixed(3)}; curve behind ${zh.toFixed(3)}: ${c0.toFixed(3)} + ${qa.toFixed(3)}u² + ${qb.toFixed(3)}u³`);
    for (let i = 0; i < nv; i++) {
      const z = pos[i * 3 + 2]!;
      const y = pos[i * 3 + 1]!;
      if (z <= zh) { pos[i * 3 + 1] = y - c0; continue; }
      // The nearest point on the curve: Newton on (P - C(t)) . C'(t) = 0.
      let t = z;
      for (let it = 0; it < 8; it++) {
        const m = slopeAt(t);
        const u = Math.max(0, t - zh);
        const m2 = 2 * qa + 6 * qb * u;
        const g = (z - t) + (y - curve(t)) * m;
        const dg = -1 - m * m + (y - curve(t)) * m2;
        t = Math.max(zh, t - g / dg);
      }
      const m = slopeAt(t);
      const len = Math.hypot(1, m);
      // Signed distance along the curve's normal (up is positive).
      const off = ((y - curve(t)) - m * (z - t)) / len;
      const along = arcAt(t) + ((z - t) + m * (y - curve(t))) / len;
      pos[i * 3 + 2] = zh + along;
      pos[i * 3 + 1] = off;
    }
  } else {
  // For the squid only the mantle (and head) set the line; past them the arms follow the last of it.
  const last = spec.armsFrom ? Math.floor(spec.armsFrom * BINS) : BINS - 1;
  for (let b = last + 1; b < BINS; b++) c[b] = c[last]! + (c[last]! - c[last - 1]!) * (b - last);
  const dz = 1 / BINS;
  const s = new Float32Array(BINS + 1);
  for (let b = 0; b < BINS; b++) {
    const d = (c[Math.min(BINS - 1, b + 1)]! - c[Math.max(0, b - 1)]!) / (b === 0 || b === BINS - 1 ? 1 : 2);
    s[b + 1] = s[b]! + Math.hypot(dz, d);
  }
  for (let i = 0; i < nv; i++) {
    const z = pos[i * 3 + 2]!;
    const f = Math.max(0, Math.min(BINS - 1.001, (z + 0.5) * BINS - 0.5));
    const b = Math.floor(f);
    const u = f - b;
    const cy = c[b]! * (1 - u) + c[b + 1]! * u;
    const slope = (c[b + 1]! - c[b]!) / dz;
    const th = Math.atan(slope);
    const off = pos[i * 3 + 1]! - cy;
    const along = s[b]! + (s[b + 1]! - s[b]!) * u;
    pos[i * 3 + 2] = along - off * Math.sin(th);
    pos[i * 3 + 1] = off * Math.cos(th);
  }
  }
}

// Squid: draw the arms out behind the head, more so the further out they are, and pull them in towards the axis a
// little so they trail rather than sprawl.
if (spec.armsFrom && spec.stretch) {
  const z0 = spec.armsFrom - 0.5;
  // The arms' root: the middle of the section where they leave the head.
  let rx = 0, ry = 0, rn = 0;
  for (let i = 0; i < nv; i++) if (Math.abs(pos[i * 3 + 2]! - z0) < 0.02) { rx += pos[i * 3]!; ry += pos[i * 3 + 1]!; rn++; }
  rx /= rn || 1;
  ry /= rn || 1;
  for (let i = 0; i < nv; i++) {
    const z = pos[i * 3 + 2]!;
    if (z <= z0) continue;
    const d = z - z0;
    pos[i * 3 + 2] = z0 + d * spec.stretch;
    const pull = 1 - 0.55 * smooth(0, 0.2, d);
    pos[i * 3] = rx + (pos[i * 3]! - rx) * pull;
    pos[i * 3 + 1] = ry + (pos[i * 3 + 1]! - ry) * pull;
  }
}
normalise();

// Smooth normals, area weighted.
const normal = new Float32Array(nv * 3);
for (let i = 0; i < idx.length; i += 3) {
  const [a, b, c] = [idx[i]! * 3, idx[i + 1]! * 3, idx[i + 2]! * 3];
  const e1 = [pos[b]! - pos[a]!, pos[b + 1]! - pos[a + 1]!, pos[b + 2]! - pos[a + 2]!];
  const e2 = [pos[c]! - pos[a]!, pos[c + 1]! - pos[a + 1]!, pos[c + 2]! - pos[a + 2]!];
  const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
  for (const v of [a, b, c]) for (let k = 0; k < 3; k++) normal[v + k]! += n[k]!;
}
// Vertices split only by a texture seam share one position: give them one normal, or the seam shows as a crease.
{
  const key = (i: number): string => `${pos[i * 3]!.toFixed(6)},${pos[i * 3 + 1]!.toFixed(6)},${pos[i * 3 + 2]!.toFixed(6)}`;
  const groups = new Map<string, number[]>();
  for (let i = 0; i < nv; i++) {
    const k = key(i);
    const g = groups.get(k);
    if (g) g.push(i);
    else groups.set(k, [i]);
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const sum = [0, 0, 0];
    for (const i of g) for (let k = 0; k < 3; k++) sum[k]! += normal[i * 3 + k]!;
    for (const i of g) for (let k = 0; k < 3; k++) normal[i * 3 + k] = sum[k]!;
  }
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

// Thickness: straight in through the skin to the far side. A fin is thin, the body thick.
const thick = new Float32Array(nv);
for (let i = 0; i < nv; i++) thick[i] = cast(P(i), N(i).map((x) => -x), 0.2, i);
const squid = !!spec.armsFrom;
const fin = new Float32Array(nv);
for (let i = 0; i < nv; i++) {
  if (eye[i]) continue;
  const z = pos[i * 3 + 2]!;
  // Whales: thin parts behind the head (flippers, dorsal, flukes). Squid: the mantle's fins at its tip.
  fin[i] = squid ? (1 - smooth(0.01, 0.025, thick[i]!)) * (1 - smooth(-0.3, -0.25, z)) : (1 - smooth(0.012, 0.03, thick[i]!)) * smooth(-0.32, -0.25, z);
}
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

const BINS = 64;
const bin = (z: number): number => Math.max(0, Math.min(BINS - 1, Math.floor((z + 0.5) * BINS)));
const centre = centreLine(BINS, squid ? 0.06 : 0.04, 3);

// Ambient occlusion: cosine-weighted rays over the hemisphere, near hits only.
const RAYS = 48;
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
const armZ = (spec.armsFrom ?? 1) - 0.5;
let armMax = 0;
for (let i = 0; i < nv; i++) armMax = Math.max(armMax, pos[i * 3 + 2]!);
for (let i = 0; i < nv; i++) {
  const [x, y, z] = P(i) as [number, number, number];
  const ang = Math.atan2(Math.abs(x), y - centre[bin(z)]!) / Math.PI;
  if (squid) {
    const arm = smooth(0, 1, (z - armZ) / (armMax - armZ));
    colour.set([ao[i]!, ang, Math.max(0, Math.min(1, arm)), fin[i]! * 0.5 + eye[i]!], i * 4);
  } else {
    const pect = fin[i]! * smooth(0.04, 0.07, Math.abs(x)) * (y < centre[bin(z)]! + 0.02 ? 1 : 0) * (z < 0.1 ? 1 : 0);
    colour.set([ao[i]!, ang, fin[i]! * 0.5 + eye[i]!, pect], i * 4);
  }
}

// One fresh primitive in a fresh document.
const outDoc = new (await import('@gltf-transform/core')).Document();
const buffer = outDoc.createBuffer();
const prim = outDoc
  .createPrimitive()
  .setAttribute('POSITION', outDoc.createAccessor().setType('VEC3').setArray(pos).setBuffer(buffer))
  .setAttribute('NORMAL', outDoc.createAccessor().setType('VEC3').setArray(normal).setBuffer(buffer))
  .setAttribute('COLOR_0', outDoc.createAccessor().setType('VEC4').setArray(colour).setBuffer(buffer))
  .setIndices(outDoc.createAccessor().setType('SCALAR').setArray(nv < 65535 ? new Uint16Array(idx) : idx).setBuffer(buffer))
  .setMaterial(outDoc.createMaterial(`${kind}-skin`).setRoughnessFactor(0.55).setMetallicFactor(0).setBaseColorFactor(skin ? [1, 1, 1, 1] : [0.2, 0.22, 0.24, 1]));
if (skin) {
  prim.setAttribute('TEXCOORD_0', outDoc.createAccessor().setType('VEC2').setArray(uvs).setBuffer(buffer));
  // Only the colour and normal maps: the source's packed metal/roughness map is fully metallic in blue (a sky-blue
  // sheen if a factor ever let it through), and the game sets its own roughness.
  const copy = (t: typeof baseImage, name: string) => t && outDoc.createTexture(name).setImage(t.getImage()!).setMimeType(t.getMimeType());
  const mat = prim.getMaterial()!;
  const base = copy(baseImage, `${kind}-colour`);
  const nrm = copy(normalImage, `${kind}-normal`);
  if (base) mat.setBaseColorTexture(base);
  if (nrm) mat.setNormalTexture(nrm);
}
const mesh = outDoc.createMesh(kind).addPrimitive(prim);
outDoc.createScene(kind).addChild(outDoc.createNode(kind).setMesh(mesh));
await outDoc.transform(prune());
const stats = (a: Float32Array): string => `${Math.min(...a).toFixed(3)}..${Math.max(...a).toFixed(3)}`;
// Where the eyes are (one side), for reference.
let ex = 0, ey = 0, ez = 0, en = 0;
for (let i = 0; i < nv; i++) if (eye[i] && pos[i * 3]! > 0) { ex += pos[i * 3]!; ey += pos[i * 3 + 1]!; ez += pos[i * 3 + 2]!; en++; }
console.log(`thickness ${stats(thick)}, fin verts ${fin.filter((f) => f > 0.5).length}, ao ${stats(ao)}, eye at ${(ex / en).toFixed(4)}, ${(ey / en).toFixed(4)}, ${(ez / en).toFixed(4)}`);
writeFileSync(out, await io.writeBinary(outDoc));
console.log(`wrote ${out}`);
