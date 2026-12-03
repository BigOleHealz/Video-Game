/**
 * Renders the home screen's backdrop: a slow camera flight round the casino tower and over the bay, one PNG per frame.
 * The cloud renders in software at about a frame a second, so each frame is stepped by Playwright's clock with a fixed
 * game step (debug.fixedDt) and the camera placed by the screenshot camera (debug.view): the result is smooth and the
 * same every run. Run against a built client served by a game server with no traffic or pedestrians:
 *   PORT=8788 STATIC_DIR=<built client> PEDS=0 TRAFFIC=0 WARMUP_TICKS=0 npx tsx packages/server/src/main.ts
 *   npx tsx tools/menu/render-flight.ts /tmp/flight 432
 * then tools/menu/encode-flight.sh /tmp/flight. About 25 minutes for 432 frames.
 */
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

interface Debug {
  snapshots: number;
  view: number[] | null;
  fixedDt: number | null;
}

/** The casino tower (shared/world/resort.ts RESORT_TOWER), which the flight circles. */
const TOWER = { x: -130, z: 44 };

/** The camera for frame `i` of `n`: an eased arc round the tower over the water, looking left of it so the tower sits right of centre (the menu covers the left). */
export function flightPose(i: number, n: number): number[] {
  const t = i / Math.max(1, n - 1);
  const e = t * t * (3 - 2 * t);
  const a = ((15 + 55 * e) * Math.PI) / 180;
  const r = 232 - 12 * e;
  const cx = TOWER.x + r * Math.cos(a);
  const cz = TOWER.z + r * Math.sin(a);
  const dx = TOWER.x - cx;
  const dz = TOWER.z - cz;
  const d = Math.hypot(dx, dz);
  const k = 0.24 * d;
  return [cx, 58 - 8 * e, cz, TOWER.x + (dz / d) * k, 44 - 4 * e, TOWER.z - (dx / d) * k];
}

async function main(): Promise<void> {
  const [, , outDir = '/tmp/flight', frames = '432', start = '0', w = '1280', h = '720'] = process.argv;
  mkdirSync(outDir, { recursive: true });
  const n = Number(frames);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) } });
  const place = (v: number[]): Promise<void> => page.evaluate((view) => { (window as unknown as { __game: Debug }).__game.view = view; }, v);
  await page.goto(`${process.env.GAME_URL ?? 'http://localhost:8788/'}?play&quality=high&webgl`);
  await page.waitForFunction(() => ((window as unknown as { __game?: Debug }).__game?.snapshots ?? 0) > 2, null, { timeout: 180_000 });
  await place(flightPose(Number(start), n));
  await page.addStyleTag({ content: 'body > *:not(canvas){visibility:hidden !important}' });
  // Let streaming, LODs and shader builds settle round the first camera before the clock is frozen.
  await page.waitForTimeout(70_000);
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 5000);
  // Three animation frames a step (48 ms of the fake clock) at 1/72 s each: 1/24 s of game time a frame.
  await page.evaluate(() => { (window as unknown as { __game: Debug }).__game.fixedDt = 1 / 72; });
  for (let i = Number(start); i < n; i++) {
    await place(flightPose(i, n));
    await page.clock.runFor(48);
    await page.screenshot({ path: `${outDir}/f${String(i).padStart(4, '0')}.png` });
    if (i % 20 === 0) console.log(`frame ${i} of ${n}`);
  }
  await browser.close();
}

void main();
