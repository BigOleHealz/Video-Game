/**
 * One-off: builds Mangrove Key's red mangrove (client/mangrove-key-view.ts) from "red-mangrove-tree" by Minambiente_Col
 * on Sketchfab (CC BY 4.0, see CREDITS.md): a detailed Rhizophora with a full skirt of arching prop roots, drop roots
 * from the branches and about 175k triangles of real leaf cards. Far too heavy to plant by the hundred, so:
 *
 * - assets/models/cays/red-mangrove.glb: the bark. The scan's trunk and branches above `CUT`, simplified to
 *   `BARK_TRIS` with its own bark texture and normal map cut from the source atlas; below it the scan's roots are
 *   hair-thin wires (simplified, they flatten into ribbons), so the trunk's foot, the prop roots and the drop roots are
 *   built in code (mangrove-roots.ts) as their own mesh, in Poly Haven's sakura bark (CC0). The pipeline makes its LOD1.
 * - assets/models/cays/red-mangrove-crown.glb: the foliage (leaves, propagules, twigs) as a billboard cloud. Its
 *   triangles are split into `CLUSTERS` clusters and each cluster is drawn (in a headless browser with three,
 *   red-mangrove-bake.html) into one cell of an atlas, as seen from outside the crown, onto a card placed where the
 *   cluster is: the crown's real leaves, mass and gaps on about a hundred triangles. The same atlas holds the whole tree
 *   drawn from three sides and above: the `far` mesh's crossed cards for distant trees.
 *
 * Both are flattened into world space, `HEIGHT` metres from the roots' lowest point (y 0) to the crown's top, centred
 * on the trunk. Nothing is modelled or repainted; the bake shades the crown's inside and underside a little darker.
 *
 *   tsx src/make-red-mangrove.ts [--bark-only] <red-mangrove-tree.glb (Sketchfab e806105d83bc440499495e62bb010f7a)> <dir>
 *
 * where <dir> holds Poly Haven's sakura_bark_diff_1k.jpg and sakura_bark_nor_gl_1k.jpg. --bark-only leaves the crown.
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
import { buildRoots } from './mangrove-roots';

/** Roots to crown top (m): a tall fringe red mangrove (the game scales each one 0.55 to 1.1). */
const HEIGHT = 7.5;
/** The kept bark's (trunk and branches over CUT) triangle budget at LOD0 (the pipeline takes LOD1 from it). */
const BARK_TRIS = 3600;
/** Where the scan's trunk is cut (model y): under it the tree's roots are built in code (mangrove-roots.ts). */
const CUT = 3.2;
/** The crown's fill: its clusters drawn again, turned round the trunk, spread out and hung lower, so a crown is full. */
const FILL = { turn: 2.4, sx: 1.12, sy: 0.82, dy: -0.45 };
/** Foliage clusters (one card each) and the atlas: GRID x GRID cells of CELL px; the far views take the last rows. */
const CLUSTERS = 96;
const CELL = 184;
const GRID = 11;
/** The bark's share of the source atlas (its top, in v). */
const BARK_V = 0.6;

const args = process.argv.slice(2);
const barkOnly = args.includes('--bark-only');
const [input, rootBark] = args.filter((a) => !a.startsWith('--'));
if (!input || !rootBark) throw new Error('usage: make-red-mangrove.ts [--bark-only] <red-mangrove-tree.glb> <sakura_bark dir (Poly Haven 1k: sakura_bark_diff_1k.jpg, sakura_bark_nor_gl_1k.jpg)>');
const repo = resolve(import.meta.dirname, '../../..');
const three = join(repo, 'packages/client/node_modules/three');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

// --- The bake, in a browser: the atlas and every card's placement.
const types: Record<string, string> = { '.js': 'text/javascript', '.html': 'text/html', '.glb': 'model/gltf-binary' };
const server = createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]!);
  const file = url === '/src.glb' ? input : url === '/bark.glb' ? join(repo, 'assets/models/cays/red-mangrove.glb') : url === '/bake.html' ? join(import.meta.dirname, 'red-mangrove-bake.html') : url.startsWith('/three/') ? join(three, url.slice(7)) : '';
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
interface Bake { atlas: string; cards: Card[]; far: Far[]; transform: { s: number; cx: number; cz: number; minY: number }; crown: { low: number }; triangles: number }
/** One bake. `built`: draw the far views with the bark as built (red-mangrove.glb) and the crown's fill. */
async function runBake(built: boolean): Promise<Bake> {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage();
    page.on('pageerror', (e) => console.error('page:', e.message));
    await page.goto(`http://127.0.0.1:${port}/bake.html`);
    await page.waitForFunction('window.ready === true', null, { timeout: 60000 });
    const opts = { height: HEIGHT, clusters: CLUSTERS, cell: CELL, grid: GRID, seed: 0x6a3d, ...(built ? { barkUrl: '/bark.glb', fill: FILL } : {}) };
    return (await page.evaluate(`window.bake(${JSON.stringify(opts)})`)) as Bake;
  } finally {
    await browser.close();
  }
}
// First for the tree's placement (the bark needs it), then, with the bark built, for the crown and its far cards.
const placed = await runBake(false);

// --- The bark: trunk, prop roots and branches, flattened, seated, simplified.
{
  const doc = await io.read(input);
  const root = doc.getRoot();
  const { s, cx, cz, minY } = placed.transform;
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
  // Below the crown the scan's roots are hair-thin wires (the simplifier flattens them into ribbons): cut them away
  // with everything under CUT, and every piece the cut leaves hanging (drop roots, root stubs) that isn't the trunk.
  const tris: { prim: Primitive; a: number; b: number; c: number }[] = [];
  const vert = (prim: Primitive, i: number) => prim.getAttribute('POSITION')!.getElement(i, [] as number[]) as [number, number, number];
  const keyOf = (v: number[]) => v.map((x) => Math.round(x * 2000)).join(',');
  const parent = new Map<string, string>();
  const find = (k: string): string => {
    let r = k;
    while (parent.get(r) !== r) r = parent.get(r) ?? (parent.set(r, r), r);
    parent.set(k, r);
    return r;
  };
  for (const prim of mesh.listPrimitives()) {
    const idx = prim.getIndices()!.getArray()!;
    for (let t = 0; t < idx.length; t += 3) {
      const [a, b, c] = [idx[t]!, idx[t + 1]!, idx[t + 2]!];
      const vs = [vert(prim, a), vert(prim, b), vert(prim, c)];
      if ((vs[0]![1] + vs[1]![1] + vs[2]![1]) / 3 < CUT) continue;
      tris.push({ prim, a, b, c });
      const ks = vs.map(keyOf);
      for (const k of ks) if (!parent.has(k)) parent.set(k, k);
      parent.set(find(ks[1]!), find(ks[0]!));
      parent.set(find(ks[2]!), find(ks[0]!));
    }
  }
  // Each piece's lowest point and how far from the trunk's axis it is there.
  const low = new Map<string, { y: number; r: number }>();
  for (const t of tris) {
    for (const i of [t.a, t.b, t.c]) {
      const v = vert(t.prim, i);
      const g = find(keyOf(v));
      const cur = low.get(g);
      if (!cur || v[1] < cur.y) low.set(g, { y: v[1], r: Math.hypot(v[0], v[2]) });
    }
  }
  const hanging = (g: string) => {
    const l = low.get(g)!;
    return l.y < CUT + 0.08 && l.r > 0.4;
  };
  // The trunk where it was cut: its centre and mean radius.
  let trunkPts: number[][] = [];
  for (const t of tris) {
    for (const i of [t.a, t.b, t.c]) {
      const v = vert(t.prim, i);
      if (v[1] < CUT + 0.15 && Math.hypot(v[0], v[2]) < 0.4) trunkPts.push(v);
    }
  }
  trunkPts = trunkPts.filter((v, i, all) => all.findIndex((w) => keyOf(w) === keyOf(v)) === i);
  const tx = trunkPts.reduce((s, v) => s + v[0]!, 0) / trunkPts.length;
  const tz = trunkPts.reduce((s, v) => s + v[2]!, 0) / trunkPts.length;
  const tr = trunkPts.reduce((s, v) => s + Math.hypot(v[0]! - tx, v[2]! - tz), 0) / trunkPts.length;
  console.error(`trunk at the cut: centre ${tx.toFixed(3)}, ${tz.toFixed(3)}, radius ${tr.toFixed(3)} (${trunkPts.length} points)`);
  const byPrim = new Map<Primitive, number[]>();
  for (const t of tris) {
    const g = find(keyOf(vert(t.prim, t.a)));
    if (hanging(g)) continue;
    // Root stubs the cut left on the trunk just over it.
    const vs = [vert(t.prim, t.a), vert(t.prim, t.b), vert(t.prim, t.c)];
    const [cy, cx, cz] = [(vs[0]![1] + vs[1]![1] + vs[2]![1]) / 3, (vs[0]![0] + vs[1]![0] + vs[2]![0]) / 3, (vs[0]![2] + vs[1]![2] + vs[2]![2]) / 3];
    if (cy < CUT + 0.3 && Math.hypot(cx - tx, cz - tz) > tr + 0.07) continue;
    const list = byPrim.get(t.prim) ?? [];
    list.push(t.a, t.b, t.c);
    byPrim.set(t.prim, list);
  }
  for (const prim of mesh.listPrimitives()) {
    const list = byPrim.get(prim);
    if (!list) { prim.dispose(); continue; }
    prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(list)).setBuffer(root.listBuffers()[0]!));
  }
  await doc.transform(prune());
  await MeshoptSimplifier.ready;
  let before = 0;
  for (const prim of mesh.listPrimitives()) before += prim.getIndices()!.getCount() / 3;
  await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: Math.min(1, BARK_TRIS / before), error: 0.02, lockBorder: false }), prune());
  // Drop roots hang from the lower branches, one per sector round the tree.
  const sectors = new Map<number, number[]>();
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION')!;
    for (let i = 0; i < pos.getCount(); i++) {
      const v = pos.getElement(i, []) as number[];
      const r = Math.hypot(v[0]!, v[2]!);
      if (v[1]! < CUT + 0.35 || v[1]! > CUT + 1.4 || r < 0.8 || r > 2.1) continue;
      const k = Math.floor(((Math.atan2(v[2]!, v[0]!) + Math.PI) / (Math.PI * 2)) * 8);
      const cur = sectors.get(k);
      if (!cur || v[1]! < cur[1]!) sectors.set(k, v);
    }
  }
  const hangers = [...sectors.values()].map((v) => [v[0]!, v[1]! - 0.02, v[2]!] as [number, number, number]);
  // The roots, in their own bark (smooth grey-brown with lenticels, like Rhizophora's), tiling.
  const roots = buildRoots({ seed: 0x51ab, cut: { y: CUT, x: tx, z: tz, radius: tr }, hangers, radial: 7, along: 18 });
  const buffer = root.listBuffers()[0]!;
  const rootTex = async (file: string) => new Uint8Array(await sharp(readFileSync(join(rootBark, file))).resize(512, 512).png().toBuffer());
  const rootMat = doc.createMaterial('red-mangrove-roots').setRoughnessFactor(0.9).setMetallicFactor(0)
    .setBaseColorTexture(doc.createTexture('red-mangrove-roots').setImage(await rootTex('sakura_bark_diff_1k.jpg')).setMimeType('image/png'))
    .setNormalTexture(doc.createTexture('red-mangrove-roots-normal').setImage(await rootTex('sakura_bark_nor_gl_1k.jpg')).setMimeType('image/png'));
  const rootPrim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(roots.position).setBuffer(buffer))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(roots.normal).setBuffer(buffer))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(roots.uv).setBuffer(buffer))
    .setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(roots.color).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(roots.index).setBuffer(buffer))
    .setMaterial(rootMat);
  // Its own mesh and node, so the client draws it with its own material.
  scene.addChild(doc.createNode('roots').setMesh(doc.createMesh('roots').addPrimitive(rootPrim)));
  let after = 0;
  for (const prim of mesh.listPrimitives()) after += prim.getIndices()!.getCount() / 3;
  const out = join(repo, 'assets/models/cays/red-mangrove.glb');
  writeFileSync(out, await io.writeBinary(doc));
  console.error(`${out}: kept bark ${before} -> ${after} triangles, roots ${roots.index.length / 3} triangles, ${hangers.length} drop-root hangers`);
}



if (!barkOnly) {
const bake = await runBake(true);
console.error(`baked ${bake.triangles} foliage triangles into ${bake.cards.length} cards (and their fill)`);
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

// --- The crown: one quad per cluster card (twice: the fill), and the far cards.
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
  // The fill: each card again, turned round the trunk, spread and hung lower, as the far views were drawn.
  const low = bake.crown.low;
  const [fc, fs] = [Math.cos(FILL.turn), Math.sin(FILL.turn)];
  const turned = (p: number[], point: boolean) => {
    // three's rotation about y: x' = x cos + z sin, z' = -x sin + z cos.
    const [x, y, z] = [p[0]! * fc + p[2]! * fs, p[1]!, -p[0]! * fs + p[2]! * fc];
    return point ? [x * FILL.sx, low + FILL.dy + (y - low) * FILL.sy, z * FILL.sx] : [x * FILL.sx, y * FILL.sy, z * FILL.sx];
  };
  const fills = bake.cards.map((c) => ({ ...c, centre: turned(c.centre, true), u: turned(c.u, false), v: turned(c.v, false), w: c.w, h: c.h }));
  const crown = quads([...bake.cards, ...fills].map((c) => {
    const at = (su: number, sv: number) => add(add(c.centre, c.u, (su * c.w) / 2), c.v, (sv * c.h) / 2);
    // (A fill card's u and v carry its stretch, so its normal is the cross of them made unit.)
    const nn = cross(c.u, c.v);
    const nl = Math.hypot(nn[0]!, nn[1]!, nn[2]!) || 1;
    return { corners: [at(-1, 1), at(1, 1), at(1, -1), at(-1, -1)], normal: nn.map((x) => x / nl), rect: c.rect };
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
  console.error(`${out}: ${bake.cards.length * 2} crown cards, ${bake.far.length} far cards, atlas ${W}x${H}`);
}
}
server.close();
