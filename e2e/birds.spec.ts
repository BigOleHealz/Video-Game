import { spawn, type ChildProcess } from 'node:child_process';
import { expect as baseExpect, test, type BrowserContext, type Page } from '@playwright/test';

const expect = baseExpect.configure({ timeout: 30_000 });

// A world of its own: no traffic, pedestrians, police or sea life, and players start on the mainland's seawall below the
// bay gulls (shared/birds FLOCKS[0], home 30, -100, with two perches on this wall), facing out over the bay (yaw 0 looks down -z).
const PORT = 8800;
const SERVER = `http://127.0.0.1:${PORT}`;
let server: ChildProcess | undefined;
// Every context the spec opens, closed in afterAll even when the test fails: a page left running starves the next spec on this runner.
const contexts: BrowserContext[] = [];

test.beforeAll(async () => {
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], { env: { ...process.env, PORT: String(PORT), TRAFFIC: '0', PEDS: '0', POLICE: '0', MARINE: '0', SPAWN: '30,-57,0' }, stdio: 'ignore' });
  await expect.poll(async () => (await fetch(`${SERVER}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(async () => {
  await Promise.all(contexts.map((c) => c.close().catch(() => undefined)));
  server?.kill('SIGTERM');
});

interface BirdState {
  revision: number;
  scares: ({ tick: number } | null)[];
  down: { key: number }[];
}

interface GameDebug {
  playerId: number;
  snapshots: number;
  birds: { drawn: number; state: BirdState | null; feathers: number };
  press(code: string, down: boolean): void;
  aimBird(): number;
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<number> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(SERVER)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
  return game(page, (g) => g.playerId);
}

test('a player shoots a gull: it bursts for both players, and the flock scatters for both', async ({ browser }) => {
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
  await Promise.all([join(a), join(b)]);

  // Both get the birds on joining, and draw the flocks from the tick.
  for (const page of [a, b]) {
    await expect.poll(() => game(page, (g) => g.birds.state?.down.length ?? -1)).toBe(0);
    await expect.poll(() => game(page, (g) => g.birds.drawn)).toBeGreaterThan(0);
  }

  // Aim at the nearest gull as A draws it and squeeze off a short burst, until one is down (a flying gull can be missed).
  await expect
    .poll(
      async () => {
        const range = await game(a, (g) => g.aimBird());
        if (range < 45) {
          await game(a, (g) => g.press('Mouse0', true));
          await a.waitForTimeout(150);
          await game(a, (g) => g.press('Mouse0', false));
        }
        return game(a, (g) => g.birds.state?.down.length ?? 0);
      },
      { timeout: 120_000, intervals: [400] },
    )
    .toBeGreaterThan(0);

  const down = await game(a, (g) => g.birds.state!.down.map((d) => d.key));
  // A sees it burst in feathers; B is told the same bird is down, and both see the bay flock scattering.
  await expect.poll(() => game(a, (g) => g.birds.feathers)).toBeGreaterThan(0);
  await expect.poll(() => game(b, (g) => g.birds.state?.down.map((d) => d.key))).toEqual(down);
  for (const page of [a, b]) expect(await game(page, (g) => g.birds.state?.scares[0]?.tick ?? 0)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
