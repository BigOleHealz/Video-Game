/**
 * One-off: the small life of Mangrove Key's creeks (client/mangrove-creek-life.ts), from three Sketchfab models
 * (CREDITS.md). Each is a conversion, not authoring: decimated, turned and sized, its texture shrunk.
 *
 * - assets/models/cays/mangrove-oyster.glb: a clump of eastern oysters (Crassostrea virginica, CC0 scan by
 *   DigitalAtlasOfAncientLife, a57715f2c5de4482955298828328964d), 25 cm, its foot at y 0, ~600 triangles. The game
 *   sets clumps on the red mangroves' prop roots through the tide band.
 * - assets/models/cays/creek-mullet.glb: a striped (flathead grey) mullet, Mugil cephalus (CC0 scan by
 *   ffishAsia-and-floraZia, 5d24b4f1b10c432693d7848aa82766cc), 1 m long nose to -X like every reef fish body
 *   (client/reef-fish.ts unitFish), ~2,000 triangles. The scan is cut into 65k-vertex chunks with thousands of UV
 *   islands where gltf-transform's simplifier stalls, so Blender's collapse decimator (tools/rig/decimate.py) goes first.
 * - assets/models/cays/fiddler-crab.glb: a male fiddler crab, Uca mjoebergi (CC BY 4.0, ostapblendercg,
 *   280863886fee409ab3c8168f07caa89f), 7 cm across with its big claw, facing +Z, ~1,400 triangles, its skin baked to
 *   the rest pose and its display floor dropped. Its vertex colour marks the moving parts for the game's shader, read
 *   from the texture: red is the big (yellow) claw, green the (red) legs. The game doesn't multiply it into the colour.
 *
 *   tsx src/make-creek-life.ts <oyster.glb> <mullet.glb> <crab.glb>
 *
 * Needs Blender's Python module (pip install bpy) for the mullet and the crab.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import sharp from 'sharp';
import { importModel } from './import-model';

const [oyster, mullet, crab] = process.argv.slice(2);
if (!oyster || !mullet || !crab) throw new Error('usage: tsx src/make-creek-life.ts <oyster.glb> <mullet.glb> <crab.glb>');
const repo = resolve(import.meta.dirname, '../../..');
const out = (name: string) => join(repo, 'assets/models/cays', name);
const scratch = mkdtempSync(join(tmpdir(), 'creek-life-'));
const decimate = (src: string, tris: number): Uint8Array => {
  const dst = join(scratch, `dec-${tris}.glb`);
  execFileSync('python3', ['-I', join(repo, 'tools/rig/decimate.py'), src, dst, String(tris)], { stdio: 'inherit' });
  return readFileSync(dst);
};
const write = (path: string, bytes: Uint8Array) => {
  writeFileSync(path, bytes);
  console.error(`${path}: ${(bytes.byteLength / 1024).toFixed(0)} KB`);
};

const base = { error: 0.02, rx: 0, ry: 0, rz: 0, join: true };
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
write(out('mangrove-oyster.glb'), await importModel(decimate(oyster, 600), { ...base, tris: 600, tex: 512, length: 0.25, ground: true }));
write(out('creek-mullet.glb'), await smoothNormals(await importModel(decimate(mullet, 2000), { ...base, tris: 2000, tex: 512, length: 1, ground: false })));

/**
 * Normals for a body that came through without them (the decimated scan loses its own): each vertex gets the area-weighted
 * normal of every face round its position, so the UV seams that split vertices don't show as creases.
 */
async function smoothNormals(bytes: Uint8Array): Promise<Uint8Array> {
  const doc = await io.readBinary(bytes);
  for (const prim of doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) {
    if (prim.getAttribute('NORMAL')) continue;
    const pos = prim.getAttribute('POSITION')!;
    const n = pos.getCount();
    const index = prim.getIndices()?.getArray() ?? Uint32Array.from({ length: n }, (_, i) => i);
    const key = (i: number) => {
      const p = pos.getElement(i, []);
      return p.map((v) => Math.round(v * 1e4)).join(',');
    };
    const keys = Array.from({ length: n }, (_, i) => key(i));
    const sum = new Map<string, [number, number, number]>();
    const p: number[][] = [[], [], []];
    for (let f = 0; f < index.length; f += 3) {
      for (let k = 0; k < 3; k++) pos.getElement(index[f + k]!, p[k]!);
      const [a, b, c] = p as [number[], number[], number[]];
      const [ux, uy, uz] = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
      const [vx, vy, vz] = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
      const fn: [number, number, number] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      for (let k = 0; k < 3; k++) {
        const s = sum.get(keys[index[f + k]!]!) ?? [0, 0, 0];
        sum.set(keys[index[f + k]!]!, [s[0] + fn[0], s[1] + fn[1], s[2] + fn[2]]);
      }
    }
    const normal = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const s = sum.get(keys[i]!) ?? [0, 1, 0];
      const l = Math.hypot(...s) || 1;
      normal.set([s[0] / l, s[1] / l, s[2] / l], i * 3);
    }
    prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(normal).setBuffer(doc.getRoot().listBuffers()[0]!));
  }
  return io.writeBinary(doc);
}

// The crab: decimated, then its claw and legs marked in the vertex colour from the colour map.
const doc = await io.readBinary(await importModel(decimate(crab, 1400), { ...base, tris: 1400, tex: 256, length: 0.07, ground: true, drop: ['AOFLoor'] }));
for (const mesh of doc.getRoot().listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const tex = prim.getMaterial()?.getBaseColorTexture();
    const uv = prim.getAttribute('TEXCOORD_0');
    if (!tex || !uv) throw new Error('crab: no colour map to read its parts from');
    const { data, info } = await sharp(tex.getImage()!).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const n = uv.getCount();
    const colour = new Float32Array(n * 4);
    const t: number[] = [];
    for (let i = 0; i < n; i++) {
      uv.getElement(i, t);
      const px = Math.min(info.width - 1, Math.max(0, Math.floor((t[0]! - Math.floor(t[0]!)) * info.width)));
      const py = Math.min(info.height - 1, Math.max(0, Math.floor((t[1]! - Math.floor(t[1]!)) * info.height)));
      const o = (py * info.width + px) * 3;
      const [r, g, b] = [data[o]! / 255, data[o + 1]! / 255, data[o + 2]! / 255];
      // The claw is a warm yellow, the legs a red-orange, the shell and eye stalks greys.
      const claw = r > 0.45 && g > 0.32 && b < 0.4 && g / r > 0.55 && r - b > 0.22 ? 1 : 0;
      const leg = !claw && r > 0.3 && g / r < 0.6 && r - b > 0.15 ? 1 : 0;
      colour.set([claw, leg, 0, 1], i * 4);
    }
    const attr = doc.createAccessor().setType('VEC4').setArray(colour).setBuffer(doc.getRoot().listBuffers()[0]!);
    prim.setAttribute('COLOR_0', attr);
    console.error(`crab: ${colour.filter((_, k) => k % 4 === 0 && colour[k]).length} claw and ${colour.filter((_, k) => k % 4 === 1 && colour[k]).length} leg vertices of ${n}`);
  }
}
write(out('fiddler-crab.glb'), await io.writeBinary(doc));
