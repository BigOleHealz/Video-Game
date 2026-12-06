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
import { normals, prune, weld } from '@gltf-transform/functions';
import { importModel } from './import-model';

const [batteryIn, gunIn] = process.argv.slice(2);
if (!batteryIn || !gunIn) throw new Error('usage: tsx src/make-coastal-battery.ts <battery.glb> <gun.glb>');
const repo = resolve(import.meta.dirname, '../../..');

/** The height field's cell (m), and how many samples a cell's side takes (their median is the cell's height). */
const CELL = 0.5;
const SUB = 3;
/** A step up taller than this is a wall (m): a stair's tread is under it. */
const WALL_STEP = 0.55;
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

// ---------------------------------------------------------------------------------------------------------------
// The battery

const battery = await importModel(readFileSync(batteryIn), { tris: 60000, error: 0.02, tex: 1024, length: 0, rx: 0, ry: 0, rz: 0, ground: true, join: true });
const bdoc = await io.readBinary(battery);
// Blender's decimated export can come without normals: smooth ones from the surface (a scan has no hard edges to keep).
await bdoc.transform(normals({ overwrite: false }), weld());
writeFileSync(resolve(repo, 'assets/models/cays/coastal-battery.glb'), await io.writeBinary(bdoc));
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

// ---------------------------------------------------------------------------------------------------------------
// The gun

// The scan's barrel runs along +x: turned a quarter so the muzzle is to -z.
const gunBytes = await importModel(readFileSync(gunIn), { tris: 30000, error: 0.02, tex: 1024, length: GUN_LENGTH, rx: 0, ry: 90, rz: 0, ground: true, join: true });
const gdoc = await io.readBinary(gunBytes);
await gdoc.transform(normals({ overwrite: false }), weld());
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

const rowsText = Array.from({ length: rows }, (_, j) => '    ' + Array.from(field.subarray(j * cols, (j + 1) * cols)).join(',')).join(',\n');
const r2 = (v: number) => Math.round(v * 100) / 100;
const src = `// Generated by tools/assets/src/make-coastal-battery.ts from assets/models/cays/coastal-battery.glb: do not edit.

/**
 * The battery's top surfaces in its own frame (x along its length, its parapet to -z, y up from its lowest point): a
 * height field of ${cols} x ${rows} cells of ${CELL} m from (${r2(x0)}, ${r2(z0)}), heights in cm (row by row, each
 * along x; ${NONE} where the model has no surface).
 */
export const BATTERY_FIELD = { x0: ${r2(x0)}, z0: ${r2(z0)}, cell: ${CELL}, cols: ${cols}, rows: ${rows}, none: ${NONE} } as const;
export const BATTERY_HEIGHTS: readonly number[] = [
${rowsText},
];

/** The walls where that surface steps more than a stair: boxes (centre, half extents) in the battery's frame. */
export const BATTERY_WALLS: readonly (readonly [number, number, number, number, number, number])[] = [
${walls.map((w) => `  [${[w.x, w.y, w.z, w.hx, w.hy, w.hz].map(r2).join(', ')}],`).join('\n')}
];
`;
writeFileSync(resolve(repo, 'packages/shared/src/world/turtle-battery-data.ts'), src);
console.error(`battery ${cols}x${rows} cells, ${walls.length} walls; bounds x ${minX.toFixed(2)}..${maxX.toFixed(2)} z ${minZ.toFixed(2)}..${maxZ.toFixed(2)}`);

// A picture of the field for checking (not committed).
const { default: sharp } = await import('sharp');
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
