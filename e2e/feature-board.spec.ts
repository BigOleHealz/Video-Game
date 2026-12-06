import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { expect as baseExpect, test, type Page } from './fixtures';

const expect = baseExpect.configure({ timeout: 30_000 });

// The public feature-request board (docs/FEATURE-REQUESTS.md, Part 2, FR6) through the real home screen and owner page:
// a player sends a request, fake triage puts it on the board, a guest sees it but can't vote, a second player votes
// and takes it back, reports it, and the owner sees the votes and the voters. A server of its own with dev sign-in and
// the board on, vote eligibility rules set to zero (dev accounts are brand new and have never played), no world traffic.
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
      FEATURE_REQUESTS: '1', FR_BOARD: '1', FR_TRIAGE: 'fake', FR_FAKE_PAYMENTS: '1', FR_CONFIG: JSON.stringify({ voteMinPlaySeconds: 0, voteMinAccountDays: 0 }),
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

/** A signed-in dev account with a username, its token in the page's storage. */
async function signedIn(page: Page, home: string, name: string, owner = false): Promise<void> {
  const res = await fetch(`${url}/api/dev/sign-in`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ owner }) });
  const { token } = (await res.json()) as { token: string };
  await fetch(`${url}/api/username`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ username: name }) });
  await page.goto(home);
  await page.evaluate((t) => localStorage.setItem('session-token', t), token);
  await page.goto(home);
}

test.use({ viewport: { width: 960, height: 900 } });

test('a request goes on the board, guests see it, a player votes and reports, the owner sees the voters', async ({ page, browser }) => {
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const home = `http://127.0.0.1:5173/?quality=low&server=${encodeURIComponent(url)}`;

  // The author sends a request; fake triage says ok and small, so it goes straight on the board.
  await signedIn(page, home, 'Pier_Fan');
  await expect(page.locator('.acct')).toHaveAttribute('data-state', 'signed');
  await page.locator('.acct-fr').click();
  const panel = page.locator('.frq');
  await panel.locator('.frq-title').fill('A fishing pier on Harbor Key');
  await panel.locator('.frq-body').fill('A wooden pier off the Harbor Key beach where you can sit at the end and fish with a rod.');
  await panel.locator('.frq-send').click();
  const mine = panel.locator('.frq-item').first();
  await expect(mine).toHaveAttribute('data-status', 'voting', { timeout: 20_000 });
  await expect(mine).toContainText('On the feature board with 0 votes');
  await panel.locator('.frq-close').click();

  // A guest sees the board but is told to sign in to vote.
  const guestContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const guest = await guestContext.newPage();
  guest.on('pageerror', (e) => errors.push(e.message));
  await guest.goto(home);
  await expect(guest.locator('.acct')).toHaveAttribute('data-state', 'guest');
  await guest.locator('.acct-board').click();
  const guestBoard = guest.locator('.frb');
  await expect(guestBoard.locator('.frb-item')).toHaveCount(1);
  await expect(guestBoard.locator('.frb-note')).toHaveText('Sign in to vote');
  await expect(guestBoard.locator('.frb-vote')).toBeDisabled();
  await expect(guestBoard.locator('.frb-report-open')).toHaveCount(0);
  await shot(guest, 'board-phone-guest');

  // A second player votes, which the count and their vote budget show, and can take it back and vote again.
  const voterContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const voter = await voterContext.newPage();
  voter.on('pageerror', (e) => errors.push(e.message));
  await signedIn(voter, home, 'Reel_Deal');
  await voter.locator('.acct-board').click();
  const board = voter.locator('.frb');
  const item = board.locator('.frb-item').first();
  await expect(item).toContainText('A fishing pier on Harbor Key');
  await expect(board.locator('.frb-note')).toHaveText(/You have 10 of 10 votes left/);
  await item.locator('.frb-vote').click();
  await expect(item.locator('.frb-vote')).toHaveAttribute('aria-pressed', 'true');
  await expect(item.locator('.frb-vote b')).toHaveText('1');
  await expect(board.locator('.frb-note')).toHaveText(/You have 9 of 10 votes left/);
  await item.locator('.frb-vote').click();
  await expect(item.locator('.frb-vote b')).toHaveText('0');
  await item.locator('.frb-vote').click();
  await expect(item.locator('.frb-vote b')).toHaveText('1');
  await shot(voter, 'board-phone-voted');

  // Reporting takes a reason.
  await item.locator('.frb-report-open').click();
  await expect(item.locator('.frb-report button', { hasText: 'Send report' })).toBeDisabled();
  await item.locator('.frb-report select').selectOption('spam');
  await shot(voter, 'board-phone-report');
  await item.locator('.frb-report button', { hasText: 'Send report' }).click();
  await expect(item.locator('.frb-msg.ok')).toHaveText('Thanks. The owner will take a look.');
  await expect(item).toContainText('Reported');

  // The author's own view: a "Yours" tag and the vote.
  await page.locator('.acct-board').click();
  const authorItem = page.locator('.frb .frb-item').first();
  await expect(authorItem).toContainText('Yours');
  await expect(authorItem.locator('.frb-vote b')).toHaveText('1');
  await shot(page, 'board-desktop');
  await page.locator('.frb-tabs button[data-sort=shipped]').click();
  await expect(page.locator('.frb-empty')).toHaveText('Nothing shipped from the board yet.');

  // The author's inbox (FR8): an unread count on the account box, the message, and it opens their request.
  await page.goto(home);
  await expect(page.locator('.acct-inbox')).toHaveText('Inbox (1)');
  if (shots) await page.locator('.acct').screenshot({ path: `${shots}/inbox-link.png` });
  await page.locator('.acct-inbox').click();
  const inbox = page.locator('.fri');
  await expect(inbox.locator('.fri-item.new')).toContainText('is on the feature board. Players can vote for it now.');
  await shot(page, 'inbox-desktop');
  await expect(page.locator('.acct-inbox')).toHaveText('Inbox');
  await inbox.locator('.fri-item').first().click();
  await expect(page.locator('.frq .frq-item').first()).toHaveAttribute('data-status', 'voting');
  await page.locator('.frq-close').click();

  // The owner's page: a Board tab ranked by votes, with the count, a report, and who voted.
  const ownerContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const owner = await ownerContext.newPage();
  owner.on('pageerror', (e) => errors.push(e.message));
  await signedIn(owner, home, 'The_Owner', true);
  await owner.goto(`http://127.0.0.1:5173/admin.html?server=${encodeURIComponent(url)}`);
  await owner.locator('.adm-bar button', { hasText: 'Board' }).click();
  const card = owner.locator('.adm-card[data-id]').first();
  await expect(card.locator('.adm-votes')).toHaveText('1 vote');
  await expect(card).toContainText('1 report');
  await expect(card).toContainText('On the board as');
  await card.locator('.adm-voters summary').click();
  await expect(card.locator('.adm-voters li')).toHaveCount(1);
  await expect(card.locator('.adm-voters li')).toContainText('Reel_Deal');
  await shot(owner, 'board-admin');

  // FR11: two accounts vote from one browser install; the owner sees the cluster and voids it in one click.
  const requestId = await card.getAttribute('data-id');
  for (const name of ['Twin_One', 'Twin_Two']) {
    const res = await fetch(`${url}/api/dev/sign-in`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}) });
    const { token } = (await res.json()) as { token: string };
    await fetch(`${url}/api/username`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ username: name }) });
    const voted = await fetch(`${url}/api/fr/${requestId}/vote`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ installId: 'shared-install-01' }) });
    expect(voted.status).toBe(200);
  }
  await owner.reload();
  await owner.locator('.adm-bar button', { hasText: 'Board' }).click();
  await expect(card.locator('.adm-votes')).toHaveText('3 votes');
  await expect(card.locator('.adm-suspect')).toBeVisible();
  // Everyone here votes from 127.0.0.1, so the IP cluster shows too (3 accounts).
  await expect(card.locator('.adm-cluster')).toHaveCount(2);
  await expect(card.locator('.adm-cluster').first()).toContainText('3 accounts voted from one IP address');
  const cluster = card.locator('.adm-cluster', { hasText: 'browser install' });
  await expect(cluster).toContainText('2 accounts voted from one browser install');
  await shot(owner, 'board-admin-cluster');
  await cluster.locator('button').click();
  await expect(card.locator('.adm-votes')).toHaveText('1 vote');
  await expect(card.locator('.adm-cluster')).toHaveCount(0);
  await expect(card).toContainText(/Voided 2 votes \(install cluster/);

  // Hiding takes it off the board and back to review; the voter's board empties.
  await card.locator('.adm-hide').click();
  await owner.locator('.adm-bar button', { hasText: 'Review' }).click();
  await expect(owner.locator('.adm-card[data-id]')).toHaveCount(1);
  await expect(owner.locator('.adm-open-voting')).toBeVisible();
  await voter.locator('.frb-tabs button[data-sort=new]').click();
  await expect(board.locator('.frb-empty')).toContainText('No requests on the board yet');

  await guestContext.close();
  await voterContext.close();
  await ownerContext.close();
  expect(errors).toEqual([]);
});
