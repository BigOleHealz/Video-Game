import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from '@playwright/test';

const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own: a few pedestrians to make a wanted man of the player, no traffic.
const PORT = 8792;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;
// Closed in afterAll, pass or fail, so its page stops rendering under the next spec.
let context: BrowserContext | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '12', MARINE: '0' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  await context?.close();
  server?.kill('SIGTERM');
});

interface Ped { id: number; x: number; z: number; health: number; look: number }
interface GameDebug {
  snapshots: number;
  self: { x: number; z: number; mode?: number } | null;
  peds: Ped[];
  wanted: { stars: number; phase: string } | null;
  vehicles: { id: number; x: number; z: number; model?: number; police: boolean; siren: boolean }[];
  boatBars: number;
  press(code: string, down: boolean): void;
  aim(x: number, y: number, z: number): boolean;
  setYaw(yaw: number): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
const MODE_SWIM = 1;

async function steer(page: Page, x: number, z: number): Promise<number> {
  const s = (await game(page, (g) => g.self))!;
  await page.evaluate(([dx, dz]) => (window as unknown as { __game: GameDebug }).__game.setYaw(Math.atan2(-dx!, -dz!)), [x - s.x, z - s.z]);
  return Math.hypot(s.x - x, s.z - z);
}

test('a wanted swimmer brings out a police boat, lights flashing, that closes in', async ({ browser }) => {
  test.setTimeout(240_000);
  context = await browser.newContext({ viewport: { width: 480, height: 270 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:5173/?quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
  await expect.poll(() => game(page, (g) => g.wanted?.phase ?? ''), { timeout: 10_000 }).toBe('clear');

  // Shoot the nearest pedestrian in clear view until the police take notice.
  await expect.poll(async () => {
    await page.evaluate(() => {
      const g = (window as unknown as { __game: GameDebug }).__game;
      const me = g.self!;
      const away = (q: Ped) => Math.hypot(q.x - me.x, q.z - me.z);
      const order = g.peds.filter((q) => q.health > 0 && q.look < 128 && away(q) > 3 && away(q) < 40).sort((m, n) => away(m) - away(n));
      g.press('Mouse0', order.some((q) => g.aim(q.x, 1.2, q.z)));
    });
    return game(page, (g) => g.wanted?.stars ?? 0);
  }, { timeout: 60_000, intervals: [250] }).toBeGreaterThan(0);
  await game(page, (g) => g.press('Mouse0', false));

  // East over the seawall (the mainland's edge is x = 43), then out into the bay. Spawn is on the sidewalk
  // against tower-c2's west face (x 8..24, z 36..52), so first step south into the cross street at z = 32:
  // heading due east from spawn walks into the tower and stays there until the police shoot the player.
  await game(page, (g) => g.press('ShiftLeft', true));
  await game(page, (g) => g.press('KeyW', true));
  const z = 32;
  const x0 = (await game(page, (g) => g.self))!.x;
  // Clear of the tower's south edge is enough: officers jostle a sprinter, so don't ask for an exact stop.
  await expect.poll(async () => { await steer(page, x0, z); return (await game(page, (g) => g.self))!.z; }, { timeout: 30_000, intervals: [100] }).toBeLessThan(34);
  await expect.poll(async () => { await steer(page, 60, z); return (await game(page, (g) => g.self))!.mode ?? 0; }, { timeout: 90_000, intervals: [100] }).toBe(MODE_SWIM);
  await expect.poll(() => steer(page, 62, z), { timeout: 30_000, intervals: [100] }).toBeLessThan(2);
  await game(page, (g) => g.press('KeyW', false));
  await game(page, (g) => g.press('ShiftLeft', false));

  // Still wanted on arrival: a player shot dead on the way respawns clear, and then no boat ever comes.
  expect(await game(page, (g) => g.wanted?.stars ?? 0), 'still wanted in the water').toBeGreaterThan(0);

  // A patrol boat comes for them, siren on and its light bar drawn, and closes to hailing range.
  const patrol = () => game(page, (g) => {
    const me = g.self!;
    const boats = g.vehicles.filter((v) => v.police && v.model === 1).map((v) => ({ ...v, d: Math.hypot(v.x - me.x, v.z - me.z) }));
    return boats.sort((a, b) => a.d - b.d)[0] ?? null;
  });
  await expect.poll(async () => (await patrol())?.d ?? Infinity, { timeout: 60_000, intervals: [250] }).toBeLessThan(25);
  expect((await patrol())!.siren).toBe(true);
  expect(await game(page, (g) => g.boatBars)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
