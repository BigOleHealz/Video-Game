/* global process, console, window, document, performance, requestAnimationFrame, PerformanceObserver, getComputedStyle */
// Walks (sprints) the local player from the mainland spawn up avenue 0, over the causeway, onto Harbor Key and on to
// its north shore, recording every frame's time against the player's z, and a CPU profile so each long frame can be
// attributed to the functions that ran in it.
// usage: node perf/crossing.mjs <url> [label] [gpu]   (gpu: use the real GPU via headless Chrome; else SwiftShader)
import { chromium } from '@playwright/test';
const [, , url, label = 'run', gpu] = process.argv;
(async () => {
  const args = gpu
    ? ['--enable-unsafe-webgpu', '--enable-features=Vulkan,WebGPU', '--ignore-gpu-blocklist', '--mute-audio', '--use-angle=metal']
    : ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio'];
  const browser = await chromium.launch({ headless: true, channel: gpu ? 'chrome' : undefined, args });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.error('[page]', m.text().slice(0, 200)); });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  await page.goto(url);
  await page.waitForFunction(() => (window.__game?.snapshots ?? 0) > 0 && window.__game?.self, undefined, { timeout: 400000, polling: 200 });
  // Let the loading screen finish and the spawn settle.
  await page.waitForFunction(() => !document.querySelector('.load-screen, #load-screen') || getComputedStyle(document.querySelector('.load-screen, #load-screen')).display === 'none', undefined, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(gpu ? 8000 : 20000);
  const backend = await page.evaluate(() => window.__game?.backend ?? null).catch(() => null);
  await page.evaluate(() => {
    const w = window;
    w.__cross = { frames: [], longtasks: [] };
    let last = performance.now();
    const tick = (now) => {
      const s = w.__game?.self;
      w.__cross.frames.push([now, now - last, s ? s.z : NaN, s ? s.x : NaN]);
      last = now;
      if (!w.__cross.stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__cross.longtasks.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: false });
  });
  // TRACE=1: record every synchronous node build (the kind that stalls a frame) with its material and call stack.
  if (process.env.TRACE) {
    await page.evaluate(() => {
      const w = window;
      w.__syncBuilds = [];
      const backend = w.__game.renderer.backend;
      const create = backend.createNodeBuilder.bind(backend);
      backend.createNodeBuilder = (object, renderer) => {
        const builder = create(object, renderer);
        const build = builder.build.bind(builder);
        builder.build = () => {
          const t = performance.now();
          const r = build();
          const ms = performance.now() - t;
          const stack = new Error().stack.split('\n').slice(2, 16).map((l) => l.trim().replace(/^at /, '').replace(/\(?https?:\/\/[^)]*\/assets\//, '(')).join(' < ');
          w.__syncBuilds.push({ at: Math.round(t), ms: Math.round(ms * 10) / 10, material: builder.material?.name || builder.material?.type || (builder.compute ? 'compute' : '?'), object: object?.name || object?.type || '', z: Math.round(w.__game.self?.z ?? 0), stack });
          return r;
        };
        return builder;
      };
    });
  }
  const t0 = await page.evaluate(() => performance.now());
  await cdp.send('Profiler.start');
  await page.mouse.click(640, 360).catch(() => {});
  await page.keyboard.down('Shift');
  await page.keyboard.down('KeyW');
  const deadline = Date.now() + (gpu ? 120000 : 400000);
  let z = 36;
  let lastZ = 36;
  let stuckSince = Date.now();
  let side = 0;
  /** Lateral key held to keep to the road's centre line (x 0), clear of the kerbside lamps, benches and stops. */
  let steer = null;
  const hold = async (key) => {
    if (steer === key) return;
    if (steer) await page.keyboard.up(steer);
    steer = key;
    if (key) await page.keyboard.down(key);
  };
  while (Date.now() < deadline) {
    await page.waitForTimeout(250);
    const at = await page.evaluate(() => { const s = window.__game?.self; return s ? { x: s.x, z: s.z } : { x: 0, z: 0 }; });
    z = at.z;
    if (z < -275) break;
    await hold(at.x > 1.5 ? 'KeyA' : at.x < -1.5 ? 'KeyD' : null);
    // Something in the way (a stopped car, a person): step sideways round it, alternating sides, then carry on.
    if (z < lastZ - 1) { lastZ = z; stuckSince = Date.now(); }
    else if (Date.now() - stuckSince > 1500) {
      await hold(null);
      const key = side++ % 2 ? 'KeyA' : 'KeyD';
      await page.keyboard.down(key);
      await page.keyboard.press('Space');
      await page.waitForTimeout(900);
      await page.keyboard.up(key);
      stuckSince = Date.now();
    }
  }
  await hold(null);
  await page.keyboard.up('KeyW');
  await page.keyboard.up('Shift');
  await page.waitForTimeout(2000);
  const { profile } = await cdp.send('Profiler.stop');
  const data = await page.evaluate(() => { window.__cross.stop = true; return window.__cross; });
  const builds = await page.evaluate(() => window.__game?.shaderBuilds ?? null);
  const syncBuilds = await page.evaluate(() => window.__syncBuilds ?? null);
  const frames = data.frames.slice(2);
  const dts = frames.map((f) => f[1]).sort((a, b) => a - b);
  const pct = (p) => dts[Math.min(dts.length - 1, Math.floor(p * dts.length))];
  // Profile samples on the page clock: Profiler timestamps are µs; align its start to t0.
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  profile.nodes.forEach((n) => (n.children ?? []).forEach((c) => parent.set(c, n.id)));
  let ts = 0;
  const samples = profile.samples.map((id, i) => { ts += profile.timeDeltas[i] ?? 0; return [t0 + ts / 1000, id]; });
  const name = (n) => `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.split('/').pop()}:${n.callFrame.lineNumber}`;
  const attribute = (from, to) => {
    const self = new Map();
    const incl = new Map();
    for (const [t, id] of samples) {
      if (t < from || t > to) continue;
      const n = byId.get(id);
      self.set(name(n), (self.get(name(n)) ?? 0) + 0.5);
      const seen = new Set();
      let p = id;
      while (p !== undefined) { const k = name(byId.get(p)); if (!seen.has(k)) { seen.add(k); incl.set(k, (incl.get(k) ?? 0) + 0.5); } p = parent.get(p); }
    }
    const top = (m, k) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(([n, v]) => `${v.toFixed(1)}ms ${n}`);
    return { self: top(self, 8), incl: top(incl, 14) };
  };
  const spikes = frames.filter((f) => f[1] > 50).sort((a, b) => b[1] - a[1]).slice(0, 12)
    .map((f) => ({ ms: Math.round(f[1]), z: Math.round(f[2]), x: Math.round(f[3]), ...attribute(f[0] - f[1], f[0]) }));
  /** Synchronous builds grouped by call stack, heaviest first, with a few example materials and where they happened. */
  const groupStacks = (list) => {
    const m = new Map();
    for (const b of list) {
      const g = m.get(b.stack) ?? { n: 0, ms: 0, examples: [] };
      g.n++;
      g.ms += b.ms;
      if (g.examples.length < 6) g.examples.push(`${b.material} / ${b.object} ${b.ms}ms z${b.z}`);
      m.set(b.stack, g);
    }
    return [...m].sort((a, b) => b[1].ms - a[1].ms).slice(0, 10).map(([stack, g]) => ({ n: g.n, ms: Math.round(g.ms), examples: g.examples, stack }));
  };
  // Frame times by stretch of road.
  const zones = [['mainland', 36, -60], ['causeway', -60, -152], ['harbor key', -152, -400]];
  const byZone = zones.map(([n, a, b]) => {
    const fs = frames.filter((f) => f[2] <= a && f[2] > b).map((f) => f[1]);
    return { zone: n, frames: fs.length, max: Math.round(Math.max(0, ...fs)), over50: fs.filter((d) => d > 50).length, over100: fs.filter((d) => d > 100).length, sumOver33: Math.round(fs.filter((d) => d > 33.4).reduce((s, d) => s + d, 0)) };
  });
  const out = { label, backend, url, endZ: Math.round(z), frames: frames.length, p50: pct(0.5)?.toFixed(1), p95: pct(0.95)?.toFixed(1), p99: pct(0.99)?.toFixed(1), max: Math.round(dts.at(-1)), over50: dts.filter((d) => d > 50).length, over100: dts.filter((d) => d > 100).length, longtasks: data.longtasks.length, longtaskMs: Math.round(data.longtasks.reduce((s, l) => s + l[1], 0)), byZone, whole: attribute(t0, Infinity), spikes, shaderBuilds: builds && { pending: builds.pending, count: builds.log.length, totalMs: Math.round(builds.log.reduce((a, b) => a + b.ms, 0)), worst: [...builds.log].sort((a, b) => b.ms - a.ms).slice(0, 15) }, syncBuilds: syncBuilds && { count: syncBuilds.length, totalMs: Math.round(syncBuilds.reduce((a, b) => a + b.ms, 0)), byStack: groupStacks(syncBuilds) } };
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})();
