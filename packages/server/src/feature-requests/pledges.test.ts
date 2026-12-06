import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { MemoryStore, type Account } from '../accounts/store';
import type { OwnerAlert, OwnerAlerts } from './alerts';
import { FakeBuildRunner } from './builds';
import { FakePayments } from './payments';
import { FeatureRequestService, type FrConfig } from './service';
import { FakeSpecCheck } from './spec-check';
import { FakeTriage } from './triage';

const DAY = 86_400_000;
const REQUEST = { title: 'Fishing pier', body: 'A pier on Harbor Key where you can fish with a rod and sell the catch.', location: 'Harbor Key beach' };
const CTX = { returnTo: 'http://localhost:5173', serverBase: 'http://localhost:8787' };

/** Pledges (docs/FEATURE-REQUESTS.md, Part 2, FR10) with the fake provider: saved cards, charged only at ship. */
function setup(config: Partial<FrConfig> = {}) {
  let now = Date.UTC(2026, 11, 6, 12);
  const store = new MemoryStore();
  const payments = new FakePayments();
  const sent: OwnerAlert[] = [];
  const alerts: OwnerAlerts = { send: (a) => void sent.push(a), idle: async () => {} };
  const fr = new FeatureRequestService({
    store: store.featureRequests(),
    accounts: { account: (id) => store.account(id), progress: (id) => store.progress(id), activePlayers: (a, b, c) => store.activePlayers(a, b, c) },
    triage: new FakeTriage(),
    specCheck: new FakeSpecCheck(),
    payments,
    builds: new FakeBuildRunner(1),
    alerts,
    // Small tier price $5. Votes: one wins (no velocity checks), no wait on the board, no veto window to speak of.
    config: { board: true, pledges: true, autoBuild: true, voteFloor: 1, voteSharePct: 0, minBoardHours: 0, vetoHours: 0, burstMinutes: 0, freshAccountDays: 0, communityBudgetCents: 0, ...config },
    now: () => now,
    log: () => {},
  });
  const account = async (opts: { owner?: boolean } = {}): Promise<Account> => {
    const a = await store.accountForGoogle(`dev:${randomUUID()}`, now - 30 * DAY);
    await store.setUsername(a.id, `p${randomUUID().slice(0, 8)}`, now);
    if (opts.owner) await store.setRole(a.id, 'owner', 'test', now);
    await store.saveProgress(a.id, { cash: 0, kills: 0, deaths: 0, secondsPlayed: 5 * 3600, unlocks: [], version: 0 }, now);
    return (await store.account(a.id))!;
  };
  const onBoard = async () => {
    const r = await fr.submit(await account(), REQUEST);
    await fr.idle();
    return r.id;
  };
  /** Pledges and saves the card on the fake checkout. */
  const pledge = async (who: Account, id: string, amountCents: number) => {
    const { url } = await fr.pledge(who, id, { amountCents, acceptTerms: true }, CTX);
    const session = new URL(url).searchParams.get('session')!;
    expect(payments.sessions.get(session)?.kind).toBe('setup');
    await fr.applyPaymentEvent({ id: `evt_${session}`, type: 'pledge_saved', sessionId: session, customerId: 'cus_1', paymentMethod: 'pm_1' });
    await fr.idle();
    return session;
  };
  const settle = async () => {
    for (let i = 0; i < 5; i++) {
      await fr.idle();
      now += 1000;
      await fr.sweep();
      await new Promise((r) => setTimeout(r, 5));
    }
    await fr.idle();
  };
  const get = async (id: string) => (await store.featureRequests().get(id))!;
  const pledges = async (id: string) => store.featureRequests().pledgesFor(id);
  return { fr, store, payments, sent, account, onBoard, pledge, settle, get, pledges, advance: (ms: number) => { now += ms; } };
}

describe('pledge accounting', () => {
  it('shows the goal and what is pledged, checks the amount, terms and spending limit, one pledge per player', async () => {
    const t = setup({ autoBuild: false, spendCap30dCents: 600 });
    const id = await t.onBoard();
    const a = await t.account();
    const board = async (who: Account | null) => (await t.fr.board(who, 'top')).items.find((i) => i.id === id)!.pledges;
    expect(await board(null)).toMatchObject({ goalCents: 500, pledgedCents: 0, backers: 0, open: true, minCents: 300, maxCents: 500, mine: null });
    await expect(t.fr.pledge(a, id, { amountCents: 200, acceptTerms: true }, CTX)).rejects.toMatchObject({ status: 400 });
    await expect(t.fr.pledge(a, id, { amountCents: 600, acceptTerms: true }, CTX)).rejects.toMatchObject({ status: 400 });
    await expect(t.fr.pledge(a, id, { amountCents: 300, acceptTerms: false }, CTX)).rejects.toMatchObject({ status: 400 });
    // An unfinished checkout doesn't count toward the goal.
    await t.fr.pledge(a, id, { amountCents: 300, acceptTerms: true }, CTX);
    expect(await board(a)).toMatchObject({ pledgedCents: 0, mine: { amountCents: 300, status: 'setup' } });
    await t.pledge(a, id, 300);
    expect(await board(a)).toMatchObject({ pledgedCents: 300, backers: 1, maxCents: 200, minCents: 200, mine: { amountCents: 300, status: 'active' } });
    await expect(t.fr.pledge(a, id, { amountCents: 200, acceptTerms: true }, CTX)).rejects.toMatchObject({ status: 409 });
    // The 30-day limit counts open pledges: $3 out, $6 limit, so a $2 pledge elsewhere is fine and $4 isn't.
    const other = await t.onBoard();
    await expect(t.fr.pledge(a, other, { amountCents: 400, acceptTerms: true }, CTX)).rejects.toMatchObject({ status: 429 });
    expect((await t.pledges(id)).filter((p) => p.status === 'released')).toHaveLength(1);
  });

  it('is off unless FR_PLEDGES is on and the provider can take them', async () => {
    const t = setup({ pledges: false });
    const id = await t.onBoard();
    expect((await t.fr.board(null, 'top')).items[0]!.pledges).toBeNull();
    await expect(t.fr.pledge(await t.account(), id, { amountCents: 300, acceptTerms: true }, CTX)).rejects.toMatchObject({ status: 404 });
  });
});

describe('ship charges, other endings release', () => {
  it('two pledgers reach the goal; it wins, builds, ships, and both are charged', async () => {
    const t = setup();
    const id = await t.onBoard();
    const [a, b] = [await t.account(), await t.account()];
    await t.pledge(a, id, 300);
    await t.pledge(b, id, 200);
    // Pledges at the goal fund it (no community budget here); a vote wins it.
    await t.fr.vote(b, id, { ip: '', installId: null });
    await t.settle();
    const r = await t.get(id);
    expect(r.funding).toBe('pledge');
    expect(r.status).toBe('built');
    expect(t.payments.charges).toEqual([]);
    const owner = await t.account({ owner: true });
    await t.fr.ship(owner, id);
    await t.fr.idle();
    expect((await t.pledges(id)).map((p) => p.status)).toEqual(['charged', 'charged']);
    expect(t.payments.charges).toHaveLength(2);
    expect((await t.fr.inbox(a)).items.map((i) => i.kind)).toContain('pledge_charged');
    expect((await t.fr.adminList(owner)).requests.find((x) => x.id === id)!.pledges).toMatchObject({ chargedCents: 500, failedCents: 0 });
  });

  it('a declined card gets a retry link for 7 days, is charged once saved again, and a big shortfall alerts the owner', async () => {
    const t = setup();
    const id = await t.onBoard();
    const [a, b] = [await t.account(), await t.account()];
    await t.pledge(a, id, 300);
    await t.pledge(b, id, 200);
    await t.fr.vote(a, id, { ip: '', installId: null });
    await t.settle();
    const bPledge = (await t.pledges(id)).find((p) => p.accountId === b.id)!;
    t.payments.decline.add(bPledge.id);
    await t.fr.ship(await t.account({ owner: true }), id);
    await t.fr.idle();
    const failed = (await t.store.featureRequests().pledge(bPledge.id))!;
    expect(failed).toMatchObject({ status: 'failed', failReason: 'Your card was declined.' });
    expect(failed.retryUntil).toBeGreaterThan(Date.UTC(2026, 11, 13));
    expect((await t.fr.inbox(b)).items[0]).toMatchObject({ kind: 'pledge_failed' });
    expect((await t.fr.inbox(b)).items[0]!.text).toMatch(/declined\. Update your card from the feature board within 7 days/);
    // $2 of $5 declined is past the 10 % allowance.
    expect(t.sent.map((x) => x.kind)).toContain('shortfall');
    // The player saves a new card: charged straight away.
    await expect(t.fr.retryPledge(a, bPledge.id, CTX)).rejects.toMatchObject({ status: 404 });
    const { url } = await t.fr.retryPledge(b, bPledge.id, CTX);
    const session = new URL(url).searchParams.get('session')!;
    await t.fr.applyPaymentEvent({ id: `evt_retry_${session}`, type: 'pledge_saved', sessionId: session, customerId: 'cus_2', paymentMethod: 'pm_2' });
    await t.fr.idle();
    expect((await t.store.featureRequests().pledge(bPledge.id))!.status).toBe('charged');
    // Past the retry window, no retry.
    const c = await t.account();
    const id2 = await t.onBoard();
    await t.pledge(c, id2, 500);
    await t.fr.vote(c, id2, { ip: '', installId: null });
    await t.settle();
    const cPledge = (await t.pledges(id2))[0]!;
    t.payments.decline.add(cPledge.id);
    await t.fr.ship(await t.account({ owner: true }), id2);
    await t.fr.idle();
    t.advance(8 * DAY);
    await expect(t.fr.retryPledge(c, cPledge.id, CTX)).rejects.toMatchObject({ status: 409 });
  });

  it('releases pledges, never charging, when voting closes, the owner vetoes or rejects, or the build fails', async () => {
    // Closed: the voting window runs out.
    const t = setup({ autoBuild: false, votingDays: 1 });
    const id = await t.onBoard();
    const a = await t.account();
    await t.pledge(a, id, 300);
    t.advance(2 * DAY);
    await t.fr.sweep();
    await t.fr.idle();
    expect((await t.pledges(id)).map((p) => p.status)).toEqual(['released']);
    expect((await t.fr.inbox(a)).items.map((i) => i.kind)).toContain('pledge_released');
    // Rejected by the owner from the board.
    const id2 = await t.onBoard();
    await t.pledge(a, id2, 300);
    await t.fr.reject(await t.account({ owner: true }), id2, 'Not for this game');
    expect((await t.pledges(id2)).map((p) => p.status)).toEqual(['released']);
    // Vetoed in its window.
    const v = setup({ vetoHours: 24 });
    const id3 = await v.onBoard();
    const b = await v.account();
    await v.pledge(b, id3, 500);
    await v.fr.vote(b, id3, { ip: '', installId: null });
    await v.fr.idle();
    expect((await v.get(id3)).status).toBe('pending_veto');
    await v.fr.veto(await v.account({ owner: true }), id3, 'Too big for now');
    expect((await v.pledges(id3)).map((p) => p.status)).toEqual(['released']);
    expect(v.payments.charges).toEqual([]);
  });

  it('lets a player withdraw while it is on the board, but not once it won', async () => {
    const t = setup({ vetoHours: 24 });
    const id = await t.onBoard();
    const [a, b] = [await t.account(), await t.account()];
    await t.pledge(a, id, 300);
    expect(await t.fr.unpledge(a, id)).toEqual({ released: true });
    await expect(t.fr.unpledge(a, id)).rejects.toMatchObject({ status: 409 });
    await t.pledge(b, id, 500);
    await t.fr.vote(b, id, { ip: '', installId: null });
    await t.fr.idle();
    expect((await t.get(id)).status).toBe('pending_veto');
    await expect(t.fr.unpledge(b, id)).rejects.toMatchObject({ status: 409 });
  });

  it('webhook events are applied once, and a ban releases the account’s pledges', async () => {
    const t = setup({ autoBuild: false });
    const id = await t.onBoard();
    const a = await t.account();
    const { url } = await t.fr.pledge(a, id, { amountCents: 300, acceptTerms: true }, CTX);
    const session = new URL(url).searchParams.get('session')!;
    const saved = { id: 'evt_same', type: 'pledge_saved' as const, sessionId: session, customerId: 'cus', paymentMethod: 'pm' };
    await t.fr.applyPaymentEvent(saved);
    await t.fr.unpledge(a, id);
    // A replay of the same event doesn't bring the withdrawn pledge back.
    await t.fr.applyPaymentEvent(saved);
    expect((await t.pledges(id)).map((p) => p.status)).toEqual(['released']);
    await t.pledge(a, id, 300);
    expect(await t.fr.voidAccountVotes(a.id, 'system', 'banned')).toBe(0);
    expect((await t.pledges(id)).map((p) => p.status)).toEqual(['released', 'released']);
  });
});
