/**
 * Cut the scanned seabed away from a photogrammetry model of a wreck (run on import-model's flattened output, before
 * decimating): drops triangles whose texture is the floor's teal or dark, those under the wings and nacelles and round
 * the tail (heights for the sunken plane), then any loose piece smaller than `minPiece` triangles.
 *
 *   tsx src/cut-scan-floor.ts <in.glb> <out.glb> [teal 0.045] [minPiece 3000] [dark 0.2] [tailZ -2.8] [tailY 0.35]
 *
 * Used once for assets/models/reef/sunken-plane.glb (see its credits file): 0.045 3000 0.2 -2.8 0.35.
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import sharp from 'sharp';
const [inp, out, thr] = [process.argv[2]!, process.argv[3]!, Number(process.argv[4] ?? 0.06)];
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(inp);
let kept = 0, cut = 0;
for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) {
  const tex = p.getMaterial()!.getBaseColorTexture()!;
  const { data, info } = await sharp(Buffer.from(tex.getImage()!)).raw().ensureAlpha().toBuffer({ resolveWithObject: true });
  const uv = p.getAttribute('TEXCOORD_0')!; const pos = p.getAttribute('POSITION')!;
  const idx = p.getIndices()!; const arr = idx.getArray()!;
  const col = (i: number) => { const t = uv.getElement(i, [0, 0]); const x = Math.min(info.width - 1, Math.max(0, Math.floor(t[0]! * info.width))); const y = Math.min(info.height - 1, Math.max(0, Math.floor(t[1]! * info.height))); const o = (y * info.width + x) * 4; return [data[o]! / 255, data[o + 1]! / 255, data[o + 2]! / 255]; };
  const keep: number[] = [];
  for (let t = 0; t < arr.length; t += 3) {
    let r = 0, g = 0, b = 0, y = 0, x = 0, z = 0;
    for (let k = 0; k < 3; k++) { const c = col(arr[t + k]!); r += c[0]!; g += c[1]!; b += c[2]!; const v = pos.getElement(arr[t + k]!, [0, 0, 0]); y += v[1]!; x += v[0]!; z += v[2]!; }
    r /= 3; g /= 3; b /= 3; y /= 3; z /= 3; x = Math.abs(x / 3);
    // The quarry floor under the wings and nacelles (the wings lie level at y 0 .. 0.5).
    if ((x > 3.6 && y < -0.1) || (x > 2.5 && y < -0.47)) { cut++; continue; }
    // And round the tail, under the tailplane and beside the narrowing fuselage.
    const zt = Number(process.argv[7] ?? -2.5), yt = Number(process.argv[8] ?? 0.3);
    if (z < zt && x > 0.9 && y < yt) { cut++; continue; }
    const teal = (g + b) / 2 - r;
    const lum = (r + g + b) / 3;
    const sea = teal > thr || lum < Number(process.argv[6] ?? 0.18);
    if (sea) { cut++; continue; }
    keep.push(arr[t]!, arr[t + 1]!, arr[t + 2]!); kept++;
  }
  // Islands: weld by position, then keep only big connected pieces.
  const key = (i: number) => pos.getElement(i, [0, 0, 0]).map((v) => Math.round(v * 200)).join(',');
  const id = new Map<string, number>(); const vid = new Int32Array(pos.getCount());
  for (let i = 0; i < pos.getCount(); i++) { const k = key(i); let v = id.get(k); if (v === undefined) { v = id.size; id.set(k, v); } vid[i] = v; }
  const parent = new Int32Array(id.size).map((_, i) => i);
  const find = (a: number): number => { while (parent[a] !== a) { parent[a] = parent[parent[a]!]!; a = parent[a]!; } return a; };
  for (let t = 0; t < keep.length; t += 3) { const a = find(vid[keep[t]!]!); parent[find(vid[keep[t + 1]!]!)] = a; parent[find(vid[keep[t + 2]!]!)] = a; }
  const size = new Map<number, number>();
  for (let t = 0; t < keep.length; t += 3) { const r = find(vid[keep[t]!]!); size.set(r, (size.get(r) ?? 0) + 1); }
  const minSize = Number(process.argv[5] ?? 3000);
  const big = [...size.entries()].filter(([, n]) => n >= minSize);
  console.log('components', size.size, 'big', big.map(([, n]) => n).join(' '));
  const final: number[] = [];
  for (let t = 0; t < keep.length; t += 3) if ((size.get(find(vid[keep[t]!]!)) ?? 0) >= minSize) final.push(keep[t]!, keep[t + 1]!, keep[t + 2]!);
  kept = final.length / 3;
  idx.setArray(new Uint32Array(final));
}
await doc.transform(prune());
await io.write(out, doc);
console.log('kept', kept, 'cut', cut);
