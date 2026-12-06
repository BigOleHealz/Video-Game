import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Role } from '@game/shared';
import { AccountError } from '../accounts/errors';
import { MemoryStore, type Account } from '../accounts/store';
import { alertPayload, validWebhookUrl, WebhookAlerts, type OwnerAlert, type OwnerAlerts } from './alerts';
import { FakeBuildRunner } from './builds';
import { FakePayments } from './payments';
import { FeatureRequestService, type FrConfig } from './service';
import { FakeSpecCheck } from './spec-check';
import { FakeTriage } from './triage';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const SECRET_WORDS = 'zebra-marmalade-77';
const REQUEST = { title: 'Fishing pier', body: `A pier on Harbor Key where you can fish with a rod. ${SECRET_WORDS}`, location: '' };

/** The inbox and owner alerts (docs/FEATURE-REQUESTS.md, Part 2, FR8). */
function setup(config: Partial<FrConfig> = {}) {
  let now = Date.UTC(2026, 11, 6, 12);
  const store = new MemoryStore();
  const sent: OwnerAlert[] = [];
  const alerts: OwnerAlerts = { send: (a) => void sent.push(a), idle: async () => {} };
  const fr = new FeatureRequestService({
    store: store.featureRequests(),
    accounts: { account: (id) => store.account(id), progress: (id) => store.progress(id), activePlayers: (a, b, c) => store.activePlayers(a, b, c) },
    triage: new FakeTriage(),
    specCheck: new FakeSpecCheck(),
    payments: new FakePayments(),
    builds: new FakeBuildRunner(5),
    alerts,
    config: { board: true, autoBuild: true, communityBudgetCents: 2000, voteFloor: 2, minBoardHours: 0, burstMinutes: 0, ...config },
    now: () => now,
    log: () => {},
  });
  const account = async (role: Role = 'player'): Promise<Account> => {
    const a = await store.accountForGoogle(`dev:${randomUUID()}`, now - 30 * DAY);
    await store.setUsername(a.id, `p${randomUUID().slice(0, 8)}`, now);
    if (role !== 'player') await store.setRole(a.id, role, 'test', now);
    await store.saveProgress(a.id, { cash: 0, kills: 0, deaths: 0, secondsPlayed: 5 * 3600, unlocks: [], version: 0 }, now);
    return (await store.account(a.id))!;
  };
  return { fr, store, sent, account, advance: (ms: number) => { now += ms; } };
}

const kinds = async (fr: FeatureRequestService, a: Account) => (await fr.inbox(a)).items.map((i) => i.kind);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('inbox', () => {
  it('tells the requester and every voter as a request goes from the board to shipped', async () => {
    const { fr, sent, account, advance } = setup();
    const owner = await account('owner');
    const author = await account();
    const [v1, v2] = [await account(), await account()];
    const { id } = await fr.submit(author, REQUEST);
    await fr.idle();
    expect(await kinds(fr, author)).toEqual(['on_board']);
    expect((await fr.inbox(author)).items[0]!.text).toBe('Your request #1 “Fishing pier” is on the feature board. Players can vote for it now.');
    await fr.vote(v1, id, { ip: '', installId: null });
    await fr.vote(v2, id, { ip: '', installId: null });
    await fr.idle();
    expect(await kinds(fr, v1)).toEqual(['threshold_met']);
    expect(sent.map((a) => a.kind)).toEqual(['veto_window']);
    advance(25 * HOUR);
    await fr.sweep();
    await fr.idle();
    await wait(30);
    await fr.idle();
    expect(await kinds(fr, v2)).toEqual(['ready', 'building', 'threshold_met']);
    expect(sent.map((a) => a.kind)).toEqual(['veto_window', 'built']);
    await fr.ship(owner, id);
    await fr.idle();
    expect(await kinds(fr, author)).toEqual(['shipped', 'ready', 'building', 'threshold_met', 'on_board']);
    // Others see the public title, never the player's words; nobody gets a message twice.
    const voterInbox = await fr.inbox(v1);
    expect(JSON.stringify(voterInbox)).not.toContain(SECRET_WORDS.slice(0, 0) || 'zebra-marmalade');
    expect(voterInbox.items[0]!.text).toBe('#1 “Fishing pier” is live in the game.');
    expect(voterInbox.unread).toBe(4);
    expect((await fr.inbox(owner)).items).toEqual([]);
  });

  it('gives the owner’s veto reason to voters, and marks messages read', async () => {
    const { fr, account } = setup();
    const owner = await account('owner');
    const author = await account();
    const voter = await account();
    const { id } = await fr.submit(author, REQUEST);
    await fr.idle();
    await fr.vote(voter, id, { ip: '', installId: null });
    await fr.vote(await account(), id, { ip: '', installId: null });
    await fr.idle();
    await fr.veto(owner, id, 'Clashes with the fishing update');
    await fr.idle();
    const inbox = await fr.inbox(voter);
    expect(inbox.items[0]!.text).toBe('#1 “Fishing pier” was stopped by the owner: Clashes with the fishing update. Anyone who paid is refunded.');
    expect(inbox.unread).toBe(2);
    expect(await fr.markInboxRead(voter, inbox.items[1]!.id)).toEqual({ unread: 1 });
    expect(await fr.markInboxRead(voter, undefined)).toEqual({ unread: 0 });
    expect((await fr.inbox(voter)).items.every((i) => i.read)).toBe(true);
    await expect(fr.markInboxRead(voter, 'x')).rejects.toBeInstanceOf(AccountError);
  });

  it('tells the requester when voting closes or the owner rejects it', async () => {
    const { fr, account, advance } = setup({ autoBuild: false });
    const owner = await account('owner');
    const a = await account();
    const one = await fr.submit(a, REQUEST);
    const two = await fr.submit(a, { ...REQUEST, title: 'Bait shop' });
    await fr.idle();
    await fr.reject(owner, two.id, 'We have one planned');
    advance(61 * DAY);
    await fr.sweep();
    await fr.idle();
    const texts = (await fr.inbox(a)).items.map((i) => i.text);
    expect(texts).toContain('Your request #1 “Fishing pier” closed with 0 votes. You can send it again.');
    expect(texts).toContain('Your request #2 “Bait shop” wasn’t accepted: We have one planned');
    void one;
  });

  it('alerts the owner once a month when a winner waits on the community budget', async () => {
    const { fr, sent, account } = setup({ communityBudgetCents: 100 });
    const author = await account();
    const { id } = await fr.submit(author, REQUEST);
    await fr.idle();
    for (let i = 0; i < 3; i++) await fr.vote(await account(), id, { ip: '', installId: null });
    await fr.sweep();
    await fr.idle();
    expect(sent.filter((a) => a.kind === 'budget')).toHaveLength(1);
  });
});

describe('owner webhook', () => {
  it('carries only the number, public title and what happened', () => {
    const body = alertPayload({ kind: 'veto_window', number: 12, publicTitle: 'A fishing\npier @everyone' }, 'https://game.example/admin.html');
    expect(body.content).toBe('Feature request #12 “A fishing pier  everyone” entered the veto window. https://game.example/admin.html');
    expect(body.text).toBe(body.content);
    expect(Object.keys(body).sort()).toEqual(['content', 'text']);
  });

  it('posts in the background, retries server errors, gives up on client errors, and needs https', async () => {
    expect(validWebhookUrl('https://discord.com/api/webhooks/1/x')).toBe(true);
    expect(validWebhookUrl('http://example.com')).toBe(false);
    expect(() => new WebhookAlerts({ url: 'http://example.com' })).toThrow();
    const calls: string[] = [];
    const statuses = [500, 502, 204];
    const hook = new WebhookAlerts({ url: 'https://hooks.example/x', retryMs: 1, fetch: (async (_url: string, init: RequestInit) => { calls.push(String(init.body)); return new Response(null, { status: statuses.shift() ?? 204 }); }) as typeof fetch });
    hook.send({ kind: 'built', number: 3, publicTitle: 'Pier' });
    await hook.idle();
    expect(calls).toHaveLength(3);
    expect(JSON.parse(calls[0]!)).toEqual({ content: 'Feature request #3 “Pier” is built and ready for your review.', text: 'Feature request #3 “Pier” is built and ready for your review.' });
    const logs: string[] = [];
    const bad = new WebhookAlerts({ url: 'https://hooks.example/x', retryMs: 1, log: (m) => logs.push(m), fetch: (async () => { calls.push('x'); return new Response(null, { status: 404 }); }) as unknown as typeof fetch });
    bad.send({ kind: 'held', number: 4, publicTitle: null });
    await bad.idle();
    expect(calls).toHaveLength(4);
    expect(logs).toEqual(['owner alert webhook failed after retries']);
  });
});
