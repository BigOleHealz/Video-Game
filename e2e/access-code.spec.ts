import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { expect as baseExpect, test, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// The invite gate (GAME_ACCESS_CODE) and the /preview lobby, through the real home screen. A server of its own with a code set.
let server: ChildProcess | undefined;
let url = '';
const CODE = 'e2e-test-code';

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
    env: { ...process.env, PORT: String(port), TRAFFIC: '0', PEDS: '0', POLICE: '0', MARINE: '0', GAME_ACCESS_CODE: CODE },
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

const snapshots = (page: Page) => page.evaluate(() => (window as unknown as { __game?: { snapshots: number } }).__game?.snapshots ?? 0);
const shots = process.env.ACCESS_SHOTS;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };

test('Play asks for the access code, a wrong one is refused, the right one is remembered', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:5173/?quality=low&server=${encodeURIComponent(url)}`);
  await expect(page.locator('.home-play')).toBeEnabled();
  await page.locator('.home-play').click();
  await expect(page.locator('.home-gate')).toBeVisible();
  await shot(page, 'gate');

  await page.locator('.home-gate input').fill('not-the-code');
  await page.locator('.home-gate button[type=submit]').click();
  await expect(page.locator('.home-gate-err')).toContainText('isn’t right');
  expect(await snapshots(page)).toBe(0);
  await shot(page, 'gate-wrong');

  await page.locator('.home-gate input').fill(CODE);
  await page.locator('.home-gate button[type=submit]').click();
  await expect.poll(() => snapshots(page), { timeout: 60_000 }).toBeGreaterThan(2);
  expect(await page.evaluate(() => localStorage.getItem('access-code'))).toBe(CODE);

  // A reload plays at once: the code is remembered on this device.
  await page.goto(`http://127.0.0.1:5173/?quality=low&play&server=${encodeURIComponent(url)}`);
  await expect.poll(() => snapshots(page), { timeout: 60_000 }).toBeGreaterThan(2);
  expect(errors).toEqual([]);
});

test('a changed code sends the player back to the prompt instead of into the game', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('access-code', 'stale-code'));
  await page.goto(`http://127.0.0.1:5173/?quality=low&play&server=${encodeURIComponent(url)}`);
  await expect(page.locator('.home-gate')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.home-notice')).toContainText('invite-only');
  expect(await page.evaluate(() => localStorage.getItem('access-code'))).toBeNull();
});

test('/preview shows the lobby with Coming soon, offers the music, and never connects', async ({ page }) => {
  const sockets: string[] = [];
  const requests: string[] = [];
  page.on('websocket', (ws) => { if (ws.url().includes('/ws')) sockets.push(ws.url()); });
  page.on('request', (r) => requests.push(r.url()));
  await page.goto(`http://127.0.0.1:5173/preview?quality=low&server=${encodeURIComponent(url)}`);
  const play = page.locator('.home-play');
  await expect(play).toHaveText('Coming soon');
  await expect(play).toBeDisabled();
  await expect(page.locator('.home-modes')).toBeHidden();
  await expect(page.locator('.home-side')).toBeHidden();
  // Headless Chrome blocks autoplay, as a phone does: the prompt shows, and a tap starts the music.
  await expect(page.locator('.home-listen')).toBeVisible({ timeout: 20_000 });
  await shot(page, 'preview');
  await page.waitForTimeout(1500);
  expect(sockets).toEqual([]);
  expect(requests.filter((r) => r.includes('/api/rooms'))).toEqual([]);
});
