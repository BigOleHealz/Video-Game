import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { clamp, exp, float, max, mix, positionGeometry, pow, smoothstep, step, texture, uniform, vec3 } from 'three/tsl';
import { HAIR_COLOURS, HATS, OUTFIT_COLOURS, type Look } from '@game/shared';
import TONES from './body-tones.json';
import { bodyOf } from './player-look';

/**
 * Outfit and hair colours (docs/PLAN.md, character customization C3). Rocketbox clothes are baked into one texture
 * with the skin, so a dye is a recolour in the shader: each texel is tested against the body's skin tone and its
 * outfit's main colours (tools/assets/src/body-tones.ts measures them from the source textures) and the texels of the
 * chosen garment colours take the dye, keeping their own light and shade. Hair cards take the hair colour the same way.
 *
 * Materials are shared by everyone wearing the same body in the same colours, and freed with `disposeDyes()`.
 */

/** Where accessories sit on a body, in its bind pose (tools/assets/src/body-tones.ts fitOf, chainOf, watchOf). */
export interface BodyFit {
  cx: number;
  cz: number;
  band: number;
  rx: number;
  rz: number;
  /** How far back a bun reaches, as a share of rz (1: none). */
  bun: number;
  crown: number;
  /** The skull's half widths at the band, and the head mesh's own top (hair cards left out). */
  skullX: number;
  skullZ: number;
  scalpTop: number;
  eyeY: number;
  eyeZ: number;
  temple: number;
  chain: number[][];
  watch: { at: number[]; dir: number[]; axis: number[]; a: number; b: number; back: number[]; rb: number };
}

export interface BodyTones {
  skin: string;
  skinYcc: number[];
  hair: string | null;
  headTop: number;
  headBottom: number;
  /** The body mesh's height range and the foot joint's height in the bind pose (m): the outfit dye fades out over the shoes. */
  bodyBottom: number;
  bodyTop: number;
  ankle: number;
  /** The hair cards' bounds in the bind pose (m), or null for a body without them. */
  cards: { min: number[]; max: number[] } | null;
  faceZ: number;
  outfit: number[][];
  fit: BodyFit;
}

const tones = TONES as Record<string, BodyTones>;

/** The measured tones of a body's model, or undefined for one the table doesn't have. */
export const tonesOf = (model: string): BodyTones | undefined => tones[model];

/** sRGB hex to sRGB 0..1 (the space the tones were measured in). */
const srgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
const luma = (c: readonly number[]): number => 0.299 * c[0]! + 0.587 * c[1]! + 0.114 * c[2]!;

/** YCbCr of an sRGB node (the same transform as body-tones.ts). */
function ycc(c: Node<'vec3'>): { y: Node<'float'>; cb: Node<'float'>; cr: Node<'float'> } {
  const y = c.x.mul(0.299).add(c.y.mul(0.587)).add(c.z.mul(0.114));
  return { y, cb: c.z.sub(y).mul(0.564), cr: c.x.sub(y).mul(0.713) };
}

/** A dye over a texel of luma `y` from a garment colour of luma `from`: the dye's colour, the texel's shading. */
const dyed = (dye: [number, number, number], y: Node<'float'>, from: number, gain = 0.92): Node<'vec3'> =>
  paint(dye).mul(clamp(y.div(u(Math.max(from, 0.03))), 0, 2.2).mul(gain));

/**
 * A dye colour as a uniform, not a constant: every colour of a body then compiles to the same shader, so a crowd in a
 * hundred colours builds one pipeline per body rather than one per colour (pedestrians are dyed as they walk into view).
 */
const paint = (c: readonly [number, number, number]): Node<'vec3'> => uniform(new THREE.Vector3(c[0], c[1], c[2]));
const u = (v: number): Node<'float'> => uniform(v);

const cache = new Map<string, THREE.Material>();
const keys = new WeakMap<THREE.Material, number>();
let nextKey = 1;
const keyOf = (m: THREE.Material): number => {
  let k = keys.get(m);
  if (k === undefined) keys.set(m, (k = nextKey++));
  return k;
};

/** The source material with `colorNode` replaced, copying what the glTF material carries. */
function nodeMaterial(src: THREE.MeshStandardMaterial, colour: Node<'vec3'>): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ map: src.map, normalMap: src.normalMap, roughness: src.roughness, metalness: src.metalness, side: src.side, transparent: src.transparent, alphaTest: src.alphaTest });
  m.name = src.name;
  m.colorNode = colour;
  return m;
}

/** The body material in these outfit colours (null leaves a colour as scanned). */
function bodyDye(src: THREE.MeshStandardMaterial, t: BodyTones, first: string | null, second: string | null, shoes: Shoes): THREE.Material {
  const key = `b${keyOf(src)}:${first}:${second}:${shoes.lo.toFixed(4)}:${shoes.hi.toFixed(4)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const lin = texture(src.map!).rgb;
  // The tones are sRGB; the texture reads linear.
  const g = pow(max(lin, vec3(0)), vec3(1 / 2.2));
  const c = ycc(g);
  // Every number that differs between bodies is a uniform too, so all dyed bodies share one shader.
  const [sy, scb, scr] = (t.skinYcc as [number, number, number]).map((v) => u(v)) as [Node<'float'>, Node<'float'>, Node<'float'>];
  const chroma = c.cb.sub(scb).mul(c.cb.sub(scb)).add(c.cr.sub(scr).mul(c.cr.sub(scr))).sqrt();
  const ratio = c.y.div(u(Math.max(t.skinYcc[0]!, 1e-3)));
  const skin = clamp(float(1).sub(chroma.sub(0.03).div(0.04)), 0, 1).mul(clamp(ratio.sub(0.25).div(0.15), 0, 1)).mul(clamp(float(1.6).sub(ratio).div(0.2), 0, 1));
  // How near the texel is to each of the outfit's colours, as shares that add to 1.
  const near = t.outfit.map(([y, cb, cr]) => exp(c.y.sub(u(y!)).pow(2).mul(0.35).add(c.cb.sub(u(cb!)).pow(2).mul(1.6)).add(c.cr.sub(u(cr!)).pow(2).mul(1.6)).div(-0.004)));
  const total = near.reduce<Node<'float'>>((a, b) => a.add(b), float(1e-6));
  // Shoes keep their own colour: a dark outfit and dark shoes often share a cluster.
  const cloth = float(1).sub(skin).mul(smoothstep(u(shoes.lo), u(shoes.hi), positionGeometry.y));
  let out: Node<'vec3'> = g;
  // Both slots are always in the shader, a slot left as scanned weighted out by a uniform: one shader per body for any dye.
  const apply = (slot: number, hex: string | null): void => {
    if (!t.outfit[slot]) return;
    const w = near[slot]!.div(total).mul(cloth).mul(u(hex ? 1 : 0));
    out = mix(out, dyed(srgb(hex ?? '#000000'), c.y, t.outfit[slot]![0]!), w);
  };
  apply(0, first);
  apply(1, second);
  const m = nodeMaterial(src, pow(max(out, vec3(0)), vec3(2.2)));
  cache.set(key, m);
  return m;
}

/**
 * Hair in a new colour: the cards whole, and on the head the texels near the hair's own tone (the scalp under the
 * cards and the brows), so a dyed head of hair has no dark patches showing through. The strands' shading is squeezed
 * (a fair dye over dark hair would otherwise go stripy).
 */
function hairDye(src: THREE.MeshStandardMaterial, t: BodyTones, hex: string | null, cards: boolean, scalp: Scalp = { lo: 0, hi: 0, mid: 0, ramp: 1 }, tuck: Tuck | null = null): THREE.Material {
  const key = `h${keyOf(src)}:${hex}:${cards ? 1 : [scalp.lo, scalp.hi, scalp.mid].map((v) => v.toFixed(4)).join()}:${tuck ? tuck.key : ''}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const lin = texture(src.map!).rgb;
  const g = pow(max(lin, vec3(0)), vec3(1 / 2.2));
  const c = ycc(g);
  const tone = srgb(t.hair ?? '#1a1410');
  const hy = luma(tone);
  const [hcb, hcr] = [u((tone[2] - hy) * 0.564), u((tone[0] - hy) * 0.713)];
  const shade = clamp(c.y.div(u(Math.max(hy, 0.03))), 0, 2.2).mul(0.35).add(0.62);
  // A hat without a dye keeps the hair's own colour, weighted by a uniform so it shares the dyed shader.
  const dye = mix(g, paint(srgb(hex ?? '#000000')).mul(shade), u(hex ? 1 : 0));
  let out: Node<'vec3'> = dye;
  if (!cards) {
    const chroma = c.cb.sub(hcb).mul(c.cb.sub(hcb)).add(c.cr.sub(hcr).mul(c.cr.sub(hcr))).sqrt();
    // Only over the scalp, or round the back of the head where long hair is painted down to the nape (in the
    // geometry's own units): the eyes share the hair's dark tone.
    const behind = smoothstep(0, u(scalp.ramp), positionGeometry.z.sub(u(scalp.mid)).mul(u(-t.faceZ)));
    const over = max(smoothstep(u(scalp.lo), u(scalp.hi), positionGeometry.y), behind);
    const w = clamp(float(1).sub(chroma.sub(0.02).div(0.03)), 0, 1).mul(clamp(u(hy * 2.4 + 0.04).sub(c.y).div(0.05), 0, 1)).mul(over);
    out = mix(g, dye, w);
  }
  const m = nodeMaterial(src, pow(max(out, vec3(0)), vec3(2.2)));
  if (tuck) {
    // Under a hat: the cards over the band and inside the hat's outline aren't drawn.
    const p = positionGeometry;
    const inside = p.x.sub(u(tuck.cx)).div(u(tuck.rx)).pow(2).add(p.z.sub(u(tuck.cz)).div(u(tuck.rz)).pow(2));
    const hidden = step(u(tuck.band), p.y).mul(step(inside, float(1)));
    m.opacityNode = texture(src.map!).a.mul(float(1).sub(hidden));
    m.alphaTest = Math.max(src.alphaTest, 0.02);
  }
  cache.set(key, m);
  return m;
}

/**
 * Where a hat hides hair cards, in the cards' geometry units (built models are quantized): over the hat's edge and inside
 * the hat's outline, a little wider than the hat so no strand pokes through its side.
 */
interface Tuck { band: number; cx: number; cz: number; rx: number; rz: number; key: string }
function tuckLine(geometry: THREE.BufferGeometry, t: BodyTones, hat: HatFit, kippah: boolean): Tuck | null {
  const c = t.cards;
  if (!c) return null;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const map = (axis: 0 | 1 | 2, m: number): number => {
    const lo = box.min.getComponent(axis), hi = box.max.getComponent(axis);
    return lo + ((m - c.min[axis]!) / Math.max(c.max[axis]! - c.min[axis]!, 1e-4)) * (hi - lo);
  };
  const per = (axis: 0 | 1 | 2): number => (box.max.getComponent(axis) - box.min.getComponent(axis)) / Math.max(c.max[axis]! - c.min[axis]!, 1e-4);
  // A kippah hides only the cards under its own outline (its rim is 50 degrees round the dome); a hat a third wider.
  const wide = kippah ? Math.sin((kippahDegrees(hat.rx) * Math.PI) / 180) * 1.02 : 1.35;
  const tuck = { band: map(1, kippah ? hat.band + kippahRim(hat.band, hat.crown, hat.rx) - 0.003 : hat.band - 0.02), cx: map(0, hat.cx), cz: map(2, hat.cz), rx: hat.rx * wide * per(0), rz: hat.rz * wide * per(2) };
  return { ...tuck, key: [tuck.band, tuck.cx, tuck.cz, tuck.rx, tuck.rz].map((v) => v.toFixed(4)).join() };
}

/** Where a hat sits on a body, in its bind pose (m): the band's height and centre, its half widths, and how far over the band its crown must clear. */
export interface HatFit { band: number; cx: number; cz: number; rx: number; rz: number; crown: number }

/**
 * A kippah's cap on this body: the hat's skull outline, but lying on the scalp (3 mm of cloth over the hair hugging
 * the head, not a hat's centimetre of room) and set a little back, where a kippah is worn.
 */
export function kippahFit(fit: BodyFit, faceZ: number): HatFit {
  const h = hatFit(fit);
  // 3 mm over the head mesh, or over the cards hugging it (the cards under the cap are hidden, see tuckLine).
  const top = fit.scalpTop + Math.min(fit.crown - fit.scalpTop, 0.01) + 0.004;
  const crown = Math.max(top - h.band, 0.04);
  return { ...h, crown, cz: h.cz - 0.008 * (faceZ < 0 ? -1 : 1) };
}

/**
 * How far a kippah's cap reaches from the top of the dome (whole degrees, so bodies share a shape): 7.8 cm from the
 * middle, about 16 cm across, whatever the width of the head or of the hair under it (50 degrees on a skull 10 cm
 * wide, less on a wider one).
 */
export const kippahDegrees = (rx: number): number => Math.round(Math.max(32, Math.min(43, (Math.asin(Math.min(1, 0.078 / Math.max(rx, 0.078))) * 180) / Math.PI)));

/** The tallest crown a hat stretches to over the band (m): over hair modelled higher still (an afro) the hat rides up. */
const MAX_CROWN = 0.105;

/**
 * A hat's band on this body: round the skull, taking in at most 1.2 cm of hair hugging it (thicker hair, an afro or
 * dreadlocks, goes under the hat: `dyeBody` hides those cards).
 */
export function hatFit(fit: BodyFit): HatFit {
  // The head mesh's top, a centimetre of the hair cards on it, and a centimetre of room.
  const top = fit.scalpTop + Math.min(fit.crown - fit.scalpTop, 0.01) + 0.01;
  const band = Math.max(fit.band, top - MAX_CROWN);
  return { band, cx: fit.cx, cz: fit.cz, rx: fit.skullX + Math.min(fit.rx - fit.skullX, 0.012), rz: fit.skullZ + Math.min(fit.rz - fit.skullZ, 0.012), crown: top - band };
}

/**
 * Where the scalp starts on a head mesh, in its geometry's units: 0.08 to 0.1 m under the top of the head, above the eyes
 * (about 0.12 m under it). Built models are quantized, so the line is found from the mesh's own bounds and the bind-pose
 * height measured from the source.
 */
interface Scalp { lo: number; hi: number; mid: number; ramp: number }
function scalpLine(geometry: THREE.BufferGeometry, t: BodyTones): Scalp {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const perMetre = (box.max.y - box.min.y) / Math.max(t.headTop - t.headBottom, 0.05);
  // "Behind" is anything over 6 cm back from the tip of the nose: the eyes are about 2.5 cm back from it, the
  // temples and ears well behind.
  const front = t.faceZ < 0 ? box.min.z : box.max.z;
  const mid = front - t.faceZ * 0.06 * perMetre;
  return { lo: box.max.y - 0.1 * perMetre, hi: box.max.y - 0.08 * perMetre, mid, ramp: 0.02 * perMetre };
}

/**
 * Where the shoes stop on a body mesh, in its geometry's units (built models are quantized): the dye fades in from 3.5 cm
 * to 1.2 cm under the ankle joint, about where a shoe's collar is (a trouser hem over it keeps the dye).
 */
interface Shoes { lo: number; hi: number }
function shoeLine(geometry: THREE.BufferGeometry, t: BodyTones): Shoes {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const perMetre = (box.max.y - box.min.y) / Math.max(t.bodyTop - t.bodyBottom, 0.5);
  const at = (m: number): number => box.min.y + (m - t.bodyBottom) * perMetre;
  return { lo: at(t.ankle - 0.035), hi: at(t.ankle - 0.012) };
}

/** The colours to dye a body in (null keeps the scanned colour) and the hat it wears, whose outline hides hair cards. */
export interface Dye {
  first: string | null;
  second: string | null;
  hair: string | null;
  hat: 'hat' | 'kippah' | null;
}

/** Puts a look's colours on a body built from its model (in place; a default look leaves it as loaded). */
export function dyeBody(model: THREE.Object3D, look: Look): void {
  const kind = look.hat ? HATS[look.hat - 1]?.kind : undefined;
  dyeModel(model, bodyOf(look).model, {
    first: look.outfit ? OUTFIT_COLOURS[look.outfit - 1] ?? null : null,
    second: look.outfit2 ? OUTFIT_COLOURS[look.outfit2 - 1] ?? null : null,
    hair: look.hair ? HAIR_COLOURS[look.hair - 1] ?? null : null,
    hat: kind ? (kind.startsWith('kippah') ? 'kippah' : 'hat') : null,
  });
}

/** Dyes a body built from the model `modelId` (in place; a dye of nulls leaves it as loaded). */
export function dyeModel(model: THREE.Object3D, modelId: string, dye: Dye): void {
  const t = tonesOf(modelId);
  if (!t) return;
  const { first, second, hair } = dye;
  const hat = dye.hat ? hatFit(t.fit) : null;
  const cap = dye.hat === 'kippah' ? kippahFit(t.fit, t.faceZ) : null;
  if (!first && !second && !hair && !hat) return;
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const src = mesh.material as THREE.MeshStandardMaterial;
    if (!src.map) return;
    if ((first || second) && src.name.endsWith('_body')) mesh.material = bodyDye(src, t, first, second, shoeLine(mesh.geometry, t));
    else if ((hair || hat) && src.name.endsWith('_opacity')) mesh.material = hairDye(src, t, hair, true, undefined, cap ? tuckLine(mesh.geometry, t, cap, true) : hat && tuckLine(mesh.geometry, t, hat, false));
    else if (hair && src.name.endsWith('_head')) mesh.material = hairDye(src, t, hair, false, scalpLine(mesh.geometry, t));
  });
}

/** Frees every dyed material (a world or the editor closing). */
export function disposeDyes(): void {
  for (const m of cache.values()) m.dispose();
  cache.clear();
}

/** How round a kippah's dome is, from its top (reference head units): a skull is nearer a sphere than the 7.8 cm dome hats use. */
export const KIPPAH_RISE = 0.082;
/** The height of a kippah's rim (m, in the head's frame), from its band and crown. */
export const kippahRim = (band: number, crown: number, rx: number): number =>
  band + crown * (1 - (KIPPAH_RISE / 0.078) * (1 - Math.cos((kippahDegrees(rx) * Math.PI) / 180)));
