/**
 * One-off: builds the gull (client/birds-view.ts) from "seagull v1" by FreddyFoxFreddy on Sketchfab (CC BY 4.0, see
 * CREDITS.md): a herring gull in flight, wings up, with about 225k triangles (190k of them its feet) and feather
 * cards along the wings. Far too heavy to draw by the flock, so (assets/models/birds/gull.glb):
 *
 * - `gull-body`: body, head, eyes and the solid wing mesh's middle (across the back; not the feet, tucked away in
 *   flight), in the bird frame birds-view.ts poses (bill to -Z, +Y up, origin at the body's centre, `SPAN` metres
 *   across the wings laid flat), simplified to about `BODY_TRIS`, each vertex coloured from the source's textures.
 * - `gull-wing`: the right wing. Its wing and feather cards are turned flat about the shoulder and drawn (in a headless
 *   browser with three, gull-bake.html) from above and from below into the two halves of an atlas, onto a flat card
 *   of a few triangles each side, the shoulder at the origin. birds-view.ts hinges it there, mirrors it for the left.
 *
 * Nothing is modelled. The source's wings are beige and its back white, so the bake paints a herring gull's grey
 * mantle and black wingtips over them (`MANTLE`, `TIP`), keeping the feather detail.
 *
 *   tsx src/make-gull.ts <seagull v1.glb (Sketchfab f3fa166ff6bd4ffe8133f6f6eed74d64)>
 */
import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld } from '@gltf-transform/functions';
import { chromium } from '@playwright/test';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

/** A herring gull's wingspan (m). */
const SPAN = 1.4;
/** The body's triangle budget at LOD0. */
const BODY_TRIS = 900;
/** Where the wing is cut from the body (m out from the middle, in the bird frame). */
const ROOT = 0.06;
/** The wing atlas (px): above in the top half, below in the bottom half. */
const ATLAS_W = 512;
const ATLAS_H = 512;
/**
 * A herring gull's colours (sRGB): the source is a white gull with beige wings, so the bake paints the species on,
 * keeping the feather detail. The upper wing and the mantle are pale silver-grey; the outer primaries are black from
 * `TIP_FROM` of the span out (blended over `TIP_BLEND`), with a white spot near each tip; below, the wing stays white
 * but for the black tips.
 */
const MANTLE = [150, 158, 167] as const;
const TIP = [26, 26, 28] as const;
const TIP_FROM = 0.74;
const TIP_BLEND = 0.08;

/** The wing card's grid (quads along the span, and front to back). */
const CARD_X = 6;
const CARD_Z = 2;

const [input] = process.argv.slice(2);
if (!input) throw new Error('usage: make-gull.ts <seagull v1.glb>');
const repo = resolve(import.meta.dirname, '../../..');
const three = join(repo, 'packages/client/node_modules/three');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

const types: Record<string, string> = { '.js': 'text/javascript', '.html': 'text/html', '.glb': 'model/gltf-binary' };
const server = createServer((req, res) => {
  const url = decodeURIComponent((req.url ?? '/').split('?')[0]!);
  const file = url === '/src.glb' ? input : url === '/bake.html' ? join(import.meta.dirname, 'gull-bake.html') : url.startsWith('/three/') ? join(three, url.slice(7)) : '';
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

interface Bake {
  atlas: string;
  body: { position: number[]; normal: number[]; color: number[]; part: number[] };
  wing: { rect: { x0: number; x1: number; z0: number; z1: number }; shoulder: number[]; dihedral: number };
}
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
let bake: Bake;
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page:', e.message));
  await page.goto(`http://127.0.0.1:${port}/bake.html`);
  await page.waitForFunction('window.ready === true', null, { timeout: 60000 });
  bake = (await page.evaluate(`window.bake(${JSON.stringify({ span: SPAN, width: ATLAS_W, height: ATLAS_H, root: ROOT })})`)) as Bake;
} finally {
  await browser.close();
  server.close();
}

// The bake scales the wings' span as they are drawn (raised); laid flat they reach further. Scale the whole bird so
// the flat wings span SPAN.
{
  const k = SPAN / 2 / (bake.wing.shoulder[0]! + bake.wing.rect.x1);
  bake.body.position = bake.body.position.map((v) => v * k);
  bake.wing.shoulder = bake.wing.shoulder.map((v) => v * k);
  const r = bake.wing.rect;
  bake.wing.rect = { x0: r.x0 * k, x1: r.x1 * k, z0: r.z0 * k, z1: r.z1 * k };
}

const doc = new Document();
const buffer = doc.createBuffer();
const scene = doc.createScene('gull');
const accessor = (array: Float32Array | Uint16Array | Uint32Array, type: 'VEC2' | 'VEC3' | 'SCALAR') => doc.createAccessor().setArray(array).setType(type).setBuffer(buffer);

// --- The body: welded by position, simplified keeping its colours.
const welded = (sel: number) => {
  // Index the selected triangles by quantised position + colour.
  const { position: P, normal: N, color: C, part } = bake.body;
  const key = new Map<string, number>();
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (let v = 0; v < part.length; v++) {
    if (part[v] !== sel) continue;
    const k = `${Math.round(P[v * 3]! * 1e4)},${Math.round(P[v * 3 + 1]! * 1e4)},${Math.round(P[v * 3 + 2]! * 1e4)}`;
    let i = key.get(k);
    if (i === undefined) {
      i = pos.length / 3;
      key.set(k, i);
      pos.push(P[v * 3]!, P[v * 3 + 1]!, P[v * 3 + 2]!);
      nor.push(N[v * 3]!, N[v * 3 + 1]!, N[v * 3 + 2]!);
      col.push(C[v * 3]!, C[v * 3 + 1]!, C[v * 3 + 2]!);
    }
    idx.push(i);
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), col: new Float32Array(col), idx: new Uint32Array(idx) };
};
await MeshoptSimplifier.ready;
const simplified = (m: ReturnType<typeof welded>, tris: number) => {
  const target = Math.min(m.idx.length, tris * 3);
  const out = MeshoptSimplifier.simplifyWithAttributes(m.idx, m.pos, 3, m.col, 3, [0.5, 0.5, 0.5], null, target, 1, [])[0];
  return { ...m, idx: out };
};
const core = simplified(welded(0), BODY_TRIS);
const merge = (parts: { pos: Float32Array; nor: Float32Array; col: Float32Array; idx: Uint32Array<ArrayBufferLike> }[]) => {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (const p of parts) {
    const base = pos.length / 3;
    // Keep only the vertices the kept triangles use.
    const remap = new Map<number, number>();
    for (const i of p.idx) {
      let j = remap.get(i);
      if (j === undefined) {
        j = base + remap.size;
        remap.set(i, j);
        pos.push(p.pos[i * 3]!, p.pos[i * 3 + 1]!, p.pos[i * 3 + 2]!);
        nor.push(p.nor[i * 3]!, p.nor[i * 3 + 1]!, p.nor[i * 3 + 2]!);
        col.push(p.col[i * 3]!, p.col[i * 3 + 1]!, p.col[i * 3 + 2]!);
      }
      idx.push(j);
    }
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), col: new Float32Array(col), idx: new Uint16Array(idx) };
};
const body = merge([core]);
// The source's plumage is cream; a herring gull's head and body are white. Neutralise every pale, barely warm vertex
// (not the bill, the eye or the dark tail tips) to its own brightness in grey.
for (let i = 0; i < body.col.length; i += 3) {
  const [r, g, b] = [body.col[i]!, body.col[i + 1]!, body.col[i + 2]!];
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (l > 0.25 && r - b < 0.25) body.col.set([l * 1.02, l * 1.02, l * 1.04].map((v) => Math.min(1, v)), i);
}
// The mantle: the back, from the shoulders to the base of the tail, grey like the upper wing.
{
  const top = Math.max(...Array.from({ length: body.pos.length / 3 }, (_, i) => body.pos[i * 3 + 1]!));
  for (let i = 0; i < body.pos.length / 3; i++) {
    const [x, y, z] = [body.pos[i * 3]!, body.pos[i * 3 + 1]!, body.pos[i * 3 + 2]!];
    const ny = body.nor[i * 3 + 1]!;
    const k = Math.min(1, Math.max(0, (ny - 0.25) / 0.35)) * (z > -0.06 && z < 0.2 ? 1 : 0) * (y > top - 0.09 ? 1 : 0) * (Math.abs(x) < 0.09 ? 1 : 0);
    if (!k) continue;
    for (let c = 0; c < 3; c++) {
      const lin = Math.pow(MANTLE[c]! / 255, 2.2);
      body.col[i * 3 + c] = body.col[i * 3 + c]! * (1 - k) + lin * k;
    }
  }
}
const bodyMat = doc.createMaterial('gull-body').setRoughnessFactor(0.8).setMetallicFactor(0);
const bodyPrim = doc
  .createPrimitive()
  .setAttribute('POSITION', accessor(body.pos, 'VEC3'))
  .setAttribute('NORMAL', accessor(body.nor, 'VEC3'))
  .setAttribute('COLOR_0', accessor(body.col, 'VEC3'))
  .setIndices(accessor(body.idx, 'SCALAR'))
  .setMaterial(bodyMat);
scene.addChild(doc.createNode('gull-body').setMesh(doc.createMesh('gull-body').addPrimitive(bodyPrim)));

// --- The wing card: above (facing +Y) and below (facing -Y), on the atlas's two halves.
const { rect } = bake.wing;
const pos: number[] = [];
const nor: number[] = [];
const uv: number[] = [];
const idx: number[] = [];
for (const below of [false, true]) {
  const base = pos.length / 3;
  for (let k = 0; k <= CARD_Z; k++) {
    for (let i = 0; i <= CARD_X; i++) {
      const fx = i / CARD_X;
      const fz = k / CARD_Z;
      pos.push(rect.x0 + (rect.x1 - rect.x0) * fx, below ? -0.002 : 0, rect.z0 + (rect.z1 - rect.z0) * fz);
      nor.push(0, below ? -1 : 1, 0);
      // glTF's v runs down the image: above, the leading edge (z0) at the top of the top half; below, the trailing edge
      // (z1) at the top of the bottom half.
      uv.push(fx, below ? 0.5 + 0.5 * (1 - fz) : 0.5 * fz);
    }
  }
  for (let k = 0; k < CARD_Z; k++) {
    for (let i = 0; i < CARD_X; i++) {
      const a = base + k * (CARD_X + 1) + i;
      const b = a + 1;
      const c = a + CARD_X + 1;
      const d = c + 1;
      // Counter-clockwise seen from the side the half faces.
      if (below) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  }
}
// The atlas: bleed each cut-out's colour into the clear texels round it, so filtering never pulls in black.
const png = Buffer.from(bake.atlas.split(',')[1]!, 'base64');
const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const px = new Uint8ClampedArray(data);
for (let pass = 0; pass < 8; pass++) {
  const src = new Uint8ClampedArray(px);
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const o = (y * info.width + x) * 4;
      if (src[o + 3]! > 0) continue;
      let r = 0, g = 0, b = 0, n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= info.width || yy >= info.height) continue;
        const q = (yy * info.width + xx) * 4;
        if (src[q + 3]! === 0 && src[q]! + src[q + 1]! + src[q + 2]! === 0) continue;
        r += src[q]!; g += src[q + 1]!; b += src[q + 2]!; n++;
      }
      if (n) { px[o] = r / n; px[o + 1] = g / n; px[o + 2] = b / n; }
    }
  }
}
// The species' colours, by where each texel is on the wing: u across the span (0 shoulder, 1 tip), v front to back.
{
  const half = info.height / 2;
  let lum = 0, n = 0;
  for (let o = 0; o < px.length; o += 4) if (px[o + 3]! >= 128) { lum += px[o]! + px[o + 1]! + px[o + 2]!; n++; }
  const mean = lum / n / 3;
  for (let y = 0; y < info.height; y++) {
    const below = y >= half;
    // Front-to-back position (0 leading edge, 1 trailing edge) in either half.
    const fz = below ? 1 - (y - half) / half : y / half;
    for (let x = 0; x < info.width; x++) {
      const o = (y * info.width + x) * 4;
      const u = x / (info.width - 1);
      // Detail: the texel's brightness against the wing's mean, so feathers stay drawn.
      const d = Math.min(1.25, ((px[o]! + px[o + 1]! + px[o + 2]!) / 3) / mean);
      // The black tips reach further in along the trailing edge than the leading edge (the outer primaries).
      const t = Math.min(1, Math.max(0, (u - TIP_FROM - (1 - fz) * 0.08) / TIP_BLEND));
      // A white "mirror" spot on the outermost primaries, just in from the tip.
      const mirror = u > 0.9 && u < 0.96 && fz > 0.35 && fz < 0.8 ? 1 : 0;
      const base = below ? [236, 238, 240] : MANTLE;
      for (let c = 0; c < 3; c++) {
        const col = base[c]! * (1 - t) + TIP[c]! * t;
        px[o + c] = Math.min(255, (mirror ? 240 : col) * d);
      }
    }
  }
}
// Alpha cut or not (the wing is alpha-tested).
for (let o = 3; o < px.length; o += 4) px[o] = px[o]! >= 128 ? 255 : 0;
const atlas = await sharp(Buffer.from(px), { raw: { width: info.width, height: info.height, channels: 4 } }).png({ compressionLevel: 9 }).toBuffer();
const tex = doc.createTexture('gull-wing').setImage(atlas).setMimeType('image/png');
const wingMat = doc.createMaterial('gull-wing').setBaseColorTexture(tex).setAlphaMode('MASK').setAlphaCutoff(0.5).setRoughnessFactor(0.85).setMetallicFactor(0);
const wingPrim = doc
  .createPrimitive()
  .setAttribute('POSITION', accessor(new Float32Array(pos), 'VEC3'))
  .setAttribute('NORMAL', accessor(new Float32Array(nor), 'VEC3'))
  .setAttribute('TEXCOORD_0', accessor(new Float32Array(uv), 'VEC2'))
  .setIndices(accessor(new Uint16Array(idx), 'SCALAR'))
  .setMaterial(wingMat);
scene.addChild(doc.createNode('gull-wing').setMesh(doc.createMesh('gull-wing').addPrimitive(wingPrim)));

await doc.transform(weld());
const out = join(repo, 'assets/models/birds/gull.glb');
mkdirSync(join(repo, 'assets/models/birds'), { recursive: true });
await io.write(out, doc);
const s = bake.wing.shoulder.map((v) => v.toFixed(3)).join(', ');
console.error(`${out}: body ${body.idx.length / 3} tris, wing card ${idx.length / 3} tris, shoulder [${s}], dihedral ${bake.wing.dihedral.toFixed(3)} rad, card x ${rect.x0.toFixed(3)}..${rect.x1.toFixed(3)} z ${rect.z0.toFixed(3)}..${rect.z1.toFixed(3)}`);
