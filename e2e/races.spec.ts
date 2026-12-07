import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type Page } from './fixtures';

// Two software-rendered pages on a busy CI runner can stall for seconds between messages.
const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own with the player beside a parked car on the Harbor Loop start line (x -38, z 20, facing +Z), no
// traffic, pedestrians or police.
const PORT = 8871;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', POLICE: '0', MARINE: '0', DOGS: '0', SPAWN: '-41,17,3.14159', CAR_AT: '-38,19,3.14159' },
    stdio: 'ignore',
  });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  server?.kill('SIGTERM');
});

interface GameDebug {
  snapshots: number;
  driving: number;
  race: { state: { phase: number; racers: number; gate: number } | null; hud: { title: string; lines: string[] } | null; rings: number };
  press(code: string, down: boolean): void;
  raceAction(action: number): void;
}
const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

test('driving a car onto the Harbor Loop start opens a lobby, counts down, runs the race with rings and a clock, and quit leaves it', async ({ browser }, info) => {
  test.setTimeout(240_000);
  const page = await (await browser.newContext({ viewport: { width: 1000, height: 560 } })).newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&webgl&time=14&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: { snapshots: number } }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);

  // Into the car beside us (E again if the first press lands mid-stumble).
  await expect.poll(async () => {
    if ((await game(page, (g) => g.driving)) !== 0) return true;
    await game(page, (g) => g.press('KeyE', true));
    await page.waitForTimeout(100);
    await game(page, (g) => g.press('KeyE', false));
    return false;
  }, { timeout: 30_000, intervals: [2_000] }).toBe(true);

  // Sitting in a parked car doesn't enter a race (#964): drive up to the line, and the lobby opens (phase 1) with the
  // start ring lit, then the countdown (2), then the race runs (3).
  await page.waitForTimeout(3_000);
  expect(await game(page, (g) => g.race.state?.phase ?? 0)).toBe(0);
  await game(page, (g) => g.press('KeyW', true));
  await expect.poll(() => game(page, (g) => g.race.state?.phase ?? 0), { timeout: 30_000 }).toBe(1);
  await game(page, (g) => g.press('KeyW', false));
  await expect(async () => expect(await game(page, (g) => g.race.hud?.title ?? '')).toContain('Harbor Loop')).toPass();
  await page.screenshot({ path: info.outputPath('1-lobby.png') });
  expect(await game(page, (g) => g.race.rings)).toBeGreaterThan(0);
  await expect.poll(() => game(page, (g) => g.race.state?.phase ?? 0), { timeout: 60_000, intervals: [500] }).toBe(3);
  await page.screenshot({ path: info.outputPath('2-running.png') });
  expect(await game(page, (g) => g.race.hud?.title ?? '')).toMatch(/gate 1\//);
  expect(await game(page, (g) => g.race.rings)).toBe(3);

  // QUIT leaves it: the overlay goes and the rings with it.
  await game(page, (g) => g.raceAction(1));
  await expect.poll(() => game(page, (g) => g.race.hud === null), { timeout: 15_000 }).toBe(true);
  expect(errors).toEqual([]);
});
