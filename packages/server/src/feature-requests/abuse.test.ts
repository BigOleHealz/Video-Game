import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AccountError } from '../accounts/errors';
import { MemoryStore, type Account } from '../accounts/store';
import type { OwnerAlert, OwnerAlerts } from './alerts';
import { FakeBuildRunner } from './builds';
import { FakePayments } from './payments';
import { FeatureRequestService, type FrConfig } from './service';
import { FakeSpecCheck } from './spec-check';
import { FakeTriage } from './triage';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const REQUEST = { title: 'Fishing pier', body: 'A pier on Harbor Key where you can fish with a rod and sell the catch.', location: 'Harbor Key beach' };

/** Anti-abuse (docs/FEATURE-REQUESTS.md, Part 2, FR11): velocity holds, clusters and voiding, report auto-hide. */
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
    hashSalt: 'salt',
    config: { board: true, autoBuild: true, communityBudgetCents: 5000, voteFloor: 4, voteSharePct: 0, minBoardHours: 0, ...config },
    now: () => now,
    log: () => {},
  });
  const account = async (ageDays = 30): Promise<Account> => {
    const a = await store.accountForGoogle(`dev:${randomUUID()}`, now - ageDays * DAY);
    await store.setUsername(a.id, `p${randomUUID().slice(0, 8)}`, now);
    await store.saveProgress(a.id, { cash: 0, kills: 0, deaths: 0, secondsPlayed: 5 * 3600, unlocks: [], version: 0 }, now);
    return (await store.account(a.id))!;
  };
  const onBoard = async () => {
    const r = await fr.submit(await account(), REQUEST);
    await fr.idle();
    return r.id;
  };
  /** One vote per spec entry, `gap` ms apart. */
  const votes = async (id: string, list: { ageDays?: number; ip?: string; installId?: string | null }[], gap = 2 * HOUR) => {
    const voters: Account[] = [];
    for (const v of list) {
      const a = await account(v.ageDays ?? 30);
      voters.push(a);
      await fr.vote(a, id, { ip: v.ip ?? '', installId: v.installId ?? null });
      await fr.idle();
      now += gap;
    }
    return voters;
  };
  const get = async (id: string) => (await store.featureRequests().get(id))!;
  return { fr, store, sent, account, onBoard, votes, get, advance: (ms: number) => { now += ms; } };
}

const ownerOf = async (t: ReturnType<typeof setup>) => {
  const o = await t.account();
  await t.store.setRole(o.id, 'owner', 'test', Date.now());
  return (await t.store.account(o.id))!;
};

describe('velocity hold', () => {
  it('holds a winner whose votes are mostly from accounts under 14 days old, and alerts the owner', async () => {
    const t = setup();
    const id = await t.onBoard();
    await t.votes(id, [{ ageDays: 8 }, { ageDays: 9 }, { ageDays: 10 }, { ageDays: 60 }]);
    const r = await t.get(id);
    expect(r.status).toBe('review');
    const events = await t.store.featureRequests().events(id);
    expect(events.at(-1)?.note).toBe('Won the vote (4) but held for suspicious votes: 3 of 4 votes are from accounts under 14 days old');
    expect(t.sent.map((a) => a.kind)).toContain('suspicious');
  });

  it('holds a winner that got most of its votes within an hour', async () => {
    const t = setup();
    const id = await t.onBoard();
    await t.votes(id, [{}], 3 * HOUR);
    await t.votes(id, [{}, {}, {}], 5 * 60_000);
    expect((await t.get(id)).status).toBe('review');
    const events = await t.store.featureRequests().events(id);
    expect(events.at(-1)?.note).toMatch(/3 of 4 votes came within 60 minutes/);
  });

  it('lets a winner with steady votes from older accounts through, and either check can be turned off', async () => {
    const t = setup();
    const id = await t.onBoard();
    await t.votes(id, [{ ageDays: 8 }, {}, {}, { ageDays: 9 }]);
    expect((await t.get(id)).status).toBe('pending_veto');
    const off = setup({ freshAccountDays: 0, burstMinutes: 0 });
    const id2 = await off.onBoard();
    await off.votes(id2, [{ ageDays: 8 }, { ageDays: 8 }, { ageDays: 8 }, { ageDays: 8 }], 1000);
    expect((await off.get(id2)).status).toBe('pending_veto');
  });

  it('shows the counts on the owner page', async () => {
    const t = setup({ voteFloor: 50 });
    const id = await t.onBoard();
    await t.votes(id, [{ ageDays: 8 }, {}], 60_000);
    const owner = await ownerOf(t);
    const view = (await t.fr.adminList(owner)).requests.find((r) => r.id === id)!;
    expect(view.suspicion).toMatchObject({ live: 2, fresh: 1, burst: 2, hold: '2 of 2 votes came within 60 minutes', clusters: [] });
  });
});

describe('clusters and voiding', () => {
  it('groups votes by hashed IP (3+) and install id (2+), never showing either', async () => {
    const t = setup({ voteFloor: 50 });
    const id = await t.onBoard();
    await t.votes(id, [{ ip: '1.2.3.4' }, { ip: '1.2.3.4' }, { ip: '1.2.3.4', installId: 'install-aaaaaaaa' }, { ip: '5.6.7.8', installId: 'install-aaaaaaaa' }, { ip: '9.9.9.9' }]);
    const owner = await ownerOf(t);
    const view = (await t.fr.adminList(owner)).requests.find((r) => r.id === id)!;
    const clusters = view.suspicion!.clusters;
    expect(clusters.map((c) => [c.kind, c.accounts])).toEqual([['ip', 3], ['install', 2]]);
    expect(JSON.stringify(view)).not.toContain('1.2.3.4');
    expect(JSON.stringify(view)).not.toContain('install-aaaaaaaa');
    const voters = await t.fr.voters(owner, id);
    expect(voters.filter((v) => v.ipCluster === clusters[0]!.key)).toHaveLength(3);
    expect(voters.filter((v) => v.installCluster === clusters[1]!.key)).toHaveLength(2);
    expect(voters.filter((v) => !v.ipCluster && !v.installCluster)).toHaveLength(1);
  });

  it('voids a cluster in one go, logs it, and the accounts can’t vote for it again', async () => {
    const t = setup({ voteFloor: 50 });
    const id = await t.onBoard();
    const voters = await t.votes(id, [{ ip: '1.2.3.4' }, { ip: '1.2.3.4' }, { ip: '1.2.3.4' }, {}]);
    const owner = await ownerOf(t);
    const key = (await t.fr.adminList(owner)).requests.find((r) => r.id === id)!.suspicion!.clusters[0]!.key;
    const view = await t.fr.voidVotes(owner, id, { kind: 'ip', key, reason: 'one household farm' });
    expect(view.votes).toBe(1);
    expect(view.events.at(-1)).toMatchObject({ actor: owner.id, note: `Voided 3 votes (IP cluster ${key}): one household farm` });
    expect(view.suspicion!.clusters).toEqual([]);
    expect((await t.fr.voters(owner, id)).filter((v) => v.voided)).toHaveLength(3);
    await expect(t.fr.vote(voters[0]!, id, { ip: '', installId: null })).rejects.toMatchObject({ status: 409 });
    // Named accounts, and the errors.
    expect((await t.fr.voidVotes(owner, id, { accountIds: [voters[3]!.id] })).votes).toBe(0);
    await expect(t.fr.voidVotes(owner, id, { kind: 'ip', key: 'nope' })).rejects.toMatchObject({ status: 404 });
    await expect(t.fr.voidVotes(owner, id, {})).rejects.toMatchObject({ status: 400 });
    await expect(t.fr.voidVotes(voters[3]!, id, { accountIds: [voters[3]!.id] })).rejects.toBeInstanceOf(AccountError);
  });

  it('voids a banned account’s open votes everywhere', async () => {
    const t = setup({ voteFloor: 50 });
    const a = await t.onBoard();
    const b = await t.onBoard();
    const voter = await t.account();
    await t.fr.vote(voter, a, { ip: '', installId: null });
    await t.fr.vote(voter, b, { ip: '', installId: null });
    expect(await t.fr.voidAccountVotes(voter.id, 'system', 'banned')).toBe(2);
    expect((await t.get(a)).voteCount).toBe(0);
    expect((await t.get(b)).voteCount).toBe(0);
    expect(await t.store.featureRequests().openVotes(voter.id)).toBe(0);
  });
});

describe('report auto-hide', () => {
  it('hides a board request after three reports from eligible accounts, and counts again once reopened', async () => {
    const t = setup({ voteFloor: 50 });
    const id = await t.onBoard();
    // A brand-new account's report doesn't count.
    await t.fr.reportRequest(await t.account(1), id, 'spam');
    await t.fr.reportRequest(await t.account(), id, 'spam');
    await t.fr.reportRequest(await t.account(), id, 'offensive');
    expect((await t.get(id)).status).toBe('voting');
    await t.fr.reportRequest(await t.account(), id, 'spam');
    await t.fr.idle();
    expect((await t.get(id)).status).toBe('review');
    expect((await t.store.featureRequests().events(id)).at(-1)?.note).toBe('Hidden after 3 reports: waiting for staff to look');
    expect(t.sent.map((a) => a.kind)).toContain('reported');
    // Staff reopen it: old reports don't count, so one more doesn't hide it.
    const owner = await ownerOf(t);
    t.advance(1000);
    await t.fr.openVoting(owner, id, { publicTitle: 'A fishing pier', publicSummary: 'A wooden pier on Harbor Key for fishing.' });
    await t.fr.reportRequest(await t.account(), id, 'spam');
    expect((await t.get(id)).status).toBe('voting');
  });

  it('can be turned off', async () => {
    const t = setup({ voteFloor: 50, reportHide: 0 });
    const id = await t.onBoard();
    for (let i = 0; i < 4; i++) await t.fr.reportRequest(await t.account(), id, 'spam');
    expect((await t.get(id)).status).toBe('voting');
  });
});
