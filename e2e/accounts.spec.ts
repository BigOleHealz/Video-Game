import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { expect as baseExpect, test, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// Accounts (O2) through the real home screen and game: sign in, pick a username, play under it, come back signed in,
// and delete the account. A server of its own with dev sign-in (AUTH_DEV_SECRET stands in for Google: the same tickets,
// sessions, usernames and saves, minus Google's button), on a free port, no traffic, pedestrians or police.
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
    env: { ...process.env, PORT: String(port), TRAFFIC: '0', PEDS: '0', POLICE: '0', MARINE: '0', STARTING_CASH: '750', AUTH_DEV_SECRET: 'e2e-dev-secret-not-for-production' },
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
const shots = process.env.ACCOUNT_SHOTS;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };

test('signs in, picks a username, plays under it, stays signed in, and deletes the account', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const home = `http://127.0.0.1:5173/?quality=low&server=${encodeURIComponent(url)}`;
  await page.goto(home);

  // A guest can play at once; the account box offers sign-in (Google's own button in production, a plain one here).
  const panel = page.locator('.acct');
  await expect(panel).toHaveAttribute('data-state', 'guest');
  await expect(page.locator('.acct-dev')).toBeVisible();
  await expect(page.locator('.home-play')).toBeEnabled();
  await shot(page, '1-guest');

  // Signed in without a username: Play waits for one.
  await page.locator('.acct-dev').click();
  await expect(panel).toHaveAttribute('data-state', 'name');
  await expect(page.locator('.home-play')).toBeDisabled();
  await page.locator('.acct-name').fill('Admin');
  await expect(page.locator('.acct-msg')).toHaveText('That name is reserved');
  await page.locator('.acct-name').fill('Bay_Runner');
  await expect(page.locator('.acct-msg')).toHaveText('Bay_Runner is free');
  await shot(page, '2-pick-name');
  await page.locator('.acct-form button').click();
  await expect(panel).toHaveAttribute('data-state', 'signed');
  await expect(page.locator('.acct-username')).toHaveText('Bay_Runner');
  await expect(page.locator('.acct-cash')).toHaveText('$0');
  await expect(page.locator('.home-play')).toBeEnabled();
  await shot(page, '3-signed-in');

  // In the game under that name (the join ticket said who we are).
  await page.locator('.home-play').click();
  await expect.poll(() => snapshots(page), { timeout: 90_000 }).toBeGreaterThan(2);
  await expect(page.locator('.rb span')).toContainText('Bay_Runner');
  await page.waitForTimeout(1500);
  await shot(page, '4-in-game');
  const health = await (await fetch(`${url}/healthz`)).json() as { accounts: number };
  expect(health.accounts).toBe(1);

  // Back to the menu: the starting cash the new account got is saved now. Then a reload: still signed in.
  await page.locator('.rb button[aria-label="Leave to menu"]').click();
  await page.locator('.sm-leave').click();
  await expect(panel).toHaveAttribute('data-state', 'signed');
  await expect(page.locator('.acct-cash')).toHaveText('$750');
  await page.reload();
  await expect(page.locator('.acct-username')).toHaveText('Bay_Runner');
  await expect(page.locator('.acct-cash')).toHaveText('$750');
  await shot(page, '5-saved-cash');

  // Delete: it takes typing the username, then the account is gone and we're a guest again.
  await page.locator('.acct-links button', { hasText: 'Delete account' }).click();
  await page.locator('.acct-confirm').fill('wrong');
  await page.locator('.acct-danger').click();
  await expect(page.locator('.acct-msg')).toContainText('Type your username');
  await page.locator('.acct-confirm').fill('Bay_Runner');
  await shot(page, '6-delete');
  await page.locator('.acct-danger').click();
  await expect(panel).toHaveAttribute('data-state', 'guest');
  await expect(page.locator('.acct-msg')).toContainText('deleted');

  // The privacy policy and terms are linked from the home screen.
  await expect(page.locator('.home-legal a[href="/privacy.html"]')).toBeVisible();
  const privacy = await page.request.get('http://127.0.0.1:5173/privacy.html');
  expect(await privacy.text()).toContain('Delete account');
  expect(errors).toEqual([]);
});

test('sign out everywhere ends the session on another device too', async ({ page, browser }) => {
  test.setTimeout(120_000);
  const home = `http://127.0.0.1:5173/?quality=low&server=${encodeURIComponent(url)}`;
  await page.goto(home);
  const panel = page.locator('.acct');
  await page.locator('.acct-dev').click();
  await page.locator('.acct-name').fill('Two_Devices');
  await expect(page.locator('.acct-msg')).toHaveText('Two_Devices is free');
  await page.locator('.acct-form button').click();
  await expect(panel).toHaveAttribute('data-state', 'signed');

  // The same account signed in on a second device: copy its saved session.
  const storage = await page.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(localStorage))));
  const other = await browser.newContext();
  await other.addInitScript((saved) => { for (const [k, v] of Object.entries(JSON.parse(saved) as Record<string, string>)) localStorage.setItem(k, v); }, storage);
  const second = await other.newPage();
  await second.goto(home);
  await expect(second.locator('.acct-username')).toHaveText('Two_Devices');

  await page.locator('.acct-everywhere').click();
  await expect(panel).toHaveAttribute('data-state', 'guest');
  await expect(page.locator('.acct-msg')).toContainText('every device');
  await shot(page, '7-signed-out-everywhere');

  // The other device's session no longer works.
  await second.reload();
  await expect(second.locator('.acct')).toHaveAttribute('data-state', 'guest');
  await other.close();
});
