/* global process, window, console */
/**
 * Captures clean (no HUD) High-quality frames of the world for the link-preview image, using the screenshot camera
 * (debug.view). Run against a built client served by a game server:
 *   PORT=8788 STATIC_DIR=packages/client/dist WARMUP_TICKS=0 node packages/server/dist/server.mjs
 *   node tools/link-preview/capture.mjs <out dir> <shots.json> [width height settleMs]
 * shots.json: [{ "name": "tower-dusk", "time": 18.7, "view": [cx,cy,cz,tx,ty,tz], "aircraft": {"<model>": {x,y,z,yaw,pitch,roll}} }]
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [, , outDir = '/tmp/lp', shotsFile, w = '1920', h = '1008', settle = '25000'] = process.argv;
mkdirSync(outDir, { recursive: true });
const shots = JSON.parse(readFileSync(shotsFile, 'utf8'));
const byTime = new Map();
for (const s of shots) { const k = `${s.time}${s.query ?? ''}`; byTime.set(k, [...(byTime.get(k) ?? []), s]); }
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const group of byTime.values()) {
  const { time, query = '' } = group[0];
  const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) } });
  await page.goto(`${process.env.GAME_URL ?? 'http://localhost:8788/'}?play&quality=high&webgl&time=${time}${query}`);
  await page.waitForFunction(() => (window.__game?.snapshots ?? 0) > 2, null, { timeout: 240_000 });
  await page.addStyleTag({ content: 'body > *:not(canvas){visibility:hidden !important}' });
  for (const s of group) {
    await page.evaluate((s) => {
      const g = window.__game;
      g.view = s.view;
      for (const [id, p] of Object.entries(s.aircraft ?? {})) g.aircraftPose[id] = p;
    }, s);
    await page.waitForTimeout(Number(settle));
    await page.screenshot({ path: `${outDir}/${s.name}.png`, timeout: 240_000 });
    console.log('shot', s.name);
  }
  await page.close();
}
await browser.close();
