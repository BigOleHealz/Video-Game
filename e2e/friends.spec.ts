import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { expect as baseExpect, test, type Browser, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// Friends (O3) with two real players: sign up, send and accept a request, see each other in the menu and in a room,
// invite from in game to a friend on the home screen (dismissed) and to one in another room, whose toast moves them
// straight into ours. A server of its own with dev sign-in, nothing in the world but the players.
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
    env: { ...process.env, PORT: String(port), TRAFFIC: '0', PEDS: '0', POLICE: '0', MARINE: '0', DOGS: '0', MAX_ROOMS: '2', AUTH_DEV_SECRET: 'e2e-dev-secret-not-for-production' },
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

const shots = process.env.FRIENDS_SHOTS;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const roomOf = (page: Page) => page.evaluate(() => (window as unknown as { __game?: { room: string; snapshots: number } }).__game);
const inRoom = async (page: Page): Promise<string> => {
  await expect.poll(async () => (await roomOf(page))?.snapshots ?? 0, { timeout: 90_000 }).toBeGreaterThan(2);
  return (await roomOf(page))!.room;
};

/** A player of their own (own storage, so their own sign-in), signed up under `name`, on the home screen. */
async function player(browser: Browser, name: string): Promise<Page> {
  const context = await browser.newContext({ viewport: { width: 520, height: 900 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => { throw e; });
  await page.goto(`http://127.0.0.1:5173/?quality=low&webgl&server=${encodeURIComponent(url)}`);
  await page.locator('.acct-dev').click();
  await page.locator('.acct-name').fill(name);
  await page.locator('.acct-form button').click();
  await expect(page.locator('.acct-username')).toHaveText(name);
  return page;
}

test('friends: request and accept, presence, join a friend, invite in game and on the home screen', async ({ browser }) => {
  test.setTimeout(360_000);
  const ana = await player(browser, 'Ana_Friends');
  const bo = await player(browser, 'Bo_Friends');

  // Ana asks Bo by name (any case). Bo accepts from the Requests list.
  await expect(ana.locator('.fr-empty')).toHaveText('No friends yet. Add someone by their username.');
  await ana.locator('.fr-name').fill('bo_friends');
  await ana.locator('.fr-add button').click();
  await expect(ana.locator('.fr-msg')).toHaveText('Request sent to bo_friends.');
  await expect(ana.locator('[data-sent="Bo_Friends"]')).toBeVisible();
  await expect(bo.locator('[data-request="Ana_Friends"]')).toBeVisible({ timeout: 20_000 });
  await shot(bo, '1-request');
  await bo.locator('[data-request="Ana_Friends"] .fr-go').click();
  await expect(bo.locator('[data-friend="Ana_Friends"] small')).toHaveText('In the menu');

  // Ana plays: Bo sees which room, with Join, and the room list says Ana is there.
  await ana.locator('.home-play').click();
  const anaRoom = await inRoom(ana);
  await expect(bo.locator('[data-friend="Ana_Friends"] small')).toContainText('Bay 1 · Free Roam · 1/10', { timeout: 20_000 });
  await expect(bo.locator('[data-friend="Ana_Friends"] .fr-go')).toHaveText('Join');
  await expect(bo.locator(`.home-row[data-room="${anaRoom}"] .home-here`)).toHaveText('Ana_Friends is here', { timeout: 10_000 });
  await expect(bo.locator('.home-online')).toHaveText('1 online');
  await shot(bo, '2-friend-playing');

  // Ana invites Bo from the in-game Friends list; Bo's home screen shows it with Join. Dismissed, it stays gone.
  await ana.locator('.rb button[aria-label="Leave to menu"]').click();
  await ana.locator('.sm-row[data-setting="friends"]').click();
  const boRow = ana.locator('.fg-menu [data-friend="Bo_Friends"]');
  await expect(boRow.locator('small')).toHaveText('In the menu', { timeout: 20_000 });
  await boRow.locator('.fr-go', { hasText: 'Invite' }).click();
  await expect(ana.locator('.fg-menu .fr-msg')).toContainText('Invited Bo_Friends');
  const invite = bo.locator('.fr-invite[data-from="Ana_Friends"]');
  await expect(invite).toBeVisible({ timeout: 20_000 });
  await expect(invite.locator('.fr-go')).toBeEnabled();
  await shot(bo, '3-invite-home');
  await invite.locator('.fr-x').click();
  await expect(invite).toHaveCount(0);
  await bo.reload();
  await expect(bo.locator('[data-friend="Ana_Friends"]')).toBeVisible();
  await expect(bo.locator('.fr-invite')).toHaveCount(0);

  // Bo opens a room of their own. Ana invites again; Bo's in-game toast takes them straight to Ana's room.
  await bo.locator('.home-new').click();
  const boRoom = await inRoom(bo);
  expect(boRoom).not.toBe(anaRoom);
  await expect(boRow.locator('small')).toContainText('Bay 2', { timeout: 20_000 });
  await shot(ana, '4-invite-in-game');
  await boRow.locator('.fr-go', { hasText: 'Invite' }).click();
  const toast = bo.locator('.fg-toast');
  await expect(toast).toBeVisible({ timeout: 25_000 });
  await expect(toast).toContainText('Ana_Friends invited you');
  await shot(bo, '5-invite-toast');
  await toast.locator('.fg-join').click();
  await expect.poll(async () => (await roomOf(bo))?.room, { timeout: 90_000 }).toBe(anaRoom);
  await expect(boRow.locator('small')).toHaveText('In your room', { timeout: 20_000 });

  // Remove and block from the ⋯ menu: Ana's list empties, and Bo can't ask again.
  await ana.locator('.fg-menu [data-friend="Bo_Friends"] .fr-more').click();
  await ana.locator('.fg-menu .fr-danger').click();
  await expect(ana.locator('.fg-menu .fr-msg')).toContainText('Blocked Bo_Friends');
  await expect(ana.locator('.fg-menu .fr-toggle')).toHaveText('Show blocked (1)');
});
