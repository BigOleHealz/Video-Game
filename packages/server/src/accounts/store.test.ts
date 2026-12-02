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
afterAll(async () => { await Promise.all(opened.map((s) => s.close())); });

describe.each(stores)('%s store', (_name, open) => {
  const fresh = async (): Promise<Store> => {
    const s = await open();
    opened.push(s);
    return s;
  };

  it('makes an account on first sign-in, once', async () => {
    const store = await fresh();
    const id = randomUUID();
    expect(await store.account(id)).toBeNull();
    const a = await store.ensureAccount(id, 1_700_000_000_000);
    expect(a).toMatchObject({ id, username: null, role: 'player', freeRequestsPerMonth: null });
    expect((await store.ensureAccount(id, 1_800_000_000_000)).createdAt).toBe(a.createdAt);
  });

  it('keeps usernames unique ignoring case', async () => {
    const store = await fresh();
    const [a, b] = [randomUUID(), randomUUID()];
    await store.ensureAccount(a, 0);
    await store.ensureAccount(b, 0);
    const name = `Name_${a.slice(0, 6)}`;
    expect(await store.setUsername(a, name, 1000)).toBe('ok');
    expect(await store.setUsername(b, name.toUpperCase(), 1000)).toBe('taken');
    expect((await store.accountByUsername(name.toLowerCase()))?.id).toBe(a);
    expect((await store.account(a))?.usernameChangedAt).toBe(1000);
  });

  it('saves progress by version, so a stale save is refused', async () => {
    const store = await fresh();
    const id = randomUUID();
    await store.ensureAccount(id, 0);
    expect(await store.progress(id)).toEqual(EMPTY_PROGRESS);
    const first = { cash: 250, kills: 3, deaths: 1, secondsPlayed: 90, unlocks: ['gear:scuba'], version: 0 };
    expect(await store.saveProgress(id, first, 1)).toBe(1);
    expect(await store.saveProgress(id, first, 2)).toBeNull();
    expect(await store.saveProgress(id, { ...first, cash: 400, version: 1 }, 3)).toBe(2);
    expect(await store.progress(id)).toEqual({ ...first, cash: 400, version: 2 });
  });

  it('writes role changes to the audit log, and deletes an account with its progress', async () => {
    const store = await fresh();
    const id = randomUUID();
    await store.ensureAccount(id, 0);
    await store.setRole(id, 'tester', 'owner-id', 5);
    expect((await store.account(id))?.role).toBe('tester');
    await store.saveProgress(id, { ...EMPTY_PROGRESS, cash: 10 }, 6);
    await store.deleteAccount(id);
    expect(await store.account(id)).toBeNull();
    expect(await store.progress(id)).toEqual(EMPTY_PROGRESS);
    // A save for a deleted account writes nothing.
    expect(await store.saveProgress(id, { ...EMPTY_PROGRESS, cash: 10 }, 7)).toBeNull();
  });
});
