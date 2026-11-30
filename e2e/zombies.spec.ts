import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from '@playwright/test';

const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own, started with police, pedestrians and STARTING_HEAT on, as in the report of a wanted player
// frozen once wave 1 began. Zombie Survival is now a room mode: the player joins a zombie room, which runs without
// police whatever the server's flags say, and must still move freely once the wave comes.
const PORT = 8803;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;
// Closed in afterAll, pass or fail, so its page stops rendering under the next spec.
let context: BrowserContext | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), MARINE: '0', STARTING_HEAT: '1', PEDS: '16', POLICE: '1' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  await context?.close();
  server?.kill('SIGTERM');
});

interface GameDebug {
  snapshots: number;
  self: { x: number; z: number } | null;
  health: number;
  wanted: { stars: number } | null;
  peds: { id: number; look: number; health: number }[];
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;
const hud = (page: Page) => page.evaluate(() => document.querySelector('.zb')?.textContent ?? '');
const setYaw = (page: Page, yaw: number) => page.evaluate((y) => (window as unknown as { __game: GameDebug }).__game.setYaw(y), yaw);

test('a player who joins a Zombie Survival room is not wanted, has police officers on their side, and can still move once the wave comes', async ({ browser }) => {
  test.setTimeout(180_000);
  context = await browser.newContext({ viewport: { width: 480, height: 270 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:5173/?play=zombies&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);

  // No marker to walk to: everyone in the room is in the game, so the countdown starts on arrival.
  await expect.poll(() => hud(page), { timeout: 15_000 }).toMatch(/Zombies in/);
  await expect.poll(() => hud(page), { timeout: 20_000 }).toMatch(/Wave 1/);
  expect(await game(page, (g) => g.wanted?.stars ?? 0), 'no police in a zombie room, even with STARTING_HEAT').toBe(0);
  expect(await game(page, (g) => g.health), 'still alive when the wave starts').toBeGreaterThan(0);
  // Officers (looks 128 to 191 on the pedestrian snapshot) are out on the street with them, fighting the infected.
  await expect.poll(() => game(page, (g) => g.peds.filter((p) => p.look >= 128 && p.look < 192 && p.health > 0).length), { timeout: 10_000 }).toBeGreaterThanOrEqual(3);

  // Mid-wave they walk off north: the move is predicted and the server agrees.
  const before = (await game(page, (g) => g.self))!;
  await setYaw(page, Math.PI);
  await game(page, (g) => g.press('KeyW', true));
  await expect.poll(async () => (await game(page, (g) => g.self))!.z - before.z, { timeout: 10_000, intervals: [100] }).toBeGreaterThan(4);
  await game(page, (g) => g.press('KeyW', false));
  expect(errors).toEqual([]);
});
