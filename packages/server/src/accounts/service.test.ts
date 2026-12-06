import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SessionTokens } from './auth';
import { AccountError, AccountService } from './service';
import { MemoryStore } from './store';
import { TicketChecker } from './tickets';

const DAY = 86_400_000;

/** A Google stand-in: credentials are "sub|email". */
const fakeGoogle = async (credential: string) => {
  const [sub, email] = credential.split('|');
  return sub ? { sub, email: email || null } : null;
};

function setup(auth: 'google' | 'dev' = 'dev', ownerEmail?: string) {
  let now = 1_800_000_000_000;
  const store = new MemoryStore();
  const service = new AccountService({ store, sessions: new SessionTokens('session-key', () => now), verifyGoogle: fakeGoogle, joinSecret: 'join', config: { auth }, ownerEmail, now: () => now });
  const signIn = async () => (await service.devSignIn(randomUUID())).account;
  return { service, store, signIn, advance: (ms: number) => { now += ms; }, now: () => now };
}

const expectError = async (p: Promise<unknown>, status: number) => {
  await expect(p).rejects.toBeInstanceOf(AccountError);
  await p.catch((e: AccountError) => expect(e.status).toBe(status));
};

describe('account service', () => {
  it('saves a look from the home screen, normalized, and refuses a bad one or one while playing', async () => {
    const { service, store, signIn } = setup();
    const account = await signIn();
    expect(await service.saveLook(account, '0400000000000000')).toBe('0400000000000000');
    expect((await store.progress(account.id)).look).toBe('0400000000000000');
    expect((await service.view(account)).progress.look).toBe('0400000000000000');
    // An unknown body goes back to the default one.
    expect(await service.saveLook(account, 'ff00000000000000')).toBe('0000000000000000');
    await expectError(service.saveLook(account, 'nope'), 400);
    await expectError(service.saveLook(account, 7), 400);
    service.live = { liveProgress: () => ({ cash: 0, kills: 0, deaths: 0, secondsPlayed: 0, unlocks: [], version: 1 }) };
    await expectError(service.saveLook(account, '0100000000000000'), 409);
  });

  it('signs in with Google once per Google account, and the session token names the account', async () => {
    const { service } = setup('google');
    await expectError(service.signInWithGoogle(''), 401);
    const first = await service.signInWithGoogle('1001|a@example.com');
    const again = await service.signInWithGoogle('1001|a@example.com');
    expect(again.account.id).toBe(first.account.id);
    expect((await service.identify(first.token)).id).toBe(first.account.id);
    expect((await service.signInWithGoogle('1002|')).account.id).not.toBe(first.account.id);
    // Dev sign-in is refused unless the server runs dev auth.
    await expectError(service.devSignIn(randomUUID()), 404);
    await expectError(service.devSignIn(randomUUID(), true), 404);
  });

  it('makes a dev account the owner only when asked', async () => {
    const { service } = setup();
    expect((await service.devSignIn(randomUUID())).account.role).toBe('player');
    const id = randomUUID();
    const owner = await service.devSignIn(id, true);
    expect(owner.account.role).toBe('owner');
    expect((await service.identify(owner.token)).role).toBe('owner');
    expect((await service.devSignIn(id)).account.role).toBe('owner');
  });

  it('refuses bad, foreign and expired session tokens, and refreshes a day-old one', async () => {
    const { service, advance } = setup();
    await expectError(service.identify(null), 401);
    await expectError(service.identify('junk'), 401);
    const foreign = await new SessionTokens('another-key').issue(randomUUID());
    await expectError(service.identify(foreign), 401);
    const { token } = await service.devSignIn(randomUUID());
    expect((await service.identifySession(token)).refreshed).toBeUndefined();
    advance(2 * DAY);
    const { refreshed } = await service.identifySession(token);
    expect(refreshed).toBeTruthy();
    advance(59 * DAY);
    await expectError(service.identify(token), 401);
    expect(await service.identify(refreshed!)).toBeTruthy();
  });

  it('signs out everywhere: tokens issued before are refused, a new sign-in works', async () => {
    const { service, advance } = setup();
    const id = randomUUID();
    const phone = (await service.devSignIn(id)).token;
    advance(3_000);
    const laptop = (await service.devSignIn(id)).token;
    const account = await service.identify(laptop);
    advance(1_000);
    await service.signOutEverywhere(account);
    await expectError(service.identify(phone), 401);
    await expectError(service.identify(laptop), 401);
    advance(1_000);
    const again = (await service.devSignIn(id)).token;
    expect((await service.identify(again)).id).toBe(account.id);
  });

  it('stops refreshing a session 180 days after the real sign-in, so a stolen token dies', async () => {
    const { service, advance } = setup();
    let { token } = await service.devSignIn(randomUUID());
    // Used every day or so: refreshed each time, until the sign-in is 180 days old.
    for (let day = 0; day < 179; day += 2) {
      advance(2 * DAY);
      token = (await service.identifySession(token)).refreshed ?? token;
    }
    advance(2 * DAY);
    expect((await service.identifySession(token)).refreshed).toBeUndefined();
    // The last token runs out 60 days after it was issued.
    advance(60 * DAY);
    await expectError(service.identify(token), 401);
  });

  it('makes the OWNER_EMAIL Google account the owner as it signs in (verified email only), audited', async () => {
    const { service, store } = setup('google', 'Boss@Example.com');
    const boss = await service.signInWithGoogle('2001|boss@example.com');
    expect(service.effectiveRole(boss.account)).toBe('owner');
    expect(store.audit).toMatchObject([{ by: 'system', account: boss.account.id, to: 'owner' }]);
    // An unverified email arrives as null from the verifier, so it never matches.
    expect((await service.signInWithGoogle('2002|')).account.role).toBe('player');
  });

  it('takes a username once it is allowed and free, then holds changes to once in 30 days', async () => {
    const { service, signIn, advance } = setup();
    const a = await signIn();
    const b = await signIn();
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

  it('issues join tickets only once a username is picked, carrying the role', async () => {
    const { service, signIn, now } = setup();
    const a = await signIn();
    expect(() => service.ticket(a)).toThrow(AccountError);
    const named = await service.setUsername(a, 'Ticket_Taker');
    expect(new TicketChecker('join').check(service.ticket(named), now())).toMatchObject({ account: a.id, name: 'Ticket_Taker', role: 'player' });
  });

  it('only the owner changes roles, never to owner', async () => {
    const { service, store } = setup('google', 'boss@example.com');
    const boss = (await service.signInWithGoogle('3001|boss@example.com')).account;
    const friend = await service.setUsername((await service.signInWithGoogle('3002|')).account, 'Friend_1');
    await expectError(service.setRole(friend, 'Friend_1', 'admin'), 403);
    await service.setRole(boss, 'friend_1', 'tester');
    expect((await store.account(friend.id))?.role).toBe('tester');
    await expectError(service.setRole(boss, 'Friend_1', 'owner'), 400);
    await expectError(service.setRole(boss, 'Nobody_Here', 'tester'), 404);
  });

  it('deletes the account, its saves and its live session; its old tokens stop working', async () => {
    const { service, store } = setup();
    const { token, account } = await service.devSignIn(randomUUID());
    const a = await service.setUsername(account, 'Leaving_Now');
    await store.saveProgress(a.id, { cash: 99, kills: 0, deaths: 0, secondsPlayed: 0, unlocks: [], version: 0 });
    const ended: string[] = [];
    service.live = { endSession: (id) => ended.push(id) };
    await service.delete(a);
    expect(ended).toEqual([a.id]);
    expect(await store.account(a.id)).toBeNull();
    expect(await store.accountByUsername('Leaving_Now')).toBeNull();
    await expectError(service.identify(token), 401);
  });
});
