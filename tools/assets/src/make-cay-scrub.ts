/**
 * One-off: builds assets/models/cays/scrub-cards.glb and scrub-near.glb, the tropical keys' shrub thickets
 * (client/cays-flora.ts: the near one stands in for the cards close to the camera), from
 * Poly Haven's "Shrub 02" (CC0, see CREDITS.md): four narrow-leaved bushes, close kin in look to the buttonwood and
 * bay cedar that cover the real Keys. Each bush is thousands of leaf cards, far too heavy to plant by the thousand, so
 * this draws each one, in software, from three sides and above into an atlas, and the glb holds per bush three
 * upright cards 60 degrees apart and one flat card on top, textured from it (8 triangles a bush).
 *
 * The bake is lit softly from above (leaves inside the bush and underneath darker, as in the real thing). Each card's
 * normal is its plane's, so the game can fade a card out as it turns edge-on to the camera.
 *
 *   tsx src/make-cay-scrub.ts <shrub_02 dir: shrub_02.gltf, textures/, Alpha.png (the 1k alpha map)>
 */
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Document, NodeIO, type Node as GNode } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import sharp from 'sharp';

const dir = process.argv[2];
if (!dir) throw new Error('usage: make-cay-scrub.ts <shrub_02 dir>');
const src = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(join(dir, 'shrub_02.gltf'));

/** One cell of the atlas (px); the atlas is 4 bushes across and 3 views down. */
const CELL = 512;
/** Three upright views 60 degrees apart, then the view from above. */
const UPRIGHT = 3;
const VIEWS = UPRIGHT + 1;
const TOP = UPRIGHT;
const uprightAngle = (view: number): number => (view * Math.PI) / UPRIGHT;

interface Img {
  w: number;
  h: number;
  data: Uint8Array;
  channels: number;
}
const load = async (file: string): Promise<Img> => {
  const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
  return { w: info.width, h: info.height, data: new Uint8Array(data), channels: info.channels };
};
const colour = await load(join(dir, 'textures/shrub_02_diff_1k.jpg'));
const alpha = await sharp(join(dir, 'Alpha.png')).toColourspace('b-w').raw().toBuffer({ resolveWithObject: true });
const alphaImg: Img = { w: alpha.info.width, h: alpha.info.height, data: new Uint8Array(alpha.data), channels: alpha.info.channels };
const sample = (img: Img, u: number, v: number, c: number): number => {
  const x = Math.min(img.w - 1, Math.max(0, Math.floor((u - Math.floor(u)) * img.w)));
  const y = Math.min(img.h - 1, Math.max(0, Math.floor((v - Math.floor(v)) * img.h)));
  return img.data[(y * img.w + x) * img.channels + c]!;
};

type V3 = [number, number, number];
interface Tri {
  p: [V3, V3, V3];
  uv: [[number, number], [number, number], [number, number]];
  n: [number, number, number];
}
/** A bush's triangles in its own frame (base centred on the origin), and its size. */
function bushTriangles(node: GNode): { tris: Tri[]; min: number[]; max: number[] } {
  const tris: Tri[] = [];
  const m = node.getWorldMatrix();
  const tx = (v: number[]): [number, number, number] => [
    m[0] * v[0]! + m[4] * v[1]! + m[8] * v[2]! + m[12],
    m[1] * v[0]! + m[5] * v[1]! + m[9] * v[2]! + m[13],
    m[2] * v[0]! + m[6] * v[1]! + m[10] * v[2]! + m[14],
  ];
  for (const prim of node.getMesh()!.listPrimitives()) {
    const pos = prim.getAttribute('POSITION')!;
    const uv = prim.getAttribute('TEXCOORD_0')!;
    const idx = prim.getIndices()!;
    for (let k = 0; k < idx.getCount(); k += 3) {
      const ids = [idx.getScalar(k), idx.getScalar(k + 1), idx.getScalar(k + 2)];
      const p = ids.map((i) => tx(pos.getElement(i, []))) as unknown as Tri['p'];
      const t = ids.map((i) => uv.getElement(i, [0, 0]) as [number, number]) as unknown as Tri['uv'];
      const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
      const e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
      const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
      const l = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
      tris.push({ p, uv: t, n: [n[0]! / l, n[1]! / l, n[2]! / l] });
    }
  }
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const t of tris) for (const v of t.p) for (let a = 0; a < 3; a++) {
    min[a] = Math.min(min[a]!, v[a]!);
    max[a] = Math.max(max[a]!, v[a]!);
  }
  // Base centred on the origin.
  const [cx, cz, by] = [(min[0]! + max[0]!) / 2, (min[2]! + max[2]!) / 2, min[1]!];
  for (const t of tris) for (const v of t.p) {
    v[0] -= cx;
    v[1] -= by;
    v[2] -= cz;
  }
  return { tris, min: [min[0]! - cx, 0, min[2]! - cz], max: [max[0]! - cx, max[1]! - by, max[2]! - cz] };
}

/** Light from above and a little south-west, as softened by the sky. */
const LIGHT = (() => {
  const l = [0.35, 1, 0.45];
  const n = Math.hypot(l[0]!, l[1]!, l[2]!);
  return l.map((v) => v / n);
})();

/**
 * Draws a bush into a CELL x CELL RGBA buffer looking along `view` (0 front along -z, 1 side along -x, 2 down from above),
 * fitted to `span` metres across (and up, for the upright views). Returns the buffer.
 */
function draw(tris: Tri[], view: number, spanU: number, spanV: number, height: number, angle = uprightAngle(view)): Uint8Array {
  const out = new Uint8Array(CELL * CELL * 4);
  const depth = new Float32Array(CELL * CELL).fill(Infinity);
  const depthRange = view === TOP ? height : Math.max(spanU, spanV);
  const [ca, sa] = [Math.cos(angle), Math.sin(angle)];
  // Screen coordinates (px) and depth (m toward the viewer is smaller) of a point.
  const project = (p: [number, number, number]): [number, number, number] => {
    // Upright: across along (cos a, 0, -sin a), looking from (sin a, 0, cos a) (a = 0 looks along -z, screen right +x).
    if (view !== TOP) return [((p[0] * ca - p[2] * sa) / spanU + 0.5) * CELL, (1 - p[1] / spanV) * CELL, -(p[0] * sa + p[2] * ca)];
    return [(p[0] / spanU + 0.5) * CELL, (p[2] / spanV + 0.5) * CELL, -p[1]];
  };
  for (const t of tris) {
    const s = t.p.map(project);
    const [a, b, c] = s as unknown as [number[], number[], number[]];
    const area = (b[0]! - a[0]!) * (c[1]! - a[1]!) - (c[0]! - a[0]!) * (b[1]! - a[1]!);
    if (Math.abs(area) < 1e-6) continue;
    const x0 = Math.max(0, Math.floor(Math.min(a[0]!, b[0]!, c[0]!)));
    const x1 = Math.min(CELL - 1, Math.ceil(Math.max(a[0]!, b[0]!, c[0]!)));
    const y0 = Math.max(0, Math.floor(Math.min(a[1]!, b[1]!, c[1]!)));
    const y1 = Math.min(CELL - 1, Math.ceil(Math.max(a[1]!, b[1]!, c[1]!)));
    // Leaves are two-sided: the light falls on whichever face it meets.
    const lambert = Math.abs(t.n[0] * LIGHT[0]! + t.n[1] * LIGHT[1]! + t.n[2] * LIGHT[2]!);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const [px, py] = [x + 0.5, y + 0.5];
        const w0 = ((b[0]! - px) * (c[1]! - py) - (c[0]! - px) * (b[1]! - py)) / area;
        const w1 = ((c[0]! - px) * (a[1]! - py) - (a[0]! - px) * (c[1]! - py)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * a[2]! + w1 * b[2]! + w2 * c[2]!;
        const k = y * CELL + x;
        if (z >= depth[k]!) continue;
        const u = w0 * t.uv[0][0] + w1 * t.uv[1][0] + w2 * t.uv[2][0];
        const v = w0 * t.uv[0][1] + w1 * t.uv[1][1] + w2 * t.uv[2][1];
        if (sample(alphaImg, u, v, 0) < 128) continue;
        depth[k] = z;
        // Leaves deep in the bush (far from the viewer's side of it) and low down sit in their neighbours' shade.
        const yWorld = w0 * t.p[0][1] + w1 * t.p[1][1] + w2 * t.p[2][1];
        const inner = Math.min(1, Math.max(0, (z + depthRange / 2) / depthRange));
        const shade = (0.55 + 0.45 * lambert) * (1 - 0.35 * inner) * (0.72 + 0.28 * Math.min(1, yWorld / height));
        for (let ch = 0; ch < 3; ch++) out[k * 4 + ch] = Math.min(255, sample(colour, u, v, ch) * shade);
        out[k * 4 + 3] = 255;
      }
    }
  }
  return out;
}

/** Spreads the colour of opaque pixels into the clear ones next to them, so filtering never pulls in black. */
function bleed(px: Uint8Array): void {
  for (let pass = 0; pass < 24; pass++) {
    const src = px.slice();
    let changed = false;
    for (let y = 0; y < CELL; y++) {
      for (let x = 0; x < CELL; x++) {
        const k = (y * CELL + x) * 4;
        if (src[k + 3]! > 0 || (src[k]! | src[k + 1]! | src[k + 2]!) !== 0) continue;
        let [r, g, b, n] = [0, 0, 0, 0];
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const [nx, ny] = [x + dx, y + dy];
          if (nx < 0 || ny < 0 || nx >= CELL || ny >= CELL) continue;
          const j = (ny * CELL + nx) * 4;
          if ((src[j]! | src[j + 1]! | src[j + 2]!) === 0) continue;
          r += src[j]!;
          g += src[j + 1]!;
          b += src[j + 2]!;
          n++;
        }
        if (!n) continue;
        px[k] = r / n;
        px[k + 1] = g / n;
        px[k + 2] = b / n;
        changed = true;
      }
    }
    if (!changed) break;
  }
}

const sprigs = src.getRoot().listNodes().filter((n) => n.getMesh()).sort((a, b) => a.getName().localeCompare(b.getName())).map(bushTriangles);

/** Seeded random (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A thicket: the source's sprigs are single leafy stems, so each bush here is dozens of them, turned and leaned at
 * random and stood across a dome `radius` across and `height` tall (lower and splayed at its rim), as a buttonwood or
 * bay cedar clump grows.
 */
interface Stem {
  sprig: number;
  place: (v: [number, number, number]) => [number, number, number];
}
function thicket(seed: number, radius: number, height: number, count: number): { tris: Tri[]; min: number[]; max: number[]; stems: Stem[] } {
  const r = rng(seed);
  const tris: Tri[] = [];
  const stems: Stem[] = [];
  for (let k = 0; k < count; k++) {
    const sprigIndex = Math.floor(r() * sprigs.length);
    const sprig = sprigs[sprigIndex]!;
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * radius * 0.7;
    const [ox, oz] = [Math.cos(a) * d, Math.sin(a) * d * (0.75 + 0.25 * Math.cos(seed))];
    // Taller in the middle, low at the rim; the stems lean outward.
    const dome = Math.sqrt(Math.max(0, 1 - (d / radius) ** 2));
    const scale = (height / sprig.max[1]!) * (0.45 + 0.6 * dome) * (0.85 + 0.3 * r());
    const lift = height * 0.35 * dome * r();
    const yaw = r() * Math.PI * 2;
    const lean = (d / radius) * 0.45 + (r() - 0.5) * 0.3;
    const [cy, sy, cl, sl] = [Math.cos(yaw), Math.sin(yaw), Math.cos(lean), Math.sin(lean)];
    const [lx, lz] = [Math.cos(a), Math.sin(a)];
    const place = (v: [number, number, number]): [number, number, number] => {
      // Turn about y, then lean outward (toward the stem's direction from the middle) about the horizontal axis.
      const y = v[1] * scale;
      let [x, z] = [v[0] * scale, v[2] * scale];
      [x, z] = [x * cy - z * sy, x * sy + z * cy];
      const along = x * lx + z * lz;
      const [na, ny] = [along * cl + y * sl, -along * sl + y * cl];
      x += (na - along) * lx;
      z += (na - along) * lz;
      return [x + ox, Math.max(0, ny + lift), z + oz];
    };
    stems.push({ sprig: sprigIndex, place });
    for (const t of sprig.tris) {
      const p = t.p.map(place) as unknown as Tri['p'];
      const e1 = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]];
      const e2 = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
      const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
      const l = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
      tris.push({ p, uv: t.uv, n: [n[0]! / l, n[1]! / l, n[2]! / l] });
    }
  }
  const min = [Infinity, 0, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const t of tris) for (const v of t.p) for (let ax = 0; ax < 3; ax++) {
    min[ax] = Math.min(min[ax]!, v[ax]!);
    max[ax] = Math.max(max[ax]!, v[ax]!);
  }
  return { tris, min, max, stems };
}

/** Four thickets: (seed, radius m, height m, stems). */
const KINDS: [number, number, number, number][] = [
  [11, 1.5, 2.0, 70],
  [23, 1.2, 1.6, 55],
  [37, 1.9, 1.7, 90],
  [41, 1.0, 1.3, 45],
];
const bushes = KINDS.map(([seed, radius, height, count]) => thicket(seed, radius, height, count));
const atlas = new Uint8Array(CELL * bushes.length * CELL * VIEWS * 4);
const atlasW = CELL * bushes.length;
const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene('cay-scrub');
const material = doc.createMaterial('cay-scrub').setAlphaMode('MASK').setAlphaCutoff(0.5).setDoubleSided(true).setRoughnessFactor(0.85).setMetallicFactor(0);

bushes.forEach(({ tris, min, max }, b) => {
  const height = max[1]!;
  // Square cells: each view fitted to the bush's widest extent (and its height), so the cards keep its proportions.
  // A margin round the widest extent (any upright view sees at most the diagonal of the box), so no card's edge cuts the bush.
  const across = Math.hypot(Math.max(-min[0]!, max[0]!), Math.max(-min[2]!, max[2]!)) * 2.04;
  const span = across;
  // The upright views squeeze the bush's height into the whole cell (no empty sky above it); the cards stretch it back.
  const tall = height * 1.03;
  for (let view = 0; view < VIEWS; view++) {
    const px = draw(tris, view, span, view === TOP ? span : tall, height);
    bleed(px);
    for (let y = 0; y < CELL; y++) atlas.set(px.subarray(y * CELL * 4, (y + 1) * CELL * 4), ((view * CELL + y) * atlasW + b * CELL) * 4);
  }
  // The cards: front (in the x-y plane), side (z-y) and top (x-z, at about two thirds of the height). Each cell spans
  // `span` metres across; an upright card stands on the ground from 0 to `tall`.
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const cell = (view: number, u: number, v: number): [number, number] => [(b + u) / bushes.length, (view + v) / VIEWS];
  // Each card's own plane normal: the game fades a card out as it turns edge-on and lights the bush from above.
  let planeNormal: [number, number, number] = [0, 1, 0];
  const push = (p: [number, number, number], t: [number, number]) => {
    pos.push(...p);
    nrm.push(...planeNormal);
    uv.push(...t);
  };
  const quad = (corners: [number, number, number][], uvs: [number, number][]) => {
    const base = pos.length / 3;
    corners.forEach((c, i) => push(c, uvs[i]!));
    index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const h = span / 2;
  for (let view = 0; view < UPRIGHT; view++) {
    const [ux, uz] = [Math.cos(uprightAngle(view)) * h, -Math.sin(uprightAngle(view)) * h];
    planeNormal = [Math.sin(uprightAngle(view)), 0, Math.cos(uprightAngle(view))];
    quad([[-ux, 0, -uz], [ux, 0, uz], [ux, tall, uz], [-ux, tall, -uz]], [cell(view, 0, 1), cell(view, 1, 1), cell(view, 1, 0), cell(view, 0, 0)]);
  }
  // Top: u along +x, v along +z.
  const ty = height * 0.68;
  planeNormal = [0, 1, 0];
  quad([[-h, ty, -h], [h, ty, -h], [h, ty, h], [-h, ty, h]], [cell(TOP, 0, 0), cell(TOP, 1, 0), cell(TOP, 1, 1), cell(TOP, 0, 1)]);
  const prim = doc
    .createPrimitive()
    .setMaterial(material)
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(index)).setBuffer(buffer))
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buffer))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nrm)).setBuffer(buffer))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(uv)).setBuffer(buffer));
  const name = `scrub-${'abcd'[b]}`;
  scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)));
  console.error(`${name}: ${tris.length} leaf triangles, ${height.toFixed(2)} m tall, ${across.toFixed(2)} m across`);
});

const png = await sharp(Buffer.from(atlas), { raw: { width: atlasW, height: CELL * VIEWS, channels: 4 } }).png().toBuffer();
material.setBaseColorTexture(doc.createTexture('cay-scrub').setImage(new Uint8Array(png)).setMimeType('image/png'));
if (process.env.ATLAS_PNG) writeFileSync(process.env.ATLAS_PNG, png);
const out = resolve(import.meta.dirname, '../../../assets/models/cays/scrub-cards.glb');
writeFileSync(out, await new NodeIO().registerExtensions(ALL_EXTENSIONS).writeBinary(doc));
console.error(`${out} written`);

// ---------------------------------------------------------------------------------------------------------------
// The near thickets (assets/models/cays/scrub-near.glb): the same four thickets for the last few tens of metres, where
// the three big cards per bush read as blurry flat sheets at eye level. Each of a thicket's stems is drawn as a star of
// four crossed cards (its own sprig seen every 45 degrees, from a sprig atlas: four sprigs across, four views down), stood
// and leaned exactly as the stem was when the thicket was baked, so the near bush is the far card's bush in depth, at
// eight triangles a stem (a few hundred a bush).
{
  const SPRIG_VIEWS = [0, Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4];
  const sw = CELL * sprigs.length;
  const satlas = new Uint8Array(sw * CELL * SPRIG_VIEWS.length * 4);
  const spans = sprigs.map(({ min, max }) => {
    const across = Math.max(-min[0]!, max[0]!, -min[2]!, max[2]!) * 2.04;
    return { across, tall: max[1]! * 1.03, height: max[1]! };
  });
  sprigs.forEach((sp, k) => {
    SPRIG_VIEWS.forEach((angle, view) => {
      const px = draw(sp.tris, 0, spans[k]!.across, spans[k]!.tall, spans[k]!.height, angle);
      bleed(px);
      for (let y = 0; y < CELL; y++) satlas.set(px.subarray(y * CELL * 4, (y + 1) * CELL * 4), ((view * CELL + y) * sw + k * CELL) * 4);
    });
  });
  const ndoc = new Document();
  const nbuf = ndoc.createBuffer();
  const nscene = ndoc.createScene('cay-scrub-near');
  const nmat = ndoc.createMaterial('cay-scrub-near').setAlphaMode('MASK').setAlphaCutoff(0.5).setDoubleSided(true).setRoughnessFactor(0.85).setMetallicFactor(0);
  bushes.forEach(({ stems }, b) => {
    const pos: number[] = [];
    const nrm: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    for (const stem of stems) {
      const { across, tall } = spans[stem.sprig]!;
      const h = across / 2;
      const cell = (view: number, u: number, v: number): [number, number] => [(stem.sprig + u) / sprigs.length, (view + v) / SPRIG_VIEWS.length];
      SPRIG_VIEWS.forEach((angle, view) => {
        // The card's plane in the sprig's frame: across along (cos a, 0, -sin a) (draw's screen right), 0 to `tall` up.
        const [ux, uz] = [Math.cos(angle) * h, -Math.sin(angle) * h];
        const corners = ([[-ux, 0, -uz], [ux, 0, uz], [ux, tall, uz], [-ux, tall, -uz]] as [number, number, number][]).map(stem.place);
        const e1 = corners[1]!.map((c, i) => c - corners[0]![i]!);
        const e2 = corners[3]!.map((c, i) => c - corners[0]![i]!);
        const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
        const l = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
        const base = pos.length / 3;
        const uvs = [cell(view, 0, 1), cell(view, 1, 1), cell(view, 1, 0), cell(view, 0, 0)];
        corners.forEach((c, i) => {
          pos.push(...c);
          nrm.push(n[0]! / l, n[1]! / l, n[2]! / l);
          uv.push(...uvs[i]!);
        });
        index.push(base, base + 1, base + 2, base, base + 2, base + 3);
      });
    }
    const prim = ndoc
      .createPrimitive()
      .setMaterial(nmat)
      .setIndices(ndoc.createAccessor().setType('SCALAR').setArray(new Uint16Array(index)).setBuffer(nbuf))
      .setAttribute('POSITION', ndoc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(nbuf))
      .setAttribute('NORMAL', ndoc.createAccessor().setType('VEC3').setArray(new Float32Array(nrm)).setBuffer(nbuf))
      .setAttribute('TEXCOORD_0', ndoc.createAccessor().setType('VEC2').setArray(new Float32Array(uv)).setBuffer(nbuf));
    const name = `scrub-${'abcd'[b]}`;
    nscene.addChild(ndoc.createNode(name).setMesh(ndoc.createMesh(name).addPrimitive(prim)));
    console.error(`near ${name}: ${stems.length} stems, ${index.length / 3} triangles`);
  });
  const spng = await sharp(Buffer.from(satlas), { raw: { width: sw, height: CELL * SPRIG_VIEWS.length, channels: 4 } }).png().toBuffer();
  nmat.setBaseColorTexture(ndoc.createTexture('cay-scrub-near').setImage(new Uint8Array(spng)).setMimeType('image/png'));
  const nout = resolve(import.meta.dirname, '../../../assets/models/cays/scrub-near.glb');
  writeFileSync(nout, await new NodeIO().registerExtensions(ALL_EXTENSIONS).writeBinary(ndoc));
  console.error(`${nout} written`);
}
