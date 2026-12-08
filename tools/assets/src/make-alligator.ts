/**
 * Sawgrass Island's alligator (assets/models/glades/alligator.glb), from "Mississippi Alligator (Animated, downloadable)"
 * by Andrey (Sketchfab f0cc55fd5e4448e6bbd2ee65b2f1ea66, CC BY 4.0; CREDITS.md). The source is a diorama: a river bank,
 * grass and the animal, 275k triangles, the gator rigged (65 joints) and lying with its tail swept round to one side.
 * Nothing is modelled or repainted. This:
 *
 * - keeps only the alligator's meshes;
 * - poses it on its own skeleton with the tail laid out straight behind (each tail joint turned about the vertical
 *   until its bone points straight back), and bakes that skin away;
 * - finds the lower jaw (every vertex mostly weighted to the jaw joint's chain) and gives the animal a small skeleton of
 *   its own (`neck`, `jaw` on its hinge, `tail1`..`tail4`, `legFL`..`legHR`) for the client to pose: the mouth opens by turning `jaw`
 *   about x, the tail sweeps by turning the tail joints about y;
 * - turns it nose to -z, scales it to 1 m long, centred, and reduces it to a triangle budget with 1024 px textures
 *   here, with the seams held, then import-model.ts).
 *
 *   tsx src/make-alligator.ts <model.glb> [out.glb] [tris=14000]  (the error bound stops it near 22k: below that the snout squares off)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { Logger, NodeIO, type Node, type Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { join, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { importModel } from './import-model';

const [input, output = 'assets/models/glades/alligator.glb', budget = '14000'] = process.argv.slice(2);
if (!input) throw new Error('usage: tsx src/make-alligator.ts <model.glb> [out.glb] [tris]');

type M4 = number[];
const mul = (a: M4, b: M4): M4 => {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!;
  return o;
};
type Q = [number, number, number, number];
const qmul = (a: Q, b: Q): Q => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qinv = (q: Q): Q => [-q[0], -q[1], -q[2], q[3]];
/** A world matrix's rotation as a quaternion (uniform scale divided out). */
function rotationOf(m: M4): Q {
  const s = Math.hypot(m[0]!, m[1]!, m[2]!);
  const [a, b, c, d, e, f, g, h, i] = [m[0]! / s, m[4]! / s, m[8]! / s, m[1]! / s, m[5]! / s, m[9]! / s, m[2]! / s, m[6]! / s, m[10]! / s];
  const t = a + e + i;
  if (t > 0) {
    const k = 0.5 / Math.sqrt(t + 1);
    return [(h - f) * k, (c - g) * k, (d - b) * k, 0.25 / k];
  }
  if (a > e && a > i) {
    const k = 2 * Math.sqrt(1 + a - e - i);
    return [0.25 * k, (b + d) / k, (c + g) / k, (h - f) / k];
  }
  if (e > i) {
    const k = 2 * Math.sqrt(1 + e - a - i);
    return [(b + d) / k, 0.25 * k, (f + h) / k, (c - g) / k];
  }
  const k = 2 * Math.sqrt(1 + i - a - e);
  return [(c + g) / k, (f + h) / k, 0.25 * k, (d - b) / k];
}

const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.WARN)).registerExtensions(ALL_EXTENSIONS);
const doc = await io.readBinary(readFileSync(input));
const root = doc.getRoot();
// The animal's skin is the one with the most joints (the bank's grass and water have skins of 4 and 51).
const skin = root.listSkins().reduce((a, s) => (s.listJoints().length > a.listJoints().length ? s : a));
const joints = skin.listJoints();
const named = (suffix: string): Node => {
  const j = joints.find((n) => n.getName().endsWith(suffix));
  if (!j) throw new Error(`no joint ending ${suffix}`);
  return j;
};
const pos = (n: Node): number[] => {
  const w = n.getWorldMatrix();
  return [w[12]!, w[13]!, w[14]!];
};
const children = (n: Node): Node[] => n.listChildren().filter((c) => joints.includes(c));

// The tail: from the pelvis joint, the chain that runs back (down -z in the source, the head is at +z).
const tail: Node[] = [named('_063')];
for (let next = children(tail[0]!); next.length; next = children(tail[tail.length - 1]!)) tail.push(next[0]!);
if (pos(tail[0]!)[2]! > pos(named('_0101'))[2]!) throw new Error('tail joint is ahead of the head');
// Laid straight: each bone, root first, turned about the vertical to point straight back (-z), its slope kept.
for (let k = 0; k + 1 < tail.length; k++) {
  const [a, b] = [pos(tail[k]!), pos(tail[k + 1]!)];
  const delta = Math.PI - Math.atan2(b[0]! - a[0]!, b[2]! - a[2]!);
  const half = delta / 2;
  const world: Q = [0, Math.sin(half), 0, Math.cos(half)];
  const parent = rotationOf(tail[k]!.getParentNode()!.getWorldMatrix() as unknown as M4);
  // local' = parent⁻¹ · turn · parent · local (turning about the joint's own origin keeps its place).
  const local = tail[k]!.getRotation() as Q;
  tail[k]!.setRotation(qmul(qmul(qmul(qinv(parent), world), parent), local));
}

// The lower jaw: the hinge joint and everything under it.
const hinge = named('_0102');
const jawJoints = new Set<Node>();
const collect = (n: Node): void => {
  jawJoints.add(n);
  for (const c of children(n)) collect(c);
};
collect(hinge);

// Bake the skin (linear blend, as a renderer would) at this pose, and split each primitive into body and jaw.
const ibm = skin.getInverseBindMatrices()!;
const jointMatrices = joints.map((j, i) => mul(j.getWorldMatrix() as unknown as M4, Array.from(ibm.getElement(i, new Array(16)))));
let jawMaterial: ReturnType<typeof doc.createMaterial> | null = null;
const transform = (m: M4, v: number[], w: number): number[] => [0, 1, 2].map((r) => m[r]! * v[0]! + m[4 + r]! * v[1]! + m[8 + r]! * v[2]! + m[12 + r]! * w);
const keep = new Set<Primitive>();
for (const node of root.listNodes()) {
  if (node.getSkin() !== skin) continue;
  const mesh = node.getMesh()!;
  for (const prim of mesh.listPrimitives()) {
    const P = prim.getAttribute('POSITION')!;
    const N = prim.getAttribute('NORMAL');
    const T = prim.getAttribute('TANGENT');
    const J = prim.getAttribute('JOINTS_0')!;
    const W = prim.getAttribute('WEIGHTS_0')!;
    const jaw = new Uint8Array(P.getCount());
    const [p, n, t, j, w] = [[0, 0, 0], [0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
    for (let i = 0; i < P.getCount(); i++) {
      P.getElement(i, p);
      J.getElement(i, j);
      W.getElement(i, w);
      const m = new Array<number>(16).fill(0);
      let onJaw = 0;
      for (let k = 0; k < 4; k++) {
        if (!w[k]) continue;
        const jm = jointMatrices[j[k]!]!;
        for (let e = 0; e < 16; e++) m[e]! += jm[e]! * w[k]!;
        if (jawJoints.has(joints[j[k]!]!)) onJaw += w[k]!;
      }
      jaw[i] = onJaw > 0.5 ? 1 : 0;
      P.setElement(i, transform(m, p, 1));
      if (N) {
        N.getElement(i, n);
        const q = transform(m, n, 0);
        const l = Math.hypot(q[0]!, q[1]!, q[2]!) || 1;
        N.setElement(i, q.map((x) => x / l));
      }
      if (T) {
        T.getElement(i, t);
        const q = transform(m, t, 0);
        const l = Math.hypot(q[0]!, q[1]!, q[2]!) || 1;
        T.setElement(i, [...q.map((x) => x / l), t[3]!]);
      }
    }
    // Tangents (rebuilt by the renderer) and the second UV set (a copy of the first, which the normal map read) split vertices
    // along every seam, which the reduction would then tear open: dropped, so the welded skin reduces as one surface.
    prim.setAttribute('JOINTS_0', null).setAttribute('WEIGHTS_0', null).setAttribute('TANGENT', null).setAttribute('TEXCOORD_1', null);
    // Triangles go with the jaw when most of their corners do.
    const index = prim.getIndices()!;
    const body: number[] = [];
    const lower: number[] = [];
    for (let i = 0; i < index.getCount(); i += 3) {
      const tri = [index.getScalar(i), index.getScalar(i + 1), index.getScalar(i + 2)];
      (jaw[tri[0]!]! + jaw[tri[1]!]! + jaw[tri[2]!]! >= 2 ? lower : body).push(...tri);
    }
    index.setArray(new Uint32Array(body));
    keep.add(prim);
    if (lower.length) {
      // (A hair different, or the import's dedup folds it back into the body's.)
      jawMaterial ??= prim.getMaterial()!.clone().setName('jaw').setEmissiveFactor([0.001, 0, 0]);
      const cut = prim.clone().setMaterial(jawMaterial);
      cut.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(lower)).setBuffer(index.getBuffer()));
      mesh.addPrimitive(cut);
      keep.add(cut);
    }
  }
  // Already posed in world space: the node's own transform and skin no longer apply.
  node.setSkin(null).setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  node.getParentNode()?.removeChild(node);
  root.listScenes()[0]!.addChild(node);
}
// The source scan packs 0.68 metalness into its MR map: hide is not metal, and the swamp's sky lit it blue. Its grey
// hide is warmed and darkened towards a wild American alligator's olive black.
for (const m of root.listMaterials()) {
  m.getNormalTextureInfo()?.setTexCoord(0);
  m.setMetallicFactor(0);
  m.setBaseColorFactor([0.72, 0.74, 0.56, 1]);
}
// Everything else (the bank, grass, water, the animation) goes.
for (const node of root.listNodes()) if (node.getMesh() && !node.getMesh()!.listPrimitives().some((p) => keep.has(p))) node.setMesh(null).setSkin(null);
for (const a of root.listAnimations()) a.dispose();
for (const s of root.listSkins()) s.dispose();
for (const scene of root.listScenes()) for (const c of scene.listChildren()) if (!c.getMesh() && !c.listChildren().length) c.dispose();
await doc.transform(prune(), weld(), join({ keepMeshes: false, keepNamed: false }));
// Reduced here, with the UV seams' borders held (left free, the import's pass flattened the snout to a wedge and
// scattered the teeth). The jaw is a primitive of its own, so the mouth's edge is a border too and stays closed.
await MeshoptSimplifier.ready;
let count = 0;
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) count += p.getIndices()!.getCount() / 3;
await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Number(budget) / count, error: 0.002, lockBorder: true }));
if (process.env.MID) writeFileSync(process.env.MID, await io.writeBinary(doc));
// Oriented, scaled and reduced; the jaw keeps its own primitive (its own material).
const bytes = await importModel(await io.writeBinary(doc), { tris: 1e9, error: 0, tex: 1024, length: 1, rx: 0, ry: 180, rz: 0, ground: false, join: true });
await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io2 = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const out = await io2.readBinary(bytes);
const r = out.getRoot();
// A skeleton of its own, for the client to pose: a neck, the lower jaw on its hinge, and four joints down the tail
// (the source's 65 named in Cyrillic aren't worth keeping), and one at each leg's shoulder or hip. Vertices are weighted
// by how far along the body they lie, the jaw's wholly to the jaw, and the legs to their own joints (and the trunk) so
// they fold at the shoulder rather than swing with the neck or the tail.
const host = r.listNodes().find((n) => n.getMesh()?.listPrimitives().some((p) => p.getMaterial()?.getName() === 'jaw'));
if (!host) throw new Error('no jaw primitive survived');
const prims = host.getMesh()!.listPrimitives();
const jawPrim = prims.find((p) => p.getMaterial()?.getName() === 'jaw')!;
const bodyMaterial = prims.find((p) => p !== jawPrim)!.getMaterial();
const J = jawPrim.getAttribute('POSITION')!;
const [jmin, jmax] = [J.getMin([0, 0, 0]), J.getMax([0, 0, 0])];
// The hinge: the top of the jaw's back end (the nose is -z, so its largest z).
const hingeAt: [number, number, number] = [(jmin[0]! + jmax[0]!) / 2, jmax[1]!, jmax[2]! - (jmax[2]! - jmin[2]!) * 0.06];
/** The body's middle height at z (the mean of the vertices within 2 cm of it), for the spine's joints. */
const spineY = (z: number): number => {
  let sum = 0;
  let n = 0;
  const v = [0, 0, 0];
  for (const p of prims) {
    const a = p.getAttribute('POSITION')!;
    for (let i = 0; i < a.getCount(); i++) {
      a.getElement(i, v);
      if (Math.abs(v[2]! - z) < 0.02 && Math.abs(v[0]!) < 0.05) { sum += v[1]!; n++; }
    }
  }
  return n ? sum / n : 0;
};
/**
 * Where the legs are (measured on the reduced model: the trunk is about 0.07 wide each side, the splayed feet reach
 * 0.10-0.12): the front pair between z -0.34 and -0.18, the hind pair between -0.10 and 0.04. A vertex further out than
 * `root` blends onto its leg's joint over `blend`, so the leg folds at the shoulder and the flank stays put.
 */
const LEGS = { front: { z: -0.27, z0: -0.345, z1: -0.175 }, hind: { z: -0.035, z0: -0.105, z1: 0.045 }, root: 0.058, blend: 0.02 } as const;
const JOINTS = [
  { name: 'root', z: 0.0, parent: -1 },
  { name: 'neck', z: -0.2, parent: 0 },
  { name: 'jaw', z: hingeAt[2], parent: 1 },
  { name: 'tail1', z: 0.13, parent: 0 },
  { name: 'tail2', z: 0.22, parent: 3 },
  { name: 'tail3', z: 0.31, parent: 4 },
  { name: 'tail4', z: 0.4, parent: 5 },
  // The legs, from the shoulders and hips (on the trunk's flank, at its middle height): the client tucks them flat
  // along the body as it swims and rolls, as a real one does.
  { name: 'legFL', z: LEGS.front.z, parent: 0 },
  { name: 'legFR', z: LEGS.front.z, parent: 0 },
  { name: 'legHL', z: LEGS.hind.z, parent: 0 },
  { name: 'legHR', z: LEGS.hind.z, parent: 0 },
] as const;
/** Which side a leg joint is on (-1 left, +1 right), or 0 for the spine's. */
const legSide = (name: string): number => (name.startsWith('leg') ? (name.endsWith('L') ? -1 : 1) : 0);
const at = JOINTS.map((j) => (j.name === 'jaw' ? hingeAt : ([legSide(j.name) * LEGS.root, spineY(j.z), j.z] as [number, number, number])));
const nodes = JOINTS.map((j) => out.createNode(j.name));
JOINTS.forEach((j, k) => {
  const p = j.parent >= 0 ? at[j.parent]! : [0, 0, 0];
  nodes[k]!.setTranslation([at[k]![0] - p[0]!, at[k]![1] - p[1]!, at[k]![2] - p[2]!]);
  if (j.parent >= 0) nodes[j.parent]!.addChild(nodes[k]!);
});
const scene = r.listScenes()[0]!;
scene.addChild(nodes[0]!);
const skinOut = out.createSkin('alligator').setSkeleton(nodes[0]!);
const ibmOut: number[] = [];
JOINTS.forEach((_, k) => {
  skinOut.addJoint(nodes[k]!);
  ibmOut.push(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -at[k]![0], -at[k]![1], -at[k]![2], 1);
});
const buffer = r.listBuffers()[0]!;
skinOut.setInverseBindMatrices(out.createAccessor('ibmOut').setType('MAT4').setArray(new Float32Array(ibmOut)).setBuffer(buffer));
// Along the body (z), which joints hold a vertex: between two knots it blends from one to the next.
const KNOTS: readonly (readonly [number, number])[] = [[-1, 1], [-0.24, 1], [-0.14, 0], [0.08, 0], [0.15, 3], [0.24, 4], [0.33, 5], [0.42, 6], [1, 6]];
const v = [0, 0, 0];
for (const p of prims) {
  const a = p.getAttribute('POSITION')!;
  const joints = new Uint8Array(a.getCount() * 4);
  const weights = new Float32Array(a.getCount() * 4);
  for (let i = 0; i < a.getCount(); i++) {
    a.getElement(i, v);
    let j0: number;
    let j1: number;
    let t = 0;
    if (p === jawPrim) j0 = j1 = 2;
    else {
      const k = KNOTS.findIndex((knot, n) => n + 1 < KNOTS.length && v[2]! >= knot[0] && v[2]! < KNOTS[n + 1]![0]);
      const [a0, a1] = [KNOTS[Math.max(0, k)]!, KNOTS[Math.max(0, k) + 1]!];
      [j0, j1] = [a0[1], a1[1]];
      t = Math.min(1, Math.max(0, (v[2]! - a0[0]) / (a1[0] - a0[0])));
    }
    // Out past the flank by a shoulder or hip: onto that leg (fully once `blend` further out), the rest on the trunk.
    const front = v[2]! > LEGS.front.z0 && v[2]! < LEGS.front.z1;
    const hind = v[2]! > LEGS.hind.z0 && v[2]! < LEGS.hind.z1;
    const spread = p === jawPrim ? 0 : Math.min(1, Math.max(0, (Math.abs(v[0]!) - LEGS.root) / LEGS.blend));
    if ((front || hind) && spread > 0) {
      const leg = 7 + (hind ? 2 : 0) + (v[0]! > 0 ? 1 : 0);
      // The trunk's share stays on the root (a leg doesn't swing with the neck or the tail).
      joints.set([0, leg, 0, 0], i * 4);
      weights.set([1 - spread, spread, 0, 0], i * 4);
      continue;
    }
    joints.set([j0, j1, 0, 0], i * 4);
    weights.set(j0 === j1 ? [1, 0, 0, 0] : [1 - t, t, 0, 0], i * 4);
  }
  p.setAttribute('JOINTS_0', out.createAccessor().setType('VEC4').setArray(joints).setBuffer(buffer));
  p.setAttribute('WEIGHTS_0', out.createAccessor().setType('VEC4').setArray(weights).setBuffer(buffer));
  // The jaw's own material was only a marker: one skin for the whole animal.
  p.setMaterial(bodyMaterial);
}
host.setSkin(skinOut);
await out.transform(join({ keepMeshes: false, keepNamed: false }), prune());
let tris = 0;
for (const m of r.listMeshes()) for (const p of m.listPrimitives()) tris += (p.getIndices()?.getCount() ?? 0) / 3;
console.log(`alligator: ${tris} triangles, hinge at ${hingeAt.map((x) => x.toFixed(3)).join(', ')}`);
writeFileSync(output, await io2.writeBinary(out));
