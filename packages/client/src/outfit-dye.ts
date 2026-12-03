import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { clamp, exp, float, max, mix, positionGeometry, pow, smoothstep, texture, vec3 } from 'three/tsl';
import { HAIR_COLOURS, OUTFIT_COLOURS, type Look } from '@game/shared';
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
  vec3(...dye).mul(clamp(y.div(Math.max(from, 0.03)), 0, 2.2).mul(gain));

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
function bodyDye(src: THREE.MeshStandardMaterial, t: BodyTones, first: string | null, second: string | null): THREE.Material {
  const key = `b${keyOf(src)}:${first}:${second}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const lin = texture(src.map!).rgb;
  // The tones are sRGB; the texture reads linear.
  const g = pow(max(lin, vec3(0)), vec3(1 / 2.2));
  const c = ycc(g);
  const [sy, scb, scr] = t.skinYcc as [number, number, number];
  const chroma = c.cb.sub(scb).mul(c.cb.sub(scb)).add(c.cr.sub(scr).mul(c.cr.sub(scr))).sqrt();
  const ratio = c.y.div(Math.max(sy, 1e-3));
  const skin = clamp(float(1).sub(chroma.sub(0.03).div(0.04)), 0, 1).mul(clamp(ratio.sub(0.25).div(0.15), 0, 1)).mul(clamp(float(1.6).sub(ratio).div(0.2), 0, 1));
  // How near the texel is to each of the outfit's colours, as shares that add to 1.
  const near = t.outfit.map(([y, cb, cr]) => exp(c.y.sub(y!).pow(2).mul(0.35).add(c.cb.sub(cb!).pow(2).mul(1.6)).add(c.cr.sub(cr!).pow(2).mul(1.6)).div(-0.004)));
  const total = near.reduce<Node<'float'>>((a, b) => a.add(b), float(1e-6));
  const cloth = float(1).sub(skin);
  let out: Node<'vec3'> = g;
  const apply = (slot: number, hex: string | null): void => {
    if (!hex || !t.outfit[slot]) return;
    const w = near[slot]!.div(total).mul(cloth);
    out = mix(out, dyed(srgb(hex), c.y, t.outfit[slot]![0]!), w);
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
function hairDye(src: THREE.MeshStandardMaterial, t: BodyTones, hex: string, cards: boolean, scalp: Scalp = { lo: 0, hi: 0, mid: 0, ramp: 1 }): THREE.Material {
  const key = `h${keyOf(src)}:${hex}:${cards ? 1 : [scalp.lo, scalp.hi, scalp.mid].map((v) => v.toFixed(4)).join()}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const lin = texture(src.map!).rgb;
  const g = pow(max(lin, vec3(0)), vec3(1 / 2.2));
  const c = ycc(g);
  const tone = srgb(t.hair ?? '#1a1410');
  const [hy, hcb, hcr] = [luma(tone), (tone[2] - luma(tone)) * 0.564, (tone[0] - luma(tone)) * 0.713];
  const shade = clamp(c.y.div(Math.max(hy, 0.03)), 0, 2.2).mul(0.35).add(0.62);
  const dye = vec3(...srgb(hex)).mul(shade);
  let out: Node<'vec3'> = dye;
  if (!cards) {
    const chroma = c.cb.sub(hcb).mul(c.cb.sub(hcb)).add(c.cr.sub(hcr).mul(c.cr.sub(hcr))).sqrt();
    // Only over the scalp, or round the back of the head where long hair is painted down to the nape (in the
    // geometry's own units): the eyes share the hair's dark tone.
    const behind = smoothstep(0, scalp.ramp, positionGeometry.z.sub(scalp.mid).mul(-t.faceZ));
    const over = max(smoothstep(scalp.lo, scalp.hi, positionGeometry.y), behind);
    const w = clamp(float(1).sub(chroma.sub(0.02).div(0.03)), 0, 1).mul(clamp(float(hy * 2.4 + 0.04).sub(c.y).div(0.05), 0, 1)).mul(over);
    out = mix(g, dye, w);
  }
  const m = nodeMaterial(src, pow(max(out, vec3(0)), vec3(2.2)));
  cache.set(key, m);
  return m;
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

/** Puts a look's colours on a body built from its model (in place; a default look leaves it as loaded). */
export function dyeBody(model: THREE.Object3D, look: Look): void {
  const t = tonesOf(bodyOf(look).model);
  if (!t) return;
  const first = look.outfit ? OUTFIT_COLOURS[look.outfit - 1] ?? null : null;
  const second = look.outfit2 ? OUTFIT_COLOURS[look.outfit2 - 1] ?? null : null;
  const hair = look.hair ? HAIR_COLOURS[look.hair - 1] ?? null : null;
  if (!first && !second && !hair) return;
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    const src = mesh.material as THREE.MeshStandardMaterial;
    if (!src.map) return;
    if ((first || second) && src.name.endsWith('_body')) mesh.material = bodyDye(src, t, first, second);
    else if (hair && src.name.endsWith('_opacity')) mesh.material = hairDye(src, t, hair, true);
    else if (hair && src.name.endsWith('_head')) mesh.material = hairDye(src, t, hair, false, scalpLine(mesh.geometry, t));
  });
}

/** Frees every dyed material (a world or the editor closing). */
export function disposeDyes(): void {
  for (const m of cache.values()) m.dispose();
  cache.clear();
}
