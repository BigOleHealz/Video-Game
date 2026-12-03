/**
 * Renders the home screen's backdrop: one slow turn round all the islands, one PNG per frame.
 * The cloud renders in software at about a frame every 6 s, so each frame is stepped by Playwright's clock with a fixed
 * game step (debug.fixedDt) and the camera placed by the screenshot camera (debug.view): the result is smooth and the
 * same every run. Run against a built client served by a game server with no traffic or pedestrians:
 *   PORT=8788 STATIC_DIR=<built client> PEDS=0 TRAFFIC=0 WARMUP_TICKS=0 npx tsx packages/server/src/main.ts
 *   npx tsx tools/menu/render-flight.ts /tmp/flight 240 0 1024 576
 * then tools/menu/encode-flight.sh /tmp/flight. About 25 minutes for 240 frames (a frame every 6 s).
 */
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

interface Debug {
  snapshots: number;
  view: number[] | null;
  fixedDt: number | null;
}

/** The middle of the islands (mainland, Harbor Key, Lantern Point and the military island), which the flight circles. */
const CENTRE = { x: -90, z: -210 };
const ORBIT_RADIUS = 340;

/**
 * The camera for frame `i` of `n`: one full turn round the islands, high over the water, looking at their middle with the
 * view shifted so the land sits right of centre (the menu covers the left). Frame `n` is frame 0 again, so the loop has no
 * seam and never reverses. The height and distance breathe once per turn, which closes the loop too.
 */
export function flightPose(i: number, n: number): number[] {
  const a = (i / n) * Math.PI * 2 + 0.6;
  const r = ORBIT_RADIUS + 20 * Math.sin(a * 2);
  const cx = CENTRE.x + r * Math.cos(a);
  const cz = CENTRE.z + r * Math.sin(a);
  const dx = CENTRE.x - cx;
  const dz = CENTRE.z - cz;
  const d = Math.hypot(dx, dz);
  const k = 0.2 * d;
  return [cx, 235 + 15 * Math.sin(a * 3), cz, CENTRE.x + (dz / d) * k, 0, CENTRE.z - (dx / d) * k];
}

async function main(): Promise<void> {
  const [, , outDir = '/tmp/flight', frames = '240', start = '0', w = '1280', h = '720', end = frames] = process.argv;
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
  await page.waitForTimeout(Number(process.env.SETTLE_MS ?? 70_000));
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 5000);
  // Three animation frames a step (48 ms of the fake clock) at 1/72 s each: 1/24 s of game time a frame.
  await page.evaluate(() => { (window as unknown as { __game: Debug }).__game.fixedDt = 1 / 72; });
  for (let i = Number(start); i < Number(end); i++) {
    await place(flightPose(i, n));
    await page.clock.runFor(48);
    await page.screenshot({ path: `${outDir}/f${String(i).padStart(4, '0')}.png` });
    if (i % 20 === 0) console.log(`frame ${i} of ${n}`);
  }
  await browser.close();
}

void main();
