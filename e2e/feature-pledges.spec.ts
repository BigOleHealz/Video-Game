import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { expect as baseExpect, test, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// Pledges (docs/FEATURE-REQUESTS.md, Part 2, FR10) with fake payments, through the real home screen and owner page: two
// players pledge toward a board request on the fake card-saving checkout until it reaches its goal, a vote wins it, it
// waits out a short veto window and builds with the fake runner, and when the owner ships it both pledges are charged.
// A server of its own with every outside service faked.
let server: ChildProcess | undefined;
let url = '';

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === 'object' && address ? address.port : 0));
    });
  });

const CONFIG = { voteMinPlaySeconds: 0, voteMinAccountDays: 0, voteFloor: 1, voteSharePct: 0, minBoardHours: 0, vetoHours: 0.003, communityBudgetCents: 0, sweepMs: 1000, freshAccountDays: 0, burstMinutes: 0 };

test.beforeAll(async () => {
  const port = await freePort();
  url = `http://127.0.0.1:${port}`;
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: {
      ...process.env, PORT: String(port), TRAFFIC: '0', PEDS: '0', POLICE: '0', MARINE: '0', AUTH_DEV_SECRET: 'e2e-dev-secret-not-for-production',
      FEATURE_REQUESTS: '1', FR_BOARD: '1', FR_AUTO_BUILD: '1', FR_TRIAGE: 'fake', FR_SPEC_CHECK: 'fake', FR_FAKE_PAYMENTS: '1', FR_FAKE_BUILDS: '1', FR_FAKE_BUILD_MS: '1500', FR_PLEDGES: '1',
      FR_CONFIG: JSON.stringify(CONFIG),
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

async function token(name: string, owner = false): Promise<string> {
  const { token: t } = (await (await fetch(`${url}/api/dev/sign-in`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ owner }) })).json()) as { token: string };
  await fetch(`${url}/api/username`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` }, body: JSON.stringify({ username: name }) });
  return t;
}

async function submit(t: string, title: string): Promise<string> {
  const res = await fetch(`${url}/api/fr`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${t}` }, body: JSON.stringify({ title, body: `A ${title.toLowerCase()} on Harbor Key that every player in the room can use.` }) });
  return ((await res.json()) as { id: string }).id;
}

async function signedIn(page: Page, home: string, t: string): Promise<void> {
  await page.goto(home);
  await page.evaluate((x) => localStorage.setItem('session-token', x), t);
  await page.goto(home);
}

test.use({ viewport: { width: 960, height: 900 } });

/** Saves a card on the fake checkout from the pledge form and comes back to the board. */
async function pledge(page: Page, home: string, id: string, dollars: number, name: string): Promise<void> {
  const item = page.locator(`.frb-item[data-id="${id}"]`);
  await item.locator('.frb-pledge-open').click();
  await item.locator('.frb-pledge-form input[type=number]').fill(String(dollars));
  await expect(item.locator('.frb-pledge-save')).toBeDisabled();
  await item.locator('.frb-pledge-form input[type=checkbox]').check();
  await shot(page, `pledge-form-${name}`);
  await item.locator('.frb-pledge-save').click();
  await page.waitForURL(/\/api\/fr\/dev\/checkout/);
  await expect(page.locator('button.pay')).toHaveText(`Save card for a $${dollars}.00 pledge`);
  const returned = page.waitForEvent('framenavigated', { predicate: (f) => f === page.mainFrame() && /127\.0\.0\.1:5173\/\?board=/.test(f.url()) });
  await page.locator('button.pay').click();
  expect(new URL((await returned).url()).searchParams.get('board')).toBe(id);
  // The return lands on the plain home URL (this test's server is picked by ?server=), so open the board again.
  await page.goto(home);
  await page.locator('.acct-board').click();
}

test('two players pledge to the goal, it wins and builds, and both are charged when it ships', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const home = `http://127.0.0.1:5173/?quality=low&server=${encodeURIComponent(url)}`;
  const pierId = await submit(await token('Pier_Fan'), 'Fishing pier');

  // A backer on a phone pledges $3 of the $5 price.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const backer = await phone.newPage();
  backer.on('pageerror', (e) => errors.push(e.message));
  await signedIn(backer, home, await token('Reel_Deal'));
  await backer.locator('.acct-board').click();
  const pier = backer.locator(`.frb-item[data-id="${pierId}"]`);
  await expect(pier.locator('.frb-pledge')).toContainText('$0 of $5 pledged');
  await pledge(backer, home, pierId, 3, 'phone');
  await expect(pier.locator('.frb-pledge')).toContainText('$3 of $5 pledged');
  await expect(pier.locator('.frb-pledge-mine')).toContainText('You pledged $3. You’re charged only if it ships.');
  await expect(pier.locator('.frb-unpledge')).toBeVisible();
  await shot(backer, 'pledge-phone-pledged');

  // A second player covers the rest and votes: pledges at the goal fund it, the vote wins it.
  await signedIn(page, home, await token('Big_Spender'));
  await page.locator('.acct-board').click();
  await pledge(page, home, pierId, 2, 'desktop');
  const item = page.locator(`.frb-item[data-id="${pierId}"]`);
  await expect(item.locator('.frb-pledge')).toContainText('$5 of $5 pledged');
  await item.locator('.frb-vote').click();

  // It waits out the short veto window and builds.
  const ownerToken = await token('The_Owner', true);
  await expect.poll(async () => {
    const list = (await (await fetch(`${url}/api/fr/admin`, { headers: { authorization: `Bearer ${ownerToken}` } })).json()) as { requests: { id: string; status: string; funding: string | null }[] };
    const r = list.requests.find((x) => x.id === pierId);
    return r ? `${r.status}/${r.funding}` : '';
  }, { timeout: 45_000, intervals: [1000] }).toBe('built/pledge');

  // The owner ships it: both cards are charged.
  const shipped = await fetch(`${url}/api/fr/admin/${pierId}/ship`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${ownerToken}` }, body: '{}' });
  expect(shipped.status).toBe(200);
  const ownerContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const owner = await ownerContext.newPage();
  owner.on('pageerror', (e) => errors.push(e.message));
  await signedIn(owner, home, ownerToken);
  await owner.goto(`http://127.0.0.1:5173/admin.html?server=${encodeURIComponent(url)}`);
  await owner.locator('.adm-bar button', { hasText: 'All' }).click();
  await expect(owner.locator(`.adm-card[data-id="${pierId}"] .adm-pledges`)).toHaveText('pledged $5 of $5 · charged $5');
  await shot(owner, 'pledge-admin-charged');

  await backer.reload();
  await backer.locator('.acct-board').click();
  await backer.locator('.frb-tabs button[data-sort=shipped]').click();
  await expect(backer.locator(`.frb-item[data-id="${pierId}"] .frb-pledge-mine`)).toContainText('You pledged $3: charged. Thanks for backing it.');
  await expect(backer.locator('.acct-inbox')).toHaveText(/Inbox \(\d+\)/);
  await shot(backer, 'pledge-phone-charged');

  await phone.close();
  await ownerContext.close();
  expect(errors).toEqual([]);
});
