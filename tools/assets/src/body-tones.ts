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
  let cardBox: { min: number[]; max: number[] } | null = null;
  let headTop = 0;
  let headBottom = 0;
  let faceZ = 1;
  const headPts: number[][] = [];
  const cardPts: number[][] = [];
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
    const name = p.getMaterial()?.getName() ?? '';
    if (name.endsWith('_body')) body = p;
    if (name.endsWith('_opacity')) { cards = p; cardPts.push(...points(p)); cardBox = { min: p.getAttribute('POSITION')!.getMin([]), max: p.getAttribute('POSITION')!.getMax([]) }; }
    if (name.endsWith('_head')) {
      headPts.push(...points(p));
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
  const joint = (re: RegExp): number[] => skin.listJoints().find((j) => re.test(j.getName()))!.getWorldTranslation();
  const bodyPts = points(body);
  // Which body vertices are bare skin (the watch keeps off sleeves).
  const bodySkin = bodyPts.map((_, i) => {
    uv.getElement(i, t2);
    const x = Math.min(tex.w - 1, Math.max(0, Math.floor((t2[0]! - Math.floor(t2[0]!)) * tex.w)));
    const y = Math.min(tex.h - 1, Math.max(0, Math.floor((t2[1]! - Math.floor(t2[1]!)) * tex.h)));
    const o = (y * tex.w + x) * 4;
    return skinness(ycc(tex.data[o]! / 255, tex.data[o + 1]! / 255, tex.data[o + 2]! / 255), skinYcc) > 0.5;
  });
  const bodyPos = body.getAttribute('POSITION')!;
  const fit = { ...fitOf(headPts, cardPts, headTop, faceZ, joint(/ Head$/), joint(/ LEye$/), joint(/ REye$/)), chain: chainOf(bodyPts, joint(/ Neck$/), faceZ), watch: watchOf(bodyPts, joint(/ L Forearm$/), joint(/ L Hand$/), joint(/ L Finger0$/), bodySkin) };
  return { skin: hex(skinRgb), skinYcc: skinYcc.map(round), hair, headTop: round(headTop), headBottom: round(headBottom), bodyBottom: round(bodyPos.getMin([])[1]!), bodyTop: round(bodyPos.getMax([])[1]!), cards: cardBox && { min: cardBox.min.map(round), max: cardBox.max.map(round) }, ankle: round(joint(/ L Foot$/)[1]!), faceZ, outfit, fit };
}

function points(p: Primitive): number[][] {
  const pos = p.getAttribute('POSITION')!;
  return Array.from({ length: pos.getCount() }, (_, i) => pos.getElement(i, [0, 0, 0]));
}

/**
 * Where accessories sit on this head (character customization C4), in the bind pose (m): the hat band round the
 * skull and hair a little above the brow, the crown (the highest scalp or hair over it), and the eyes for eyewear.
 */
export function fitOf(head: number[][], cards: number[][], top: number, faceZ: number, headJoint: number[], leftEye: number[], rightEye: number[]): Fit {
  const round = (v: number) => Math.round(v * 1000) / 1000;
  // The eyes from the rig's eye joints (the eyeballs' centres); the lenses go in front of the brow above them.
  const eyeY = (leftEye[1]! + rightEye[1]!) / 2;
  // The band 7 cm under the top of the head, and never over 5.5 cm above the eyes: hair modelled up off the scalp (an
  // afro) would lift it off the forehead.
  const band = Math.min(top - 0.07, eyeY + 0.055);
  const at = (pts: number[][], y: number, dy: number) => pts.filter((v) => Math.abs(v[1]! - y) < dy);
  const ring = at(head, band, 0.012);
  const hairRing = at(cards, band, 0.012);
  const span = (pts: number[][], a: number) => [Math.min(...pts.map((v) => v[a]!)), Math.max(...pts.map((v) => v[a]!))] as const;
  // The skull from its width, the forehead and the head joint (which sits under the middle of the skull, front to
  // back): a bun or ponytail modelled in the head mesh would make its back lie.
  const [x0, x1] = span(ring, 0);
  const cx = (x0 + x1) / 2;
  const skullX = (x1 - x0) / 2;
  // The forehead slopes forward going down: take its front over the depth a hat covers, from 4 cm under the band.
  const forehead = head.filter((v) => Math.abs(v[0]! - cx) < 0.03 && v[1]! > band - 0.04 && v[1]! < band + 0.01);
  const front = Math.max(...forehead.map((v) => v[2]! * faceZ)) * faceZ;
  const cz = headJoint[2]!;
  const skullZ = Math.max(skullX * 1.05, Math.min(skullX * 1.45, (front - cz) * faceZ));
  // Hair widens the band where it hugs the head (long hair hanging off the back or a bun doesn't), at most by half.
  const grow = hairRing.reduce((g, v) => {
    const d = Math.hypot((v[0]! - cx) / skullX, (v[2]! - cz) / skullZ);
    return d < 1.35 ? Math.max(g, d) : g;
  }, 1);
  const rx = skullX * Math.min(grow, 1.5);
  const rz = skullZ * Math.min(grow, 1.5);
  // A bun or a top knot behind the skull: how far back the hair reaches over the band, as a share of the skull's
  // half depth, so a hat's back can stretch over it (1 when there is none).
  const behind = head.filter((v) => v[1]! > band - 0.03 && Math.abs(v[0]! - cx) < rx * 0.7).map((v) => (v[2]! - cz) * -faceZ);
  const bun = Math.min(1.8, Math.max(1, (Math.max(...behind) + 0.012) / rz));
  const over = [...head, ...cards].filter((v) => v[1]! > band && Math.hypot((v[0]! - cx) / rx, (v[2]! - cz) / rz) < 0.8);
  const crown = Math.max(top, ...over.map((v) => v[1]!));
  // The head mesh's own crown (the skull, or hair modelled close on it): a hat sits on this, and hair cards above the
  // band are hidden under it (a big afro or dreadlocks would otherwise lift it off the head).
  const scalpTop = Math.max(top, ...head.filter((v) => v[1]! > band && Math.hypot((v[0]! - cx) / skullX, (v[2]! - cz) / skullZ) < 0.8).map((v) => v[1]!));
  const eyeRing = at(head, eyeY, 0.01);
  const temple = Math.max(...eyeRing.map((v) => Math.abs(v[0]! - cx)));
  const brow = Math.max(...head.filter((v) => Math.abs(v[0]! - cx) < 0.05 && Math.abs(v[1]! - (eyeY + 0.01)) < 0.006).map((v) => v[2]! * faceZ)) * faceZ;
  return { cx: round(cx), cz: round(cz), band: round(band), rx: round(rx), rz: round(rz), bun: round(bun), crown: round(crown), skullX: round(skullX), skullZ: round(skullZ), scalpTop: round(scalpTop), eyeY: round(eyeY), eyeZ: round(brow), temple: round(temple) };
}

/**
 * The gold chain's path (C4): eight points round the neck, from the front on the chest round by the left. It is a
 * smooth drape fitted to two measurements, the neck's girth a little above its joint and how far the chest stands out
 * in front, because the slices of a sparse mesh would make it zigzag. Each point is [x, y, z] in the bind pose.
 */
export function chainOf(bodyPts: number[][], neck: number[], faceZ: number): number[][] {
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  let girth = 0;
  let chest = 0;
  for (const v of bodyPts) {
    const dx = v[0]! - neck[0]!, dz = v[2]! - neck[2]!;
    if (Math.abs(v[1]! - (neck[1]! + 0.03)) < 0.01 && Math.hypot(dx, dz) < 0.1) girth = Math.max(girth, Math.hypot(dx, dz));
    if (Math.abs(dx) < 0.025 && Math.abs(v[1]! - (neck[1]! - 0.075)) < 0.01) chest = Math.max(chest, dz * faceZ);
  }
  const r = clamp(girth, 0.045, 0.085);
  const f = clamp(chest, r + 0.01, 0.17) + 0.006;
  // [sideways, forward, height] round the neck: front, front-left, left, back-left, back, back-right, right, front-right.
  const ring: [number, number, number][] = [
    [0, f, -0.075], [r + 0.012, f * 0.72, -0.045], [r + 0.02, 0.005, -0.008], [(r + 0.012) * 0.75, -(r + 0.01) * 0.8, 0.006],
    [0, -(r + 0.008), 0.012], [-(r + 0.012) * 0.75, -(r + 0.01) * 0.8, 0.006], [-(r + 0.02), 0.005, -0.008], [-(r + 0.012), f * 0.72, -0.045],
  ];
  // Lift each point off the body (a collar, a hood) where the surface stands further out than the drape.
  return ring.map(([x, fw, y]) => {
    const want = Math.hypot(x, fw);
    const dir = [-x / want, fw * faceZ / want];
    let surface = 0;
    for (const v of bodyPts) {
      if (Math.abs(v[1]! - (neck[1]! + y)) > 0.012) continue;
      const dx = v[0]! - neck[0]!, dz = v[2]! - neck[2]!;
      const d = Math.hypot(dx, dz);
      if (d < 0.02 || d > want + 0.035 || (dx * dir[0]! + dz * dir[1]!) / d < Math.cos(0.3)) continue;
      surface = Math.max(surface, (dx * dir[0]! + dz * dir[1]!));
    }
    const r = Math.max(want, surface + 0.005);
    return [round(neck[0]! + dir[0]! * r), round(neck[1]! + y), round(neck[2]! + dir[1]! * r)];
  });
}

/**
 * Where the watch goes (C4): the wrist 2.5 cm up the forearm from the hand joint, the forearm's direction, and the
 * wrist's cross-section as an ellipse (a wrist is flatter than it is deep): its long axis and both half widths.
 */
export function watchOf(bodyPts: number[][], forearm: number[], hand: number[], thumb: number[], skin?: readonly boolean[]): Watch {
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const sub = (p: number[], q: number[]) => [0, 1, 2].map((k) => p[k]! - q[k]!);
  const dot = (p: number[], q: number[]) => p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]!;
  const len = Math.hypot(...sub(hand, forearm));
  const dir = sub(hand, forearm).map((v) => v / len);
  // Two axes across the forearm.
  const helper = Math.abs(dir[1]!) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u0 = sub(helper, dir.map((v) => v * dot(helper, dir)));
  const ul = Math.hypot(...u0);
  const u = u0.map((v) => v / ul);
  const w = [dir[1]! * u[2]! - dir[2]! * u[1]!, dir[2]! * u[0]! - dir[0]! * u[2]!, dir[0]! * u[1]! - dir[1]! * u[0]!];
  // The wrist `up` metres from the hand joint (±1.2 cm), as points across the forearm, and the share of them that is
  // bare skin. `bareOnly` keeps just the skin.
  const slice = (up: number, bareOnly = false): { at: number[]; ring: [number, number][]; bare: number } => {
    const at = [0, 1, 2].map((k) => hand[k]! - dir[k]! * up);
    const ring: [number, number][] = [];
    let bare = 0, all = 0;
    bodyPts.forEach((v, i) => {
      const d = sub(v, at);
      if (Math.abs(dot(d, dir)) > 0.012) return;
      const p: [number, number] = [dot(d, u), dot(d, w)];
      if (Math.hypot(...p) >= 0.07) return;
      all++;
      const isBare = !skin || skin[i]!;
      if (isBare) bare++;
      if (isBare || !bareOnly) ring.push(p);
    });
    return { at, ring, bare: all ? bare / all : 0 };
  };
  // 2.5 cm up the forearm on a bare arm. A long sleeve reaches the hand on these models, so there the watch goes on
  // the bare wrist just out of the cuff, sized to the skin: the cuff's edge overlaps the strap, the way a watch peeks
  // out of a sleeve, instead of a strap stretched round the cloth.
  // 2.5 cm up the forearm on a bare arm. A long sleeve reaches the hand on these models, so there the watch goes just
  // out of the cuff on a wrist of ordinary size round the bones' line: the cuff's edge overlaps the strap, the way a
  // watch peeks out of a sleeve, instead of a strap stretched round the cloth.
  const wrist = slice(0.025);
  const sleeved = wrist.bare <= 0.9;
  const { at, ring } = sleeved ? slice(0.004) : wrist;
  // The back of the hand (where the face goes): for a left hand, the thumb crossed with the way the fingers point.
  const th = sub(thumb, hand);
  const b0 = [th[1]! * dir[2]! - th[2]! * dir[1]!, th[2]! * dir[0]! - th[0]! * dir[2]!, th[0]! * dir[1]! - th[1]! * dir[0]!];
  const bl = Math.hypot(...b0);
  const back = b0.map((v) => v / bl);
  const bp: [number, number] = [dot(back, u), dot(back, w)];
  if (ring.length < 6) return { at: at.map(round), dir: dir.map(round), axis: u.map(round), a: 0.03, b: 0.024, back: back.map(round), rb: 0.024 };
  // The cross-section's principal axes.
  const m = ring.reduce((s, p) => [s[0]! + p[0] / ring.length, s[1]! + p[1] / ring.length], [0, 0]);
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of ring) { sxx += (p[0] - m[0]!) ** 2; syy += (p[1] - m[1]!) ** 2; sxy += (p[0] - m[0]!) * (p[1] - m[1]!); }
  const t = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const e1 = [Math.cos(t), Math.sin(t)], e2 = [-Math.sin(t), Math.cos(t)];
  const axis = [0, 1, 2].map((k) => u[k]! * e1[0]! + w[k]! * e1[1]!);
  if (sleeved) {
    const [ea, eb] = [0.031, 0.022];
    const c = bp[0] * e1[0]! + bp[1] * e1[1]!, s2 = bp[0] * e2[0]! + bp[1] * e2[1]!;
    const rb = (ea * eb) / Math.hypot(eb * c, ea * s2);
    return { at: at.map(round), dir: dir.map(round), axis: axis.map(round), a: ea, b: eb, back: back.map(round), rb: round(rb) };
  }
  const a = Math.max(...ring.map((p) => Math.abs((p[0] - m[0]!) * e1[0]! + (p[1] - m[1]!) * e1[1]!)));
  const b = Math.max(...ring.map((p) => Math.abs((p[0] - m[0]!) * e2[0]! + (p[1] - m[1]!) * e2[1]!)));
  const centre = [0, 1, 2].map((k) => at[k]! + u[k]! * m[0]! + w[k]! * m[1]!);
  const rb = Math.max(...ring.map((p) => (p[0] - m[0]!) * bp[0] + (p[1] - m[1]!) * bp[1]));
  return { at: centre.map(round), dir: dir.map(round), axis: axis.map(round), a: round(a), b: round(b), back: back.map(round), rb: round(rb) };
}

/** The watch's place: wrist centre, forearm direction, the cross-section's long axis and half widths, and the back of the hand and how far its skin is from the centre. */
export interface Watch { at: number[]; dir: number[]; axis: number[]; a: number; b: number; back: number[]; rb: number }

/** Accessory fit (see fitOf): hat band centre, height and radii, crown height, and the eyes' height, front (z) and the head's half width there. */
export interface Fit { cx: number; cz: number; band: number; rx: number; rz: number; bun: number; crown: number; skullX: number; skullZ: number; scalpTop: number; eyeY: number; eyeZ: number; temple: number }

/** `bodyBottom`, `bodyTop`: the body mesh's height range, and `ankle` the foot joint's height (the outfit dye fades out over the shoes). `headTop`, `headBottom`: the head mesh's height range in the bind pose (m), and `faceZ` the way the face looks (±Z), so the hair dye keeps off the eyes. */
interface Tones { skin: string; skinYcc: number[]; hair: string | null; headTop: number; headBottom: number; bodyBottom: number; bodyTop: number; cards: { min: number[]; max: number[] } | null; ankle: number; faceZ: number; outfit: number[][]; fit: Fit & { chain: number[][]; watch: Watch } }

const look = readFileSync(join(root, 'packages/shared/src/look.ts'), 'utf8');
// Player bodies, then the street cast (pedestrians get the same dyes and accessories).
const cast = readFileSync(join(root, 'packages/client/src/pedestrians-view.ts'), 'utf8');
const models = [...new Set([...look.matchAll(/model: '(characters\/civilian-\d+)'/g), ...cast.matchAll(/model: '(characters\/civilian-\d+)'/g)].map((m) => m[1]!))];
const out: Record<string, Tones> = {};
if (process.argv[1]?.endsWith('body-tones.ts')) for (const id of models) {
  out[id] = await tones(join(root, 'assets/models', `${id}.glb`));
  console.log(id, JSON.stringify(out[id]));
}
if (Object.keys(out).length) writeFileSync(join(root, 'packages/client/src/body-tones.json'), JSON.stringify(out, null, 1).replace(/\[[-\d.,\s]+\]/g, (a) => a.replace(/\s+/g, '')) + '\n');
