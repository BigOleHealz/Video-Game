/**
 * The precision gate (#1645, docs/miami/precision.md), the client's view: does anything shimmer when the camera is close
 * to things far from the world origin? For each position (the test island near the spawn, then at world z -15000,
 * -20000, -27500 and -31000; shared/world/precision-island.ts) it starts a game server with the player standing 1 m
 * west of the island shop's west wall, opens the real game in a headless Chromium (SwiftShader: software WebGL, and
 * WebGPU where the browser offers it), and with the screenshot camera (`__game.view`):
 *
 * - "character": 1.6 m west of the player, looking east at them (the wall 1 m behind them);
 * - "wall": 0.3 m from the wall, looking east at it, beside the player.
 *
 * Each view is held still for 6 frames (the scene's own motion: the idle animation, foliage), then moved 1 mm north a
 * frame for 16 frames, which slides the image sideways along z, the far coordinate. Measured: how much consecutive still
 * frames differ, and how evenly the image slides (each step's shift in pixels, by cross-correlation; a float32 view
 * matrix 20 km out moves the drawn wall in 2 mm jumps). Frames go to /mnt/project-files/miami-island/precision/.
 *
 *   packages/server/node_modules/.bin/tsx e2e/perf/precision-shimmer.ts
 *   PRECISION_POSITIONS=0,-20000 PRECISION_TIERS=low PRECISION_BACKENDS=webgl ... (a subset)
 *
 * It starts and stops its own servers (game server on 8787, Vite on 5173): nothing else may hold those ports. Not part
 * of any CI gate (not a spec: Playwright never runs it).
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Browser, type Page } from '@playwright/test';
import { PRECISION_DISTANCES, PRECISION_X, precisionIsland } from '../../packages/shared/src/index';

const ROOT = resolve(import.meta.dirname, '../..');
const OUT = process.env.PRECISION_OUT ?? '/mnt/project-files/miami-island/precision/';
const POSITIONS = (process.env.PRECISION_POSITIONS ?? ['0', ...PRECISION_DISTANCES.map(String)].join(',')).split(',').map(Number);
const TIERS = (process.env.PRECISION_TIERS ?? 'low,high').split(',');
const BACKENDS = (process.env.PRECISION_BACKENDS ?? 'webgpu,webgl').split(',');
const ISLANDS = ['0', ...PRECISION_DISTANCES.map(String)].join(',');
const STILL = 6;
const PAN = 16;
const W = 960;
const H = 540;

mkdirSync(OUT, { recursive: true });

function start(cmd: string, args: string[], env: Record<string, string>, log: string): ChildProcess {
  const child = spawn(cmd, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let tail = '';
  const keep = (b: Buffer) => { tail = (tail + b.toString()).slice(-4000); };
  child.stdout!.on('data', keep);
  child.stderr!.on('data', keep);
  child.on('exit', (code) => { if (code) console.error(`${log} exited ${code}:\n${tail}`); });
  return child;
}
const stop = (c: ChildProcess) => { try { process.kill(-c.pid!, 'SIGTERM'); } catch { /* gone */ } };
async function until(url: string, ms: number): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`${url} did not come up`);
}

const game = <T>(page: Page, body: string) => page.evaluate(`(() => { const g = window.__game; ${body} })()`) as Promise<T>;
/** Waits for `n` rendered frames. */
// (Page scripts as strings: tsx's helpers aren't defined in the page.)
const frames = (page: Page, n: number) => page.evaluate(`new Promise((r) => { let i = 0; const f = () => (++i >= ${n} ? r(0) : requestAnimationFrame(f)); requestAnimationFrame(f); })`);

/** Grey levels (0..255) of a PNG, decoded by a blank page's 2D canvas. */
async function grey(decoder: Page, png: Buffer): Promise<Float32Array> {
  const data = (await decoder.evaluate(`(async () => {
    const img = new Image();
    img.src = 'data:image/png;base64,${png.toString('base64')}';
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height);
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, img.width, img.height).data;
    const out = new Array(img.width * img.height);
    for (let i = 0; i < out.length; i++) out[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    return out;
  })()`)) as number[];
  return Float32Array.from(data);
}

const meanDiff = (a: Float32Array, b: Float32Array) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i]! - b[i]!);
  return s / a.length;
};
const changed = (a: Float32Array, b: Float32Array, over = 8) => {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i]! - b[i]!) > over) n++;
  return n / a.length;
};
/**
 * How far (px, + right) image b is slid sideways from a: the cross-correlation of the two images' horizontal gradients
 * over the middle half of the rows, best integer lag within ±40 px, refined by a parabola through its neighbours.
 */
function shift(a: Float32Array, b: Float32Array): number {
  const rows: number[] = [];
  for (let y = Math.floor(H * 0.25); y < Math.floor(H * 0.75); y += 2) rows.push(y);
  const gx = (img: Float32Array, y: number, x: number) => img[y * W + x + 1]! - img[y * W + x - 1]!;
  const score = (lag: number) => {
    let s = 0;
    for (const y of rows) for (let x = 60; x < W - 60; x++) s += gx(a, y, x) * gx(b, y, x + lag);
    return s;
  };
  let best = 0;
  let bestScore = -Infinity;
  const scores = new Map<number, number>();
  for (let lag = -40; lag <= 40; lag++) {
    const s = score(lag);
    scores.set(lag, s);
    if (s > bestScore) [best, bestScore] = [lag, s];
  }
  const l = scores.get(best - 1) ?? bestScore;
  const r = scores.get(best + 1) ?? bestScore;
  const den = l - 2 * bestScore + r;
  return best + (den < 0 ? (0.5 * (l - r)) / den : 0);
}
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / Math.max(1, v.length);
const sd = (v: number[]) => Math.sqrt(mean(v.map((x) => (x - mean(v)) ** 2)));

interface Row { position: number; tier: string; backend: string; view: string; stillDiff: number; stillChanged: number; steps: number[] }
const rows: Row[] = [];
const notes: string[] = [];

const client = start('pnpm', ['--filter', '@game/client', 'exec', 'vite', '--host', '127.0.0.1', '--port', '5173', '--strictPort'], { VITE_PRECISION_ISLAND: ISLANDS }, 'vite');
let browser: Browser | null = null;
try {
  await until('http://127.0.0.1:5173/', 120_000);
  for (const z0 of POSITIONS) {
    const island = precisionIsland(PRECISION_X, z0);
    const b = island.building;
    // Standing 1 m west of the shop's west wall, 2 m north of its middle, facing west (yaw pi/2 faces -x).
    const stand = { x: b.x - b.w / 2 - 1, z: b.z - 2 };
    const server = start('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { PORT: '8787', PRECISION_ISLAND: ISLANDS, SPAWN: `${stand.x},${stand.z},${Math.PI / 2}`, DOGS: '0', DAY_START_HOUR: '14', DAY_MINUTES: '0', SMUGGLING: '0', TRUCK_FIRST: String(24 * 3600) }, 'server');
    try {
      await until('http://127.0.0.1:8787/healthz', 180_000);
      for (const backend of BACKENDS) {
        for (const tier of TIERS) {
          // Headless Chromium offers a WebGPU adapter (SwiftShader's) only with this flag; without it the game falls back to WebGL2.
          browser = await chromium.launch({ args: backend === 'webgpu' ? ['--enable-unsafe-webgpu'] : [] });
          const context = await browser.newContext({ viewport: { width: W, height: H } });
          const page = await context.newPage();
          const decoder = await context.newPage();
          const label = `${z0 === 0 ? 'control' : `z${z0}`}-${tier}-${backend}`;
          await page.goto(`http://127.0.0.1:5173/?play&quality=${tier}&time=14${backend === 'webgl' ? '&webgl' : ''}`);
          const end = Date.now() + 240_000;
          while (Date.now() < end && (await game<number>(page, 'return g?.snapshots ?? 0').catch(() => 0)) < 3) await page.waitForTimeout(1000);
          const info = await game<{ kit: boolean; assets: boolean; backend?: string; me?: unknown }>(page, 'return { kit: g.kit, assets: g.assets, backend: g.backend }');
          const gpu = await page.evaluate(`(async () => {
            if (!navigator.gpu) return 'navigator.gpu missing';
            return (await navigator.gpu.requestAdapter()) ? 'adapter found' : 'no adapter';
          })()`);
          notes.push(`${label}: kit ${info.kit}, assets ${info.assets}, backend ${JSON.stringify(info.backend)}, WebGPU ${gpu}`);
          // The HUD off (its crosshair would hold the measured slide at 0): only the 3D canvas is seen.
          await page.addStyleTag({ content: '* { visibility: hidden !important; } canvas { visibility: visible !important; }' });
          const views: Record<string, number[]> = {
            character: [stand.x - 1.6, 1.5, stand.z, stand.x, 1.1, stand.z],
            wall: [b.x - b.w / 2 - 0.3, 1.5, stand.z + 2.5, b.x - b.w / 2 + 1, 1.5, stand.z + 2.5],
          };
          for (const [view, at] of Object.entries(views)) {
            await game(page, `g.view = ${JSON.stringify(at)}; return 0`);
            // Streaming and the shadow map catch up with the camera.
            await page.waitForTimeout(4000);
            await frames(page, 4);
            const shots: Float32Array[] = [];
            for (let i = 0; i < STILL; i++) {
              await frames(page, 1);
              const png = await page.screenshot();
              if (i < 2) writeFileSync(`${OUT}${label}-${view}-still${i}.png`, png);
              shots.push(await grey(decoder, png));
            }
            const pans: Float32Array[] = [];
            for (let i = 0; i <= PAN; i++) {
              const v = [...at];
              v[2]! -= i * 0.001;
              v[5]! -= i * 0.001;
              await game(page, `g.view = ${JSON.stringify(v)}; return 0`);
              await frames(page, 2);
              const png = await page.screenshot();
              if (i < 4) writeFileSync(`${OUT}${label}-${view}-pan${i}.png`, png);
              pans.push(await grey(decoder, png));
            }
            const stillDiffs = shots.slice(1).map((s, i) => meanDiff(shots[i]!, s));
            const stillChanged = shots.slice(1).map((s, i) => changed(shots[i]!, s));
            const steps = pans.slice(1).map((p, i) => shift(pans[i]!, p));
            rows.push({ position: z0, tier, backend, view, stillDiff: mean(stillDiffs), stillChanged: mean(stillChanged), steps });
            console.log(`${label} ${view}: still frames differ ${mean(stillDiffs).toFixed(3)} grey levels (${(mean(stillChanged) * 100).toFixed(2)}% of pixels by over 8); 1 mm steps slide ${steps.map((s) => s.toFixed(2)).join(' ')} px`);
          }
          await browser.close();
          browser = null;
        }
      }
    } finally {
      stop(server);
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
} finally {
  if (browser) await browser.close();
  stop(client);
}

console.log(notes.join('\n'));
console.log('| Position | tier | backend | view | still frames, mean difference (grey levels) / pixels changed | 1 mm steps: mean slide (px), spread (sd, px), smallest-largest |');
console.log('| --- | --- | --- | --- | --- | --- |');
for (const r of rows) console.log(`| ${r.position === 0 ? 'control' : `z ${r.position}`} | ${r.tier} | ${r.backend} | ${r.view} | ${r.stillDiff.toFixed(3)} / ${(r.stillChanged * 100).toFixed(2)}% | ${mean(r.steps).toFixed(2)}, ${sd(r.steps).toFixed(2)}, ${Math.min(...r.steps).toFixed(2)}-${Math.max(...r.steps).toFixed(2)} |`);
writeFileSync(`${OUT}shimmer.json`, JSON.stringify({ rows, notes }, null, 1));
