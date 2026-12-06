import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { expect as baseExpect, test, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// Automatic builds from community votes (docs/FEATURE-REQUESTS.md, Part 2, FR7) through the real home screen and owner
// page: a request on the board wins its vote, waits out a (shortened) owner veto window, builds with the fake runner and
// shows up built for the owner; a second request is sponsored by another player on the fake checkout, enters the veto
// window and the owner vetoes it, which refunds the sponsor. A server of its own with every outside service faked.
let server: ChildProcess | undefined;
let url = '';

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === 'object' && address ? address.port : 0));
    });
  });

const CONFIG = { voteMinPlaySeconds: 0, voteMinAccountDays: 0, voteFloor: 1, voteSharePct: 0, minBoardHours: 0, vetoHours: 0.003, communityBudgetCents: 1000, sweepMs: 1000, freshAccountDays: 0, burstMinutes: 0 };

test.beforeAll(async () => {
  const port = await freePort();
  url = `http://127.0.0.1:${port}`;
  server = spawn('pnpm', ['--filter', '@game/server', 'exec', 'tsx', 'src/main.ts'], {
    env: {
      ...process.env, PORT: String(port), TRAFFIC: '0', PEDS: '0', POLICE: '0', MARINE: '0', AUTH_DEV_SECRET: 'e2e-dev-secret-not-for-production',
      FEATURE_REQUESTS: '1', FR_BOARD: '1', FR_AUTO_BUILD: '1', FR_TRIAGE: 'fake', FR_SPEC_CHECK: 'fake', FR_FAKE_PAYMENTS: '1', FR_FAKE_BUILDS: '1', FR_FAKE_BUILD_MS: '1500', FR_PREVIEW_URL: 'https://preview.example.test',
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

test('a winning request builds after the veto window; a sponsored one is vetoed and refunded', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const home = `http://127.0.0.1:5173/?quality=low&server=${encodeURIComponent(url)}`;
  const author = await token('Pier_Fan');
  const pierId = await submit(author, 'Fishing pier');
  const kioskId = await submit(author, 'Bait kiosk');

  // A voter on a phone: the board says one vote builds it; voting wins, and it moves to Building with the veto countdown.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const voter = await phone.newPage();
  voter.on('pageerror', (e) => errors.push(e.message));
  await signedIn(voter, home, await token('Reel_Deal'));
  await voter.locator('.acct-board').click();
  const pier = voter.locator(`.frb-item[data-id="${pierId}"]`);
  await expect(pier).toContainText('0 of 1 vote to build');
  await expect(pier.locator('.frb-sponsor-open')).toHaveText('Sponsor $5');
  await shot(voter, 'auto-phone-board');
  await pier.locator('.frb-vote').click();
  await voter.locator('.frb-tabs button[data-sort=building]').click();
  const building = voter.locator(`.frb-item[data-id="${pierId}"]`);
  await expect(building).toHaveAttribute('data-status', /pending_veto|queued|building|built/);

  // Another player sponsors the kiosk on the fake checkout.
  await signedIn(page, home, await token('Big_Spender'));
  await page.locator('.acct-board').click();
  const kiosk = page.locator(`.frb-item[data-id="${kioskId}"]`);
  await kiosk.locator('.frb-sponsor-open').click();
  await expect(kiosk.locator('.frb-pay')).toBeDisabled();
  await kiosk.locator('.frb-sponsor input[type=checkbox]').check();
  await shot(page, 'auto-sponsor');
  await kiosk.locator('.frb-pay').click();
  await page.waitForURL(/\/api\/fr\/dev\/checkout/);
  const returned = page.waitForEvent('framenavigated', { predicate: (f) => f === page.mainFrame() && /127\.0\.0\.1:5173\/\?board=/.test(f.url()) });
  await page.locator('button.pay').click();
  const back = new URL((await returned).url()).searchParams.get('board');
  expect(back).toBe(kioskId);

  // The owner vetoes the sponsored kiosk inside its window (it has to be quick: the window is about 11 s here).
  const ownerContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const owner = await ownerContext.newPage();
  owner.on('pageerror', (e) => errors.push(e.message));
  const ownerToken = await token('The_Owner', true);
  const veto = await fetch(`${url}/api/fr/admin/${kioskId}/veto`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${ownerToken}` }, body: JSON.stringify({ reason: 'We already have a bait shop planned' }) });
  expect(veto.status).toBe(200);
  expect(((await veto.json()) as { payment: { status: string } }).payment.status).toBe('refunded');

  // The pier waits out the window, builds, and reaches the owner as an automatic build.
  await signedIn(owner, home, ownerToken);
  await owner.goto(`http://127.0.0.1:5173/admin.html?server=${encodeURIComponent(url)}`);
  await expect(owner.locator('.adm-auto')).toContainText('Automatic builds are on.');
  await expect.poll(async () => {
    await owner.reload();
    await owner.locator('.adm-bar button', { hasText: 'Built' }).click();
    return owner.locator(`.adm-card[data-id="${pierId}"]`).count();
  }, { timeout: 45_000, intervals: [2000] }).toBe(1);
  const card = owner.locator(`.adm-card[data-id="${pierId}"]`);
  await expect(card).toContainText('automatic build');
  await expect(card).toContainText('community budget');
  await expect(card).toContainText('Spec check (fake): pass');
  await expect(card).toContainText('PR #');
  await shot(owner, 'auto-admin-built');
  // FR9: the built pier is on the shared preview: the owner sees it, and the voter can try it and give a thumb.
  await expect(card.locator('.adm-preview')).toContainText('👍 0 · 👎 0');
  await voter.locator('.frb-tabs button[data-sort=new]').click();
  await voter.locator('.frb-tabs button[data-sort=building]').click();
  const tryIt = building.locator('.frb-try');
  await expect(tryIt).toHaveAttribute('href', 'https://preview.example.test');
  await expect(tryIt).toHaveAttribute('target', '_blank');
  await building.locator('.frb-up').click();
  await expect(building.locator('.frb-up')).toHaveAttribute('aria-pressed', 'true');
  await expect(building.locator('.frb-up')).toHaveText('👍 1');
  await shot(voter, 'preview-phone');
  await owner.reload();
  await owner.locator('.adm-bar button', { hasText: 'Built' }).click();
  await expect(card.locator('.adm-preview')).toContainText('👍 1 · 👎 0');
  await owner.locator('.adm-bar button', { hasText: 'All' }).click();
  await expect(owner.locator(`.adm-card[data-id="${kioskId}"]`)).toContainText('payment refunded');

  // Pausing from the owner page is stored and shown.
  await owner.locator('.adm-pause').click();
  await expect(owner.locator('.adm-auto')).toContainText('Automatic builds are PAUSED.');
  await owner.locator('.adm-pause').click();
  await expect(owner.locator('.adm-auto')).toContainText('Automatic builds are on.');

  // The voter sees it under Building as built.
  await voter.locator('.frb-tabs button[data-sort=top]').click();
  await voter.locator('.frb-tabs button[data-sort=building]').click();
  await expect(voter.locator(`.frb-item[data-id="${pierId}"]`)).toHaveAttribute('data-status', 'built');
  await shot(voter, 'auto-phone-built');

  await phone.close();
  await ownerContext.close();
  expect(errors).toEqual([]);
});
