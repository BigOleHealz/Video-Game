/**
 * Two fixes to `assets/models/destroyer.glb` from issue #933, both leaving the geometry where it is.
 *
 * 1. Puts the destroyer's full-size textures back. The Sketchfab glb that `assets/models/destroyer.glb`
 * was imported from carries every texture downscaled to 1024 px; the model's source archive (hrd4588's DDG-125,
 * CC BY, "Download > Source") has them at 2048. This swaps each material's base colour for its 2048 source,
 * leaving the geometry alone (the deck height field, the carved gun parts and the LOD build all keep working).
 * The asset build still sizes them per LOD (2048 near, 1024 at LOD1) and turns them into KTX2 where that pays.
 *
 *    The glb holds its images flipped vertically (the importer's convention for this model), so the sources are too.
 *
 * 2. Splits her thin geometry (rails, stanchions, rigging, aerials: triangles under THIN_HEIGHT across and over
 *    THIN_LENGTH long, and loose pieces under THIN_PIECE wide) into nodes of their own named `thin-<material>`. From a hundred metres those are a pixel or less
 *    wide and alias into a dotted white fringe round her outline (the hull's light grey against the sea), so
 *    `marine.ts` hides them past `SHIP_THIN_RANGE`. Same materials, so they draw with her; a re-run finds them split.
 *
 *   tsx src/destroyer-source.ts <source textures dir>
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO, type Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import sharp from 'sharp';

const ROOT = new URL('../../../', import.meta.url).pathname;
const MODEL = join(ROOT, 'assets/models/destroyer.glb');

/** Each material's source texture (matched by comparing the images; every one agrees to under 2/255 once flipped). */
const SOURCES: Readonly<Record<string, string>> = {
  Mat_0: 'JackHLucas.png', // hull, decks and superstructure
  Mat_1: 'mk_45_mod_4_base_d_jpg.jpg.jpeg', // the 5-inch gun
  Mat_2: 'arleigh_burke_detail_base_d_jpg.jpg.jpeg', // fittings, masts, radars, boats
  Mat_3: 'mk_32_base_d_jpg.jpg.jpeg', // torpedo tubes
  Mat_4: 'phalanx_base_d_jpg.jpg.jpeg', // Phalanx
  Mat_5: 'mk_38_base_d_jpg.jpg.jpeg', // 25 mm mounts
};

/** A triangle is thin when its height over its longest edge is under this (m) and that edge is over THIN_LENGTH. */
const THIN_HEIGHT = 0.1;
const THIN_LENGTH = 0.5;
/**
 * A loose piece (triangles joined by shared corners) is thin when the middle of its three extents is under this (m):
 * stanchions, posts, pipes and wires, a pixel or less across from a hundred metres. A cleat or a hatch stays.
 */
const THIN_PIECE = 0.15;

/** Each triangle's loose piece: corners at the same place (to a millimetre) join, as the model's seams aren't welded. */
function pieceWidths(pos: ArrayLike<number>, idx: ArrayLike<number>): number[] {
  const at = new Map<string, number>();
  const corner: number[] = [];
  for (let i = 0; i < pos.length / 3; i++) {
    const k = `${Math.round(pos[i * 3]! * 1000)},${Math.round(pos[i * 3 + 1]! * 1000)},${Math.round(pos[i * 3 + 2]! * 1000)}`;
    if (!at.has(k)) at.set(k, at.size);
    corner.push(at.get(k)!);
  }
  const up = Array.from({ length: at.size }, (_, i) => i);
  const root = (a: number): number => {
    while (up[a] !== a) a = up[a] = up[up[a]!]!;
    return a;
  };
  for (let t = 0; t < idx.length; t += 3) {
    const a = root(corner[idx[t]!]!);
    up[root(corner[idx[t + 1]!]!)] = a;
    up[root(corner[idx[t + 2]!]!)] = a;
  }
  const lo = new Map<number, number[]>();
  const hi = new Map<number, number[]>();
  for (let t = 0; t < idx.length; t++) {
    const r = root(corner[idx[t]!]!);
    const l = lo.get(r) ?? [Infinity, Infinity, Infinity];
    const h = hi.get(r) ?? [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < 3; k++) {
      l[k] = Math.min(l[k]!, pos[idx[t]! * 3 + k]!);
      h[k] = Math.max(h[k]!, pos[idx[t]! * 3 + k]!);
    }
    lo.set(r, l);
    hi.set(r, h);
  }
  const width = new Map<number, number>();
  for (const [r, l] of lo) {
    const h = hi.get(r)!;
    width.set(r, [0, 1, 2].map((k) => h[k]! - l[k]!).sort((a, b) => a - b)[1]!);
  }
  const out: number[] = [];
  for (let t = 0; t < idx.length; t += 3) out.push(width.get(root(corner[idx[t]!]!))!);
  return out;
}

/** The triangles of `prim` (its index list, three per triangle) that are thin, or part of a thin piece. */
function thinTriangles(prim: Primitive): boolean[] {
  const pos = prim.getAttribute('POSITION')!.getArray()!;
  const idx = prim.getIndices()!.getArray()!;
  const widths = pieceWidths(pos, idx);
  const out: boolean[] = [];
  const p = (i: number, k: number): number => pos[idx[i]! * 3 + k]!;
  for (let t = 0; t < idx.length; t += 3) {
    const u = [p(t + 1, 0) - p(t, 0), p(t + 1, 1) - p(t, 1), p(t + 1, 2) - p(t, 2)];
    const w = [p(t + 2, 0) - p(t, 0), p(t + 2, 1) - p(t, 1), p(t + 2, 2) - p(t, 2)];
    const v = [p(t + 2, 0) - p(t + 1, 0), p(t + 2, 1) - p(t + 1, 1), p(t + 2, 2) - p(t + 1, 2)];
    const twiceArea = Math.hypot(u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!);
    const longest = Math.max(Math.hypot(u[0]!, u[1]!, u[2]!), Math.hypot(w[0]!, w[1]!, w[2]!), Math.hypot(v[0]!, v[1]!, v[2]!));
    out.push(widths[t / 3]! < THIN_PIECE || (longest > THIN_LENGTH && twiceArea / longest < THIN_HEIGHT));
  }
  return out;
}

const dir = process.argv[2];
if (!dir) throw new Error('usage: tsx src/destroyer-source.ts <source textures dir>');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(MODEL);
for (const material of doc.getRoot().listMaterials()) {
  const file = SOURCES[material.getName()];
  const texture = material.getBaseColorTexture();
  if (!file || !texture) throw new Error(`no source for ${material.getName()}`);
  const image = await sharp(readFileSync(join(dir, file))).flip().removeAlpha().webp({ quality: 92 }).toBuffer();
  texture.setImage(new Uint8Array(image)).setMimeType('image/webp');
  console.log(material.getName(), file, `${(image.byteLength / 1024).toFixed(0)} KB`);
}
const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0]!;
if (!doc.getRoot().listNodes().some((n) => n.getName().startsWith('thin-'))) {
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    for (const prim of mesh.listPrimitives()) {
      const thin = thinTriangles(prim);
      const idx = Array.from(prim.getIndices()!.getArray()! as ArrayLike<number>);
      const keep: number[] = [];
      const cut: number[] = [];
      thin.forEach((t, i) => (t ? cut : keep).push(idx[i * 3]!, idx[i * 3 + 1]!, idx[i * 3 + 2]!));
      if (!cut.length) continue;
      const name = prim.getMaterial()?.getName() ?? 'mesh';
      prim.getIndices()!.setArray(new Uint32Array(keep));
      // The thin part shares the vertex attributes (prune drops what neither uses); only its index list is its own.
      const part = prim.clone().setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(cut)));
      const thinNode = doc.createNode(`thin-${name}`).setMesh(doc.createMesh(`thin-${name}`).addPrimitive(part));
      thinNode.setTranslation(node.getTranslation()).setRotation(node.getRotation()).setScale(node.getScale());
      (node.getParentNode() ?? scene).addChild(thinNode);
      console.log(`thin-${name}`, cut.length / 3, 'of', idx.length / 3, 'triangles');
    }
  }
}
await io.write(MODEL, doc);
