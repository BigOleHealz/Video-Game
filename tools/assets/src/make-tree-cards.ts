/**
 * One-off: bakes a tree that's already in assets/models (stood on the ground by import-model.ts) onto far cards, for
 * planting it by the thousand past where its mesh is drawn (Sawgrass Island's cypresses and hammock oaks,
 * client/glades-flora.ts). The tree is drawn, in software, from three sides 60 degrees apart and from above into one
 * atlas (2 x 2 cells): its own textures, alpha-cut leaves and moss, lit softly from above with the inside of the crown
 * and the lower trunk darker. The output glb holds one mesh: three upright cards crossed through the trunk and a top
 * card (8 triangles), each card's normal its plane's (the game fades a card out edge-on and lights the tree as a mass).
 * Nothing is modelled or repainted.
 *
 *   tsx src/make-tree-cards.ts <assets/models/x/tree.glb> <assets/models/x/tree-far.glb> [cell px, default 256]
 */
import { writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import sharp from 'sharp';

const [input, output] = [process.argv[2], process.argv[3]];
if (!input || !output) throw new Error('usage: make-tree-cards.ts <tree.glb> <tree-far.glb> [cell]');
const CELL = Number(process.argv[4] ?? 256);
const UPRIGHT = 3;
const TOP = UPRIGHT;
const uprightAngle = (view: number): number => (view * Math.PI) / UPRIGHT;

interface Img {
  w: number;
  h: number;
  data: Uint8Array;
}
type V3 = [number, number, number];
interface Tri {
  p: [V3, V3, V3];
  uv: [[number, number], [number, number], [number, number]];
  n: V3;
  img: Img | null;
  cut: boolean;
  tint: [number, number, number];
}

const src = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(input);
const images = new Map<object, Img>();
const tris: Tri[] = [];
for (const node of src.getRoot().listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const m = node.getWorldMatrix();
  const tx = (v: number[]): V3 => [
    m[0] * v[0]! + m[4] * v[1]! + m[8] * v[2]! + m[12],
    m[1] * v[0]! + m[5] * v[1]! + m[9] * v[2]! + m[13],
    m[2] * v[0]! + m[6] * v[1]! + m[10] * v[2]! + m[14],
  ];
  for (const prim of mesh.listPrimitives()) {
    const mat = prim.getMaterial();
    const tex = mat?.getBaseColorTexture() ?? null;
    let img: Img | null = null;
    if (tex) {
      img = images.get(tex) ?? null;
      if (!img) {
        const { data, info } = await sharp(Buffer.from(tex.getImage()!)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
        img = { w: info.width, h: info.height, data: new Uint8Array(data) };
        images.set(tex, img);
      }
    }
    const f = mat?.getBaseColorFactor() ?? [1, 1, 1, 1];
    const pos = prim.getAttribute('POSITION')!;
    const uv = prim.getAttribute('TEXCOORD_0');
    const idx = prim.getIndices();
    const count = idx ? idx.getCount() : pos.getCount();
    for (let k = 0; k < count; k += 3) {
      const ids = [0, 1, 2].map((o) => (idx ? idx.getScalar(k + o) : k + o));
      const p = ids.map((i) => tx(pos.getElement(i, []))) as unknown as Tri['p'];
      const t = ids.map((i) => (uv ? (uv.getElement(i, [0, 0]) as [number, number]) : [0, 0])) as unknown as Tri['uv'];
      const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
      const e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
      const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
      const l = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
      tris.push({ p, uv: t, n: [n[0]! / l, n[1]! / l, n[2]! / l], img, cut: mat?.getAlphaMode() === 'MASK', tint: [f[0]!, f[1]!, f[2]!] });
    }
  }
}
const min = [Infinity, Infinity, Infinity];
const max = [-Infinity, -Infinity, -Infinity];
for (const t of tris) for (const v of t.p) for (let a = 0; a < 3; a++) {
  min[a] = Math.min(min[a]!, v[a]!);
  max[a] = Math.max(max[a]!, v[a]!);
}
// Trunk on the origin (the bounding box's middle), foot at y 0.
const [cx, cz] = [(min[0]! + max[0]!) / 2, (min[2]! + max[2]!) / 2];
for (const t of tris) for (const v of t.p) {
  v[0] -= cx;
  v[1] -= min[1]!;
  v[2] -= cz;
}
const height = max[1]! - min[1]!;
const across = Math.hypot(Math.max(max[0]! - cx, cx - min[0]!), Math.max(max[2]! - cz, cz - min[2]!)) * 2.04;

const sample = (img: Img, u: number, v: number, c: number): number => {
  const x = Math.min(img.w - 1, Math.max(0, Math.floor((u - Math.floor(u)) * img.w)));
  const y = Math.min(img.h - 1, Math.max(0, Math.floor((v - Math.floor(v)) * img.h)));
  return img.data[(y * img.w + x) * 4 + c]!;
};
const LIGHT = (() => {
  const l = [0.35, 1, 0.45];
  const n = Math.hypot(l[0]!, l[1]!, l[2]!);
  return l.map((v) => v / n);
})();

/** The tree from one view into a CELL x CELL RGBA buffer, `spanU` metres across and `spanV` up (or across, from above). */
function draw(view: number, spanU: number, spanV: number): Uint8Array {
  const out = new Uint8Array(CELL * CELL * 4);
  const depth = new Float32Array(CELL * CELL).fill(Infinity);
  const range = view === TOP ? height : across;
  const [ca, sa] = [Math.cos(uprightAngle(view)), Math.sin(uprightAngle(view))];
  const project = (p: V3): V3 =>
    view !== TOP ? [((p[0] * ca - p[2] * sa) / spanU + 0.5) * CELL, (1 - p[1] / spanV) * CELL, -(p[0] * sa + p[2] * ca)] : [(p[0] / spanU + 0.5) * CELL, (p[2] / spanV + 0.5) * CELL, -p[1]];
  for (const t of tris) {
    const [a, b, c] = t.p.map(project) as [V3, V3, V3];
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(area) < 1e-6) continue;
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0])));
    const x1 = Math.min(CELL - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1])));
    const y1 = Math.min(CELL - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    const lambert = Math.abs(t.n[0] * LIGHT[0]! + t.n[1] * LIGHT[1]! + t.n[2] * LIGHT[2]!);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const [px, py] = [x + 0.5, y + 0.5];
        const w0 = ((b[0] - px) * (c[1] - py) - (c[0] - px) * (b[1] - py)) / area;
        const w1 = ((c[0] - px) * (a[1] - py) - (a[0] - px) * (c[1] - py)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * a[2] + w1 * b[2] + w2 * c[2];
        const k = y * CELL + x;
        if (z >= depth[k]!) continue;
        const u = w0 * t.uv[0][0] + w1 * t.uv[1][0] + w2 * t.uv[2][0];
        const v = w0 * t.uv[0][1] + w1 * t.uv[1][1] + w2 * t.uv[2][1];
        if (t.cut && t.img && sample(t.img, u, v, 3) < 128) continue;
        depth[k] = z;
        const yWorld = w0 * t.p[0][1] + w1 * t.p[1][1] + w2 * t.p[2][1];
        const inner = Math.min(1, Math.max(0, (z + range / 2) / range));
        const shade = (0.55 + 0.45 * lambert) * (1 - 0.3 * inner) * (0.7 + 0.3 * Math.min(1, yWorld / height));
        for (let ch = 0; ch < 3; ch++) out[k * 4 + ch] = Math.min(255, (t.img ? sample(t.img, u, v, ch) : 160) * t.tint[ch]! * shade);
        out[k * 4 + 3] = 255;
      }
    }
  }
  // Bleed colour into the clear pixels next to opaque ones, so filtering never pulls in black.
  for (let pass = 0; pass < 16; pass++) {
    const s = out.slice();
    let changed = false;
    for (let y = 0; y < CELL; y++) {
      for (let x = 0; x < CELL; x++) {
        const k = (y * CELL + x) * 4;
        if ((s[k]! | s[k + 1]! | s[k + 2]!) !== 0) continue;
        let [r, g, b, n] = [0, 0, 0, 0];
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const [nx, ny] = [x + dx, y + dy];
          if (nx < 0 || ny < 0 || nx >= CELL || ny >= CELL) continue;
          const j = (ny * CELL + nx) * 4;
          if ((s[j]! | s[j + 1]! | s[j + 2]!) === 0) continue;
          r += s[j]!;
          g += s[j + 1]!;
          b += s[j + 2]!;
          n++;
        }
        if (!n) continue;
        out[k] = r / n;
        out[k + 1] = g / n;
        out[k + 2] = b / n;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return out;
}

const W = CELL * 2;
const atlas = new Uint8Array(W * W * 4);
const tall = height * 1.02;
const cellOf = (view: number): [number, number] => [view % 2, Math.floor(view / 2)];
for (let view = 0; view <= TOP; view++) {
  const px = draw(view, across, view === TOP ? across : tall);
  const [cxl, cyl] = cellOf(view);
  for (let y = 0; y < CELL; y++) atlas.set(px.subarray(y * CELL * 4, (y + 1) * CELL * 4), ((cyl * CELL + y) * W + cxl * CELL) * 4);
}

const doc = new Document();
const buffer = doc.createBuffer();
const name = basename(output, '.glb');
const material = doc.createMaterial(name).setAlphaMode('MASK').setAlphaCutoff(0.5).setDoubleSided(true).setRoughnessFactor(0.85).setMetallicFactor(0);
const png = await sharp(Buffer.from(atlas), { raw: { width: W, height: W, channels: 4 } }).png().toBuffer();
material.setBaseColorTexture(doc.createTexture(name).setImage(new Uint8Array(png)).setMimeType('image/png'));
if (process.env.ATLAS_PNG) writeFileSync(process.env.ATLAS_PNG, png);
const pos: number[] = [];
const nrm: number[] = [];
const uv: number[] = [];
const index: number[] = [];
const cell = (view: number, u: number, v: number): [number, number] => {
  const [cxl, cyl] = cellOf(view);
  return [(cxl + u) / 2, (cyl + v) / 2];
};
const quad = (corners: V3[], uvs: [number, number][], normal: V3) => {
  const base = pos.length / 3;
  corners.forEach((c, i) => {
    pos.push(...c);
    nrm.push(...normal);
    uv.push(...uvs[i]!);
  });
  index.push(base, base + 1, base + 2, base, base + 2, base + 3);
};
const h = across / 2;
for (let view = 0; view < UPRIGHT; view++) {
  const [ux, uz] = [Math.cos(uprightAngle(view)) * h, -Math.sin(uprightAngle(view)) * h];
  quad([[-ux, 0, -uz], [ux, 0, uz], [ux, tall, uz], [-ux, tall, -uz]], [cell(view, 0, 1), cell(view, 1, 1), cell(view, 1, 0), cell(view, 0, 0)], [Math.sin(uprightAngle(view)), 0, Math.cos(uprightAngle(view))]);
}
const ty = height * 0.7;
quad([[-h, ty, -h], [h, ty, -h], [h, ty, h], [-h, ty, h]], [cell(TOP, 0, 0), cell(TOP, 1, 0), cell(TOP, 1, 1), cell(TOP, 0, 1)], [0, 1, 0]);
const prim = doc
  .createPrimitive()
  .setMaterial(material)
  .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(index)).setBuffer(buffer))
  .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buffer))
  .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nrm)).setBuffer(buffer))
  .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(uv)).setBuffer(buffer));
doc.createScene(name).addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
writeFileSync(output, await new NodeIO().registerExtensions(ALL_EXTENSIONS).writeBinary(doc));
console.error(`${output}: ${tris.length} triangles baked, ${height.toFixed(1)} m tall, ${across.toFixed(1)} m across`);
