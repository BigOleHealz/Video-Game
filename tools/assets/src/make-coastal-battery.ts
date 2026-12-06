/**
 * Turtle Rocks' coastal battery (docs/PLAN.md, "Turtle Rocks battery"; shared world/turtle-battery.ts), from two scans:
 *
 * - "Fort Flagler Battery Downes" by Peter54 (Sketchfab cf45e4de4de94c04a291c8668cbe087e, CC BY 4.0): a real Endicott
 *   era concrete battery, two gun pits either side of its magazines under an earth cover, its parapet to the sea (-z).
 * - "Three Inch Mounting And Gun" by artfletch (Sketchfab bae46d711bf7455089b5f273d1903212, CC BY 4.0): a weathered
 *   quick-firing gun on its pedestal and turntable, from Tilbury Fort.
 *
 * Each scan arrives as half a million triangles over thousands of UV islands, where gltf-transform's simplifier stalls:
 * decimate them first with Blender (tools/rig/decimate.py, 60k and 30k), then run this. It writes:
 *
 * - assets/models/cays/coastal-battery.glb: the battery, centred on its footprint, its lowest point at y 0.
 * - assets/models/cays/coastal-gun.glb: the gun at GUN_LENGTH long, its muzzle to -z, its turntable's centre at the
 *   origin on y 0, its barrel and cradle cut out into a node `Barrel` hung at the trunnions (elevation turns it).
 * - packages/shared/src/world/turtle-battery-data.ts: what the battery is stood on and walked into, measured off the
 *   model: a 0.5 m height field of its top surfaces (berm, gun platforms, stairs, the magazines' roof) and the walls
 *   where that surface steps more than a stair, merged into boxes.
 *
 *   tools/rig/.venv/bin/python -I tools/rig/decimate.py battery-scan.glb /tmp/battery.glb 60000
 *   tools/rig/.venv/bin/python -I tools/rig/decimate.py gun-scan.glb /tmp/gun.glb 30000
 *   tsx src/make-coastal-battery.ts /tmp/battery.glb /tmp/gun.glb
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NodeIO, type Document, type Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, weld } from '@gltf-transform/functions';
import sharp from 'sharp';
import { cayGround, cayInland, TURTLE_ROCKS } from '../../../packages/shared/src/world/cays';
import { BATTERY_BASE_Y, batteryToWorld, TURTLE_BATTERY } from '../../../packages/shared/src/world/turtle-battery';
import { importModel } from './import-model';

const [batteryIn, gunIn] = process.argv.slice(2);
if (!batteryIn || !gunIn) throw new Error('usage: tsx src/make-coastal-battery.ts <battery.glb> <gun.glb>');
const repo = resolve(import.meta.dirname, '../../..');

/** The height field's cell (m), and how many samples a cell's side takes (their median is the cell's height). */
const CELL = 0.5;
const SUB = 3;
/** A step up taller than this is a wall (m): a stair's tread is under it. */
const WALL_STEP = 0.55;
/** The glacis round the earth cover (addGlacis): how steeply it falls (rise over run: about 32 degrees, a grassed earth bank's), how far under the cover's
 * edge it starts, and how far past the scan it may reach (m). */
const GLACIS_SLOPE = 0.62;
const GLACIS_TUCK = -0.02;
const GLACIS_LEVEL = 0.75;
const GLACIS_MARGIN = 12;
/** How long the gun is muzzle to breech once scaled (m): a 3-inch quick-firer's 4 m barrel and its breech. */
const GUN_LENGTH = 5.6;
/** The gun's trunnions (where the barrel elevates about), and the box its barrel and cradle are cut out by (m). */
const GUN_TRUNNION = [0, 1.85, -0.18] as const;
const BARREL_BOX = { min: [-0.45, 1.45, -4.3], max: [0.45, 2.6, 1.3] } as const;

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

/** Every triangle of a document's meshes, flattened to world positions (import-model has baked the nodes). */
function triangles(doc: Document): Float32Array[] {
  const out: Float32Array[] = [];
  for (const mesh of doc.getRoot().listMeshes()) for (const prim of mesh.listPrimitives()) out.push(primTriangles(prim));
  return out;
}

function primTriangles(prim: Primitive): Float32Array {
  const pos = prim.getAttribute('POSITION')!;
  const idx = prim.getIndices();
  const n = idx ? idx.getCount() : pos.getCount();
  const out = new Float32Array(n * 3);
  const v = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    pos.getElement(idx ? idx.getScalar(i) : i, v);
    out.set(v, i * 3);
  }
  return out;
}


/**
 * Smooth vertex normals across the whole surface: a scan's thousands of UV islands split its vertices along every seam,
 * so normals worked out per vertex (gltf-transform's) shade each little island flat. Here every vertex takes the
 * area-weighted normal of all the faces round its position.
 */
function smoothNormals(doc: Document): void {
  // Sketchfab's scans come unlit (their light baked in): lit here, as matte stone and painted steel, so the sun and the
  // shadows fall on them as on everything else (and the pipeline's prune keeps their normals).
  for (const m of doc.getRoot().listMaterials()) {
    for (const ext of m.listExtensions()) m.setExtension(ext.extensionName, null);
    m.setMetallicFactor(0).setRoughnessFactor(0.9);
  }
  for (const mesh of doc.getRoot().listMeshes())
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')!;
      const idx = prim.getIndices();
      const n = pos.getCount();
      const p = new Float32Array(n * 3);
      const v = [0, 0, 0];
      for (let k = 0; k < n; k++) p.set(pos.getElement(k, v), k * 3);
      const ids = new Map<string, number>();
      const gid = new Int32Array(n);
      for (let k = 0; k < n; k++) {
        const key = `${Math.round(p[k * 3]! * 2000)},${Math.round(p[k * 3 + 1]! * 2000)},${Math.round(p[k * 3 + 2]! * 2000)}`;
        let g = ids.get(key);
        if (g === undefined) ids.set(key, (g = ids.size));
        gid[k] = g;
      }
      const acc = new Float32Array(ids.size * 3);
      const count = idx ? idx.getCount() : n;
      for (let t = 0; t < count; t += 3) {
        const [a, b, c] = idx ? [idx.getScalar(t), idx.getScalar(t + 1), idx.getScalar(t + 2)] : [t, t + 1, t + 2];
        const [ux, uy, uz] = [p[b * 3]! - p[a * 3]!, p[b * 3 + 1]! - p[a * 3 + 1]!, p[b * 3 + 2]! - p[a * 3 + 2]!];
        const [wx, wy, wz] = [p[c * 3]! - p[a * 3]!, p[c * 3 + 1]! - p[a * 3 + 1]!, p[c * 3 + 2]! - p[a * 3 + 2]!];
        const f = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
        for (const k of [a, b, c]) for (let e = 0; e < 3; e++) acc[gid[k]! * 3 + e]! += f[e]!;
      }
      const out = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) {
        const g = gid[k]!;
        const l = Math.hypot(acc[g * 3]!, acc[g * 3 + 1]!, acc[g * 3 + 2]!) || 1;
        out.set([acc[g * 3]! / l, acc[g * 3 + 1]! / l, acc[g * 3 + 2]! / l], k * 3);
      }
      prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(out).setBuffer(pos.getBuffer()));
    }
}

// ---------------------------------------------------------------------------------------------------------------
// The battery

const battery = await importModel(readFileSync(batteryIn), { tris: 120000, error: 0.02, tex: 4096, length: 0, rx: 0, ry: 0, rz: 0, ground: true, join: true });
const bdoc = await io.readBinary(battery);
// Blender's decimated export can come without normals: smooth ones from the surface (a scan has no hard edges to keep).
await bdoc.transform(weld());
smoothNormals(bdoc);
const tris = triangles(bdoc);
let [minX, maxX, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity];
for (const t of tris)
  for (let i = 0; i < t.length; i += 3) {
    minX = Math.min(minX, t[i]!);
    maxX = Math.max(maxX, t[i]!);
    minZ = Math.min(minZ, t[i + 2]!);
    maxZ = Math.max(maxZ, t[i + 2]!);
  }
const x0 = Math.floor(minX / CELL) * CELL;
const z0 = Math.floor(minZ / CELL) * CELL;
const cols = Math.ceil((maxX - x0) / CELL);
const rows = Math.ceil((maxZ - z0) / CELL);
// Samples: the top surface's height at each, from every triangle over it.
const sx = cols * SUB;
const sz = rows * SUB;
const top = new Float32Array(sx * sz).fill(-Infinity);
const step = CELL / SUB;
for (const t of tris) {
  for (let i = 0; i < t.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [t[i]!, t[i + 1]!, t[i + 2]!, t[i + 3]!, t[i + 4]!, t[i + 5]!, t[i + 6]!, t[i + 7]!, t[i + 8]!];
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(det) < 1e-9) continue; // edge-on (a wall's face): no top surface
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - x0) / step - 0.5));
    const i1 = Math.min(sx - 1, Math.ceil((Math.max(ax, bx, cx) - x0) / step - 0.5));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - z0) / step - 0.5));
    const j1 = Math.min(sz - 1, Math.ceil((Math.max(az, bz, cz) - z0) / step - 0.5));
    for (let si = i0; si <= i1; si++)
      for (let sj = j0; sj <= j1; sj++) {
        const px = x0 + (si + 0.5) * step;
        const pz = z0 + (sj + 0.5) * step;
        const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / det;
        const l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / det;
        const l3 = 1 - l1 - l2;
        if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
        const y = l1 * ay + l2 * by + l3 * cy;
        const k = sj * sx + si;
        if (y > top[k]!) top[k] = y;
      }
  }
}
// Each cell's height: the median of its samples (so a hand rail's thin top doesn't lift the floor beside it).
const NONE = -9999;
const field = new Int16Array(cols * rows).fill(NONE);
for (let j = 0; j < rows; j++)
  for (let i = 0; i < cols; i++) {
    const s: number[] = [];
    for (let a = 0; a < SUB; a++) for (let b = 0; b < SUB; b++) {
      const y = top[(j * SUB + b) * sx + i * SUB + a]!;
      if (y > -Infinity) s.push(y);
    }
    if (s.length < (SUB * SUB) / 2) continue;
    s.sort((p, q) => p - q);
    field[j * cols + i] = Math.round(s[s.length >> 1]! * 100);
  }
// The gun pits, their stairs and the stairs up from the apron at each end (battery frame): kept exactly as scanned.
const PITS = [[-9, -0.5], [10.5, 25]] as const;
const inPits = (x: number, z: number) => z > -5.5 && z < 7 && PITS.some(([a, b]) => x > a && x < b);
// Smooth the earth cover's weeds out of it (a 3x3 median), only where the ground round a cell is gentle and away from
// the pits and stairs, so every tread and the parapets' edges keep their height.
{
  const src = field.slice();
  const at = (i: number, j: number) => (i < 0 || j < 0 || i >= cols || j >= rows ? NONE : src[j * cols + i]!);
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const s: number[] = [];
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) s.push(at(i + a, j + b));
      if (s.includes(NONE) || inPits(x0 + (i + 0.5) * CELL, z0 + (j + 0.5) * CELL)) continue;
      s.sort((p, q) => p - q);
      if (s[8]! - s[0]! < 90) field[j * cols + i] = s[4]!;
    }
}
const h = (i: number, j: number): number | undefined => {
  if (i < 0 || j < 0 || i >= cols || j >= rows) return undefined;
  const v = field[j * cols + i]!;
  return v === NONE ? undefined : v / 100;
};

// Walls: along each cell edge where the surface steps up more than a stair, a slab on the high side from the low
// cell's height to the high one's, merged along the edge's line while the heights hold.
interface Box { x: number; y: number; z: number; hx: number; hy: number; hz: number }
const walls: Box[] = [];
const THICK = 0.3;
const SLACK = 0.35;
// Edges running along z (between cells i-1 and i) and along x (between rows j-1 and j).
for (const along of ['z', 'x'] as const) {
  const lines = along === 'z' ? cols : rows;
  const span = along === 'z' ? rows : cols;
  for (let k = 1; k < lines; k++) {
    let run: { start: number; end: number; lo: number; hi: number; side: number } | null = null;
    const flush = () => {
      if (!run) return;
      const len = (run.end - run.start + 1) * CELL;
      const mid = (run.start + run.end + 1) / 2 * CELL;
      const line = k * CELL;
      const off = (run.side * THICK) / 2;
      const [y, hy] = [(run.lo + run.hi) / 2, (run.hi - run.lo) / 2];
      if (along === 'z') walls.push({ x: x0 + line + off, y, z: z0 + mid, hx: THICK / 2, hy, hz: len / 2 });
      else walls.push({ x: x0 + mid, y, z: z0 + line + off, hx: len / 2, hy, hz: THICK / 2 });
      run = null;
    };
    for (let s = 0; s < span; s++) {
      const a = along === 'z' ? h(k - 1, s) : h(s, k - 1);
      const b = along === 'z' ? h(k, s) : h(s, k);
      const step = a !== undefined && b !== undefined ? Math.abs(a - b) : 0;
      if (step <= WALL_STEP) {
        flush();
        continue;
      }
      const [lo, hi, side] = a! < b! ? [a!, b!, 1] : [b!, a!, -1];
      if (run && run.side === side && Math.abs(run.hi - hi) < SLACK && Math.abs(run.lo - lo) < SLACK) {
        run.end = s;
        run.hi = Math.max(run.hi, hi);
        run.lo = Math.min(run.lo, lo);
      } else {
        flush();
        run = { start: s, end: s, lo, hi, side };
      }
    }
    flush();
  }
}



// Low steps out on the earth cover are its scanned weeds, not walls: only round the gun pits and their stairs (each
// pit's box, PITS) is a step under knee height a wall.
const nearPit = (w: Box) => inPits(w.x, w.z);
for (let i = walls.length - 1; i >= 0; i--) if (walls[i]!.hy < 0.38 && !nearPit(walls[i]!)) walls.splice(i, 1);

// The weeds on the earth cover were scanned as thin shards standing up off it, which read as torn plastic against the
// sky, and the decimation left the cover in big facets. Away from the pits, the stairs and the walls, every vertex on
// the top surface is first held to within a hand of the highest surface round its cell, then the cover is relaxed
// (heights only, toward its neighbours') into a smooth earth bank.
{
  const prim = bdoc.getRoot().listMeshes()[0]!.listPrimitives()[0]!;
  const pos = prim.getAttribute('POSITION')!;
  const index = prim.getIndices()!;
  const n = pos.getCount();
  const xyz = new Float32Array(n * 3);
  const v = [0, 0, 0];
  for (let k = 0; k < n; k++) xyz.set(pos.getElement(k, v), k * 3);
  // Welded neighbours by position (the UV seams split vertices that share a place).
  const key = (k: number) => `${Math.round(xyz[k * 3]! * 1000)},${Math.round(xyz[k * 3 + 1]! * 1000)},${Math.round(xyz[k * 3 + 2]! * 1000)}`;
  const group = new Map<string, number>();
  const gid = new Int32Array(n);
  for (let k = 0; k < n; k++) {
    const kk = key(k);
    let g = group.get(kk);
    if (g === undefined) group.set(kk, (g = group.size));
    gid[k] = g;
  }
  const groups = group.size;
  const gy = new Float32Array(groups);
  const gx = new Float32Array(groups);
  const gz = new Float32Array(groups);
  for (let k = 0; k < n; k++) [gx[gid[k]!], gy[gid[k]!], gz[gid[k]!]] = [xyz[k * 3]!, xyz[k * 3 + 1]!, xyz[k * 3 + 2]!];
  const nbr: Set<number>[] = Array.from({ length: groups }, () => new Set());
  for (let t = 0; t < index.getCount(); t += 3) {
    const [a, b, c] = [gid[index.getScalar(t)]!, gid[index.getScalar(t + 1)]!, gid[index.getScalar(t + 2)]!];
    nbr[a]!.add(b).add(c);
    nbr[b]!.add(a).add(c);
    nbr[c]!.add(a).add(b);
  }
  const nearWall = (x: number, z: number) => walls.some((w) => Math.abs(x - w.x) < w.hx + 0.7 && Math.abs(z - w.z) < w.hz + 0.7);
  const cover = new Uint8Array(groups);
  let flattened = 0;
  for (let g = 0; g < groups; g++) {
    const [x, y, z] = [gx[g]!, gy[g]!, gz[g]!];
    const ci = Math.floor((x - x0) / CELL);
    const cj = Math.floor((z - z0) / CELL);
    // The pits' floors, their stairs and the terraces stand under 3.5 m: those are kept as scanned. The earth round the
    // pits stands over it.
    if (nearWall(x, z) || (inPits(x, z) && (h(ci, cj) ?? 0) < 3.5)) continue;
    let cap = -Infinity;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) cap = Math.max(cap, h(ci + a, cj + b) ?? -Infinity);
    if (cap === -Infinity) continue;
    // On the top surface (not a face under it: the facade, a doorway's reveal).
    if (y < (h(ci, cj) ?? Infinity) - 0.3) continue;
    cover[g] = 1;
    if (y > cap + 0.12) {
      gy[g] = cap + 0.12;
      flattened++;
    }
  }
  for (let pass = 0; pass < 6; pass++) {
    const next = gy.slice();
    for (let g = 0; g < groups; g++) {
      if (!cover[g] || nbr[g]!.size < 3) continue;
      let sum = 0;
      for (const o of nbr[g]!) sum += gy[o]!;
      next[g] = gy[g]! * 0.4 + (sum / nbr[g]!.size) * 0.6;
    }
    gy.set(next);
  }
  for (let k = 0; k < n; k++) pos.setElement(k, [xyz[k * 3]!, gy[gid[k]!]!, xyz[k * 3 + 2]!]);
  // Their normals again, for the moved surface.
  smoothNormals(bdoc);
  console.error(`battery: ${cover.reduce((a, b) => a + b, 0)} cover vertices relaxed, ${flattened} weed tips flattened`);
}
// Close up the scan's texture is a blur (its texels tens of centimetres across, smeared over thousands of UV islands),
// and those islands' seams are what stall the LOD simplifier. So its colour is baked into the vertices (COLOR_0 rgb,
// linear) and the texture and UVs dropped; the mesh is welded by position, the plant cover told apart from the concrete
// by its colour (COLOR_0 alpha: 1 earth, 0 concrete), and the earth smoothed into a bank. The client paints the
// concrete with the tiled concrete set and the earth with the grass set, tinted by the baked colour, so close up the
// walls are crisp and the stains still the real battery's.
const turf = await bakeAndWeld(bdoc);
const glacis = addGlacis(bdoc, turf);
await bdoc.transform(prune());
writeFileSync(resolve(repo, 'assets/models/cays/coastal-battery.glb'), await io.writeBinary(bdoc));


/** Smooth value noise in [0, 1] (seeded by position only: the same every build). */
function vnoise(x: number, z: number): number {
  const h = (a: number, b: number) => {
    const t = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return t - Math.floor(t);
  };
  const [i, j] = [Math.floor(x), Math.floor(z)];
  const [u, v] = [x - i, z - j].map((t) => t * t * (3 - 2 * t)) as [number, number];
  return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
}
function smooth01(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

/**
 * The scan stops where its photographer did: the earth cover ends in a sheer cut 1.5 to 4 m tall on the battery's front
 * and both ends, a dark face standing over the key's ground (issue #968). A real battery's cover runs on down to the
 * ground as a glacis, so one is laid round it: from every cell on the cover's edge (higher than the rear apron) the
 * ground falls away at GLACIS_SLOPE, and wherever that stands over the key's own ground (cays.ts, levelled round the
 * battery) it is earth, its foot tucked under the ground. It goes into the battery's mesh (one primitive, its colour the
 * turf's) and into the height field, so it's walked on like the cover.
 *
 * Returns the height field grown by GLACIS_MARGIN on every side with the glacis in it.
 */
function addGlacis(doc: Document, turf: [number, number, number]): { field: Int16Array; x0: number; z0: number; cols: number; rows: number } {
  const MC = Math.round(GLACIS_MARGIN / CELL);
  const [ecols, erows] = [cols + MC * 2, rows + MC * 2];
  const [ex0, ez0] = [x0 - MC * CELL, z0 - MC * CELL];
  const padY = TURTLE_BATTERY.pad - BATTERY_BASE_Y;
  // The cover's edge: cells with a side open to the ground, standing well over the pad (so not the rear apron's).
  const rims: [number, number, number][] = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const v = h(i, j);
      if (v === undefined || v < padY + 0.5) continue;
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => h(i + a!, j + b!) === undefined)) rims.push([x0 + (i + 0.5) * CELL, z0 + (j + 0.5) * CELL, v]);
    }
  const ground = (x: number, z: number) => {
    const w = batteryToWorld(x, z);
    return cayGround(TURTLE_ROCKS, w.x, w.z, cayInland(TURTLE_ROCKS, w.x, w.z)) - BATTERY_BASE_Y;
  };
  const inland = (x: number, z: number) => {
    const w = batteryToWorld(x, z);
    return cayInland(TURTLE_ROCKS, w.x, w.z);
  };
  // Each open cell's glacis height and whether it shows (0 none, 1 the foot under the ground, 2 over it).
  const ey = new Float32Array(ecols * erows).fill(NaN);
  const kind = new Uint8Array(ecols * erows);
  const orig = (I: number, J: number) => h(I - MC, J - MC);
  let wet = 0;
  const raw = new Float32Array(ecols * erows).fill(NaN);
  const rimDist = (x: number, z: number) => {
    let d = Infinity;
    for (const [rx, rz] of rims) d = Math.min(d, Math.hypot(x - rx, z - rz));
    return d;
  };
  for (let J = 0; J < erows; J++)
    for (let I = 0; I < ecols; I++) {
      if (orig(I, J) !== undefined) continue;
      const [x, z] = [ex0 + (I + 0.5) * CELL, ez0 + (J + 0.5) * CELL];
      // (Level for its first stretch, so it meets the cover's lip and not the cut face under it.)
      let s = -Infinity;
      for (const [rx, rz, rh] of rims) s = Math.max(s, rh - GLACIS_TUCK - GLACIS_SLOPE * Math.max(0, Math.hypot(x - rx, z - rz) - GLACIS_LEVEL));
      raw[J * ecols + I] = s;
    }
  // The cones from each edge cell meet in creases: smoothed into one bank, then given the turf's lumps (low where it
  // starts under the lip and where it runs into the ground).
  for (let pass = 0; pass < 24; pass++) {
    const next = raw.slice();
    for (let J = 1; J + 1 < erows; J++)
      for (let I = 1; I + 1 < ecols; I++) {
        const k = J * ecols + I;
        if (!Number.isFinite(raw[k]!)) continue;
        let [sum, n] = [0, 0];
        for (const o of [k - 1, k + 1, k - ecols, k + ecols]) if (Number.isFinite(raw[o]!)) [sum, n] = [sum + raw[o]!, n + 1];
        if (n === 4) next[k] = raw[k]! * 0.5 + (sum / 4) * 0.5;
      }
    raw.set(next);
  }
  for (let J = 0; J < erows; J++)
    for (let I = 0; I < ecols; I++) {
      const k = J * ecols + I;
      if (!Number.isFinite(raw[k]!)) continue;
      const [x, z] = [ex0 + (I + 0.5) * CELL, ez0 + (J + 0.5) * CELL];
      const g = ground(x, z);
      // (It comes down to the ground before any tide pool's rock shelf, cays.ts.)
      let clear = Infinity;
      for (const p of TURTLE_ROCKS.pools) {
        const w = batteryToWorld(x, z);
        clear = Math.min(clear, Math.hypot(w.x - p.x, w.z - p.z) - p.r * 1.1);
      }
      raw[k] = Math.min(raw[k]!, g - 0.3 + clear);
      const lumps = (vnoise(x / 5 + 11, z / 5) - 0.5) * 0.5 + (vnoise(x / 2.2, z / 2.2) - 0.5) * 0.35 + (vnoise(x / 0.8 + 7, z / 0.8) - 0.5) * 0.12;
      const s = raw[k]! + lumps * smooth01((raw[k]! - g) / 0.8) * smooth01((rimDist(x, z) - 0.6) / 1.5);
      if (s > g + 0.05) {
        ey[J * ecols + I] = s;
        kind[J * ecols + I] = 2;
        if (inland(x, z) < 1.5) wet++;
      } else ey[J * ecols + I] = Math.min(s, g - 0.3);
    }
  // The foot: the open cells beside the glacis, held under the ground.
  for (let J = 0; J < erows; J++)
    for (let I = 0; I < ecols; I++) {
      if (kind[J * ecols + I] || orig(I, J) !== undefined) continue;
      let near = false;
      for (let a = -1; a <= 1 && !near; a++) for (let b = -1; b <= 1 && !near; b++) near = kind[(J + b) * ecols + I + a] === 2;
      if (near) kind[J * ecols + I] = 1;
    }
  // Vertices: the glacis's cells, and the cover's edge cells a hand under their surface so the glacis starts under the lip.
  const rimAt = new Set(rims.map(([x, z]) => `${Math.round((x - ex0) / CELL - 0.5)},${Math.round((z - ez0) / CELL - 0.5)}`));
  const vid = new Int32Array(ecols * erows).fill(-1);
  const P: number[] = [];
  const Cl: number[] = [];
  const hash = (a: number, b: number) => {
    const t = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
    return t - Math.floor(t);
  };
  for (let J = 0; J < erows; J++)
    for (let I = 0; I < ecols; I++) {
      const k = J * ecols + I;
      let y: number;
      if (kind[k]) y = ey[k]!;
      else if (rimAt.has(`${I},${J}`)) y = orig(I, J)! + 0.02;
      else continue;
      vid[k] = P.length / 3;
      P.push(ex0 + (I + 0.5) * CELL, y, ez0 + (J + 0.5) * CELL);
      // Its colour the turf's, patchy like the scan's (darker clumps, paler dry patches).
      const [x, z] = [ex0 + (I + 0.5) * CELL, ez0 + (J + 0.5) * CELL];
      // (The client reads the baked colour's lightness, between about 0.07 and 0.15, as the turf's shade.)
      const f = 0.48 + vnoise(x / 3.5 + 3, z / 3.5) * 0.4 + vnoise(x / 1.2, z / 1.2 + 5) * 0.2 + (hash(I, J) - 0.5) * 0.1;
      Cl.push(turf[0] * f, turf[1] * f, turf[2] * f, 1);
    }
  const T: number[] = [];
  for (let J = 0; J + 1 < erows; J++)
    for (let I = 0; I + 1 < ecols; I++) {
      const q = [J * ecols + I, J * ecols + I + 1, (J + 1) * ecols + I, (J + 1) * ecols + I + 1];
      if (!q.some((k) => kind[k])) continue;
      const [a, b, c, d] = q.map((k) => vid[k]!);
      // Facing up: (a, c, b) and (b, c, d) with a at (I, J), b (I+1, J), c (I, J+1), d (I+1, J+1).
      if (a! >= 0 && b! >= 0 && c! >= 0 && d! >= 0) T.push(a!, c!, b!, b!, c!, d!);
      else if (a! >= 0 && b! >= 0 && c! >= 0) T.push(a!, c!, b!);
      else if (b! >= 0 && c! >= 0 && d! >= 0) T.push(b!, c!, d!);
      else if (a! >= 0 && c! >= 0 && d! >= 0) T.push(a!, c!, d!);
      else if (a! >= 0 && b! >= 0 && d! >= 0) T.push(a!, d!, b!);
    }
  // Into the battery's one primitive.
  const prim = doc.getRoot().listMeshes()[0]!.listPrimitives()[0]!;
  const pos = prim.getAttribute('POSITION')!;
  const col = prim.getAttribute('COLOR_0')!;
  const idx = prim.getIndices()!;
  const base = pos.getCount();
  pos.setArray(Float32Array.from([...(pos.getArray() as Float32Array), ...P]));
  col.setArray(Float32Array.from([...(col.getArray() as Float32Array), ...Cl]));
  idx.setArray(Uint32Array.from([...(idx.getArray() as Uint32Array), ...T.map((t) => t + base)]));
  prim.setAttribute('NORMAL', null);
  smoothNormals(doc);
  console.error(`battery: glacis ${rims.length} edge cells, ${P.length / 3} vertices, ${T.length / 3} triangles, ${wet} cells near the water`);
  // The height field, grown, with the glacis where it shows.
  const out = new Int16Array(ecols * erows).fill(NONE);
  for (let J = 0; J < erows; J++)
    for (let I = 0; I < ecols; I++) {
      const v = orig(I, J);
      if (v !== undefined) out[J * ecols + I] = field[(J - MC) * cols + I - MC]!;
      else if (kind[J * ecols + I] === 2) out[J * ecols + I] = Math.round(ey[J * ecols + I]! * 100);
    }
  return { field: out, x0: ex0, z0: ez0, cols: ecols, rows: erows };
}

async function bakeAndWeld(doc: Document): Promise<[number, number, number]> {
  const prim = doc.getRoot().listMeshes()[0]!.listPrimitives()[0]!;
  const material = prim.getMaterial()!;
  const tex = material.getBaseColorTexture()!;
  const uv = prim.getAttribute('TEXCOORD_0')!;
  const pos = prim.getAttribute('POSITION')!;
  const index = prim.getIndices()!;
  // A little blurred: a vertex stands for the ~10 cm round it.
  const { data, info } = await sharp(Buffer.from(tex.getImage()!)).blur(1.2).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const [W, H] = [info.width, info.height];
  const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lut = Float32Array.from({ length: 256 }, (_, i) => lin(i / 255));
  const n = pos.getCount();
  // Welded groups by position.
  const ids = new Map<string, number>();
  const gid = new Int32Array(n);
  const v = [0, 0, 0];
  const t = [0, 0];
  const P: number[] = [];
  const C: number[] = [];
  const cnt: number[] = [];
  for (let k = 0; k < n; k++) {
    pos.getElement(k, v);
    const key = `${Math.round(v[0]! * 1000)},${Math.round(v[1]! * 1000)},${Math.round(v[2]! * 1000)}`;
    let g = ids.get(key);
    if (g === undefined) {
      ids.set(key, (g = ids.size));
      P.push(v[0]!, v[1]!, v[2]!);
      C.push(0, 0, 0);
      cnt.push(0);
    }
    gid[k] = g;
    uv.getElement(k, t);
    const fx = (t[0]! - Math.floor(t[0]!)) * W - 0.5;
    const fy = (t[1]! - Math.floor(t[1]!)) * H - 0.5;
    const ix = Math.max(0, Math.min(W - 2, Math.floor(fx)));
    const iy = Math.max(0, Math.min(H - 2, Math.floor(fy)));
    const ax = Math.min(1, Math.max(0, fx - ix));
    const ay = Math.min(1, Math.max(0, fy - iy));
    for (let c = 0; c < 3; c++) {
      const s = (x: number, y: number) => lut[data[(y * W + x) * 3 + c]!]!;
      const top = s(ix, iy) * (1 - ax) + s(ix + 1, iy) * ax;
      const bot = s(ix, iy + 1) * (1 - ax) + s(ix + 1, iy + 1) * ax;
      C[g * 3 + c]! += top * (1 - ay) + bot * ay;
    }
    cnt[g]!++;
  }
  const groups = ids.size;
  for (let g = 0; g < groups; g++) for (let c = 0; c < 3; c++) C[g * 3 + c]! /= cnt[g]!;
  const tri: number[] = [];
  for (let i = 0; i < index.getCount(); i += 3) {
    const [a, b, c] = [gid[index.getScalar(i)]!, gid[index.getScalar(i + 1)]!, gid[index.getScalar(i + 2)]!];
    if (a !== b && b !== c && a !== c) tri.push(a, b, c);
  }
  const nbr: Set<number>[] = Array.from({ length: groups }, () => new Set());
  for (let i = 0; i < tri.length; i += 3) {
    const [a, b, c] = [tri[i]!, tri[i + 1]!, tri[i + 2]!];
    nbr[a]!.add(b).add(c);
    nbr[b]!.add(a).add(c);
    nbr[c]!.add(a).add(b);
  }
  const smooth = (f: Float32Array, passes: number, keep: number) => {
    for (let p = 0; p < passes; p++) {
      const next = f.slice();
      for (let g = 0; g < groups; g++) {
        if (!nbr[g]!.size) continue;
        let s = 0;
        for (const o of nbr[g]!) s += f[o]!;
        next[g] = f[g]! * keep + (s / nbr[g]!.size) * (1 - keep);
      }
      f.set(next);
    }
  };
  // Plant: the green and straw of grass and moss has little blue in it; grey concrete has as much blue as red.
  // Only on what faces up: moss on the facade is still a wall (painted as concrete, the baked colour greening it).
  const up = new Float32Array(groups * 3);
  for (let i = 0; i < tri.length; i += 3) {
    const [a, b, c] = [tri[i]!, tri[i + 1]!, tri[i + 2]!];
    const u = [P[b * 3]! - P[a * 3]!, P[b * 3 + 1]! - P[a * 3 + 1]!, P[b * 3 + 2]! - P[a * 3 + 2]!];
    const w = [P[c * 3]! - P[a * 3]!, P[c * 3 + 1]! - P[a * 3 + 1]!, P[c * 3 + 2]! - P[a * 3 + 2]!];
    const f = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
    for (const k of [a, b, c]) for (let e = 0; e < 3; e++) up[k * 3 + e]! += f[e]!;
  }
  const earth = new Float32Array(groups);
  for (let g = 0; g < groups; g++) {
    const [r, gg, b] = [C[g * 3]!, C[g * 3 + 1]!, C[g * 3 + 2]!];
    const m = Math.min(r, gg) - b;
    const ny = up[g * 3 + 1]! / (Math.hypot(up[g * 3]!, up[g * 3 + 1]!, up[g * 3 + 2]!) || 1);
    earth[g] = Math.min(1, Math.max(0, (m - 0.02) / 0.035)) * Math.min(1, Math.max(0, (ny - 0.45) / 0.3));
  }
  smooth(earth, 4, 0.5);
  for (let g = 0; g < groups; g++) earth[g] = Math.min(1, Math.max(0, (earth[g]! - 0.25) / 0.35));
  // The baked colour, a touch smoothed so a seam's two sides agree.
  for (let c = 0; c < 3; c++) {
    const f = Float32Array.from({ length: groups }, (_, g) => C[g * 3 + c]!);
    smooth(f, 1, 0.6);
    for (let g = 0; g < groups; g++) C[g * 3 + c] = f[g]!;
  }
  // The earth smoothed into a bank (Taubin's lambda/mu, so it doesn't shrink), the concrete and a hand's width round
  // every wall held as scanned.
  // (A shard of scanned weed standing up off a wall's top is smoothed away with the earth: only below the top is the
  // wall's face kept.)
  const held = (g: number) =>
    earth[g]! < 0.5 ||
    walls.some((w) => Math.abs(P[g * 3]! - w.x) < w.hx + 0.5 && Math.abs(P[g * 3 + 2]! - w.z) < w.hz + 0.5 && P[g * 3 + 1]! < w.y + w.hy + 0.1);
  const free = Uint8Array.from({ length: groups }, (_, g) => (held(g) ? 0 : 1));
  for (let it = 0; it < 24; it++) {
    const f = it % 2 === 0 ? 0.55 : -0.58;
    const next = P.slice();
    for (let g = 0; g < groups; g++) {
      if (!free[g] || nbr[g]!.size < 3) continue;
      for (let c = 0; c < 3; c++) {
        let s = 0;
        for (const o of nbr[g]!) s += P[o * 3 + c]!;
        next[g * 3 + c] = P[g * 3 + c]! + f * (s / nbr[g]!.size - P[g * 3 + c]!);
      }
    }
    for (let i = 0; i < P.length; i++) P[i] = next[i]!;
  }
  // Scanned weeds the earth held on to (standing off a wall's top, brown and side-on so not told apart as plant): any
  // vertex out of the pits standing over the field's surface round it (interpolated over the cells on the same level,
  // so a wall's step doesn't count) is laid back down on it, as earth. A wall's face up to its top is left alone.
  let laid = 0;
  const wallFace = (x: number, y: number, z: number) =>
    walls.some((w) => Math.abs(x - w.x) < w.hx + 0.4 && Math.abs(z - w.z) < w.hz + 0.4 && y < w.y + w.hy + 0.1);
  for (let g = 0; g < groups; g++) {
    const [x, y, z] = [P[g * 3]!, P[g * 3 + 1]!, P[g * 3 + 2]!];
    const ci = Math.floor((x - x0) / CELL);
    const cj = Math.floor((z - z0) / CELL);
    const here = h(ci, cj);
    if (here === undefined || (inPits(x, z) && here < 3.5) || wallFace(x, y, z)) continue;
    // Bilinear over the four nearest cell centres on this level.
    const fx = (x - x0) / CELL - 0.5;
    const fz = (z - z0) / CELL - 0.5;
    const [i0, j0] = [Math.floor(fx), Math.floor(fz)];
    let [sum, wsum] = [0, 0];
    for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const v = h(i0 + di, j0 + dj);
      if (v === undefined || Math.abs(v - here) > 0.45) continue;
      const w = (di ? fx - i0 : 1 - (fx - i0)) * (dj ? fz - j0 : 1 - (fz - j0)) + 1e-4;
      sum += v * w;
      wsum += w;
    }
    const surf = wsum ? sum / wsum : here;
    if (y < surf + 0.12) continue;
    P[g * 3 + 1] = surf;
    earth[g] = 1;
    laid++;
  }
  console.error(`battery: ${laid} weed vertices laid down`);
  const col = new Float32Array(groups * 4);
  for (let g = 0; g < groups; g++) col.set([C[g * 3]!, C[g * 3 + 1]!, C[g * 3 + 2]!, earth[g]!], g * 4);
  const buf = pos.getBuffer();
  prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(Float32Array.from(P)).setBuffer(buf));
  prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC4').setArray(col).setBuffer(buf));
  prim.setAttribute('TEXCOORD_0', null);
  prim.setAttribute('NORMAL', null);
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(Uint32Array.from(tri)).setBuffer(buf));
  material.setBaseColorTexture(null).setBaseColorFactor([1, 1, 1, 1]);
  await doc.transform(prune());
  smoothNormals(doc);
  console.error(`battery: welded ${n} -> ${groups} vertices, ${tri.length / 3} triangles, ${free.reduce((a, b) => a + b, 0)} earth vertices smoothed`);
  // The turf's own colour, for the glacis laid round it (addGlacis).
  const mean = [0, 0, 0];
  let m = 0;
  for (let g = 0; g < groups; g++)
    if (earth[g]! > 0.9) {
      for (let c = 0; c < 3; c++) mean[c]! += C[g * 3 + c]!;
      m++;
    }
  return [mean[0]! / m, mean[1]! / m, mean[2]! / m];
}

// ---------------------------------------------------------------------------------------------------------------
// The gun

// The scan's barrel runs along +x: turned a quarter so the muzzle is to -z.
const gunBytes = await importModel(readFileSync(gunIn), { tris: 30000, error: 0.02, tex: 1024, length: GUN_LENGTH, rx: 0, ry: 90, rz: 0, ground: true, join: true });
const gdoc = await io.readBinary(gunBytes);
await gdoc.transform(weld());
smoothNormals(gdoc);
await writeGun(gdoc);

async function writeGun(doc: Document): Promise<void> {
  // The turntable's centre: the middle of the ring it stands on (everything within 15 cm of the floor).
  const all = triangles(doc);
  let [lx, hx, lz, hz] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const t of all)
    for (let i = 0; i < t.length; i += 3)
      if (t[i + 1]! < 0.15) {
        lx = Math.min(lx, t[i]!);
        hx = Math.max(hx, t[i]!);
        lz = Math.min(lz, t[i + 2]!);
        hz = Math.max(hz, t[i + 2]!);
      }
  const [ox, oz] = [(lx + hx) / 2, (lz + hz) / 2];
  for (const mesh of doc.getRoot().listMeshes())
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION')!;
      const v = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        pos.setElement(i, [v[0]! - ox, v[1]!, v[2]! - oz]);
      }
    }
  console.error(`gun ring ${(hx - lx).toFixed(2)} x ${(hz - lz).toFixed(2)} m, centre moved by ${ox.toFixed(2)}, ${oz.toFixed(2)}`);
  // The barrel and its cradle between the yoke's side plates (every triangle wholly inside BARREL_BOX) into a mesh of
  // their own, hung at the trunnions so the client can elevate them; the rest (pedestal, yoke, turntable) traverses.
  const root = doc.getRoot();
  const prim = root.listMeshes()[0]!.listPrimitives()[0]!;
  const pos = prim.getAttribute('POSITION')!;
  const idx = prim.getIndices()!;
  const inside = (i: number) => {
    const v = pos.getElement(i, [0, 0, 0]);
    return v.every((c, a) => c >= BARREL_BOX.min[a]! && c <= BARREL_BOX.max[a]!);
  };
  const keep: number[] = [];
  const cut: number[] = [];
  for (let t = 0; t < idx.getCount(); t += 3) {
    const tri = [idx.getScalar(t), idx.getScalar(t + 1), idx.getScalar(t + 2)];
    (tri.every(inside) ? cut : keep).push(...tri);
  }
  // The barrel's own copy of the vertices, moved so the trunnions are its origin.
  const barrelPrim = prim.clone();
  for (const semantic of prim.listSemantics()) barrelPrim.setAttribute(semantic, prim.getAttribute(semantic)!.clone());
  const bpos = barrelPrim.getAttribute('POSITION')!;
  for (let i = 0; i < bpos.getCount(); i++) {
    const v = bpos.getElement(i, [0, 0, 0]);
    bpos.setElement(i, [v[0]! - GUN_TRUNNION[0], v[1]! - GUN_TRUNNION[1], v[2]! - GUN_TRUNNION[2]] as number[]);
  }
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(keep)));
  barrelPrim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(cut)));
  const mountNode = root.listNodes().find((n) => n.getMesh())!;
  mountNode.setName('Mount');
  root.listMeshes()[0]!.setName('Mount');
  const barrelNode = doc.createNode('Barrel').setTranslation([...GUN_TRUNNION]).setMesh(doc.createMesh('Barrel').addPrimitive(barrelPrim));
  mountNode.addChild(barrelNode);
  await doc.transform(prune({ keepLeaves: true }));
  console.error(`gun: ${keep.length / 3} mount triangles, ${cut.length / 3} barrel triangles`);
  writeFileSync(resolve(repo, 'assets/models/cays/coastal-gun.glb'), await io.writeBinary(doc));
}

// ---------------------------------------------------------------------------------------------------------------
// The data file

const G = glacis;
const rowsText = Array.from({ length: G.rows }, (_, j) => '    ' + Array.from(G.field.subarray(j * G.cols, (j + 1) * G.cols)).join(',')).join(',\n');
const r2 = (v: number) => Math.round(v * 100) / 100;
const src = `// Generated by tools/assets/src/make-coastal-battery.ts from assets/models/cays/coastal-battery.glb: do not edit.

/**
 * The battery's top surfaces in its own frame (x along its length, its parapet to -z, y up from its lowest point): a
 * height field of ${G.cols} x ${G.rows} cells of ${CELL} m from (${r2(G.x0)}, ${r2(G.z0)}), heights in cm (row by row, each
 * along x; ${NONE} where the model has no surface). It takes in the glacis laid round the scan's earth cover.
 */
export const BATTERY_FIELD = { x0: ${r2(G.x0)}, z0: ${r2(G.z0)}, cell: ${CELL}, cols: ${G.cols}, rows: ${G.rows}, none: ${NONE} } as const;
export const BATTERY_HEIGHTS: readonly number[] = [
${rowsText},
];

/** The walls where that surface steps more than a stair: boxes (centre, half extents) in the battery's frame. */
export const BATTERY_WALLS: readonly (readonly [number, number, number, number, number, number])[] = [
${walls.map((w) => `  [${[w.x, w.y, w.z, w.hx, w.hy, w.hz].map(r2).join(', ')}],`).join('\n')}
];
`;
writeFileSync(resolve(repo, 'packages/shared/src/world/turtle-battery-data.ts'), src);
console.error(`battery ${G.cols}x${G.rows} cells (${cols}x${rows} scanned), ${walls.length} walls; bounds x ${minX.toFixed(2)}..${maxX.toFixed(2)} z ${minZ.toFixed(2)}..${maxZ.toFixed(2)}`);

// A picture of the field for checking (not committed).
const img = Buffer.alloc(cols * rows * 3);
for (let j = 0; j < rows; j++)
  for (let i = 0; i < cols; i++) {
    const v = h(i, j);
    const g = v === undefined ? 0 : Math.max(0, Math.min(255, Math.round(v * 40)));
    img.set(v === undefined ? [60, 0, 0] : [g, g, g], (j * cols + i) * 3);
  }
for (const w of walls) {
  const [i0, i1] = [Math.floor((w.x - w.hx - x0) / CELL), Math.floor((w.x + w.hx - x0) / CELL)];
  const [j0, j1] = [Math.floor((w.z - w.hz - z0) / CELL), Math.floor((w.z + w.hz - z0) / CELL)];
  for (let j = Math.max(0, j0); j <= Math.min(rows - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(cols - 1, i1); i++) img.set([0, 200, 255], (j * cols + i) * 3);
}
await sharp(img, { raw: { width: cols, height: rows, channels: 3 } }).resize(cols * 8, rows * 8, { kernel: 'nearest' }).png().toFile('/tmp/battery-field.png');
