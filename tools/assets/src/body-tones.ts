/**
 * Skin and hair tones of the player bodies (character customization C3), read from the source models: skin from the
 * body texture under the finger vertices (always bare), hair from the opaque texels of the alpha-card texture, and the
 * outfit's main colours (k-means over the body texture's non-skin texels, largest first). The client's outfit dye
 * recolours the texels of the first two colours and leaves skin alone. Colours are YCbCr (Y 0..1, Cb and Cr -0.5..0.5). Run: pnpm --filter @game/assets exec tsx src/body-tones.ts
 * It writes packages/client/src/body-tones.json.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { NodeIO, type Primitive, type Texture } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

async function pixels(t: Texture): Promise<{ data: Buffer; w: number; h: number }> {
  const { data, info } = await sharp(Buffer.from(t.getImage()!)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

export const ycc = (r: number, g: number, b: number): [number, number, number] => {
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  return [y, (b - y) * 0.564, (r - y) * 0.713];
};
/** Luma counts for less than colour: one garment in light and shade is one colour. */
const W = [0.35, 1.6, 1.6] as const;
const dist = (a: readonly number[], b: readonly number[]): number => W[0] * (a[0]! - b[0]!) ** 2 + W[1] * (a[1]! - b[1]!) ** 2 + W[2] * (a[2]! - b[2]!) ** 2;
/** The skin test the client's shader makes (keep the two in step): chroma near the skin tone, luma within a shaded range of it. */
export function skinness(c: readonly number[], skin: readonly number[]): number {
  const d = Math.hypot(c[1]! - skin[1]!, c[2]! - skin[2]!);
  const ratio = c[0]! / Math.max(skin[0]!, 1e-3);
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  return clamp(1 - (d - 0.03) / 0.04) * clamp((ratio - 0.25) / 0.15) * clamp((1.6 - ratio) / 0.2);
}

/** k-means with a fixed start (evenly spaced samples), so the output is the same every run. */
function kmeans(xs: number[][], k: number): { centre: number[]; count: number }[] {
  let c = Array.from({ length: k }, (_, i) => [...xs[Math.floor(((i + 0.5) * xs.length) / k)]!]);
  let assign: number[] = [];
  for (let it = 0; it < 25; it++) {
    assign = xs.map((x) => { let best = 0; for (let j = 1; j < k; j++) if (dist(x, c[j]!) < dist(x, c[best]!)) best = j; return best; });
    c = c.map((old, j) => {
      const mine = xs.filter((_, i) => assign[i] === j);
      return mine.length ? [0, 1, 2].map((a) => mine.reduce((s, x) => s + x[a]!, 0) / mine.length) : old;
    });
  }
  return c.map((centre, j) => ({ centre, count: assign.filter((a) => a === j).length })).sort((a, b) => b.count - a.count);
}

const hex = (c: number[]): string => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');

/** Median per channel: robust to the odd nail or ring under a finger. */
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? 0;
};

async function tones(file: string): Promise<Tones> {
  const doc = await io.read(file);
  const skin = doc.getRoot().listSkins()[0]!;
  const joints = skin.listJoints().map((j) => j.getName());
  const finger = new Set(joints.flatMap((n, i) => (/finger/i.test(n) ? [i] : [])));
  let body: Primitive | null = null;
  let cards: Primitive | null = null;
  let headTop = 0;
  let headBottom = 0;
  let faceZ = 1;
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
    const name = p.getMaterial()?.getName() ?? '';
    if (name.endsWith('_body')) body = p;
    if (name.endsWith('_opacity')) cards = p;
    if (name.endsWith('_head')) {
      headTop = p.getAttribute('POSITION')!.getMax([])[1]!;
      headBottom = p.getAttribute('POSITION')!.getMin([])[1]!;
      // Which way the face looks: the nose stands furthest out of the head's middle line, at about eye height.
      const pos = p.getAttribute('POSITION')!;
      const v = [0, 0, 0];
      let zMin = Infinity, zMax = -Infinity, all = [Infinity, -Infinity];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        all = [Math.min(all[0]!, v[2]!), Math.max(all[1]!, v[2]!)];
        if (Math.abs(v[0]!) < 0.015 && v[1]! > headTop - 0.2 && v[1]! < headTop - 0.08) { zMin = Math.min(zMin, v[2]!); zMax = Math.max(zMax, v[2]!); }
      }
      const mid = (all[0]! + all[1]!) / 2;
      faceZ = zMax - mid > mid - zMin ? 1 : -1;
    }
  }
  if (!body) throw new Error(`${file}: no body`);
  const tex = await pixels(body.getMaterial()!.getBaseColorTexture()!);
  const uv = body.getAttribute('TEXCOORD_0')!;
  const js = body.getAttribute('JOINTS_0')!;
  const ws = body.getAttribute('WEIGHTS_0')!;
  const r: number[] = [], g: number[] = [], b: number[] = [];
  const a4 = [0, 0, 0, 0], w4 = [0, 0, 0, 0], t2 = [0, 0];
  for (let i = 0; i < uv.getCount(); i++) {
    js.getElement(i, a4);
    ws.getElement(i, w4);
    let w = 0;
    for (let k = 0; k < 4; k++) if (finger.has(a4[k]!)) w += w4[k]!;
    if (w < 0.6) continue;
    uv.getElement(i, t2);
    const x = Math.min(tex.w - 1, Math.max(0, Math.floor((t2[0]! - Math.floor(t2[0]!)) * tex.w)));
    const y = Math.min(tex.h - 1, Math.max(0, Math.floor((t2[1]! - Math.floor(t2[1]!)) * tex.h)));
    const o = (y * tex.w + x) * 4;
    r.push(tex.data[o]!); g.push(tex.data[o + 1]!); b.push(tex.data[o + 2]!);
  }
  if (!r.length) throw new Error(`${file}: no finger vertices`);
  let hair: string | null = null;
  const cardTex = cards?.getMaterial()?.getBaseColorTexture();
  if (cardTex) {
    const c = await pixels(cardTex);
    const hr: number[] = [], hg: number[] = [], hb: number[] = [];
    for (let o = 0; o < c.data.length; o += 4) if (c.data[o + 3]! > 200) { hr.push(c.data[o]!); hg.push(c.data[o + 1]!); hb.push(c.data[o + 2]!); }
    if (hr.length) hair = hex([median(hr), median(hg), median(hb)]);
  }
  const skinRgb = [median(r), median(g), median(b)];
  const skinYcc = ycc(skinRgb[0]! / 255, skinRgb[1]! / 255, skinRgb[2]! / 255);
  // Every 5th texel that isn't skin or the atlas's empty black.
  const cloth: number[][] = [];
  for (let o = 0; o < tex.data.length; o += 4 * 5) {
    const c = ycc(tex.data[o]! / 255, tex.data[o + 1]! / 255, tex.data[o + 2]! / 255);
    if (c[0] > 0.02 && skinness(c, skinYcc) < 0.2) cloth.push(c);
  }
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const outfit = kmeans(cloth, 4).map((k) => k.centre.map(round));
  return { skin: hex(skinRgb), skinYcc: skinYcc.map(round), hair, headTop: round(headTop), headBottom: round(headBottom), faceZ, outfit };
}

/** `headTop`, `headBottom`: the head mesh's height range in the bind pose (m), and `faceZ` the way the face looks (±Z), so the hair dye keeps off the eyes. */
interface Tones { skin: string; skinYcc: number[]; hair: string | null; headTop: number; headBottom: number; faceZ: number; outfit: number[][] }

const look = readFileSync(join(root, 'packages/shared/src/look.ts'), 'utf8');
const models = [...look.matchAll(/model: '(characters\/civilian-\d+)'/g)].map((m) => m[1]!);
const out: Record<string, Tones> = {};
if (process.argv[1]?.endsWith('body-tones.ts')) for (const id of models) {
  out[id] = await tones(join(root, 'assets/models', `${id}.glb`));
  console.log(id, JSON.stringify(out[id]));
}
if (Object.keys(out).length) writeFileSync(join(root, 'packages/client/src/body-tones.json'), JSON.stringify(out, null, 1) + '\n');
