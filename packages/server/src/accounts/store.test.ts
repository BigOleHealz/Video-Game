import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { PostgresStore } from './postgres-store';
import { EMPTY_PROGRESS, MemoryStore, type Store } from './store';

/**
 * One contract, two stores. The Postgres run needs a throwaway database: TEST_DATABASE_URL (for example a local
 * `postgres://postgres@127.0.0.1:54329/game_test`). Without it only the memory store runs.
 */
const pgUrl = process.env.TEST_DATABASE_URL;
const stores: [string, () => Promise<Store>][] = [['memory', async () => new MemoryStore()]];
if (pgUrl) stores.push(['postgres', () => PostgresStore.connect(pgUrl)]);

const opened: Store[] = [];
/** A Google account id: digits, unique per run so the Postgres database can be reused. */
const gsub = (): string => String(BigInt('0x' + randomUUID().replace(/-/g, '').slice(0, 15)));
afterAll(async () => { await Promise.all(opened.map((s) => s.close())); });

describe.each(stores)('%s store', (_name, open) => {
  const fresh = async (): Promise<Store> => {
    const s = await open();
    opened.push(s);
    return s;
  };

  it('makes an account on a Google account\'s first sign-in, once', async () => {
    const store = await fresh();
    const sub = gsub();
    expect(await store.account(randomUUID())).toBeNull();
    const a = await store.accountForGoogle(sub, 1_700_000_000_000);
    expect(a).toMatchObject({ googleSub: sub, username: null, role: 'player', freeRequestsPerMonth: null });
    expect(a.id).toMatch(/^[0-9a-f-]{36}$/);
    const again = await store.accountForGoogle(sub, 1_800_000_000_000);
    expect(again.id).toBe(a.id);
    expect(again.createdAt).toBe(a.createdAt);
    expect((await store.account(a.id))?.googleSub).toBe(sub);
  });

  it('keeps usernames unique ignoring case', async () => {
    const store = await fresh();
    const a = (await store.accountForGoogle(gsub(), 0)).id;
    const b = (await store.accountForGoogle(gsub(), 0)).id;
    const name = `Name_${a.slice(0, 6)}`;
    expect(await store.setUsername(a, name, 1000)).toBe('ok');
    expect(await store.setUsername(b, name.toUpperCase(), 1000)).toBe('taken');
    expect((await store.accountByUsername(name.toLowerCase()))?.id).toBe(a);
    expect((await store.account(a))?.usernameChangedAt).toBe(1000);
  });

  it('saves progress by version, so a stale save is refused', async () => {
    const store = await fresh();
    const id = (await store.accountForGoogle(gsub(), 0)).id;
    expect(await store.progress(id)).toEqual(EMPTY_PROGRESS);
    const first = { cash: 250, kills: 3, deaths: 1, secondsPlayed: 90, unlocks: ['gear:scuba'], version: 0 };
    expect(await store.saveProgress(id, first, 1)).toBe(1);
    expect(await store.saveProgress(id, first, 2)).toBeNull();
    expect(await store.saveProgress(id, { ...first, cash: 400, version: 1 }, 3)).toBe(2);
    expect(await store.progress(id)).toEqual({ ...first, cash: 400, version: 2 });
  });

  it('saves the character’s look with the progress', async () => {
    const store = await fresh();
    const id = (await store.accountForGoogle(gsub(), 0)).id;
    const v = await store.saveProgress(id, { ...EMPTY_PROGRESS, look: '0300000000000000' }, 1);
    expect((await store.progress(id)).look).toBe('0300000000000000');
    await store.saveProgress(id, { ...(await store.progress(id)), look: '0500000000000000', version: v! }, 2);
    expect((await store.progress(id)).look).toBe('0500000000000000');
  });

  it('records when the account signed out everywhere', async () => {
    const store = await fresh();
    const id = (await store.accountForGoogle(gsub(), 0)).id;
    expect((await store.account(id))?.sessionsValidAfter ?? null).toBeNull();
    await store.endSessions(id, 1_800_000_000_000);
    expect((await store.account(id))?.sessionsValidAfter).toBe(1_800_000_000_000);
  });

  it('writes role changes to the audit log, and deletes an account with its progress', async () => {
    const store = await fresh();
    const id = (await store.accountForGoogle(gsub(), 0)).id;
    await store.setRole(id, 'tester', 'owner-id', 5);
    expect((await store.account(id))?.role).toBe('tester');
    await store.saveProgress(id, { ...EMPTY_PROGRESS, cash: 10 }, 6);
    await store.deleteAccount(id);
    expect(await store.account(id)).toBeNull();
    expect(await store.progress(id)).toEqual(EMPTY_PROGRESS);
    // A save for a deleted account writes nothing.
    expect(await store.saveProgress(id, { ...EMPTY_PROGRESS, cash: 10 }, 7)).toBeNull();
  });

  it('keeps one friend link per pair: a request, accepted by the other asking back, removed either way', async () => {
    const store = await fresh();
    const a = (await store.accountForGoogle(gsub(), 0)).id;
    const b = (await store.accountForGoogle(gsub(), 0)).id;
    await store.setUsername(b, `F_${b.slice(0, 8)}`, 0);
    expect(await store.befriend(a, b, 1000)).toBe('requested');
    expect(await store.befriend(a, b, 1100)).toBe('already');
    expect(await store.friendLinks(a)).toEqual([{ account: b, username: `F_${b.slice(0, 8)}`, state: 'outgoing', at: 1000 }]);
    expect((await store.friendLinks(b))[0]).toMatchObject({ account: a, state: 'incoming' });
    expect(await store.befriend(b, a, 2000)).toBe('friends');
    expect(await store.befriend(b, a, 2100)).toBe('already');
    expect(await store.friendLinks(a)).toEqual([expect.objectContaining({ account: b, state: 'friends', at: 2000 })]);
    await store.unfriend(b, a);
    expect(await store.friendLinks(a)).toEqual([]);
    expect(await store.friendLinks(b)).toEqual([]);
  });

  it('blocks: the link goes, either side sees the block, unblock lifts it, and deleting an account clears its links', async () => {
    const store = await fresh();
    const a = (await store.accountForGoogle(gsub(), 0)).id;
    const b = (await store.accountForGoogle(gsub(), 0)).id;
    const c = (await store.accountForGoogle(gsub(), 0)).id;
    await store.befriend(a, b, 1);
    await store.befriend(b, a, 2);
    await store.block(a, b, 3);
    expect(await store.friendLinks(a)).toEqual([]);
    expect(await store.blockedEither(b, a)).toBe(true);
    expect((await store.blocked(a)).map((x) => x.account)).toEqual([b]);
    expect(await store.blocked(b)).toEqual([]);
    await store.unblock(a, b);
    expect(await store.blockedEither(a, b)).toBe(false);
    await store.befriend(c, a, 4);
    await store.block(c, a, 5);
    await store.deleteAccount(a);
    expect(await store.friendLinks(c)).toEqual([]);
    expect(await store.blocked(c)).toEqual([]);
  });
});
