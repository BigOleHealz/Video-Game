/**
 * One-off: builds assets/models/cays/sea-oats.glb, the sea oats on North Point's dunes (client/sea-oats.ts), from the
 * scanned blades of Poly Haven's "Grass Medium 02" (CC0, see CREDITS.md), the same atlas Sawgrass Island's sawgrass is
 * bent from (make-sawgrass.ts). Sea oats (Uniola paniculata) hold Florida's dunes: clumps of long, narrow, arching
 * blades, pale grey-green with straw tips and a skirt of dead blades, and in late summer tall stalks standing a metre or
 * more over them, each ending in a loose drooping panicle of flat, oat-like spikelets that go golden as they ripen.
 *
 * The glb's texture is the two sets side by side (green left, dry right) with the scan's alpha. Its meshes, each a
 * clump standing on y = 0 at its foot (the game scales each clump 0.7 to 1.3):
 *
 * - `sea-oats-tuft`: the near clump: blades in three segments, a few seed stalks, each with its drooping panicle of
 *   spikelets (small cards cut from the stubby dry blade at the atlas's foot, nothing painted).
 * - `sea-oats-lite`: fewer, straighter blades and two stalks with fewer spikelets, for the middle distance.
 *
 *   tsx src/make-sea-oats.ts <dir with grass_medium_02_diff_1k.jpg, grass_medium_02_dry_diff_1k.jpg, grass_medium_02_alpha_1k.jpg>
 */
import { join, resolve } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';

const dir = process.argv[2];
if (!dir) throw new Error('usage: make-sea-oats.ts <grass_medium_02 dir>');
const OUT = resolve(import.meta.dirname, '../../../assets/models/cays/sea-oats.glb');

/** The leaves' height (m): sea oats' blades stand about knee to waist high; the stalks rise over them. */
const LEAF = 0.95;
const STALK = 1.55;
/** The atlas's long blades (px in the 1k maps: x0, x1, y0, y1, their foot at y1), as make-sawgrass.ts traced them. */
const BLADES: readonly (readonly [number, number, number, number])[] = [
  [32, 168, 38, 986],
  [896, 1002, 38, 1022],
  [152, 306, 170, 994],
  [686, 842, 176, 914],
  [370, 416, 238, 742],
  [462, 626, 58, 780],
];
/** The narrowest blade (for the stalks) and the stubby one (cut into spikelets). */
const STEM: readonly [number, number, number, number] = [370, 416, 238, 742];
const SPIKELET: readonly [number, number, number, number] = [828, 874, 750, 1022];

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

/** The atlas's uv box for a piece, in the green or the dry half. */
function uvBox(p: readonly [number, number, number, number], dry: boolean): [number, number, number, number] {
  const [x0, x1, y0, y1] = p;
  return [(x0 / 1024) * 0.5 + (dry ? 0.5 : 0), (x1 / 1024) * 0.5 + (dry ? 0.5 : 0), y0 / 1024, y1 / 1024];
}

/**
 * A strip from (fx, 0, fz) along `heading`, `length` long and `width` wide, bending from `lean` to `lean + droop` over
 * its length in `segments`, mapped onto the uv box (its foot at v1).
 */
function strip(out: Built, fx: number, fy: number, fz: number, heading: number, length: number, width: number, lean: number, droop: number, segments: number, box: [number, number, number, number], twistOff: number, taper = 0.25): [number, number, number] {
  const [u0, u1, v0, v1] = box;
  const twist = heading + Math.PI / 2 + twistOff;
  const sx = Math.cos(twist) * (width / 2);
  const sz = Math.sin(twist) * (width / 2);
  const base = out.pos.length / 3;
  let [px, py, pz] = [fx, fy, fz];
  const nx = Math.cos(heading) * 0.5;
  const nz = Math.sin(heading) * 0.5;
  const nl = Math.hypot(nx, 0.8, nz);
  for (let s = 0; s <= segments; s++) {
    const t = s / segments;
    if (s > 0) {
      const a = lean + droop * t * t;
      const step = length / segments;
      px += Math.cos(heading) * Math.sin(a) * step;
      pz += Math.sin(heading) * Math.sin(a) * step;
      py += Math.cos(a) * step;
    }
    const w = 1 - taper * t;
    out.pos.push(px - sx * w, py, pz - sz * w, px + sx * w, py, pz + sz * w);
    out.nor.push(nx / nl, 0.8 / nl, nz / nl, nx / nl, 0.8 / nl, nz / nl);
    const v = v1 + (v0 - v1) * t;
    out.uv.push(u0, v, u1, v);
  }
  for (let s = 0; s < segments; s++) {
    const a = base + s * 2;
    out.idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
  }
  return [px, py, pz];
}

/** A small flat card (a spikelet) hanging from (x, y, z) along (dx, dy, dz), `len` long. */
function spikelet(out: Built, x: number, y: number, z: number, dx: number, dy: number, dz: number, len: number, wid: number, r: () => number): void {
  const [u0, u1, v0, v1] = uvBox(SPIKELET, true);
  const l = Math.hypot(dx, dy, dz);
  const [ax, ay, az] = [dx / l, dy / l, dz / l];
  // Across: a horizontal direction at right angles to the spikelet's axis, turned a little at random.
  const t = r() * Math.PI;
  let [cx, cy, cz] = [Math.cos(t), 0, Math.sin(t)];
  const dot = cx * ax + cz * az;
  [cx, cy, cz] = [cx - ax * dot, -ay * dot, cz - az * dot];
  const cl = Math.hypot(cx, cy, cz) || 1;
  [cx, cy, cz] = [(cx / cl) * (wid / 2), (cy / cl) * (wid / 2), (cz / cl) * (wid / 2)];
  const base = out.pos.length / 3;
  const [ex, ey, ez] = [x + ax * len, y + ay * len, z + az * len];
  out.pos.push(x - cx, y - cy, z - cz, x + cx, y + cy, z + cz, ex - cx, ey - cy, ez - cz, ex + cx, ey + cy, ez + cz);
  for (let k = 0; k < 4; k++) out.nor.push(0, 1, 0);
  out.uv.push(u0, v1, u1, v1, u0, v0, u1, v0);
  out.idx.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
}

/**
 * A clump: `blades` leaves (a third dead, flopped lower) round a tight foot, and `stalks` seed stalks rising over
 * them, each topped with a panicle of `branches` drooping branchlets of `perBranch` spikelets.
 */
function clump(blades: number, segments: number, stalks: number, branches: number, perBranch: number, seed: number): Built {
  const r = rng(seed);
  const out: Built = { pos: [], nor: [], uv: [], idx: [] };
  for (let b = 0; b < blades; b++) {
    const dry = r() < 0.3;
    const piece = BLADES[Math.floor(r() * BLADES.length)]!;
    const [x0, x1, y0, y1] = piece;
    const length = LEAF * (0.6 + 0.6 * r()) * (dry ? 0.85 : 1);
    // Sea oats' blades are narrow (about a centimetre), rolled in at the edges: slimmer than the scan's, but the scanned
    // blade fills under half its strip, and a strip any thinner thins to nothing under the alpha test a few metres off.
    const width = Math.min(0.11, length * ((x1 - x0) / (y1 - y0)) * 0.75);
    const heading = r() * Math.PI * 2;
    const footR = 0.03 + 0.1 * Math.sqrt(r());
    // Arching: they rise steeply and curl over, the dead ones lying out across the sand.
    const lean = dry ? 0.5 + 0.6 * r() : 0.12 + 0.3 * r();
    const droop = dry ? 0.6 + 0.6 * r() : 0.7 + 0.8 * r();
    strip(out, Math.cos(heading) * footR, 0, Math.sin(heading) * footR, heading, length, width, lean, droop, segments, uvBox(piece, dry), (r() - 0.5) * 0.6);
  }
  for (let s = 0; s < stalks; s++) {
    const heading = r() * Math.PI * 2;
    const height = STALK * (0.75 + 0.4 * r());
    const lean = 0.04 + 0.14 * r();
    // The stalk: the narrow blade, straw, nearly straight, bowing a little under its head.
    const top = strip(out, Math.cos(heading) * 0.04, 0, Math.sin(heading) * 0.04, heading, height, 0.03, lean, 0.25, segments, uvBox(STEM, true), 0, 0.4);
    // The panicle: branchlets from the top 30 cm, drooping, each strung with spikelets; heavier ones nod further.
    const nod = 0.6 + 0.5 * r();
    for (let k = 0; k < branches; k++) {
      const along = k / Math.max(1, branches - 1);
      const by = top[1] - 0.32 * along;
      const bx = top[0] - Math.cos(heading) * Math.sin(lean) * 0.32 * along;
      const bz = top[2] - Math.sin(heading) * Math.sin(lean) * 0.32 * along;
      const az = heading + (r() - 0.5) * 2.4;
      const blen = 0.06 + 0.1 * (1 - along * 0.5) * r() + 0.04;
      for (let q = 0; q < perBranch; q++) {
        const t = (q + 0.5) / perBranch;
        const out1 = Math.sin(nod) * blen * t;
        const down = -Math.cos(nod) * blen * t - 0.02 * q;
        const [sx, sy, sz] = [bx + Math.cos(az) * out1, by + down, bz + Math.sin(az) * out1];
        // Each spikelet hangs down and out, flat and oat-shaped (about 2.5 cm by 1 cm).
        spikelet(out, sx, sy, sz, Math.cos(az) * 0.4, -1, Math.sin(az) * 0.4, 0.04 + 0.015 * r(), 0.03 + 0.008 * r(), r);
      }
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
const tex = doc.createTexture('sea-oats-blades').setImage(new Uint8Array(png)).setMimeType('image/png');
const mat = doc.createMaterial('sea-oats').setBaseColorTexture(tex).setAlphaMode('MASK').setAlphaCutoff(0.5).setDoubleSided(true).setRoughnessFactor(0.85).setMetallicFactor(0);
const scene = doc.createScene('sea-oats');
for (const [name, built] of [
  ['sea-oats-tuft', clump(56, 3, 3, 7, 3, 31)],
  ['sea-oats-lite', clump(34, 2, 2, 4, 2, 47)],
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
