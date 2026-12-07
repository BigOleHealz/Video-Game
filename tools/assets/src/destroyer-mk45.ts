/**
 * Cuts the destroyer's 5-inch Mk 45 (gunhouse and barrel) out of `assets/models/destroyer.glb` into a model of its own,
 * `assets/models/destroyer-mk45.glb`, in the same frame (keel at y 0, bow to -Z), so the client hangs the full-detail gun
 * on every LOD of her hull. Her simplified LODs (Low always draws LOD1) cut the barrel, a 20 cm tube five metres long, to
 * a handful of triangles or none: from her helm or the gunner's seat she had a gunhouse with no gun.
 *
 * The boxes are the gun parts' boxes in packages/client/src/warship-parts.ts (DESTROYER_PARTS, MK45_*); a triangle is
 * kept when it lies wholly inside one and is the gun's own material. The hull model keeps its copy: the client carves it out of each LOD as before and
 * swaps in this one.
 *
 *   tsx src/destroyer-mk45.ts
 */
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { compactPrimitive, prune } from '@gltf-transform/functions';

const ROOT = new URL('../../../', import.meta.url).pathname;
const SOURCE = join(ROOT, 'assets/models/destroyer.glb');
const OUT = join(ROOT, 'assets/models/destroyer-mk45.glb');

const KEEL = 9.4;
/** The Mk 45's material in the model (its mk_45_mod_4 texture; destroyer-source.ts). */
export const GUN_MATERIAL = 'Mat_1';
type Box = readonly [readonly [number, number, number], readonly [number, number, number]];
/** Barrel and gunhouse (warship-parts.ts), in the model's frame. */
export const MK45_BOXES: readonly Box[] = [
  [[-0.75, 9.0 + KEEL, -53.6], [0.05, 10.8 + KEEL, -47.8]],
  [[-2.0, 7.25 + KEEL, -48.1], [1.3, 10.6 + KEEL, -44.0]],
];

const inBox = (p: readonly number[], [lo, hi]: Box): boolean => p.every((v, k) => v >= lo[k]! && v <= hi[k]!);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(SOURCE);
let kept = 0;
for (const node of doc.getRoot().listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const m = node.getWorldMatrix();
  const world = (v: number[]): number[] => [0, 1, 2].map((k) => m[k]! * v[0]! + m[4 + k]! * v[1]! + m[8 + k]! * v[2]! + m[12 + k]!);
  for (const prim of mesh.listPrimitives()) {
    // Only the gun's own material: the few hull-material triangles in the boxes (its deck ring) stay with each LOD.
    if (prim.getMaterial()?.getName() !== GUN_MATERIAL) {
      mesh.removePrimitive(prim);
      continue;
    }
    const pos = prim.getAttribute('POSITION')!;
    const idx = prim.getIndices();
    const n = idx ? idx.getCount() : pos.getCount();
    const out: number[] = [];
    const v = [0, 0, 0];
    for (let t = 0; t < n; t += 3) {
      const tri = [0, 1, 2].map((k) => (idx ? idx.getScalar(t + k) : t + k));
      const corners = tri.map((i) => world(pos.getElement(i, v)));
      if (MK45_BOXES.some((box) => corners.every((c) => inBox(c, box)))) out.push(...tri);
    }
    if (!out.length) {
      mesh.removePrimitive(prim);
      prim.dispose();
      continue;
    }
    kept += out.length / 3;
    const indices = doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(out)).setBuffer(pos.getBuffer());
    prim.setIndices(indices);
    compactPrimitive(prim);
  }
  if (!mesh.listPrimitives().length) {
    node.setMesh(null);
    mesh.dispose();
  }
}
await doc.transform(prune());
await io.write(OUT, doc);
console.log(`destroyer-mk45.glb: ${kept} triangles`);
