/* global process, window, console, setTimeout */
/**
 * Screenshots of a Miami hero hotel (MI5, docs/miami/facades.md) in the real game, by day and night, on Low and Medium.
 *
 * Start the game first (`pnpm assets` once, then `pnpm dev`: server :8787, client :5173), then:
 *
 *   node tools/miami/deco-shots.mjs --key breakwater
 *   node tools/miami/deco-shots.mjs --key breakwater --view front,aerial --quality low --time 22
 *   node tools/miami/deco-shots.mjs --record path/to/draft.json            # a record not in assets/miami/facades yet
 *   node tools/miami/deco-shots.mjs --key colony --camera 60,8,-290,30,6,-310 --name porch
 *   node tools/miami/deco-shots.mjs --key breakwater --frames       # print the footprint's faces (edge, length,
 *                                                                    # facing, which vertex u 0 is) and stop; or --id <footprint id>
 *
 * Options (comma lists make one shot per combination):
 *   --key <key>         hero key: reads assets/miami/facades/<key>.json (or MIAMI_HEROES' footprint with --record)
 *   --record <file>     a facade record JSON injected into the page (dev only, window.__decoRecords): it replaces the
 *                       shipped record with the same key or footprint, so a draft previews without being committed
 *   --view <list>       front, corner-left, corner-right, aerial, street (default: all five). Presets are framed on the
 *                       hero's front face: the one looking nearest east (toward Ocean Drive), as deco-kit.ts frontFace
 *   --camera x,y,z,tx,ty,tz   an explicit camera instead (name it with --name), x and z in packet-local metres (from
 *                       Ocean Drive and 5th, as the records' site items; placed by buildings.json's miamiOrigin);
 *                       several: separate with ';' and give --name a comma list
 *   --quality <list>    low, medium (default: low,medium)
 *   --time <list>       hour of day, e.g. 14,22 (default: 14,22)
 *   --out <dir>         default /mnt/project-files/miami-island/mi5/<key>/
 *   --url <url>         default http://localhost:5173/
 *   --size WxH          default 1280x720
 *   --settle <ms>       wait after moving the camera (default 2500)
 *
 * Each (quality, time) pair is one page load (about a minute on this 4-CPU box with software GL); the views reuse it.
 * Files: <out>/<key>-<view>-<quality>-<time>.png. Prints draw calls and triangles for each shot (renderer.info).
 */
import { mkdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1]]] : acc), []),
);
const list = (v, d) => (v ?? d).split(',').filter(Boolean);

const buildings = JSON.parse(readFileSync(join(root, 'assets/miami/buildings.json'), 'utf8'));
// buildings.json is in world metres, written with this origin (docs/miami/ARCHITECTURE.md section 3); --camera is
// packet-local, so a camera written down keeps working after Miami moves.
const [originX, originZ] = buildings.meta.frame.miamiOrigin;

// --frames: print a footprint's faces (for writing a record) and stop.
if (args.frames && (args.id || args.key || args.record)) {
  let id = args.id;
  if (!id && args.record) id = JSON.parse(readFileSync(resolve(args.record), 'utf8')).buildingId;
  if (!id && args.key) {
    const file = join(root, 'assets/miami/facades', `${args.key}.json`);
    const heroes = readFileSync(join(root, 'packages/shared/src/world/miami/hero-list.ts'), 'utf8');
    id = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).buildingId : new RegExp(`key: '${args.key}', buildingId: '([^']+)'`).exec(heroes)?.[1];
  }
  const b = buildings.items.find((x) => x.id === id);
  if (!b) throw new Error(`footprint ${id} not in buildings.json`);
  console.log(`${b.id} (${b.name ?? ''}): roof ${b.roofM} m (${b.roofSource}), ${b.outline.length} edges`);
  for (const f of faceFrames(b.outline)) {
    const v1 = (f.edge + 1) % b.outline.length;
    console.log(`  edge ${f.edge}: ${f.length.toFixed(2)} m, faces ${f.facing.toFixed(0)} deg, u 0 at local (${(f.x - originX).toFixed(2)}, ${(f.z - originZ).toFixed(2)}) = vertex ${b.outline[f.edge][0] === f.x && b.outline[f.edge][1] === f.z ? f.edge : v1}`);
  }
  process.exit(0);
}

// The record: a draft file, or the shipped one.
let record = null;
if (args.record) record = JSON.parse(readFileSync(resolve(args.record), 'utf8'));
const key = args.key ?? record?.key;
if (!key) throw new Error('give --key <hero> or --record <file>');
if (!record) {
  const file = join(root, 'assets/miami/facades', `${key}.json`);
  if (!existsSync(file)) throw new Error(`no ${file}; pass --record <draft.json>`);
  record = JSON.parse(readFileSync(file, 'utf8'));
}
const fp = buildings.items.find((b) => b.id === record.buildingId);
if (!fp) throw new Error(`footprint ${record.buildingId} not in buildings.json`);

// Face frames, as shared world/miami/deco-facade.ts faceFrames (kept in step by hand: it is 20 lines).
function faceFrames(outline) {
  let area = 0;
  for (let i = 0; i < outline.length; i++) {
    const [x0, z0] = outline[i];
    const [x1, z1] = outline[(i + 1) % outline.length];
    area += x0 * z1 - x1 * z0;
  }
  const sign = area > 0 ? 1 : -1;
  return outline.map(([x0, z0], i) => {
    const [x1, z1] = outline[(i + 1) % outline.length];
    const length = Math.hypot(x1 - x0, z1 - z0);
    const [dx, dz] = [(x1 - x0) / length, (z1 - z0) / length];
    const [nx, nz] = [sign * dz, sign * -dx];
    const [rx, rz] = [nz, -nx];
    const forward = dx * rx + dz * rz > 0;
    const facing = ((Math.atan2(nx, -nz) * 180) / Math.PI + 360) % 360;
    return { edge: i, x: forward ? x0 : x1, z: forward ? z0 : z1, ux: rx, uz: rz, nx, nz, length, facing };
  });
}
const frames = faceFrames(fp.outline);
const off = (f) => Math.abs(((f.facing - 90 + 540) % 360) - 180);
const near = frames.filter((f) => off(f) < 35);
const front = near.length ? near.reduce((a, b) => (b.length > a.length ? b : a)) : frames.reduce((a, b) => (off(b) < off(a) ? b : a));
const H = Math.max(fp.roofM, record.groundM + (record.floors - 1) * record.floorToFloorM + record.parapetM);
const cx = fp.outline.reduce((s, p) => s + p[0], 0) / fp.outline.length;
const cz = fp.outline.reduce((s, p) => s + p[1], 0) / fp.outline.length;
const L = front.length;
const mid = [front.x + front.ux * L * 0.5, front.z + front.uz * L * 0.5];
const at = (u, o) => [front.x + front.ux * u + front.nx * o, front.z + front.uz * u + front.nz * o];
const d = Math.max(L * 0.8, H * 1.6) + 6;
const PRESETS = {
  front: () => { const [x, z] = at(L / 2, d); return [x, 1.7 + H * 0.12, z, mid[0], H * 0.48, mid[1]]; },
  'corner-left': () => { const [x, z] = at(-d * 0.45, d * 0.8); return [x, 1.7 + H * 0.15, z, cx, H * 0.45, cz]; },
  'corner-right': () => { const [x, z] = at(L + d * 0.45, d * 0.8); return [x, 1.7 + H * 0.15, z, cx, H * 0.45, cz]; },
  aerial: () => { const [x, z] = at(L * 0.2, d * 0.9); return [x, H + d * 0.75, z, cx, H * 0.35, cz]; },
  street: () => { const [x, z] = at(L * 0.18, 9); const [tx, tz] = at(L * 0.5, 0); return [x, 1.65, z, tx, H * 0.5, tz]; },
};
const shots = args.camera
  ? args.camera.split(';').map((c, i) => {
      const [x, y, z, tx, ty, tz] = c.split(',').map(Number);
      return { name: (args.name ?? 'camera').split(',')[i] ?? `camera${i + 1}`, view: [x + originX, y, z + originZ, tx + originX, ty, tz + originZ] };
    })
  : list(args.view, Object.keys(PRESETS).join(',')).map((v) => {
      if (!PRESETS[v]) throw new Error(`unknown view ${v} (${Object.keys(PRESETS).join(', ')})`);
      return { name: v, view: PRESETS[v]().map((n) => Math.round(n * 100) / 100) };
    });

const out = args.out ?? `/mnt/project-files/miami-island/mi5/${key}/`;
mkdirSync(out, { recursive: true });
const [w, h] = (args.size ?? '1280x720').split('x').map(Number);
const url = args.url ?? 'http://localhost:5173/';
const settle = Number(args.settle ?? 2500);
// The player stands on the street in front, a little behind the first camera, facing the hotel.
const [px, pz] = at(L / 2, Math.min(d, 30) + 4);
const yaw = Math.atan2(-front.nx, -front.nz);

const browser = await chromium.launch();
const t0 = Date.now();
try {
  for (const quality of list(args.quality, 'low,medium')) {
    for (const time of list(args.time, '14,22')) {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      page.on('pageerror', (e) => console.warn('page error:', e.message));
      if (args.record) await page.addInitScript((r) => { window.__decoRecords = [r]; }, record);
      const t = Date.now();
      await page.goto(`${url}?at=${px.toFixed(1)},${pz.toFixed(1)},${yaw.toFixed(3)}&quality=${quality}&time=${time}&webgl`);
      await page.waitForFunction(() => (window.__game?.snapshots ?? 0) > 2, null, { timeout: 300_000 });
      await page.addStyleTag({ content: 'body > *:not(canvas){visibility:hidden !important}' });
      await page.evaluate((v) => { window.__game.view = v; }, shots[0].view);
      // The Miami chunk loads near Miami and builds its heroes over a few frames.
      await page.waitForFunction(() => {
        let n = 0;
        window.__game.scene.traverse((o) => { if (o.name === 'miami-heroes') n = o.children.length; });
        return n > 0;
      }, null, { timeout: 300_000 });
      console.log(`${quality} ${time}h: game ready with heroes in ${((Date.now() - t) / 1000).toFixed(0)} s`);
      for (const s of shots) {
        await page.evaluate((v) => { window.__game.view = v; }, s.view);
        await page.waitForTimeout(settle);
        await page.evaluate(() => window.__game.buildView());
        await page.waitForTimeout(500);
        const info = await page.evaluate(() => window.__game.renderInfo());
        const heroes = await page.evaluate(() => {
          let draws = 0;
          let tris = 0;
          window.__game.scene.traverse((o) => {
            if (o.isMesh && o.name.startsWith('miami-heroes:')) {
              draws++;
              tris += Math.min(o.geometry.drawRange.count, o.geometry.index.count) / 3;
            }
          });
          return { draws, tris };
        });
        const file = join(out, `${key}-${s.name}-${quality}-${time}.png`);
        await page.screenshot({ path: file, timeout: 300_000 });
        console.log(`${file}  [${s.view.join(', ')}]  frame: ${info.drawCalls ?? info.calls} draws, ${info.triangles} tris; heroes: ${heroes.draws} meshes, ${heroes.tris} tris`);
      }
      const lightKeys = await page.evaluate(() => window.__game.lightKeyChanges);
      if (lightKeys) console.warn(`light set changed ${lightKeys} times (should stay 0: neon is emissive, never a light)`);
      const miami = await page.evaluate(() => window.__game.miami);
      if (miami.heroProblems.length) console.warn(`hero problems: ${miami.heroProblems.join('; ')}`);
      console.log(`${miami.heroes} heroes built, light set changes: ${lightKeys}`);
      await page.close();
    }
  }
} finally {
  await browser.close();
}
// The project folder is a network mount: check what was written is really there.
await new Promise((r) => setTimeout(r, 2000));
for (const f of [out]) if (!statSync(f).isDirectory()) console.warn('output folder missing:', f);
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
