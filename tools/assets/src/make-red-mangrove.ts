/**
 * One-off: builds Mangrove Key's red mangrove (client/mangrove-key-view.ts) from "red-mangrove-tree" by Minambiente_Col
 * on Sketchfab (CC BY 4.0, see CREDITS.md): a detailed Rhizophora with a full skirt of arching prop roots, drop roots
 * from the branches and about 175k triangles of real leaf cards. Far too heavy to plant by the hundred, so:
 *
 * - assets/models/cays/red-mangrove.glb: the bark (trunk, prop roots, branches) as modelled, simplified to `BARK_TRIS`
 *   with its own bark texture and normal map cut from the source atlas. The pipeline makes its LOD1.
 * - assets/models/cays/red-mangrove-crown.glb: the foliage (leaves, propagules, twigs) as a billboard cloud. Its
 *   triangles are split into `CLUSTERS` clusters and each cluster is drawn (in a headless browser with three,
 *   red-mangrove-bake.html) into one cell of an atlas, as seen from outside the crown, onto a card placed where the
 *   cluster is: the crown's real leaves, mass and gaps on about a hundred triangles. The same atlas holds the whole tree
 *   drawn from three sides and above: the `far` mesh's crossed cards for distant trees.
 *
 * Both are flattened into world space, `HEIGHT` metres from the roots' lowest point (y 0) to the crown's top, centred
 * on the trunk. Nothing is modelled or repainted; the bake shades the crown's inside and underside a little darker.
 *
 *   tsx src/make-red-mangrove.ts <red-mangrove-tree.glb (Sketchfab e806105d83bc440499495e62bb010f7a)>
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { Document, NodeIO, type Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, simplify, weld } from '@gltf-transform/functions';
import { chromium } from '@playwright/test';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

/** Roots to crown top (m): a tall fringe red mangrove (the game scales each one 0.55 to 1.1). */
const HEIGHT = 7.5;
/** The bark's triangle budget at LOD0 (the pipeline halves it again for LOD1). */
const BARK_TRIS = 9000;
/** Foliage clusters (one card each) and the atlas: GRID x GRID cells of CELL px; the far views take the last rows. */
const CLUSTERS = 96;
const CELL = 184;
const GRID = 11;
/** The bark's share of the source atlas (its top, in v). */
const BARK_V = 0.6;

const input = process.argv[2];
if (!input) throw new Error('usage: make-red-mangrove.ts <red-mangrove-tree.glb>');
const repo = resolve(import.meta.dirname, '../../..');
const three = join(repo, 'packages/client/node_modules/three');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

// --- The bake, in a browser: the atlas and every card's placement.
const types: Record<string, string> = { '.js': 'text/javascript', '.html': 'text/html', '.glb': 'model/gltf-binary' };
const server = createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]!);
  const file = url === '/src.glb' ? input : url === '/bake.html' ? join(import.meta.dirname, 'red-mangrove-bake.html') : url.startsWith('/three/') ? join(three, url.slice(7)) : '';
  try {
    const body = readFileSync(file);
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
const port = (server.address() as { port: number }).port;
interface Card { centre: number[]; u: number[]; v: number[]; w: number; h: number; rect: number[] }
interface Far { kind: 'upright' | 'top'; angle?: number; y?: number; w: number; h: number; rect: number[] }
interface Bake { atlas: string; cards: Card[]; far: Far[]; transform: { s: number; cx: number; cz: number; minY: number }; triangles: number }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bake: Bake;
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.goto(`http://127.0.0.1:${port}/bake.html`);
  await page.waitForFunction('window.ready === true', null, { timeout: 60000 });
  bake = (await page.evaluate(`window.bake(${JSON.stringify({ height: HEIGHT, clusters: CLUSTERS, cell: CELL, grid: GRID, seed: 0x6a3d })})`)) as Bake;
} finally {
  await browser.close();
  server.close();
}
console.error(`baked ${bake.triangles} foliage triangles into ${bake.cards.length} cards`);

// The atlas: colour bled into the transparent texels round each cut-out, so mipmaps don't fringe it dark.
const png = Buffer.from(bake.atlas.split(',')[1]!, 'base64');
const raw = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: W, height: H } = raw.info;
const px = new Uint8Array(raw.data);
for (let pass = 0; pass < 8; pass++) {
  const src = px.slice();
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (src[i + 3]! > 0) continue;
      let [r, g, b, n] = [0, 0, 0, 0];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
        const j = (yy * W + xx) * 4;
        if (src[j + 3]! === 0 && !(src[j]! || src[j + 1]! || src[j + 2]!)) continue;
        r += src[j]!; g += src[j + 1]!; b += src[j + 2]!; n++;
      }
      if (n) [px[i], px[i + 1], px[i + 2]] = [r / n, g / n, b / n];
    }
  }
}
// Alpha is either cut or not (the bake is alpha-tested).
for (let i = 3; i < px.length; i += 4) px[i] = px[i]! >= 128 ? 255 : 0;
const atlas = await sharp(Buffer.from(px), { raw: { width: W, height: H, channels: 4 } }).png().toBuffer();

// --- The crown: one quad per cluster card, and the far cards.
{
  const doc = new Document();
  const buffer = doc.createBuffer();
  const tex = doc.createTexture('red-mangrove-crown').setImage(new Uint8Array(atlas)).setMimeType('image/png');
  const mat = doc.createMaterial('red-mangrove-crown').setBaseColorTexture(tex).setAlphaMode('MASK').setAlphaCutoff(0.5).setDoubleSided(true).setRoughnessFactor(0.7).setMetallicFactor(0);
  const quads = (list: { corners: number[][]; normal: number[]; rect: number[] }[], name: string) => {
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const q of list) {
      const [x0, y0, x1, y1] = q.rect as [number, number, number, number];
      const base = pos.length / 3;
      // Corners: top-left, top-right, bottom-right, bottom-left (as drawn in the atlas).
      q.corners.forEach((c) => { pos.push(...c); nor.push(...q.normal); });
      uv.push(x0, y0, x1, y0, x1, y1, x0, y1);
      idx.push(base, base + 3, base + 1, base + 1, base + 3, base + 2);
    }
    const prim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nor)).setBuffer(buffer))
      .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(uv)).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(idx)).setBuffer(buffer))
      .setMaterial(mat);
    return doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim));
  };
  const add = (a: number[], b: number[], k: number) => a.map((v, i) => v + b[i]! * k);
  const cross = (a: number[], b: number[]) => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
  const crown = quads(bake.cards.map((c) => {
    const at = (su: number, sv: number) => add(add(c.centre, c.u, (su * c.w) / 2), c.v, (sv * c.h) / 2);
    return { corners: [at(-1, 1), at(1, 1), at(1, -1), at(-1, -1)], normal: cross(c.u, c.v), rect: c.rect };
  }), 'crown');
  const far = quads(bake.far.map((f) => {
    if (f.kind === 'top') {
      const r = f.w / 2, y = f.y!;
      return { corners: [[-r, y, -r], [r, y, -r], [r, y, r], [-r, y, r]], normal: [0, 1, 0], rect: f.rect };
    }
    const a = f.angle!;
    const right = [Math.cos(a), 0, -Math.sin(a)];
    const at = (s: number, y: number) => [right[0]! * s * f.w / 2, y, right[2]! * s * f.w / 2];
    return { corners: [at(-1, f.h), at(1, f.h), at(1, 0), at(-1, 0)], normal: [Math.sin(a), 0, Math.cos(a)], rect: f.rect };
  }), 'far');
  doc.createScene('red-mangrove-crown').addChild(crown).addChild(far);
  const out = join(repo, 'assets/models/cays/red-mangrove-crown.glb');
  writeFileSync(out, await io.writeBinary(doc));
  console.error(`${out}: ${bake.cards.length} crown cards, ${bake.far.length} far cards, atlas ${W}x${H}`);
}

// --- The bark: trunk, prop roots and branches, flattened, seated, simplified.
{
  const doc = await io.read(input);
  const root = doc.getRoot();
  const { s, cx, cz, minY } = bake.transform;
  const keep: Primitive[] = [];
  for (const node of root.listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      if (!/Bark/.test(prim.getMaterial()?.getName() ?? '')) continue;
      const pos = prim.getAttribute('POSITION')!;
      const nor = prim.getAttribute('NORMAL');
      const p: number[] = [], n: number[] = [];
      for (let i = 0; i < pos.getCount(); i++) {
        const [x, y, z] = pos.getElement(i, p) as [number, number, number];
        const wx = m[0] * x + m[4] * y + m[8] * z + m[12], wy = m[1] * x + m[5] * y + m[9] * z + m[13], wz = m[2] * x + m[6] * y + m[10] * z + m[14];
        pos.setElement(i, [(wx - cx) * s, (wy - minY) * s, (wz - cz) * s]);
        if (nor) {
          const [a, b, c] = nor.getElement(i, n) as [number, number, number];
          const nx = m[0] * a + m[4] * b + m[8] * c, ny = m[1] * a + m[5] * b + m[9] * c, nz = m[2] * a + m[6] * b + m[10] * c;
          const l = Math.hypot(nx, ny, nz) || 1;
          nor.setElement(i, [nx / l, ny / l, nz / l]);
        }
      }
      const uv = prim.getAttribute('TEXCOORD_0')!;
      for (let i = 0; i < uv.getCount(); i++) {
        const [u, v] = uv.getElement(i, p) as [number, number];
        uv.setElement(i, [u, v / BARK_V]);
      }
      prim.setAttribute('TANGENT', null);
      keep.push(prim);
    }
  }
  // One node, one mesh, every bark primitive (they share the material).
  const mesh = doc.createMesh('bark');
  for (const prim of keep) mesh.addPrimitive(prim);
  for (const node of root.listNodes()) node.dispose();
  const scene = root.listScenes()[0]!;
  scene.addChild(doc.createNode('bark').setMesh(mesh));
  for (const m of root.listMeshes()) if (m !== mesh) m.dispose();
  // The bark's own texture and normal map: the top of the source atlas.
  const mat = keep[0]!.getMaterial()!;
  for (const prim of keep) prim.setMaterial(mat);
  const crop = async (img: Uint8Array) => {
    const meta = await sharp(img).metadata();
    return new Uint8Array(await sharp(img).extract({ left: 0, top: 0, width: meta.width!, height: Math.round(meta.height! * BARK_V) }).resize(1024, 512, { fit: 'fill' }).png().toBuffer());
  };
  const colour = mat.getBaseColorTexture()!;
  mat.setBaseColorTexture(doc.createTexture('red-mangrove-bark').setImage(await crop(colour.getImage()!)).setMimeType('image/png'));
  const normal = mat.getNormalTexture();
  if (normal) mat.setNormalTexture(doc.createTexture('red-mangrove-bark-normal').setImage(await crop(normal.getImage()!)).setMimeType('image/png'));
  mat.setName('red-mangrove-bark').setAlphaMode('OPAQUE').setDoubleSided(false).setRoughnessFactor(0.95).setMetallicFactor(0);
  await doc.transform(prune(), weld());
  await MeshoptSimplifier.ready;
  let tris = 0;
  for (const prim of mesh.listPrimitives()) tris += prim.getIndices()!.getCount() / 3;
  await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, BARK_TRIS / tris), error: 0.02, lockBorder: false }), prune());
  let after = 0;
  for (const prim of mesh.listPrimitives()) after += prim.getIndices()!.getCount() / 3;
  const out = join(repo, 'assets/models/cays/red-mangrove.glb');
  writeFileSync(out, await io.writeBinary(doc));
  console.error(`${out}: bark ${tris} -> ${after} triangles`);
}
