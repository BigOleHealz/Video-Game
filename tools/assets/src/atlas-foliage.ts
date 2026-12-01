/**
 * Pack a converted plant (the output of import-model.ts) into one alpha-tested material, so each kind of plant draws
 * once however many materials its author split it into (leaves, petals, bark, buds...). This rearranges someone
 * else's textures; nothing is repainted.
 *
 *   tsx src/atlas-foliage.ts <in.glb> <out.glb> [--size 1024] [--cutoff 0.5]
 *
 * Each material whose UVs stay inside 0..1 gets a cell of the atlas holding its base colour (alpha included), and its
 * UVs are squeezed into that cell. A material whose UVs wrap (bark and twigs tiled along a branch) can't share a cell,
 * so it becomes a flat patch of its texture's average colour: at a plant's size nobody reads bark grain. Normal and
 * metal-roughness maps are dropped (the merged material is rough and non-metallic) and blending becomes alpha-test
 * (MASK), which needs no sorting and casts proper leaf shadows.
 */
import { NodeIO, type Material, type Primitive, type Texture } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { join, prune, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const args = process.argv.slice(2);
const [input, output] = args;
if (!input || !output) throw new Error('usage: atlas-foliage <in.glb> <out.glb> [--size 1024] [--cutoff 0.5]');
const opt = (name: string, fallback: number): number => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : fallback;
};
const SIZE = opt('size', 1024);
const CUTOFF = opt('cutoff', 0.5);
/** A margin round each cell so mip levels don't bleed a neighbour's leaves in. */
const PAD = 4;

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(input);
const root = doc.getRoot();

const uvRange = (p: Primitive): [number, number, number, number] | null => {
  const uv = p.getAttribute('TEXCOORD_0');
  if (!uv) return null;
  const a = [0, 0];
  let [u0, v0, u1, v1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < uv.getCount(); i++) {
    uv.getElement(i, a);
    u0 = Math.min(u0, a[0]!);
    v0 = Math.min(v0, a[1]!);
    u1 = Math.max(u1, a[0]!);
    v1 = Math.max(v1, a[1]!);
  }
  return [u0, v0, u1, v1];
};

interface Entry {
  material: Material;
  prims: Primitive[];
  /** Fits a cell (UVs in 0..1 and a texture to fill it). */
  cell: boolean;
  colour: [number, number, number];
}

const entries = new Map<Material, Entry>();
for (const mesh of root.listMeshes()) {
  for (const p of mesh.listPrimitives()) {
    const m = p.getMaterial();
    if (!m) continue;
    let e = entries.get(m);
    if (!e) {
      e = { material: m, prims: [], cell: !!m.getBaseColorTexture(), colour: [1, 1, 1] };
      entries.set(m, e);
    }
    e.prims.push(p);
    const r = uvRange(p);
    if (!r || r[0] < -0.01 || r[1] < -0.01 || r[2] > 1.01 || r[3] > 1.01) e.cell = false;
  }
}

const decode = async (t: Texture): Promise<{ data: Buffer; w: number; h: number }> => {
  const { data, info } = await sharp(Buffer.from(t.getImage()!)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
};

// The average colour of every material, for flat patches, weighted by alpha so cut-out texels don't grey it.
for (const e of entries.values()) {
  const f = e.material.getBaseColorFactor();
  const t = e.material.getBaseColorTexture();
  if (!t) {
    e.colour = [f[0]!, f[1]!, f[2]!];
    continue;
  }
  const { data } = await decode(t);
  let [r, g, b, w] = [0, 0, 0, 0];
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]! / 255;
    r += data[i]! * a;
    g += data[i + 1]! * a;
    b += data[i + 2]! * a;
    w += a;
  }
  w = Math.max(w, 1);
  e.colour = [(r / w / 255) * f[0]!, (g / w / 255) * f[1]!, (b / w / 255) * f[2]!];
}

const cells = [...entries.values()].filter((e) => e.cell);
const flats = [...entries.values()].filter((e) => !e.cell);
// A square grid of cells, with a strip along the bottom for the flat patches when there are any.
const n = cells.length + (flats.length ? 1 : 0);
const grid = Math.max(1, Math.ceil(Math.sqrt(n)));
const cellPx = Math.floor(SIZE / grid);
const composites: Parameters<ReturnType<typeof sharp>['composite']>[0] = [];
const remap = (p: Primitive, u0: number, v0: number, du: number, dv: number, flat: boolean): void => {
  let uv = p.getAttribute('TEXCOORD_0');
  const count = p.getAttribute('POSITION')!.getCount();
  if (!uv) {
    uv = doc.createAccessor().setType('VEC2').setArray(new Float32Array(count * 2)).setBuffer(root.listBuffers()[0]!);
    p.setAttribute('TEXCOORD_0', uv);
  }
  const out = new Float32Array(count * 2);
  const a = [0, 0];
  for (let i = 0; i < count; i++) {
    uv.getElement(i, a);
    out[i * 2] = flat ? u0 + du / 2 : u0 + a[0]! * du;
    out[i * 2 + 1] = flat ? v0 + dv / 2 : v0 + a[1]! * dv;
  }
  // A fresh accessor: primitives that shared the old one each get their own squeeze.
  p.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(out).setBuffer(root.listBuffers()[0]!));
};

let slot = 0;
for (const e of cells) {
  const col = slot % grid;
  const row = Math.floor(slot / grid);
  slot++;
  const t = e.material.getBaseColorTexture()!;
  const f = e.material.getBaseColorFactor();
  const inner = cellPx - PAD * 2;
  let img = sharp(Buffer.from(t.getImage()!)).ensureAlpha().resize(inner, inner, { fit: 'fill' });
  if (f.slice(0, 3).some((c) => Math.abs(c - 1) > 0.01)) img = img.linear([f[0]!, f[1]!, f[2]!, 1], [0, 0, 0, 0]);
  // Extend the edge texels into the padding so filtering at the cell's border keeps the right colour.
  const buf = await img.extend({ top: PAD, bottom: PAD, left: PAD, right: PAD, extendWith: 'copy' }).png().toBuffer();
  composites.push({ input: buf, left: col * cellPx, top: row * cellPx });
  const u0 = (col * cellPx + PAD) / SIZE;
  const v0 = (row * cellPx + PAD) / SIZE;
  for (const p of e.prims) remap(p, u0, v0, inner / SIZE, inner / SIZE, false);
}
if (flats.length) {
  // The flat patches share the last cell, each a small solid square.
  const col = slot % grid;
  const row = Math.floor(slot / grid);
  const per = Math.max(1, Math.ceil(Math.sqrt(flats.length)));
  const patch = Math.floor(cellPx / per);
  flats.forEach((e, i) => {
    const x = col * cellPx + (i % per) * patch;
    const y = row * cellPx + Math.floor(i / per) * patch;
    const [r, g, b] = e.colour.map((c) => Math.round(Math.min(1, c) * 255)) as [number, number, number];
    composites.push({ input: { create: { width: patch, height: patch, channels: 4, background: { r, g, b, alpha: 1 } } }, left: x, top: y });
    for (const p of e.prims) remap(p, (x + 2) / SIZE, (y + 2) / SIZE, (patch - 4) / SIZE, (patch - 4) / SIZE, true);
  });
}

const atlasPng = await sharp({ create: { width: SIZE, height: SIZE, channels: 4, background: { r: 60, g: 80, b: 40, alpha: 0 } } }).composite(composites).png().toBuffer();
const atlas = doc.createTexture('foliage-atlas').setImage(new Uint8Array(atlasPng)).setMimeType('image/png');
const merged = doc.createMaterial('foliage').setBaseColorTexture(atlas).setAlphaMode('MASK').setAlphaCutoff(CUTOFF).setDoubleSided(true).setRoughnessFactor(0.85).setMetallicFactor(0);
for (const e of entries.values()) for (const p of e.prims) p.setMaterial(merged);
for (const e of entries.values()) e.material.dispose();
// Normals and tangents of the old maps are no use now; one primitive per mesh once they share the material.
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) if (p.getAttribute('TANGENT')) p.setAttribute('TANGENT', null);
await doc.transform(weld(), join({ keepNamed: false }), prune());
await io.write(output, doc);
const tris = root.listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((t, p) => t + (p.getIndices()?.getCount() ?? 0) / 3, 0), 0);
console.log(`${input}: ${cells.length} cells, ${flats.length} flat patches -> 1 material, ${tris} triangles, atlas ${SIZE}px`);
