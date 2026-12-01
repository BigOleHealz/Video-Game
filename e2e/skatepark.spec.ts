import { spawn, type ChildProcess } from 'node:child_process';
import { devices, expect as baseExpect, test, type Page } from '@playwright/test';

// Two software-rendered pages on a busy CI runner can stall for seconds between messages.
const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own that starts everyone at Harbor Key Skate Park's rack (SPAWN). Spawn slots go by player id, 1.2 m
// apart southward, so only ids 1 and 2 stand within reach of the middle board: the phone test (id 1) runs first and
// leaves the board where it was, then the two-player test's A (id 2, whichever page got it) takes it while B (id 3) watches. No traffic,
// pedestrians or police.
const PORT = 8799;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', POLICE: '0', SPAWN: '43.4,-158.4,0' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  server?.kill('SIGTERM');
});

interface Ride {
  id: number;
  kind: number;
  x: number;
  z: number;
  rider: number;
}
interface Remote {
  id: number;
  x: number;
  y: number;
  z: number;
  ride?: number;
}
interface GameDebug {
  playerId: number;
  snapshots: number;
  self: { x: number; z: number } | null;
  remotes: Remote[];
  rides: Ride[];
  riding: { ride: number; x: number; y: number; z: number; speed: number; airborne: boolean } | null;
  skateRun: { score: number; left: number; last: number } | null;
  skatePrompt: string | null;
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
}

/** Runs `fn` in the page on the debug object; `arg` is passed through as JSON (closures don't cross into the page). */
const game = <T, A = undefined>(page: Page, fn: (g: GameDebug, arg: A) => T, arg?: A) => page.evaluate(`(${fn.toString()})(window.__game, ${JSON.stringify(arg ?? null)})`) as Promise<T>;

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
}

/** Taps a key for one input sample. */
async function tap(page: Page, code: string): Promise<void> {
  await page.evaluate((c) => (window as unknown as { __game: GameDebug }).__game.press(c, true), code);
  await page.waitForTimeout(150);
  await page.evaluate((c) => (window as unknown as { __game: GameDebug }).__game.press(c, false), code);
}

test('phone: by the rack the button reads RIDE; on a board OFF, OLLIE, FLIP and SHOVE', async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await join(page);
  await expect(page.locator('.tc-use')).toHaveText('RIDE');
  await page.locator('.tc-use').tap();
  await expect(page.locator('.tc-use')).toHaveText('OFF');
  await expect(page.locator('.tc-rise')).toHaveText('OLLIE');
  await expect(page.locator('.tc-rise')).toBeVisible();
  await expect(page.locator('.tc-fire')).toHaveText('FLIP');
  await expect(page.locator('.tc-dive')).toHaveText('SHOVE');
  await expect(page.locator('.tc-sprint')).toBeHidden();
  await page.locator('.tc-use').tap();
  await expect(page.locator('.tc-use')).toHaveText('RIDE');
  expect(errors).toEqual([]);
  await context.close();
});

test('one player takes a skateboard and pops an ollie; the other sees the board go, the ride and the air', async ({ browser }) => {
  test.setTimeout(180_000);
  const viewport = { width: 480, height: 270 };
  const first = await (await browser.newContext({ viewport })).newPage();
  const second = await (await browser.newContext({ viewport })).newPage();
  const errors: string[] = [];
  for (const page of [first, second]) page.on('pageerror', (e) => errors.push(e.message));
  // Both join at once, so either can get the lower id. A is the one whose spawn slot is by the middle board (the
  // lower id, 2); taking the pages in join order put A at id 3, out of reach, whenever B's join won the race.
  await Promise.all([join(first), join(second)]);
  const ids = await Promise.all([first, second].map((page) => game(page, (g) => g.playerId)));
  const [a, b] = ids[0]! < ids[1]! ? [first, second] : [second, first];
  const idA = Math.min(...ids);
  // Both have the racked boards and bikes, and A is offered one.
  for (const page of [a, b]) await expect.poll(() => game(page, (g) => g.rides.length)).toBe(5);
  await expect.poll(() => game(a, (g) => g.skatePrompt)).toContain('skateboard');

  await tap(a, 'KeyE');
  await expect.poll(() => game(a, (g) => g.riding?.ride ?? 0)).toBeGreaterThan(0);
  const ride = (await game(a, (g) => g.riding!.ride))!;
  // B hears it's taken, and draws A on it.
  await expect.poll(() => game(b, (g, id) => g.rides.find((r) => r.id === id)?.rider ?? 0, ride)).toBe(idA);
  await expect.poll(() => game(b, (g, id) => g.remotes.find((r) => r.id === id)?.ride ?? 0, idA)).toBe(ride);

  // A pushes north for a moment, then pops an ollie.
  await a.evaluate(() => (window as unknown as { __game: GameDebug }).__game.setYaw(0));
  await a.evaluate(() => (window as unknown as { __game: GameDebug }).__game.press('KeyW', true));
  await expect.poll(() => game(a, (g) => g.riding?.speed ?? 0), { intervals: [50] }).toBeGreaterThan(2);
  await a.evaluate(() => (window as unknown as { __game: GameDebug }).__game.press('KeyW', false));
  const start = await game(a, (g) => g.self!.z);
  await expect.poll(() => game(b, (g, id) => g.remotes.find((r) => r.id === id)?.z ?? 0, idA)).toBeLessThan(start - 0.5);
  let popped = false;
  for (let attempt = 0; attempt < 3 && !popped; attempt++) {
    await tap(a, 'Space');
    popped = await expect.poll(() => game(b, (g, id) => g.remotes.find((r) => r.id === id)?.y ?? 0, idA), { intervals: [30], timeout: 3_000 }).toBeGreaterThan(0.2).then(() => true, () => false);
  }
  expect(popped).toBe(true);
  // A clean ollie in the park starts a run worth its points, on A's screen.
  await expect.poll(() => game(a, (g) => g.skateRun?.score ?? 0)).toBeGreaterThanOrEqual(35);

  // A steps off once stopped; the board stays where it stopped, for both.
  await a.evaluate(() => (window as unknown as { __game: GameDebug }).__game.press('KeyS', true));
  await expect.poll(() => game(a, (g) => g.riding?.speed ?? 0)).toBe(0);
  await a.evaluate(() => (window as unknown as { __game: GameDebug }).__game.press('KeyS', false));
  await tap(a, 'KeyE');
  await expect.poll(() => game(a, (g) => g.riding)).toBeNull();
  await expect.poll(() => game(b, (g, id) => g.rides.find((r) => r.id === id)?.rider ?? -1, ride)).toBe(0);
  const left = (await game(b, (g, id) => g.rides.find((r) => r.id === id)!, ride))!;
  expect(left.z).toBeLessThan(start);

  expect(errors).toEqual([]);
  await a.context().close();
  await b.context().close();
});
