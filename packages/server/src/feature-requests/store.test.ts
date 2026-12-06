import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { PostgresStore } from '../accounts/postgres-store';
import { MemoryStore, type Store } from '../accounts/store';

/**
 * The feature-request contract over both stores. The Postgres run needs TEST_DATABASE_URL (a throwaway database), as
 * in accounts/store.test.ts.
 */
const pgUrl = process.env.TEST_DATABASE_URL;
const stores: [string, () => Promise<Store>][] = [['memory', async () => new MemoryStore()]];
if (pgUrl) stores.push(['postgres', () => PostgresStore.connect(pgUrl)]);
const opened: Store[] = [];
afterAll(async () => { await Promise.all(opened.map((s) => s.close())); });

describe.each(stores)('%s feature-request store', (_name, open) => {
  const fresh = async () => {
    const store = await open();
    opened.push(store);
    const account = async () => (await store.accountForGoogle(`dev:${randomUUID()}`, 1_800_000_000_000)).id;
    return { store, fr: store.featureRequests(), account };
  };

  it('creates requests with increasing numbers and lists them newest first, by account and status', async () => {
    const { fr, account } = await fresh();
    const a = await account();
    const b = await account();
    const one = await fr.create({ accountId: a, title: 'One', body: 'First request body', location: '', now: 1_800_000_000_000 });
    const two = await fr.create({ accountId: a, title: 'Two', body: 'Second <b>request</b>', location: 'Pier', now: 1_800_000_001_000 });
    await fr.create({ accountId: b, title: 'Three', body: 'Third request body', location: '', now: 1_800_000_002_000 });
    expect(two.number).toBeGreaterThan(one.number);
    expect(one).toMatchObject({ accountId: a, status: 'submitted', triage: null, free: false, prNumber: null });
    expect((await fr.list({ accountId: a })).map((r) => r.title)).toEqual(['Two', 'One']);
    expect((await fr.get(two.id))?.body).toBe('Second <b>request</b>');
    expect(await fr.get(randomUUID())).toBeNull();
    expect(await fr.get('not-a-uuid')).toBeNull();
    expect(await fr.countSubmitted(a, 1_800_000_000_500)).toBe(1);
    expect(await fr.countOpen(a)).toBe(2);
    const mine = await fr.list({ accountId: b, statuses: ['submitted'] });
    expect(mine).toHaveLength(1);
    expect(await fr.list({ accountId: b, statuses: ['review'] })).toHaveLength(0);
  });

  it('updates only from the expected state and logs each change', async () => {
    const { fr, account } = await fresh();
    const a = await account();
    const r = await fr.create({ accountId: a, title: 'One', body: 'Body text here', location: '', now: 1_800_000_000_000 });
    const triage = { verdict: 'ok' as const, reasons: ['fine'], title: 'One', spec: 'Spec', tier: 'small' as const, riskNotes: [], publicTitle: '', publicSummary: '', model: 'fake', costCents: 2 };
    const moved = await fr.update(r.id, 'submitted', { status: 'review', triage, spec: 'Spec', tier: 'small', priceCents: 500 }, { actor: 'triage', note: 'ok', at: 1_800_000_000_100 });
    expect(moved).toMatchObject({ status: 'review', triage, spec: 'Spec', tier: 'small', priceCents: 500, updatedAt: 1_800_000_000_100 });
    expect(await fr.update(r.id, 'submitted', { status: 'rejected' }, { actor: 'x', note: '', at: 1 })).toBeNull();
    const approved = await fr.update(r.id, 'review', { status: 'queued', free: true, approvedAt: 1_800_000_000_200, approvedBy: a }, { actor: a, note: 'approved', at: 1_800_000_000_200 });
    expect(approved).toMatchObject({ status: 'queued', free: true, approvedAt: 1_800_000_000_200 });
    // A note with no status change.
    expect(await fr.update(r.id, 'queued', {}, { actor: 'system', note: 'hello', at: 1_800_000_000_300 })).toMatchObject({ status: 'queued' });
    // Spend is summed over every request in the database, which a reused test database shares: compare the change.
    const spentBefore = await fr.buildSpendSince(1_800_000_000_000);
    await fr.update(r.id, 'queued', { status: 'building', buildRun: 'run-1', buildStartedAt: 1_800_000_000_400 }, { actor: 'builds', note: '', at: 1_800_000_000_400 });
    await fr.update(r.id, 'building', { status: 'built', buildCostCents: 250, prNumber: 12 }, { actor: 'builds', note: '', at: 1_800_000_000_500 });
    expect((await fr.buildSpendSince(1_800_000_000_000)) - spentBefore).toBe(250);
    expect(await fr.countFreeApproved(a, 1_800_000_000_000)).toBe(1);
    expect(await fr.countFreeApproved(a, 1_800_000_000_201)).toBe(0);
    const events = await fr.events(r.id);
    expect(events.map((e) => [e.from, e.to])).toEqual([[null, 'submitted'], ['submitted', 'review'], ['review', 'queued'], ['queued', 'queued'], ['queued', 'building'], ['building', 'built']]);
    expect(events[3]).toMatchObject({ actor: 'system', note: 'hello', at: 1_800_000_000_300 });
    await fr.update(r.id, 'built', { status: 'rejected' }, null);
    expect(await fr.history(a)).toEqual({ requests: 1, rejected: 1 });
  });

  it('stores payments, compares and sets their status, sums spend and claims webhook events once', async () => {
    const { fr, account } = await fresh();
    const a = await account();
    const r = await fr.create({ accountId: a, title: 'One', body: 'Body text here', location: '', now: 1_800_000_000_000 });
    const session = `cs_${randomUUID()}`;
    const p = await fr.createPayment({ requestId: r.id, accountId: a, provider: 'fake', sessionId: null, amountCents: 1500, currency: 'usd', status: 'open', termsVersion: 'v1', createdAt: 1_800_000_000_000 });
    expect(p).toMatchObject({ status: 'open', sessionId: null, paidAt: null });
    await fr.updatePayment(p.id, 'open', { sessionId: session });
    expect((await fr.paymentBySession(session))?.id).toBe(p.id);
    expect(await fr.updatePayment(p.id, 'paid', { status: 'refunded' })).toBeNull();
    await fr.updatePayment(p.id, 'open', { status: 'paid', paidAt: 1_800_000_000_100, paymentIntent: 'pi_1' });
    expect(await fr.spentSince(a, 1_800_000_000_000)).toBe(1500);
    expect(await fr.spentSince(a, 1_800_000_000_200)).toBe(0);
    expect((await fr.paymentsFor(r.id))[0]).toMatchObject({ status: 'paid', paymentIntent: 'pi_1', amountCents: 1500 });
    const evt = `evt_${randomUUID()}`;
    expect(await fr.claimWebhookEvent(evt, 1)).toBe(true);
    expect(await fr.claimWebhookEvent(evt, 2)).toBe(false);
    // A shared test database keeps earlier runs' 'pi_1': give this one an intent of its own.
    const intent = `pi_${randomUUID()}`;
    await fr.updatePayment(p.id, 'paid', { paymentIntent: intent });
    expect(await fr.paymentByIntent(intent)).toMatchObject({ id: p.id, status: 'paid' });
    expect(await fr.paymentByIntent(`pi_${randomUUID()}`)).toBeNull();
    // Released after a failed delivery: the retry claims it again.
    await fr.releaseWebhookEvent(evt);
    expect(await fr.claimWebhookEvent(evt, 3)).toBe(true);
  });

  it('keeps requests and payments when the account is deleted, without the link', async () => {
    const { store, fr, account } = await fresh();
    const a = await account();
    const r = await fr.create({ accountId: a, title: 'One', body: 'Body text here', location: '', now: 1_800_000_000_000 });
    await fr.createPayment({ requestId: r.id, accountId: a, provider: 'fake', sessionId: null, amountCents: 500, currency: 'usd', status: 'open', termsVersion: 'v1', createdAt: 1 });
    await store.deleteAccount(a);
    expect((await fr.get(r.id))?.accountId).toBeNull();
    expect((await fr.paymentsFor(r.id))[0]?.accountId).toBeNull();
  });

  it('keeps votes and reports: one per account, cached count, open-vote budget, board fields', async () => {
    const { store, fr, account } = await fresh();
    const [a, b, c] = [await account(), await account(), await account()];
    const r = await fr.create({ accountId: a, title: 'One', body: 'Body text here', location: '', now: 1_800_000_000_000 });
    const other = await fr.create({ accountId: a, title: 'Two', body: 'Body text here', location: '', now: 1_800_000_000_000 });
    const opened = await fr.update(r.id, 'submitted', { status: 'voting', publicTitle: 'Pub', publicSummary: 'Public summary', votingOpenedAt: 1_800_000_000_100, votingClosesAt: 1_800_000_900_000 }, { actor: 'triage', note: '', at: 1_800_000_000_100 });
    expect(opened).toMatchObject({ status: 'voting', publicTitle: 'Pub', publicSummary: 'Public summary', votingOpenedAt: 1_800_000_000_100, votingClosesAt: 1_800_000_900_000, voteCount: 0 });
    // On the board it doesn't count as open; 'Two' (submitted) does.
    expect(await fr.countOpen(a)).toBe(1);
    expect(await fr.castVote({ requestId: r.id, accountId: b, now: 1_800_000_000_200, ipHash: 'h1', installId: 'i1' })).toBe(true);
    expect(await fr.castVote({ requestId: r.id, accountId: b, now: 1_800_000_000_300, ipHash: 'h1', installId: 'i1' })).toBe(false);
    expect(await fr.castVote({ requestId: r.id, accountId: c, now: 1_800_000_000_400, ipHash: null, installId: null })).toBe(true);
    expect(await fr.castVote({ requestId: other.id, accountId: b, now: 1_800_000_000_500, ipHash: null, installId: null })).toBe(true);
    expect(await fr.castVote({ requestId: randomUUID(), accountId: b, now: 1, ipHash: null, installId: null })).toBe(false);
    expect((await fr.get(r.id))?.voteCount).toBe(2);
    expect((await fr.votesFor(r.id)).map((v) => [v.accountId, v.ipHash, v.installId, v.voidedAt])).toEqual([[b, 'h1', 'i1', null], [c, null, null, null]]);
    expect((await fr.votedBy(b)).sort()).toEqual([r.id, other.id].sort());
    expect(await fr.openVotes(b)).toBe(2);
    // A closed request gives its votes back.
    await fr.update(other.id, 'submitted', { status: 'rejected' }, null);
    expect(await fr.openVotes(b)).toBe(1);
    expect(await fr.removeVote(r.id, b)).toBe(true);
    expect(await fr.removeVote(r.id, b)).toBe(false);
    expect((await fr.get(r.id))?.voteCount).toBe(1);
    expect(await fr.report(r.id, b, 'spam', 1_800_000_000_600)).toBe(true);
    expect(await fr.report(r.id, b, 'other', 1_800_000_000_700)).toBe(false);
    expect(await fr.reportCount(r.id)).toBe(1);
    expect(await fr.reportedBy(b)).toEqual([r.id]);
    // Deleting a voter takes its vote and the count with it.
    await store.deleteAccount(c);
    expect((await fr.get(r.id))?.voteCount).toBe(0);
    expect(await fr.votesFor(r.id)).toEqual([]);
  });

  it('lists reports and voids votes by request and by account, recounting', async () => {
    const { fr, account } = await fresh();
    const [a, b, c] = [await account(), await account(), await account()];
    const one = await fr.create({ accountId: a, title: 'One', body: 'Body text here', location: '', now: 1_800_000_000_000 });
    const two = await fr.create({ accountId: a, title: 'Two', body: 'Body text here', location: '', now: 1_800_000_000_000 });
    await fr.update(one.id, 'submitted', { status: 'voting' }, null);
    await fr.update(two.id, 'submitted', { status: 'voting' }, null);
    for (const who of [a, b, c]) await fr.castVote({ requestId: one.id, accountId: who, now: 1_800_000_000_000, ipHash: 'h', installId: null });
    await fr.castVote({ requestId: two.id, accountId: c, now: 1_800_000_000_000, ipHash: null, installId: null });
    await fr.report(one.id, b, 'spam', 1_800_000_000_200);
    await fr.report(one.id, a, 'offensive', 1_800_000_000_100);
    expect((await fr.reportsFor(one.id)).map((r) => [r.accountId, r.reason, r.at])).toEqual([[a, 'offensive', 1_800_000_000_100], [b, 'spam', 1_800_000_000_200]]);
    expect(await fr.voidVotes(one.id, [a, b, b, 'not-a-uuid'], 'owner', 1_800_000_001_000)).toBe(2);
    expect(await fr.voidVotes(one.id, [a], 'owner', 1_800_000_001_000)).toBe(0);
    expect((await fr.get(one.id))!.voteCount).toBe(1);
    expect((await fr.votesFor(one.id)).find((v) => v.accountId === a)).toMatchObject({ voidedAt: 1_800_000_001_000, voidedBy: 'owner' });
    expect(await fr.castVote({ requestId: one.id, accountId: a, now: 1_800_000_002_000, ipHash: null, installId: null })).toBe(false);
    expect((await fr.voidAccountVotes(c, 'system', 1_800_000_003_000)).sort()).toEqual([one.id, two.id].sort());
    expect((await fr.get(one.id))!.voteCount).toBe(0);
    expect((await fr.get(two.id))!.voteCount).toBe(0);
    expect(await fr.voidAccountVotes(c, 'system', 1_800_000_003_000)).toEqual([]);
  });

  it('keeps preview fields and one thumb per account', async () => {
    const { store, fr, account } = await fresh();
    const [a, b] = [await account(), await account()];
    const r = await fr.create({ accountId: a, title: 'One', body: 'Body text here', location: '', now: 1_800_000_000_000 });
    expect(r).toMatchObject({ previewUrl: null, previewAt: null });
    expect(await fr.update(r.id, 'submitted', { previewUrl: 'https://preview.example', previewAt: 1_800_000_000_100 }, null)).toMatchObject({ previewUrl: 'https://preview.example', previewAt: 1_800_000_000_100 });
    await fr.setReaction(r.id, a, true, 1);
    await fr.setReaction(r.id, b, true, 1);
    await fr.setReaction(r.id, b, false, 2);
    expect(await fr.reactions(r.id)).toEqual({ up: 1, down: 1 });
    expect(await fr.reactionOf(r.id, b)).toBe(false);
    await fr.setReaction(r.id, a, null, 3);
    expect(await fr.reactionOf(r.id, a)).toBeNull();
    expect(await fr.reactions(r.id)).toEqual({ up: 0, down: 1 });
    await fr.setReaction(randomUUID(), a, true, 4);
    await store.deleteAccount(b);
    expect(await fr.reactions(r.id)).toEqual({ up: 0, down: 0 });
  });

  it('keeps pledges: create, find by session and intent, compare-and-set, released when the account goes', async () => {
    const { store, fr, account } = await fresh();
    const [a, b] = [await account(), await account()];
    const r = await fr.create({ accountId: a, title: 'One', body: 'Body text here', location: '', now: 1_800_000_000_000 });
    const p = await fr.createPledge({ requestId: r.id, accountId: a, provider: 'fake', amountCents: 300, currency: 'usd', termsVersion: 'v1', now: 1_800_000_000_000 });
    expect(p).toMatchObject({ status: 'setup', amountCents: 300, sessionId: null, customerId: null, retryUntil: null, chargedAt: null });
    const session = `cs_${randomUUID()}`;
    expect(await fr.updatePledge(p.id, 'setup', { sessionId: session }, 1_800_000_000_100)).toMatchObject({ sessionId: session, updatedAt: 1_800_000_000_100 });
    expect((await fr.pledgeBySession(session))?.id).toBe(p.id);
    expect(await fr.updatePledge(p.id, 'active', { status: 'charged' }, 1)).toBeNull();
    const intent = `pi_${randomUUID()}`;
    await fr.updatePledge(p.id, 'setup', { status: 'failed', paymentIntent: intent, failReason: 'Declined', retryUntil: 1_800_000_900_000 }, 2);
    expect(await fr.pledgeByIntent(intent)).toMatchObject({ id: p.id, status: 'failed', failReason: 'Declined', retryUntil: 1_800_000_900_000 });
    const q = await fr.createPledge({ requestId: r.id, accountId: b, provider: 'fake', amountCents: 200, currency: 'usd', termsVersion: 'v1', now: 1_800_000_000_500 });
    await fr.updatePledge(q.id, 'setup', { status: 'active' }, 3);
    expect((await fr.pledgesFor(r.id)).map((x) => x.id)).toEqual([p.id, q.id]);
    expect((await fr.pledgesBy(b)).map((x) => x.id)).toEqual([q.id]);
    await store.deleteAccount(b);
    expect(await fr.pledge(q.id)).toMatchObject({ accountId: null, status: 'released' });
    expect(await fr.pledge(randomUUID())).toBeNull();
  });

  it('keeps an inbox per account: newest first, unread count, read up to an id, gone with the account', async () => {
    const { store, fr, account } = await fresh();
    const a = await account();
    const b = await account();
    const r = await fr.create({ accountId: a, title: 'One', body: 'Body text here', location: '', now: 1_800_000_000_000 });
    await fr.addInbox([]);
    await fr.addInbox([{ accountId: a, requestId: r.id, kind: 'on_board', at: 1 }, { accountId: b, requestId: r.id, kind: 'on_board', at: 1 }]);
    await fr.addInbox([{ accountId: a, requestId: r.id, kind: 'building', at: 2 }]);
    const rows = await fr.inbox(a, 50);
    expect(rows.map((e) => e.kind)).toEqual(['building', 'on_board']);
    expect(rows[0]).toMatchObject({ accountId: a, requestId: r.id, at: 2, readAt: null });
    expect(await fr.inbox(a, 1)).toHaveLength(1);
    expect(await fr.unreadInbox(a)).toBe(2);
    await fr.markInboxRead(a, rows[1]!.id, 5);
    expect(await fr.unreadInbox(a)).toBe(1);
    expect((await fr.inbox(a, 50))[1]!.readAt).toBe(5);
    await fr.markInboxRead(a, null, 6);
    expect(await fr.unreadInbox(a)).toBe(0);
    expect(await fr.unreadInbox(b)).toBe(1);
    await store.deleteAccount(b);
    expect(await fr.inbox(b, 50)).toEqual([]);
  });

  it('keeps the automatic queue fields and owner settings', async () => {
    const { store, fr, account } = await fresh();
    const a = await account();
    const r = await fr.create({ accountId: a, title: 'One', body: 'Body text here', location: '', now: 1_800_000_000_000 });
    expect(r).toMatchObject({ funding: null, thresholdMetAt: null, vetoUntil: null, auto: false, specCheck: null });
    const specCheck = { verdict: 'pass' as const, reasons: ['ok'], model: 'fake', costCents: 1 };
    const moved = await fr.update(r.id, 'submitted', { status: 'pending_veto', funding: 'community', thresholdMetAt: 1_800_000_000_100, vetoUntil: 1_800_086_400_100, auto: true, specCheck }, null);
    expect(moved).toMatchObject({ funding: 'community', thresholdMetAt: 1_800_000_000_100, vetoUntil: 1_800_086_400_100, auto: true, specCheck });
    const key = `test_${randomUUID()}`;
    expect(await fr.setting(key)).toBeNull();
    await fr.setSetting(key, true);
    expect(await fr.setting(key)).toBe(true);
    await fr.setSetting(key, { paused: false });
    expect(await fr.setting(key)).toEqual({ paused: false });
    // Active players: saved since, with enough play time and old enough.
    // A shared test database keeps earlier runs' rows, so each query compares with its own baseline.
    const count = (since: number, minSeconds: number) => store.activePlayers(since, minSeconds, 1_800_000_000_000);
    const before = await Promise.all([count(1_800_000_000_000, 3600), count(1_800_000_000_000, 9000), count(1_800_000_001_000, 3600)]);
    await store.saveProgress(a, { cash: 0, kills: 0, deaths: 0, secondsPlayed: 7200, unlocks: [], version: 0 }, 1_800_000_000_500);
    expect(await count(1_800_000_000_000, 3600)).toBe(before[0]! + 1);
    expect(await count(1_800_000_000_000, 9000)).toBe(before[1]);
    expect(await count(1_800_000_001_000, 3600)).toBe(before[2]);
  });
});
