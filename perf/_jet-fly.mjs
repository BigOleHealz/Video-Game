// Scratch: board the runway F-35 for real (server SPAWN next to it), hover low, climb, throttle up, descend with Shift,
// resize the window mid-flight, and report: whether the game loop keeps drawing, whether the canvas picture actually
// changes, every page error, GPU errors counted by message, and the JS stack of whoever destroyed an RGBA16F texture.
import { chromium } from '@playwright/test';
import { createHash } from 'node:crypto';
const quality = process.argv[2] ?? 'medium';
const out = process.argv[3] ?? '/tmp/jet-fly';
const server = process.env.GAME_SERVER ?? 'http://127.0.0.1:8811';
const client = process.env.GAME_CLIENT ?? 'http://127.0.0.1:5173';
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, headless: true, args: (process.env.ARGS ?? '--mute-audio').split(' ').filter(Boolean) });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const t0 = Date.now();
const ts = () => ((Date.now() - t0) / 1000).toFixed(0);
const logs = [];
const counts = new Map();
const note = (line) => {
  const key = line.replace(/\[\d+\]/g, '').slice(0, 300);
  const c = counts.get(key);
  if (c) { c.n++; c.last = ts(); return; }
  counts.set(key, { n: 1, first: ts(), last: ts() });
  logs.push(`[${ts()}] ${line}`.slice(0, 3000));
};
page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('toNonIndexed')) note(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => note(`pageerror: ${e.message}\n${e.stack}`));
page.on('crash', () => note('PAGE CRASHED'));
// Label every texture with where it was made, and log the stack of each destroy of a half-float colour texture.
await page.addInitScript(() => {
  if (!('GPUDevice' in self)) return;
  const create = GPUDevice.prototype.createTexture;
  GPUDevice.prototype.createTexture = function (desc) {
    const t = create.call(this, desc);
    try { t.__made = (new Error().stack ?? '').split('\n').slice(2, 9).join(' | '); t.__desc = `${desc.format} ${JSON.stringify(desc.size)}`; } catch { /* */ }
    return t;
  };
  const destroy = GPUTexture.prototype.destroy;
  GPUTexture.prototype.destroy = function () {
    if (this.format === 'rgba16float' && this.dimension === '2d' && this.depthOrArrayLayers === 1) {
      console.warn(`DESTROY ${this.__desc} ${this.width}x${this.height} mips=${this.mipLevelCount}\n  by: ${(new Error().stack ?? '').split('\n').slice(2, 12).join('\n      ')}\n  made: ${this.__made}`);
    }
    return destroy.call(this);
  };
});
await page.goto(`${client}/?military&quality=${quality}&server=${encodeURIComponent(server)}`);
await page.waitForFunction(() => (window.__game?.snapshots ?? 0) > 2, null, { timeout: 240_000 });
console.log(ts(), 'backend', await page.evaluate(() => window.__game.backend));
await page.evaluate(() => {
  window.__raf = 0;
  const tick = () => { window.__raf++; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  const dev = window.__game.gpuDevice?.();
  if (dev) dev.addEventListener('uncapturederror', (e) => console.error('GPU uncaptured: ' + e.error.message));
});
// The canvas picture, hashed: if it stops changing while frames are "drawn", the GPU work is being thrown away.
const pictureHash = async () => createHash('md5').update(await page.locator('canvas').first().screenshot()).digest('hex').slice(0, 8);
const state = () => page.evaluate(() => {
  const g = window.__game;
  const i = g.renderInfo();
  const me = g.aircraft.find((a) => a.driver === g.playerId) ?? null;
  return { raf: window.__raf, frame: g.framesDrawn, errs: g.frameErrors.length, lost: g.deviceLost, calls: i.drawCalls, inJet: !!me, y: me?.y?.toFixed(1), shift: me?.shift?.toFixed(2) };
});
const report = async (label) => {
  const a = await pictureHash();
  await page.waitForTimeout(400);
  const b = await pictureHash();
  console.log(ts(), label, JSON.stringify({ ...(await state()), picture: a === b ? 'STILL' : 'moving' }));
};
await page.waitForTimeout(5000);
await report('spawned');
const press = (code, down) => page.evaluate(([c, d]) => window.__game.press(c, d), [code, down]);
const hold = async (key, ms) => { await press(key, true); await page.waitForTimeout(ms); await press(key, false); };
for (let i = 0; i < 5 && !(await state()).inJet; i++) { await hold('KeyE', 1500); await page.waitForTimeout(3000); }
await report('boarded');
const steps = [
  ['hover (Q)', 'KeyQ', 1500], ['low climb (Space)', 'Space', 1500], ['hover low', null, 8000], ['slide right (D)', 'KeyD', 3000],
  ['hover low', null, 8000], ['resize window', 'resize', 0], ['hover low', null, 5000], ['climb (Space)', 'Space', 6000],
  ['descend (Shift)', 'ShiftLeft', 4000], ['wing flight (Q)', 'KeyQ', 1500], ['throttle (W)', 'KeyW', 6000],
];
let shot = 0;
for (const [label, key, ms] of steps) {
  if (key === 'resize') { await page.setViewportSize({ width: 1100, height: 650 }); await page.waitForTimeout(1500); await page.setViewportSize({ width: 1280, height: 720 }); }
  else if (key) await hold(key, ms);
  else await page.waitForTimeout(ms);
  await page.waitForTimeout(1000);
  await report(label);
  await page.screenshot({ path: `${out}-${shot++}.png` });
}
await page.waitForTimeout(3000);
await report('end');
console.log('--- distinct console lines (first 80), each with how many times it came and first/last second ---');
for (const l of logs.slice(0, 80)) {
  const key = l.replace(/^\[\d+\] /, '').replace(/\[\d+\]/g, '').slice(0, 300);
  const c = counts.get(key);
  console.log(l, c ? `\n    (x${c.n}, first ${c.first}s, last ${c.last}s)` : '');
}
console.log('frameErrors', JSON.stringify(await page.evaluate(() => window.__game.frameErrors), null, 1));
await browser.close();
