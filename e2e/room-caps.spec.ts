import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { expect as baseExpect, test, type Page } from './fixtures';

// Two software-rendered pages on a busy CI runner can stall for seconds between messages.
const expect = baseExpect.configure({ timeout: 30_000 });

// The lobby against a server of its own with rooms of two and one room per process: two players join the same room
// from the room list, a third sees it full (Join, Play and New room all off), and a direct join is refused back to
// the home screen with a notice. No traffic, pedestrians or police: only the lobby is under test.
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
    env: { ...process.env, PORT: String(port), TRAFFIC: '0', PEDS: '0', POLICE: '0', MARINE: '0', ROOM_CAPACITY: '2', MAX_ROOMS: '1' },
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

interface GameDebug { room: string; snapshots: number; status: string; remotes: unknown[] }
const debug = (page: Page) => page.evaluate(() => {
  const g = (window as unknown as { __game?: GameDebug }).__game;
  return g ? { room: g.room, snapshots: g.snapshots, status: g.status } : null;
});

test('two players join the same room from the list; a third finds it full and is refused', async ({ browser }) => {
  test.setTimeout(180_000);
  const home = (extra = '') => `http://127.0.0.1:5173/?quality=low&webgl&server=${encodeURIComponent(url)}${extra}`;
  const pages: Page[] = [];
  const errors: string[] = [];
  for (let i = 0; i < 3; i++) {
    // The second player gets a browser of its own: two drawing pages in one browser share its GPU process, and the
    // late joiner's first frame queues behind the other's.
    const owner = i === 1 ? await browser.browserType().launch() : browser;
    const context = await owner.newContext({ viewport: { width: 480, height: 640 } });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(home());
    pages.push(page);
  }
  const [a, b, c] = pages as [Page, Page, Page];

  // The list shows the room's mode and count, and the server's load: one room of one, so New room is off.
  const row = (page: Page) => page.locator('.home-row[data-room="bay-1"]');
  await expect(row(a)).toContainText('Free Roam');
  await expect(row(a)).toContainText('0/2');
  await expect(a.locator('.home-server')).toContainText('1 of 1 room open');
  await expect(a.locator('.home-new')).toBeDisabled();
  await expect(a.locator('.home-as')).toContainText('guest');

  // Two players Join the same room from the list.
  for (const page of [a, b]) {
    await row(page).locator('button').click();
    await expect.poll(async () => (await debug(page))?.snapshots ?? 0).toBeGreaterThan(2);
    expect((await debug(page))!.room).toBe('bay-1');
  }
  // Each sees the other.
  for (const page of [a, b]) {
    await expect.poll(() => page.evaluate(() => (window as unknown as { __game: GameDebug }).__game.remotes.length)).toBe(1);
  }

  // The third's list catches up (it refreshes every 5 s): full, and nothing to press.
  await expect(row(c)).toContainText('2/2', { timeout: 15_000 });
  await expect(row(c)).toHaveClass(/full/);
  await expect(row(c).locator('button')).toHaveText('Full');
  await expect(row(c).locator('button')).toBeDisabled();
  await expect(c.locator('.home-play')).toBeDisabled();
  await expect(c.locator('.home-notice')).toContainText('Every Free Roam room is full');

  // A direct join (an old link, a race with the list) is refused by the server, back to the home screen with why.
  await c.goto(home('&room=bay-1'));
  await expect(c.locator('.home-notice')).toContainText('That room is full', { timeout: 60_000 });
  expect(await debug(c)).toBeNull();
  // And it stays up when the list refreshes (it was replaced by the list's general "every room is full" once).
  await c.waitForTimeout(6000);
  await expect(c.locator('.home-notice')).toContainText('That room is full');
  expect(errors).toEqual([]);
});
