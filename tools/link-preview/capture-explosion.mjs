/* global process, window, console, requestAnimationFrame */
/**
 * Captures the F-35 breaking up in the air after a hit, frame by frame, for the link-preview image and clip.
 * The jet flies a straight line (its pose is overridden each step, debug.aircraftPose), is seen whole, then goes `wrecked`:
 * the client's own breakup (blast, pieces, fire, smoke trail) plays. Steps the game with a fixed dt (debug.fixedDt: each rendered frame is 1/24 s of game time).
 *   node tools/link-preview/capture-explosion.mjs <out dir> [width height frames]
 */
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [, , outDir = '/tmp/boom', w = '1920', h = '1008', frames = '48'] = process.argv;
mkdirSync(outDir, { recursive: true });
const ID = 82;
const START = { x: -215, y: 40, z: -262, yaw: 2.2 };
const VIEW = [-206, 35, -228, -238, 42, -248];
const SPEED = 60; // m/s
const DT = 1 / 24;
const pose = (i, hit) => {
  const t = i * DT;
  const k = SPEED * t;
  const fall = hit >= 0 && i > hit ? 0.5 * 9 * ((i - hit) * DT) ** 2 : 0;
  const drag = hit >= 0 && i > hit ? 0.55 : 1;
  const run = hit >= 0 && i > hit ? SPEED * (hit * DT) + SPEED * drag * ((i - hit) * DT) : k;
  const spin = hit >= 0 && i > hit ? (i - hit) * 0.06 : 0;
  return { x: START.x - Math.sin(START.yaw) * run, y: START.y - fall, z: START.z - Math.cos(START.yaw) * run, yaw: START.yaw, pitch: 0.1 - (hit >= 0 && i > hit ? (i - hit) * 0.03 : 0), roll: 0.35 + spin, speed: SPEED, wrecked: hit >= 0 && i >= hit, health: hit >= 0 && i >= hit ? 0 : 250 };
};
const HIT = 10;
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) } });
await page.goto(`${process.env.GAME_URL ?? 'http://localhost:8788/'}?play&quality=high&webgl&time=19.6&military`);
await page.waitForFunction(() => (window.__game?.snapshots ?? 0) > 2, null, { timeout: 240_000 });
await page.addStyleTag({ content: 'body > *:not(canvas){visibility:hidden !important}' });
const place = (i) => page.evaluate(([, p, view]) => { const g = window.__game; g.view = view; g.aircraftPose[p.id] = p.pose; }, [i, { id: ID, pose: pose(i, HIT) }, VIEW]);
// Let the base's models stream in with the camera near the apron, then bring the jet whole into frame.
await page.evaluate(() => { window.__game.view = [-200, 4, -250, -217, 2.2, -268]; });
await page.waitForTimeout(30_000);
await place(0);
await page.waitForTimeout(20_000);
await page.evaluate(() => { window.__game.fixedDt = 1 / 24; });
for (let i = 0; i < Number(frames); i++) {
  await place(i);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: `${outDir}/f${String(i).padStart(3, '0')}.png`, timeout: 240_000 });
  console.log('frame', i);
}
await browser.close();
