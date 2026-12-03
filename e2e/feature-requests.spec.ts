import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { expect as baseExpect, test, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// Player feature requests (docs/FEATURE-REQUESTS.md) through the real home screen and owner page: a player sends a
// request, the owner approves it with a price, the player pays on the fake checkout, the fake build runs, the owner ships
// it. A server of its own with dev sign-in and every feature-request service faked (triage, payments, builds), on a free
// port, with no world traffic: the whole test stays on the home screen.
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
    env: {
      ...process.env, PORT: String(port), TRAFFIC: '0', PEDS: '0', POLICE: '0', MARINE: '0', AUTH_DEV_SECRET: 'e2e-dev-secret-not-for-production',
      FEATURE_REQUESTS: '1', FR_TRIAGE: 'fake', FR_FAKE_PAYMENTS: '1', FR_FAKE_BUILDS: '1', FR_FAKE_BUILD_MS: '1500',
    },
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

const shots = process.env.FR_SHOTS;
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };

test.use({ viewport: { width: 960, height: 900 } });

test('a player requests a feature, the owner approves it, the player pays, it builds and ships', async ({ page, browser }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const home = `http://127.0.0.1:5173/?quality=low&server=${encodeURIComponent(url)}`;
  await page.goto(home);

  // A signed-in player with a username gets the "Request a feature" link; a guest doesn't.
  await expect(page.locator('.acct')).toHaveAttribute('data-state', 'guest');
  await expect(page.locator('.acct-fr')).toHaveCount(0);
  await page.locator('.acct-dev').click();
  await page.locator('.acct-name').fill('Pier_Fan');
  await expect(page.locator('.acct-msg')).toHaveText('Pier_Fan is free');
  await page.locator('.acct-form button').click();
  await expect(page.locator('.acct')).toHaveAttribute('data-state', 'signed');
  await expect(page.locator('.acct-fr-admin')).toHaveCount(0);

  // The form: a player has no free requests, so it says requests are paid, priced after review.
  await page.locator('.acct-fr').click();
  const panel = page.locator('.frq');
  await expect(panel.locator('.frq-cost')).toHaveText('Paid requests cost $5 to $40, priced after review.');
  await expect(panel.locator('.frq-empty')).toBeVisible();
  await panel.locator('.frq-title').fill('A fishing pier on Harbor Key');
  await panel.locator('.frq-body').fill('A wooden pier off the Harbor Key beach where you can sit at the end and fish with a rod.');
  await panel.locator('.frq-where').fill('Harbor Key beach');
  await shot(page, 'fr-1-form');
  await panel.locator('.frq-send').click();
  await expect(panel.locator('.frq-msg.ok')).toContainText('Sent as #1');
  const item = panel.locator('.frq-item').first();
  await expect(item).toHaveAttribute('data-status', 'review');
  await expect(item).toContainText('The owner reviews every request.');

  // The owner (a second browser) reviews it on the owner page: the player's words, the triage, an editable spec.
  const ownerContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const owner = await ownerContext.newPage();
  owner.on('pageerror', (e) => errors.push(e.message));
  const signIn = await (await fetch(`${url}/api/dev/sign-in`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ owner: true }) })).json() as { token: string };
  await owner.goto(home);
  await owner.evaluate((t) => localStorage.setItem('session-token', t), signIn.token);
  await owner.goto(`http://127.0.0.1:5173/admin.html?server=${encodeURIComponent(url)}`);
  const card = owner.locator('.adm-card[data-id]').first();
  await expect(card).toContainText('#1 A fishing pier on Harbor Key');
  await expect(card.locator('.adm-raw')).toContainText('sit at the end and fish');
  await expect(card).toContainText('triage: ok');
  await expect(card).toContainText('Pier_Fan · player');
  await expect(card.locator('.adm-spec')).toHaveValue(/Acceptance:/);
  await card.locator('.adm-price').fill('7.5');
  await shot(owner, 'fr-2-admin-review');
  await card.locator('.adm-approve').click();
  await expect(owner.locator('.adm-card[data-id]')).toHaveCount(0);

  // The player sees the price and pays (it takes ticking the terms) on the fake checkout, which stands in for Stripe's.
  await expect(item).toHaveAttribute('data-status', 'awaiting_payment', { timeout: 20_000 });
  await expect(item).toContainText('Approved for $7.50');
  const pay = item.locator('.frq-pay');
  await expect(pay).toHaveText('Pay $7.50');
  await expect(pay).toBeDisabled();
  await item.locator('.frq-terms input').check();
  await shot(page, 'fr-3-pay');
  await pay.click();
  await page.waitForURL(/\/api\/fr\/dev\/checkout/);
  await expect(page.locator('body')).toContainText('$7.50');
  await shot(page, 'fr-4-checkout');
  const returned = page.waitForEvent('framenavigated', { predicate: (f) => f === page.mainFrame() && /127\.0\.0\.1:5173\/\?fr=/.test(f.url()) });
  await page.locator('button.pay').click();

  // Back on the game's own origin with ?fr=<id>. The dev client then talks to the shared e2e server, so go back to this
  // spec's server with the same ?fr: the panel opens on that request, and the webhook (not the redirect) marks it paid.
  const back = new URL((await returned).url()).searchParams.get('fr');
  expect(back).toBeTruthy();
  await page.goto(`${home}&fr=${back}`);
  await expect(page.locator('.frq')).toBeVisible();
  expect(new URL(page.url()).searchParams.get('fr')).toBeNull();
  const paid = page.locator(`.frq-item[data-id="${back}"]`);
  await expect(paid).toHaveAttribute('data-status', /queued|building|built/);
  // The fake build takes 1.5 s; the panel polls every 10 s.
  await expect(paid).toHaveAttribute('data-status', 'built', { timeout: 30_000 });
  await expect(paid).toContainText('The owner is checking it');

  // The owner ships it (after merging the PR the build opened).
  await owner.reload();
  await owner.locator('.adm-bar button', { hasText: 'Built' }).click();
  const built = owner.locator(`.adm-card[data-id="${back}"]`);
  await expect(built).toContainText('PR #');
  await expect(built).toContainText('payment paid');
  await shot(owner, 'fr-5-admin-built');
  await built.locator('.adm-ship').click();
  await expect(paid).toHaveAttribute('data-status', 'shipped', { timeout: 20_000 });
  await expect(paid).toContainText('Live in the game');
  await shot(page, 'fr-6-shipped');

  // The terms of sale the checkbox links to.
  const terms = await page.request.get('http://127.0.0.1:5173/terms-of-sale.html');
  expect(await terms.text()).toContain('Full refund, automatically');
  await ownerContext.close();
  expect(errors).toEqual([]);
});
