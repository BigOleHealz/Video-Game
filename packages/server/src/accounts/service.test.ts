import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { devToken, devVerifier } from './auth';
import { AccountError, AccountService } from './service';
import { MemoryStore } from './store';
import { TicketChecker } from './tickets';

const SECRET = 'dev-secret-for-tests-only';
const DAY = 86_400_000;

function setup(ownerId?: string) {
  let now = 1_800_000_000_000;
  const store = new MemoryStore();
  const deleted: string[] = [];
  const service = new AccountService({ store, verify: devVerifier(SECRET), joinSecret: 'join', config: { auth: 'dev' }, ownerId, deleteAuthUser: async (id) => { deleted.push(id); }, now: () => now });
  return { service, store, deleted, advance: (ms: number) => { now += ms; }, now: () => now };
}

const expectError = async (p: Promise<unknown>, status: number) => {
  await expect(p).rejects.toBeInstanceOf(AccountError);
  await p.catch((e: AccountError) => expect(e.status).toBe(status));
};

describe('account service', () => {
  it('signs in with a verified token only, making the account on first sight', async () => {
    const { service } = setup();
    const id = randomUUID();
    await expectError(service.identify(null), 401);
    await expectError(service.identify('junk'), 401);
    await expectError(service.identify(await devToken('another-secret-xxxx', id)), 401);
    const account = await service.identify(await devToken(SECRET, id));
    expect(account).toMatchObject({ id, username: null, role: 'player' });
    expect(await service.view(account)).toMatchObject({ username: null, renameAt: 0, progress: { cash: 0, kills: 0 } });
  });

  it('pins the owner by OWNER_USER_ID: the database alone cannot make one', async () => {
    const owner = randomUUID();
    const { service, store } = setup(owner);
    const a = await service.identify(await devToken(SECRET, owner));
    expect(service.effectiveRole(a)).toBe('owner');
    expect(store.audit).toMatchObject([{ by: 'system', account: owner, to: 'owner' }]);
    const other = await service.identify(await devToken(SECRET, randomUUID()));
    await store.setRole(other.id, 'owner', 'sql-edit', 0);
    expect(service.effectiveRole((await store.account(other.id))!)).toBe('admin');
  });

  it('takes a username once it is allowed and free, then holds changes to once in 30 days', async () => {
    const { service, advance } = setup();
    const a = await service.identify(await devToken(SECRET, randomUUID()));
    const b = await service.identify(await devToken(SECRET, randomUUID()));
    await expectError(service.setUsername(a, 'no'), 400);
    await expectError(service.setUsername(a, 'Admin'), 400);
    const named = await service.setUsername(a, 'Bay_Runner');
    await expectError(service.setUsername(b, 'bay_runner'), 409);
    expect(await service.check('BAY_RUNNER', b)).toBe('That name is taken');
    expect(await service.check('BAY_RUNNER', named)).toBeNull();
    // Changing only the case is not a change.
    const recased = await service.setUsername(named, 'bay_runner');
    await expectError(service.setUsername(recased, 'Someone_Else'), 429);
    advance(30 * DAY);
    expect((await service.setUsername(recased, 'Someone_Else')).username).toBe('Someone_Else');
  });

  it('issues join tickets only once a username is picked, carrying the effective role', async () => {
    const { service, now } = setup();
    const a = await service.identify(await devToken(SECRET, randomUUID()));
    expect(() => service.ticket(a)).toThrow(AccountError);
    const named = await service.setUsername(a, 'Ticket_Taker');
    const ticket = new TicketChecker('join').check(service.ticket(named), now());
    expect(ticket).toMatchObject({ account: a.id, name: 'Ticket_Taker', role: 'player' });
  });

  it('only the owner changes roles, never to owner', async () => {
    const owner = randomUUID();
    const { service, store } = setup(owner);
    const boss = await service.identify(await devToken(SECRET, owner));
    const friend = await service.setUsername(await service.identify(await devToken(SECRET, randomUUID())), 'Friend_1');
    await expectError(service.setRole(friend, 'Friend_1', 'admin'), 403);
    await service.setRole(boss, 'friend_1', 'tester');
    expect((await store.account(friend.id))?.role).toBe('tester');
    await expectError(service.setRole(boss, 'Friend_1', 'owner'), 400);
    await expectError(service.setRole(boss, 'Nobody_Here', 'tester'), 404);
  });

  it('deletes the account, its saves, its live session and its Supabase user', async () => {
    const { service, store, deleted } = setup();
    const a = await service.setUsername(await service.identify(await devToken(SECRET, randomUUID())), 'Leaving_Now');
    await store.saveProgress(a.id, { cash: 99, kills: 0, deaths: 0, secondsPlayed: 0, unlocks: [], version: 0 });
    const ended: string[] = [];
    service.live = { endSession: (id) => ended.push(id) };
    await service.delete(a);
    expect(ended).toEqual([a.id]);
    expect(deleted).toEqual([a.id]);
    expect(await store.account(a.id)).toBeNull();
    expect(await store.accountByUsername('Leaving_Now')).toBeNull();
  });
});
