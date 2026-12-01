// Scratch: board the runway F-35 for real (server SPAWN next to it), hover, climb, throttle up, descend with Shift,
// and report whether the game loop keeps drawing, with every page error and GPU error.
import { chromium } from '@playwright/test';
const quality = process.argv[2] ?? 'medium';
const out = process.argv[3] ?? '/tmp/jet-fly';
const server = process.env.GAME_SERVER ?? 'http://127.0.0.1:8811';
const client = process.env.GAME_CLIENT ?? 'http://127.0.0.1:5173';
const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, headless: true, args: (process.env.ARGS ?? '--mute-audio').split(' ').filter(Boolean) });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const logs = [];
const t0 = Date.now();
const ts = () => ((Date.now() - t0) / 1000).toFixed(0);
page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !m.text().includes('toNonIndexed')) logs.push(`[${ts()}] ${m.type()}: ${m.text()}`.slice(0, 600)); });
page.on('pageerror', (e) => logs.push(`[${ts()}] pageerror: ${e.message}\n${e.stack}`.slice(0, 2000)));
page.on('crash', () => logs.push(`[${ts()}] PAGE CRASHED`));
await page.goto(`${client}/?military&quality=${quality}&server=${encodeURIComponent(server)}`);
await page.waitForFunction(() => (window.__game?.snapshots ?? 0) > 2, null, { timeout: 240_000 });
const backend = await page.evaluate(() => window.__game.backend);
console.log(ts(), 'backend', backend);
// Count real frames drawn by the game (renderer.info.render.frame moves only when the frame reaches render()).
await page.evaluate(() => {
  window.__raf = 0;
  const tick = () => { window.__raf++; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  const dev = window.__game.gpuDevice?.();
  if (dev) dev.addEventListener('uncapturederror', (e) => console.error('GPU uncaptured: ' + e.error.message));
});
const state = () => page.evaluate(() => {
  const g = window.__game;
  const i = g.renderInfo();
  const me = g.aircraft.find((a) => a.driver === g.playerId) ?? null;
  return { raf: window.__raf, frame: g.framesDrawn, errs: g.frameErrors.length, lost: g.deviceLost, calls: i.drawCalls, inJet: !!me, y: me?.y?.toFixed(1), steer: me?.steer?.toFixed(2), shift: me?.shift?.toFixed(2), vy: me?.vy?.toFixed(1) };
});
const report = async (label) => console.log(ts(), label, JSON.stringify(await state()));
await page.waitForTimeout(5000);
await report('spawned');
const press = (code, down) => page.evaluate(([c, d]) => window.__game.press(c, d), [code, down]);
const hold = async (key, ms) => { await press(key, true); await page.waitForTimeout(ms); await press(key, false); };
// Board.
for (let i = 0; i < 5 && !(await state()).inJet; i++) { await hold('KeyE', 1500); await page.waitForTimeout(3000); }
await report('boarded');
const steps = [
  ['hover (Q)', 'KeyQ', 1500], ['climb (Space)', 'Space', 8000], ['throttle (W)', 'KeyW', 6000], ['descend (Shift)', 'ShiftLeft', 6000],
  ['climb (Space)', 'Space', 6000], ['wing flight (Q)', 'KeyQ', 1500], ['throttle (W)', 'KeyW', 10000], ['gear (R)', 'KeyR', 1000],
  ['fire (mouse)', 'mouse', 3000], ['descend (Shift)', 'ShiftLeft', 4000],
];
let shot = 0;
for (const [label, key, ms] of steps) {
  if (key === 'mouse') { await page.mouse.move(640, 360); await page.mouse.down(); await page.waitForTimeout(ms); await page.mouse.up(); }
  else await hold(key, ms);
  await page.waitForTimeout(2000);
  await report(label);
  await page.screenshot({ path: `${out}-${shot++}.png` });
}
await page.waitForTimeout(5000);
await report('end');
console.log(logs.slice(0, 60).join('\n'));
console.log('frameErrors', JSON.stringify(await page.evaluate(() => window.__game.frameErrors), null, 1));
await browser.close();
