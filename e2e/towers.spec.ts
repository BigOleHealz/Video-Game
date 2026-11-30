import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from '@playwright/test';

const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own (no traffic or pedestrians on the sidewalk, no extra players for the other specs to count).
const PORT = 8792;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;
// Every context the spec opens, closed in afterAll even when the test fails: a page left running starves the next spec on this runner.
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', MARINE: '0' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  await Promise.all(contexts.map((c) => c.close().catch(() => undefined)));
  server?.kill('SIGTERM');
});

interface GameDebug {
  playerId: number;
  snapshots: number;
  self: { x: number; z: number } | null;
  towerRoom: string | null;
  shownRemotes: number[];
  press(code: string, down: boolean): void;
  setYaw(yaw: number): void;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<number> {
  await page.goto(`http://127.0.0.1:5173/?quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
  return game(page, (g) => g.playerId);
}

/** Walks to within `reach` metres of a point, steering at it as it goes. */
async function walkTo(page: Page, x: number, z: number, reach = 1): Promise<void> {
  await game(page, (g) => g.press('KeyW', true));
  await expect
    .poll(
      async () => {
        const s = (await game(page, (g) => g.self))!;
        await page.evaluate(([dx, dz]) => (window as unknown as { __game: GameDebug }).__game.setYaw(Math.atan2(-dx!, -dz!)), [x - s.x, z - s.z]);
        return Math.hypot(s.x - x, s.z - z);
      },
      { timeout: 90_000, intervals: [100] },
    )
    .toBeLessThan(reach);
  await game(page, (g) => g.press('KeyW', false));
}

const tapUse = async (page: Page): Promise<void> => {
  await game(page, (g) => g.press('KeyE', true));
  await page.waitForTimeout(120);
  await game(page, (g) => g.press('KeyE', false));
};

test('a player goes into Hotel Maravela, rides the lift, and comes back out; the other only sees them outside', async ({ browser }) => {
  test.setTimeout(180_000);
  const viewport = { width: 480, height: 270 };
  const open = async () => {
    const context = await browser.newContext({ viewport });
    contexts.push(context);
    return context.newPage();
  };
  const a = await open();
  const b = await open();
  const errors: string[] = [];
  for (const page of [a, b]) page.on('pageerror', (e) => errors.push(e.message));
  const idA = await join(a);
  await join(b);
  await expect.poll(() => game(b, (g) => g.shownRemotes)).toContain(idA);

  // The hotel's street door is on avenue 0's sidewalk (shared/towers TOWERS[0].door).
  await walkTo(a, -7, -27, 1.5);
  await tapUse(a);
  await expect.poll(() => game(a, (g) => g.towerRoom)).toBe('maravela:0');
  await expect.poll(() => game(b, (g) => g.shownRemotes)).not.toContain(idA);

  // The lift is on the lobby's north wall; one ride goes to floor 18.
  await walkTo(a, 40, 163.1, 1);
  await tapUse(a);
  await expect.poll(() => game(a, (g) => g.towerRoom)).toBe('maravela:18');

  // Two more rides (you step out in front of the lift): the penthouse, then back to the lobby. Then out the front.
  for (const next of ['maravela:41', 'maravela:0']) {
    await tapUse(a);
    await expect.poll(() => game(a, (g) => g.towerRoom)).toBe(next);
  }
  await walkTo(a, 40, 177.1, 1.2);
  await tapUse(a);
  await expect.poll(() => game(a, (g) => g.towerRoom)).toBeNull();
  await expect.poll(() => game(b, (g) => g.shownRemotes)).toContain(idA);
  expect(errors).toEqual([]);
});
