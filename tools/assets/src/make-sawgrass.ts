/**
 * One-off: builds assets/models/glades/sawgrass.glb, Sawgrass Island's sawgrass (client/glades-flora.ts), from the
 * scanned blades of Poly Haven's "Grass Medium 02" (CC0, see CREDITS.md). Its atlas holds ten single grass blades
 * photographed flat, in a green set and a dry set. Sawgrass (Cladium jamaicense) is a sedge of long, stiff, keeled
 * blades, olive green going tan at the tips and dead blades bleached straw, standing in clumps a metre or two high.
 *
 * The glb's texture is the two sets side by side (green left, dry right) with the scan's alpha. Its meshes are clumps
 * of blades, each blade a strip bent along its length and mapped onto one blade of the atlas (nothing is painted):
 *
 * - `sawgrass-tuft`: a full clump for the near ring, blades in four segments.
 * - `sawgrass-lite`: fewer, straighter blades in two segments, for the middle distance.
 *
 * Both stand on y = 0 at the clump's foot, about `HEIGHT` metres tall (the game scales each clump 0.7 to 1.3).
 *
 *   tsx src/make-sawgrass.ts <dir with grass_medium_02_diff_1k.jpg, grass_medium_02_dry_diff_1k.jpg, grass_medium_02_alpha_1k.jpg>
 */
import { join, resolve } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';

const dir = process.argv[2];
if (!dir) throw new Error('usage: make-sawgrass.ts <grass_medium_02 dir>');
const OUT = resolve(import.meta.dirname, '../../../assets/models/glades/sawgrass.glb');

/** Clump height (m). */
const HEIGHT = 1.9;
/**
 * The atlas's blades (px in the 1k maps: x0, x1, y0, y1, their foot at y1), found by tracing the alpha map's pieces.
 * The tenth piece (a blade lying flat) and the stubs are left out.
 */
const BLADES: readonly (readonly [number, number, number, number])[] = [
  [32, 168, 38, 986],
  [896, 1002, 38, 1022],
  [152, 306, 170, 994],
  [686, 842, 176, 914],
  [370, 416, 238, 742],
  [462, 626, 58, 780],
  [828, 874, 750, 1022],
];

/** Seeded random 0..1 (mulberry32). */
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

interface Built {
  pos: number[];
  nor: number[];
  uv: number[];
  idx: number[];
}

/**
 * A clump of `count` blades in `segments` segments each. Blades rise from a ring at the foot, lean out and droop
 * along their length; about a third are dead (the dry set), more of them flopped over.
 */
function clump(count: number, segments: number, seed: number, droopScale: number): Built {
  const r = rng(seed);
  const out: Built = { pos: [], nor: [], uv: [], idx: [] };
  for (let b = 0; b < count; b++) {
    const dry = r() < 0.34;
    const [x0, x1, y0, y1] = BLADES[Math.floor(r() * BLADES.length)]!;
    // Atlas uv: green set in the left half, dry in the right.
    const u0 = (x0 / 1024) * 0.5 + (dry ? 0.5 : 0);
    const u1 = (x1 / 1024) * 0.5 + (dry ? 0.5 : 0);
    const v0 = y0 / 1024;
    const v1 = y1 / 1024;
    const aspect = (x1 - x0) / (y1 - y0);
    const length = HEIGHT * (0.55 + 0.6 * r()) * (dry ? 0.9 : 1);
    const width = Math.min(0.2, length * aspect * 0.55);
    const heading = r() * Math.PI * 2;
    const footR = 0.05 + 0.16 * Math.sqrt(r());
    const fx = Math.cos(heading) * footR;
    const fz = Math.sin(heading) * footR;
    // Lean from upright (rad) and how far the tip droops past it.
    const lean = (dry ? 0.25 + 0.6 * r() : 0.06 + 0.32 * r()) * (0.6 + 0.4 * droopScale);
    const droop = (dry ? 0.5 + 0.7 * r() : 0.15 + 0.45 * r()) * droopScale;
    // The blade's flat faces across its lean, give or take.
    const twist = heading + Math.PI / 2 + (r() - 0.5) * 0.9;
    const sx = Math.cos(twist) * (width / 2);
    const sz = Math.sin(twist) * (width / 2);
    const base = out.pos.length / 3;
    let px = fx;
    let py = 0;
    let pz = fz;
    for (let s = 0; s <= segments; s++) {
      const t = s / segments;
      if (s > 0) {
        const a = lean + droop * t * t;
        const step = length / segments;
        px += Math.cos(heading) * Math.sin(a) * step;
        pz += Math.sin(heading) * Math.sin(a) * step;
        py += Math.cos(a) * step;
      }
      // Narrowing a little toward the tip (the atlas's blades already taper).
      const w = 1 - 0.25 * t;
      out.pos.push(px - sx * w, py, pz - sz * w, px + sx * w, py, pz + sz * w);
      // Normals: out from the clump and up, so a clump shades as a mass (the game re-lights it anyway).
      const nx = Math.cos(heading) * 0.5;
      const nz = Math.sin(heading) * 0.5;
      const len = Math.hypot(nx, 0.8, nz);
      out.nor.push(nx / len, 0.8 / len, nz / len, nx / len, 0.8 / len, nz / len);
      const v = v1 + (v0 - v1) * t;
      out.uv.push(u0, v, u1, v);
    }
    for (let s = 0; s < segments; s++) {
      const a = base + s * 2;
      out.idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
  }
  return out;
}

// The atlas: green and dry side by side, the scan's alpha in both halves.
const load = (name: string) => sharp(join(dir, name)).resize(1024, 1024).removeAlpha().raw().toBuffer();
const [green, dry, alpha] = await Promise.all([
  load('grass_medium_02_diff_1k.jpg'),
  load('grass_medium_02_dry_diff_1k.jpg'),
  sharp(join(dir, 'grass_medium_02_alpha_1k.jpg')).resize(1024, 1024).toColourspace('b-w').raw().toBuffer(),
]);
const W = 2048;
const atlas = Buffer.alloc(W * 1024 * 4);
for (let y = 0; y < 1024; y++) {
  for (let x = 0; x < 1024; x++) {
    const a = alpha[y * 1024 + x]!;
    for (const [half, src] of [[0, green], [1, dry]] as const) {
      const o = (y * W + x + half * 1024) * 4;
      const i = (y * 1024 + x) * 3;
      atlas[o] = src[i]!;
      atlas[o + 1] = src[i + 1]!;
      atlas[o + 2] = src[i + 2]!;
      atlas[o + 3] = a;
    }
  }
}
const png = await sharp(atlas, { raw: { width: W, height: 1024, channels: 4 } }).png().toBuffer();

const doc = new Document();
const buffer = doc.createBuffer();
const tex = doc.createTexture('sawgrass-blades').setImage(new Uint8Array(png)).setMimeType('image/png');
const mat = doc.createMaterial('sawgrass').setBaseColorTexture(tex).setAlphaMode('MASK').setAlphaCutoff(0.5).setDoubleSided(true).setRoughnessFactor(0.85).setMetallicFactor(0);
const scene = doc.createScene('sawgrass');
for (const [name, built] of [
  ['sawgrass-tuft', clump(46, 4, 11, 1)],
  ['sawgrass-lite', clump(16, 2, 23, 0.7)],
] as const) {
  const prim = doc
    .createPrimitive()
    .setMaterial(mat)
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(built.pos)).setBuffer(buffer))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(built.nor)).setBuffer(buffer))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(built.uv)).setBuffer(buffer))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(built.idx)).setBuffer(buffer));
  const mesh = doc.createMesh(name).addPrimitive(prim);
  scene.addChild(doc.createNode(name).setMesh(mesh));
  console.log(name, built.idx.length / 3, 'triangles');
}
await new NodeIO().write(OUT, doc);
console.log('wrote', OUT);
