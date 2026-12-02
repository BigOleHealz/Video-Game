/* global fetch, process, console, window, document, performance, requestAnimationFrame, setTimeout, clearInterval, setInterval, Image */
// Real-GPU Chrome regression: DRIVE Harbor Key -> Lantern Bridge -> Lantern Point in a military-enabled room.
// pnpm build && node perf/lantern-crossing.mjs [high|medium] [output-directory]
// The fixture parks a car at Harbor Key's north shore and holds both drawbridges down.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';

const tier = process.argv[2] ?? 'high';
assert(['high', 'medium'].includes(tier));
const out = resolve(process.argv[3] ?? `perf-results/lantern-${tier}`);
await mkdir(out, { recursive: true });
const port = Number(process.env.LANTERN_TEST_PORT ?? 8891);
const origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['packages/server/dist/server.mjs'], {
  env: { ...process.env, PORT: String(port), STATIC_DIR: resolve('packages/client/dist'), SPAWN: '5,-250', CAR_AT: '2.5,-250', BRIDGES: '0' },
  stdio: 'ignore',
});
let browser;
const errors = [];
try {
  for (let i = 0; ; i++) {
    if (server.exitCode !== null) throw new Error(`Fixture server exited: ${server.exitCode}`);
    if (await fetch(`${origin}/healthz`).then((r) => r.ok).catch(() => false)) break;
    assert(i < 100, 'fixture server starts');
    await new Promise((r) => setTimeout(r, 100));
  }
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.on('pageerror', (e) => errors.push(e.stack));
  page.on('response', (r) => {
    if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) errors.push(`HTTP ${r.status()}: ${r.url()}`);
  });
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text());
  });
  await page.goto(`${origin}/?military&quality=${tier}`);
  await page.waitForFunction(() => window.__game?.self && window.__game.snapshots > 80, undefined, { timeout: 180000 });
  assert.equal(await page.evaluate(() => window.__game.backend), 'webgpu', 'test uses Chrome WebGPU');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  const profileStart = await page.evaluate(() => performance.now());
  await cdp.send('Profiler.start');
  await page.evaluate(() => {
    const g = window.__game;
    window.lanternTrace = { frames: [], gpu: [], samples: [], stop: false };
    const trace = window.lanternTrace;
    g.gpuDevice().addEventListener('uncapturederror', (e) => trace.gpu.push(e.error.message));
    let last = performance.now();
    function tick(t) {
      trace.frames.push({ dt: t - last, x: g.self.x, z: g.self.z, vehicle: g.driving, draw: g.framesDrawn, snap: g.snapshots, triangles: g.renderInfo().triangles, builds: g.shaderBuilds.pending });
      last = t;
      if (!trace.stop) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
    g.press('KeyE', true);
    setTimeout(() => g.press('KeyE', false), 150);
  });
  await page.waitForFunction(() => window.__game.driving > 0, undefined, { timeout: 15000 });
  await page.evaluate(() => window.__game.press('KeyW', true));
  await page.waitForFunction(() => window.__game.self.z < -398, undefined, { timeout: 90000 });
  await page.evaluate(() => {
    const g = window.__game;
    g.press('KeyW', false);
    g.press('KeyS', true);
    const brake = setInterval(() => {
      if (Math.hypot(g.self.vx, g.self.vz) < 1) { g.press('KeyS', false); clearInterval(brake); }
    }, 50);
  });
  await page.waitForFunction(() => window.__game.shaderBuilds.pending === 0, undefined, { timeout: 60000 });
  await page.waitForTimeout(3000);
  const png = await page.screenshot({ path: `${out}/lantern-point.png` });
  // Inspect actual pixels above the HUD, not just a moving frame counter (the original failure kept drawing).
  const pixels = await page.evaluate(async (base64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${base64}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width; canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(350, 80, 550, 650).data;
    let black = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.max(data[i], data[i + 1], data[i + 2]) < 12) black++;
    return { blackFraction: black / (data.length / 4) };
  }, png.toString('base64'));
  const data = await page.evaluate(() => {
    window.lanternTrace.stop = true;
    return { ...window.lanternTrace, builds: window.__game.shaderBuilds, self: window.__game.self, errors: window.__game.frameErrors, deviceLost: window.__game.deviceLost, lightKeyChanges: window.__game.lightKeyChanges };
  });
  const { profile } = await cdp.send('Profiler.stop');
  await writeFile(`${out}/cpu.json`, JSON.stringify({ profileStart, profile }));
  const crossing = data.frames.filter((f) => f.z < -280 && f.z > -425);
  const times = crossing.map((f) => f.dt).sort((a, b) => a - b);
  const summary = { tier, pixels, end: data.self, frames: crossing.length, p95Ms: times[Math.floor(times.length * 0.95)], worstMs: Math.max(...times), maxPending: Math.max(...crossing.map((f) => f.builds)), minTriangles: Math.min(...crossing.map((f) => f.triangles)), errors, gpuErrors: data.gpu, frameErrors: data.errors, lightKeyChanges: data.lightKeyChanges };
  await writeFile(`${out}/trace.json`, JSON.stringify({ summary, data }));
  console.log(JSON.stringify(summary, null, 2));
  assert(crossing.some((f) => f.z > -300 && Math.abs(f.x) < 10 && f.vehicle > 0), 'drives onto Lantern Bridge');
  assert(crossing.some((f) => f.z < -376 && Math.abs(f.x) < 10 && f.vehicle > 0), 'drives off Lantern Bridge onto Lantern Point');
  assert(pixels.blackFraction < 0.1, 'scenery remains visible');
  assert(summary.minTriangles > 1000, 'world never drops to only fullscreen passes while crossing');
  assert.deepEqual(errors, []);
  assert.deepEqual(data.gpu, []);
  assert.deepEqual(data.errors, []);
  assert.equal(data.deviceLost, null);
  assert.equal(data.lightKeyChanges, 0, 'crossing never changes the global lighting shader key');
} finally {
  await browser?.close();
  server.kill('SIGTERM');
}
