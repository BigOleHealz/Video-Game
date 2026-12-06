/**
 * The destroyer's walkable deck (docs/PLAN.md, "Helipad and walking the deck"): a height map of the model's top
 * surface, sampled straight down every CELL metres, cleaned of thin things a walker shouldn't stand on (rails, masts,
 * aerials, the gun's barrel), and dropped to her keel off the hull so the deck's edge falls away like her side. The
 * game makes a height-field collider of it (physics.ts addDeck). Nothing is guessed: it's the model's own surface.
 *
 *   tsx src/make-destroyer-deck.ts [--png <file>]
 *
 * Writes packages/shared/src/destroyer-deck.ts. Re-run it if assets/models/destroyer.glb is re-imported.
 */
import { writeFileSync } from 'node:fs';
import { NodeIO, Logger } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';

const ROOT = new URL('../../../', import.meta.url).pathname;
/** Sample spacing (m) and the height step the boxes are cut at (under the walker's 0.3 m autostep). */
const CELL = 0.5;
const STEP = 0.15;
/** Off the hull: her keel's depth under the waterline (m). */
const FLOOR = -10;
/** The waterline over the keel (warship.ts DESTROYER_KEEL). */
const KEEL = 9.4;
/** Things narrower than this (m) are opened away: rails, stanchions, masts, aerials, barrels. */
const THIN = 1.5;
/** Tops higher than this over the waterline are left out (the mast, the funnels' caps): nobody walks up there. */
const ROOF = 26;

/** The flight deck starts this far aft of amidships (m; the hangar's after face is at about 52). */
const PAD_FROM = 53;
/** Rail height (m) over the deck at her edge. */
const RAIL = 1.1;

const png = process.argv.includes('--png') ? process.argv[process.argv.indexOf('--png') + 1] : undefined;

async function main(): Promise<void> {
  await MeshoptDecoder.ready;
  const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.ERROR)).registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(`${ROOT}assets/models/destroyer.glb`);
  const tris: number[] = [];
  const scene = doc.getRoot().listScenes()[0]!;
  scene.traverse((node) => {
    const mesh = node.getMesh();
    if (!mesh) return;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const idx = prim.getIndices();
      const n = idx ? idx.getCount() : pos.getCount();
      const p = [0, 0, 0];
      const at = (i: number): [number, number, number] => {
        pos.getElement(i, p);
        return [m[0]! * p[0]! + m[4]! * p[1]! + m[8]! * p[2]! + m[12]!, m[1]! * p[0]! + m[5]! * p[1]! + m[9]! * p[2]! + m[13]!, m[2]! * p[0]! + m[6]! * p[1]! + m[10]! * p[2]! + m[14]!];
      };
      for (let i = 0; i + 2 < n; i += 3) {
        for (let k = 0; k < 3; k++) tris.push(...at(idx ? idx.getScalar(i + k) : i + k));
      }
    }
  });
  let [x0, x1, y0, y1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < tris.length; i += 3) {
    x0 = Math.min(x0, tris[i]!); x1 = Math.max(x1, tris[i]!);
    y0 = Math.min(y0, tris[i + 1]!); y1 = Math.max(y1, tris[i + 1]!);
    z0 = Math.min(z0, tris[i + 2]!); z1 = Math.max(z1, tris[i + 2]!);
  }
  console.log(`${tris.length / 9} triangles, x ${x0.toFixed(1)}..${x1.toFixed(1)} y ${y0.toFixed(1)}..${y1.toFixed(1)} z ${z0.toFixed(1)}..${z1.toFixed(1)}`);
  const nx = Math.ceil((x1 - x0) / CELL);
  const nz = Math.ceil((z1 - z0) / CELL);
  const top = new Float32Array(nx * nz).fill(-Infinity);
  // Rasterise each triangle's top over the grid: for each cell centre inside it (in plan), its height there.
  for (let t = 0; t < tris.length; t += 9) {
    const ax = tris[t]!, ay = tris[t + 1]!, az = tris[t + 2]!;
    const bx = tris[t + 3]!, by = tris[t + 4]!, bz = tris[t + 5]!;
    const cx = tris[t + 6]!, cy = tris[t + 7]!, cz = tris[t + 8]!;
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-9) continue;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - x0) / CELL - 0.5));
    const i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx, cx) - x0) / CELL - 0.5));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - z0) / CELL - 0.5));
    const j1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz, cz) - z0) / CELL - 0.5));
    for (let i = i0; i <= i1; i++) {
      const px = x0 + (i + 0.5) * CELL;
      for (let j = j0; j <= j1; j++) {
        const pz = z0 + (j + 0.5) * CELL;
        const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / d;
        const l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / d;
        const l3 = 1 - l1 - l2;
        if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
        const h = l1 * ay + l2 * by + l3 * cy - y0 - KEEL;
        if (h > ROOF) continue;
        const k = j * nx + i;
        if (h > top[k]!) top[k] = h;
      }
    }
  }
  // Opening: the lowest top within THIN/2 (erode), then the highest of those within THIN/2 (dilate). A rail or a mast
  // narrower than THIN vanishes; a deckhouse keeps its shape.
  const r = Math.round(THIN / 2 / CELL);
  const pass = (src: Float32Array, pick: (a: number, b: number) => number): Float32Array => {
    const a = new Float32Array(src.length);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      let v = src[j * nx + i]!;
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        const ii = i + di, jj = j + dj;
        v = pick(v, ii < 0 || jj < 0 || ii >= nx || jj >= nz ? -Infinity : src[jj * nx + ii]!);
      }
      a[j * nx + i] = v;
    }
    return a;
  };
  const open = pass(pass(top, Math.min), Math.max);
  // The flight deck (the low deck aft of the hangar): one level, at its median. The model's sheer lifts its after end
  // 0.3 m, which left a helicopter on it with a wheel off the deck and its middle in the air, never settled.
  const pad: number[] = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    if (z0 + (j + 0.5) * CELL > PAD_FROM && open[k]! > 1 && open[k]! < 4) pad.push(k);
  }
  const level = pad.map((k) => open[k]!).sort((a, b) => a - b)[pad.length >> 1]!;
  for (const k of pad) open[k] = level;
  console.log(`flight deck: ${pad.length} samples at ${level.toFixed(2)} m`);
  // Off the hull (and anything not over the water): down at the keel, so the deck's edge drops away like her side.
  const h = new Float32Array(nx * nz);
  for (let k = 0; k < h.length; k++) h[k] = open[k]! > 0.5 ? open[k]! : FLOOR;
  // Her rails and lifelines (opened away above, too thin to sample): the deck's outermost samples stand RAIL higher,
  // too steep to walk up, so nobody walks off her edge where the model shows a rail.
  const edge: number[] = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if (h[j * nx + i] === FLOOR) continue;
    let out = false;
    for (let dj = -1; dj <= 1 && !out; dj++) for (let di = -1; di <= 1; di++) {
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= nx || jj >= nz || h[jj * nx + ii] === FLOOR) out = true;
    }
    if (out) edge.push(j * nx + i);
  }
  for (const k of edge) h[k] = h[k]! + RAIL;
  if (png) {
    const img = Buffer.alloc(nx * nz);
    for (let k = 0; k < h.length; k++) img[k] = h[k]! > FLOOR ? 40 + Math.min(215, h[k]! * 8) : 0;
    await sharp(img, { raw: { width: nx, height: nz, channels: 1 } }).resize(nx * 4, nz * 4, { kernel: 'nearest' }).png().toFile(png);
  }
  const line = (lx: number): string => Array.from({ length: nz }, (_, j) => j % 10 === 0 ? `${(z0 + (j + 0.5) * CELL).toFixed(0)}:${h[j * nx + Math.round((lx - x0) / CELL)]!.toFixed(1)}` : '').filter(Boolean).join(' ');
  console.log(`centreline ${line(0)}`);
  console.log(`port 8 m   ${line(-8)}`);
  // One byte a sample: STEP metres over FLOOR.
  const bytes = Buffer.alloc(nx * nz);
  for (let k = 0; k < h.length; k++) bytes[k] = Math.max(0, Math.min(255, Math.round((h[k]! - FLOOR) / STEP)));
  const b64 = bytes.toString('base64');
  const r2 = (v: number): number => Math.round(v * 1000) / 1000;
  const chunks = b64.match(/.{1,110}/g)!.map((c) => `  '${c}'`).join(' +\n');
  writeFileSync(
    `${ROOT}packages/shared/src/destroyer-deck.ts`,
    `/**
 * The destroyer's deck (warship.ts, "Helipad and walking the deck"): a height map of the model's top surface, the
 * walkable decks and deckhouse roofs with the rails, masts, aerials and barrels opened away. Samples are DECK_CELL
 * metres apart, DECK_COLUMNS across (x, to starboard) by DECK_ROWS along (z, aft; bow -Z), in the hull frame from
 * (DECK_X0, DECK_Z0); each byte is the height over the waterline in DECK_STEP steps above DECK_FLOOR (the keel, off
 * the hull).
 *
 * GENERATED by tools/assets/src/make-destroyer-deck.ts from assets/models/destroyer.glb. Don't edit by hand: re-run it.
 */

export const DECK_CELL = ${CELL};
export const DECK_STEP = ${STEP};
export const DECK_FLOOR = ${FLOOR};
export const DECK_COLUMNS = ${nx};
export const DECK_ROWS = ${nz};
/** The first sample's centre, in the hull frame (m). */
export const DECK_X0 = ${r2(x0 + CELL / 2)};
export const DECK_Z0 = ${r2(z0 + CELL / 2)};
export const DECK_HEIGHTS =
${chunks};
`,
  );
}

void main();
