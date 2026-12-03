/* global process, console, window, performance, requestAnimationFrame, Buffer */
// Flies the screenshot camera down avenue 0 over the causeway onto Harbor Key, looking at the Biscayne Mutual bank,
// and records, at each step, which shaders rebuilt (the bank's shell among them). A shell
// mesh that rebuilds its shader skips drawing until the build is done (deferred-builds.ts): that was the bank blinking
// out on the way in. Writes a frame per step to <out>/.
// usage: node perf/bank-crossing.mjs <url> <out-dir>
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
const [, , url, out = 'bank-crossing'] = process.argv;
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--mute-audio'] });
const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error' || m.text().includes('light pool')) console.error('[page]', m.text().slice(0, 200)); });
await page.goto(url);
await page.waitForFunction(() => (window.__game?.snapshots ?? 0) > 0 && window.__game?.self, undefined, { timeout: 600000, polling: 500 });
await page.waitForFunction(() => (window.__game?.shaderBuilds?.pending ?? 1) === 0, undefined, { timeout: 600000, polling: 500 });
const cdp = await ctx.newCDPSession(page);
const shot = async (file) => {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${out}/${file}`, Buffer.from(data, 'base64'));
};
const steps = [];
for (let z = -100; z >= -144; z -= 4) steps.push(z);
const rows = [];
for (const z of steps) {
  const before = await page.evaluate(() => performance.now());
  await page.evaluate((z) => { window.__game.view = [2, 3.5, z, -18, 6, -177]; }, z);
  // Two frames at this spot (SwiftShader runs about a frame a second).
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  const info = await page.evaluate((before) => {
    const g = window.__game;
    const log = g.shaderBuilds.log.filter((e) => e.at >= before);
    return { lightKeyChanges: g.lightKeyChanges, redraws: g.shaderBuilds.redraws, pending: g.shaderBuilds.pending, shellBuilds: log.filter((e) => e.object === 'bank:shell').length, bankBuilds: log.filter((e) => /bank/.test(e.object)).length, builds: log.length };
  }, before);
  const away = Math.hypot(Math.max(-28 - 2, 0, 2 - -9), Math.max(-186 - z, 0, z - -169));
  rows.push({ z, away: Math.round(away), ...info });
  console.log(JSON.stringify(rows.at(-1)));
  await shot(`z${-z}.png`);
  // Let the background builds this step started finish (counted into the next row), so steps don't pile up.
  await page.waitForFunction(() => window.__game.shaderBuilds.pending === 0, undefined, { timeout: 120000, polling: 500 }).catch(() => {});
  const late = await page.evaluate((before) => window.__game.shaderBuilds.log.filter((e) => e.at >= before && e.object === 'bank:shell').length, before);
  rows.at(-1).shellBuildsAfter = late;
  console.log('  shell builds by the time the step settled:', late);
}
writeFileSync(`${out}/steps.json`, JSON.stringify(rows, null, 1));
await browser.close();
