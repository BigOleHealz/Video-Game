import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { CloseCode, decode, encode, MessageType, PROTOCOL_VERSION, type HelloMessage, type Message } from '@game/shared';
import { SessionTokens } from './accounts/auth';
import { AccountService } from './accounts/service';
import { MemoryStore } from './accounts/store';
import { startGameServer, type GameServer } from './game-server';

let server: GameServer | null = null;
afterEach(async () => {
  await server?.close();
  server = null;
});

const waitFor = async (check: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 10));
  }
};

async function start(startingCash = 0) {
  const store = new MemoryStore();
  const accounts = new AccountService({ store, sessions: new SessionTokens('session-key'), joinSecret: 'join-secret', config: { auth: 'dev' } });
  server = await startGameServer({ port: 0, host: '127.0.0.1', accounts, startingCash });
  return { store, server };
}

async function api(path: string, token: string | null, init: RequestInit = {}) {
  const res = await fetch(server!.url + path, { ...init, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json', ...init.headers } });
  return { status: res.status, body: res.status === 204 ? null : ((await res.json()) as Record<string, unknown>) };
}

/** A browser-style join with a ticket ('' for a guest). */
function enter(ticket: string) {
  const ws = new WebSocket(`${server!.url.replace('http', 'ws')}/ws?v=${PROTOCOL_VERSION}`);
  ws.binaryType = 'arraybuffer';
  const messages: Message[] = [];
  ws.on('message', (data) => messages.push(decode(data as ArrayBuffer)));
  ws.on('open', () => ws.send(encode({ type: MessageType.Join, room: '', mode: 'free', resume: '', ticket })));
  const closed = new Promise<{ code: number; reason: string }>((resolve) => ws.once('close', (code, reason) => resolve({ code, reason: reason.toString() })));
  const hello = async (): Promise<HelloMessage> => {
    await waitFor(() => messages.some((m) => m.type === MessageType.Hello));
    return messages.find((m): m is HelloMessage => m.type === MessageType.Hello)!;
  };
  return { ws, closed, hello };
}

async function devSignIn(): Promise<{ id: string; token: string }> {
  const res = await api('/api/dev/sign-in', null, { method: 'POST', body: '{}' });
  return { id: res.body!.id as string, token: res.body!.token as string };
}

async function signUp(name: string) {
  const { id, token } = await devSignIn();
  expect((await api('/api/username', token, { method: 'POST', body: JSON.stringify({ username: name }) })).status).toBe(200);
  const ticket = async () => (await api('/api/ticket', token, { method: 'POST' })).body!.ticket as string;
  return { id, token, ticket };
}

describe('accounts on the game server', () => {
  it('says accounts are off when none are configured, and guests still play with a guest name', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1' });
    expect((await api('/api/config', null)).body).toEqual({ auth: 'off' });
    expect((await api('/api/me', 'whatever')).status).toBe(404);
    // A ticket sent to a server without accounts is ignored: a guest join.
    const hello = await enter('not-a-ticket').hello();
    expect(hello.account).toBe(false);
    expect(hello.name).toMatch(/^Guest\d{4}$/);
  });

  it('signs in, picks a username, and joins with a ticket that names the player', async () => {
    await start();
    expect((await api('/api/config', null)).body).toEqual({ auth: 'dev' });
    expect((await api('/api/me', null)).status).toBe(401);
    const { id, token } = await devSignIn();
    expect((await api('/api/me', token)).body).toMatchObject({ id, username: null, role: 'player', renameAt: 0 });
    expect((await api('/api/ticket', token, { method: 'POST' })).status).toBe(409);
    expect((await api('/api/username?name=Admin', token)).body).toEqual({ available: false, problem: 'That name is reserved' });
    expect((await api('/api/username?name=Bay_Runner', token)).body).toEqual({ available: true, problem: null });
    const named = await api('/api/username', token, { method: 'POST', body: JSON.stringify({ username: 'Bay_Runner' }) });
    expect(named.body).toMatchObject({ username: 'Bay_Runner' });
    const ticket = (await api('/api/ticket', token, { method: 'POST' })).body!.ticket as string;
    const hello = await enter(ticket).hello();
    expect(hello).toMatchObject({ name: 'Bay_Runner', account: true });
    // A ticket works once.
    expect((await enter(ticket).closed).code).toBe(CloseCode.Unauthorized);
    expect((await enter('forged.ticket').closed).code).toBe(CloseCode.Unauthorized);
  });

  it('saves cash and stats when the player leaves, and gives them back on the next join', async () => {
    const { store } = await start();
    const p = await signUp('Saver_One');
    const first = enter(await p.ticket());
    const { playerId } = await first.hello();
    server!.room.economy.give(playerId, 1234, 'test');
    server!.room.tallyOf(playerId).kills += 2;
    first.ws.close(CloseCode.Leave);
    await waitFor(() => server!.sessions!.size === 0);
    await new Promise((r) => setTimeout(r, 50));
    expect(await store.progress(p.id)).toMatchObject({ cash: 1234, kills: 2, version: 1 });
    const again = enter(await p.ticket());
    const back = await again.hello();
    expect(server!.room.economy.cash(back.playerId)).toBe(1234);
    expect((await api('/api/me', p.token)).body).toMatchObject({ progress: { cash: 1234, kills: 2 } });
  });

  it('a brand-new account starts with the starting cash like anyone, and a saved one with its own', async () => {
    const { store } = await start(300);
    const p = await signUp('New_Comer');
    const first = enter(await p.ticket());
    const { playerId } = await first.hello();
    expect(server!.room.economy.cash(playerId)).toBe(300);
    server!.room.economy.pay(playerId, 120, 'test');
    first.ws.close(CloseCode.Leave);
    await waitFor(() => server!.sessions!.size === 0);
    await new Promise((r) => setTimeout(r, 50));
    expect((await store.progress(p.id)).cash).toBe(180);
    const back = await enter(await p.ticket()).hello();
    expect(server!.room.economy.cash(back.playerId)).toBe(180);
  });

  it('an account with only a look saved from the home screen still starts with the starting cash, in that look', async () => {
    const { store } = await start(750);
    const p = await signUp('Look_First');
    // The home screen saves a new guest's random look to the account on sign-in, before any play.
    expect((await api('/api/look', p.token, { method: 'POST', body: JSON.stringify({ look: '0300000000000000' }) })).status).toBe(200);
    expect((await store.progress(p.id)).version).toBeGreaterThan(0);
    const first = enter(await p.ticket());
    const { playerId } = await first.hello();
    expect(server!.room.economy.cash(playerId)).toBe(750);
    expect(server!.room.looks.get(playerId).body).toBe(3);
    // Leaving at once (under a second played, cash spent to nothing) still counts as played: no second starting cash.
    server!.room.economy.pay(playerId, 750, 'test');
    first.ws.close(CloseCode.Leave);
    await waitFor(() => server!.sessions!.size === 0);
    await new Promise((r) => setTimeout(r, 50));
    expect((await store.progress(p.id)).secondsPlayed).toBeGreaterThan(0);
    const back = await enter(await p.ticket()).hello();
    expect(server!.room.economy.cash(back.playerId)).toBe(0);
  });

  it('one session per account: signing in again moves the player, and the old socket is told why', async () => {
    await start();
    const p = await signUp('Two_Tabs');
    const tab1 = enter(await p.ticket());
    const one = await tab1.hello();
    server!.room.economy.give(one.playerId, 500, 'test');
    const tab2 = enter(await p.ticket());
    const two = await tab2.hello();
    expect((await tab1.closed).code).toBe(CloseCode.Replaced);
    expect(server!.room.players.has(one.playerId)).toBe(false);
    // The cash came along: no duplicate and no loss.
    expect(server!.room.economy.cash(two.playerId)).toBe(500);
    expect(server!.sessions!.size).toBe(1);
  });

  it('deleting the account ends its session unsaved and frees the username', async () => {
    const { store } = await start();
    const p = await signUp('Gone_Soon');
    const tab = enter(await p.ticket());
    const { playerId } = await tab.hello();
    server!.room.economy.give(playerId, 50, 'test');
    expect((await api('/api/me', p.token, { method: 'DELETE' })).status).toBe(204);
    expect((await tab.closed).code).toBe(CloseCode.Unauthorized);
    await new Promise((r) => setTimeout(r, 50));
    expect(await store.account(p.id)).toBeNull();
    expect((await store.progress(p.id)).cash).toBe(0);
    const other = (await devSignIn()).token;
    expect((await api('/api/me', p.token)).status).toBe(401);
    expect((await api('/api/username?name=Gone_Soon', other)).body).toMatchObject({ available: true });
  });

  it('saves everyone still playing when the server shuts down', async () => {
    const { store } = await start();
    const p = await signUp('Late_Leaver');
    const { playerId } = await enter(await p.ticket()).hello();
    server!.room.economy.give(playerId, 77, 'test');
    await server!.close();
    server = null;
    expect((await store.progress(p.id)).cash).toBe(77);
  });

  it('friends over the API: request, accept, see the friend playing in their room, invite, and join it', async () => {
    await start();
    const ana = await signUp('Ana_Friend');
    const bo = await signUp('Bo_Friend');
    const post = (who: { token: string }, path: string, body: unknown) => api(path, who.token, { method: 'POST', body: JSON.stringify(body) });
    expect((await api('/api/friends', null)).status).toBe(401);
    expect((await post(ana, '/api/friends', { username: 'nobody_here' })).status).toBe(404);
    expect((await post(ana, '/api/friends', { username: 'bo_friend' })).body).toEqual({ result: 'requested' });
    expect((await post(bo, '/api/friends/accept', { id: 'not-an-id' })).status).toBe(400);
    expect((await post(bo, '/api/friends/accept', { id: ana.id })).status).toBe(200);
    // Bo's home screen polls: in the menu. Ana isn't anywhere yet.
    await api('/api/friends', bo.token);
    expect((await api('/api/friends', ana.token)).body).toMatchObject({ friends: [{ id: bo.id, username: 'Bo_Friend', presence: 'menu' }] });
    expect((await post(ana, '/api/invite', { id: bo.id })).status).toBe(409);
    // Ana plays: Bo sees where, and gets Ana's invite.
    const hello = await enter(await ana.ticket()).hello();
    const anaFromBo = (await api('/api/friends', bo.token)).body as { friends: { presence: string; room: { id: string; players: number } }[] };
    expect(anaFromBo.friends[0]).toMatchObject({ presence: 'playing', room: { id: hello.room, players: 1, capacity: 10, mode: 'free' } });
    expect((await post(ana, '/api/invite', { id: bo.id })).status).toBe(200);
    expect((await api('/api/friends?seen=0', bo.token)).body).toMatchObject({ invites: [{ from: ana.id, username: 'Ana_Friend', room: { id: hello.room } }] });
    // Bo joins that room by id: the invite is done with.
    // The ticket first: a socket that opened while it was fetched would miss its 'open'.
    const ticket = await bo.ticket();
    const ws = new WebSocket(`${server!.url.replace('http', 'ws')}/ws?v=${PROTOCOL_VERSION}`);
    ws.on('open', () => ws.send(encode({ type: MessageType.Join, room: hello.room, mode: 'free', resume: '', ticket })));
    await waitFor(() => server!.rooms.slots.get(hello.room)!.room.players.size === 2);
    expect((await api('/api/friends', bo.token)).body).toMatchObject({ invites: [] });
    ws.close();
  });
});
