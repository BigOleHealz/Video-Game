import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { expect as baseExpect, test, type Page } from './fixtures';

// Two software-rendered pages on a busy CI runner can stall for seconds between messages.
const expect = baseExpect.configure({ timeout: 30_000 });

// The Beach Club bar: a player starts at the counter (SPAWN), orders with E, and gets drunk; a second player watches.
// A world of its own on a free port, no traffic, pedestrians or police.
let server: ChildProcess | undefined;
let url = '';

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === 'object' && address ? address.port : 0));
    });
  });

test.beforeAll(async () => {
  const port = await freePort();
  url = `http://127.0.0.1:${port}`;
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: { ...process.env, PORT: String(port), TRAFFIC: '0', PEDS: '0', POLICE: '0', SPAWN: '48.1,-200.8,1.5708' },
    stdio: 'ignore',
    detached: true,
  });
  await expect.poll(async () => (await fetch(`${url}/healthz`).catch(() => null))?.ok ?? false, { timeout: 60_000, intervals: [250] }).toBe(true);
});

test.afterAll(() => {
  if (server?.pid) {
    try {
      process.kill(-server.pid, 'SIGKILL');
    } catch {
      // already gone
    }
  }
});

interface GameDebug {
  snapshots: number;
  playerId: number;
  self: { x: number; z: number; down?: boolean } | null;
  remotes: { id: number; drunk?: number; drinking?: boolean }[];
  drink: { shown: number; level: number; drinking: boolean; prompt: { bar: number } | null; notice: string; glasses: number };
}

const game = <T>(page: Page, fn: (g: GameDebug) => T) => page.evaluate(`(${fn.toString()})(window.__game)`) as Promise<T>;

async function join(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:5173/?play&quality=low&server=${encodeURIComponent(url)}`);
  await expect.poll(() => page.evaluate(() => (window as unknown as { __game?: GameDebug }).__game?.snapshots ?? 0), { timeout: 90_000 }).toBeGreaterThan(2);
}

const order = async (page: Page): Promise<void> => {
  await page.keyboard.press('KeyE');
};

test('orders drinks at the Beach Club bar, gets drunk, is seen swaying, passes out and wakes', async ({ browser }) => {
  test.setTimeout(240_000);
  const drinker = await (await browser.newContext({ viewport: { width: 640, height: 400 } })).newPage();
  const watcher = await (await browser.newContext({ viewport: { width: 640, height: 400 } })).newPage();
  await join(drinker);
  await join(watcher);

  // At the counter the prompt is up; a drink is served, the glass shows and drunkenness builds.
  await expect.poll(() => game(drinker, (g) => g.drink.prompt?.bar ?? -1)).toBe(0);
  // The toast (2.6 s) and the sip (3.4 s) don't last: watched from the page every frame, since one poll after another
  // from the test, each a round trip a slow runner answers a frame late, could miss them (the third check failed so).
  await drinker.evaluate(() => {
    const seen = { level: false, notice: false, drinking: false };
    (window as unknown as { __drinkSeen: typeof seen }).__drinkSeen = seen;
    const watch = () => {
      const d = (window as unknown as { __game: { drink: { level: number; notice: string; drinking: boolean } } }).__game.drink;
      seen.level ||= d.level > 10;
      seen.notice ||= d.notice.includes('Cheers');
      seen.drinking ||= d.drinking;
      if (!(seen.level && seen.notice && seen.drinking)) requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  });
  await order(drinker);
  await expect.poll(() => drinker.evaluate(() => (window as unknown as { __drinkSeen: unknown }).__drinkSeen)).toEqual({ level: true, notice: true, drinking: true });
  // The other player sees them drunk, with a glass in hand.
  const id = await game(drinker, (g) => g.playerId);
  await expect.poll(async () => (await game(watcher, (g) => g.remotes)).find((p) => p.id === id)?.drunk ?? 0).toBeGreaterThan(10);

  // A few more drinks, paced out, put them on the floor.
  for (let i = 0; i < 6 && !(await game(drinker, (g) => g.self?.down)); i++) {
    await expect.poll(() => game(drinker, (g) => g.drink.drinking), { timeout: 20_000 }).toBe(false);
    await drinker.waitForTimeout(1_000);
    await order(drinker);
  }
  await expect.poll(() => game(drinker, (g) => g.self?.down ?? false)).toBe(true);
  expect(await game(drinker, (g) => g.drink.level)).toBeGreaterThanOrEqual(95);
  // ...and wakes, still groggy, close to where they fell.
  await expect.poll(() => game(drinker, (g) => g.self?.down ?? true), { timeout: 40_000 }).toBe(false);
  const woke = await game(drinker, (g) => g.self!);
  expect(Math.hypot(woke.x - 48.1, woke.z + 200.8)).toBeLessThan(3);
  expect(await game(drinker, (g) => g.drink.level)).toBeLessThan(60);
});
