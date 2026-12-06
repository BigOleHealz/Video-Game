import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { SessionTokens } from '../accounts/auth';
import { AccountService } from '../accounts/service';
import { MemoryStore } from '../accounts/store';
import { FakePayments } from './payments';
import { createFeatureRequestRoutes } from './http';
import { FeatureRequestService, type FrConfig } from './service';
import { FakeTriage } from './triage';

let server: Server | undefined;
afterEach(() => new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve())));

async function setup(config: Partial<FrConfig> = {}) {
  const store = new MemoryStore();
  const accounts = new AccountService({ store, sessions: new SessionTokens('session-key'), joinSecret: 'join', config: { auth: 'dev' } });
  const fr = new FeatureRequestService({ store: store.featureRequests(), accounts: { account: (id) => store.account(id) }, triage: new FakeTriage(), payments: new FakePayments(), builds: null, log: () => {}, config });
  const routes = createFeatureRequestRoutes(fr, accounts, () => ({}), ['http://client.test']);
  server = createServer((req, res) => {
    const path = req.url?.split('?')[0] ?? '/';
    if (!routes(req, res, path)) res.writeHead(418).end();
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
  const signIn = async (role?: 'owner') => {
    const { token, account } = await accounts.devSignIn(randomUUID());
    await store.setUsername(account.id, `u${randomUUID().slice(0, 8)}`, Date.now());
    if (role) await store.setRole(account.id, role, 'test', Date.now());
    return token;
  };
  const call = async (path: string, token: string | null, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', redirect: 'manual', headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const text = await res.text();
    let json: unknown = null;
    try { json = JSON.parse(text); } catch { /* html */ }
    return { status: res.status, json: json as Record<string, any> /* eslint-disable-line @typescript-eslint/no-explicit-any */, text, location: res.headers.get('location') };
  };
  return { fr, base, signIn, call, routes };
}

describe('feature request API', () => {
  it('ignores other paths and needs a session', async () => {
    const { call } = await setup();
    expect((await call('/api/rooms', null)).status).toBe(418);
    expect((await call('/api/fr', null)).status).toBe(401);
    expect((await call('/api/fr/admin', await (async () => 'bad')())).status).toBe(401);
  });

  it('runs submit → approve → test checkout → paid over HTTP, sending the payer back to the client origin', async () => {
    const { call, signIn, fr } = await setup();
    const player = await signIn();
    const owner = await signIn('owner');
    const submitted = await call('/api/fr', player, { title: 'Fishing pier', body: 'A pier on Harbor Key where you can fish.', location: 'Harbor Key' });
    expect(submitted.status).toBe(200);
    const id = submitted.json.id as string;
    await fr.idle();
    expect((await call('/api/fr/admin', player)).status).toBe(403);
    const queue = await call('/api/fr/admin?status=review', owner);
    expect(queue.json.requests[0].id).toBe(id);
    expect(queue.json.services).toEqual({ triage: 'fake', payments: 'fake', builds: 'manual' });
    expect((await call(`/api/fr/admin/${id}/approve`, owner, { spec: 'A fishing pier on Harbor Key.', tier: 'small' })).json.status).toBe('awaiting_payment');
    const checkout = await call(`/api/fr/${id}/checkout`, player, { acceptTerms: true, returnTo: 'http://client.test/somewhere' });
    expect(checkout.status).toBe(200);
    const url = new URL(checkout.json.url as string);
    const page = await fetch(url).then((r) => r.text());
    expect(page).toContain('Pay $5.00');
    expect(page).toContain('Fishing pier');
    const session = url.searchParams.get('session')!;
    const paid = await fetch(`${url.origin}/api/fr/dev/checkout`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ session, pay: '1' }), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    expect(paid.status).toBe(303);
    expect(paid.headers.get('location')).toBe(`http://client.test/?fr=${id}`);
    expect((await call('/api/fr', player)).json.requests[0]).toMatchObject({ status: 'queued', paid: true });
    // The session is spent.
    expect((await fetch(url)).status).toBe(404);
  });

  it('refuses a return address the browser does not vouch for', async () => {
    const { call, signIn, fr } = await setup();
    const player = await signIn();
    const owner = await signIn('owner');
    const id = (await call('/api/fr', player, { title: 'Fishing pier', body: 'A pier on Harbor Key where you can fish.' })).json.id as string;
    await fr.idle();
    await call(`/api/fr/admin/${id}/approve`, owner, { spec: 'A fishing pier on Harbor Key.', tier: 'small' });
    const checkout = await call(`/api/fr/${id}/checkout`, player, { acceptTerms: true, returnTo: 'https://evil.example' });
    const session = new URL(checkout.json.url as string).searchParams.get('session')!;
    const res = await fetch(`${new URL(checkout.json.url as string).origin}/api/fr/dev/checkout`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ session, pay: '0' }) });
    expect(res.headers.get('location')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/\?fr=/);
  });

  it('ignores an Origin header the caller wrote when an allow-list is set', async () => {
    const { call, signIn, fr } = await setup();
    const player = await signIn();
    const owner = await signIn('owner');
    const id = (await call('/api/fr', player, { title: 'Fishing pier', body: 'A pier on Harbor Key where you can fish.' })).json.id as string;
    await fr.idle();
    await call(`/api/fr/admin/${id}/approve`, owner, { spec: 'A fishing pier on Harbor Key.', tier: 'small' });
    // A script can send any Origin: it mustn't turn our checkout into a link back to a site of its choosing.
    const checkout = await call(`/api/fr/${id}/checkout`, player, { acceptTerms: true, returnTo: 'https://evil.example' }, { origin: 'https://evil.example' });
    const session = new URL(checkout.json.url as string).searchParams.get('session')!;
    const res = await fetch(`${new URL(checkout.json.url as string).origin}/api/fr/dev/checkout`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ session, pay: '0' }) });
    expect(res.headers.get('location')).not.toContain('evil.example');
  });

  it('rejects unknown admin actions and oversized bodies, and refuses webhooks with no payment provider signature', async () => {
    const { call, signIn } = await setup();
    const owner = await signIn('owner');
    expect((await call(`/api/fr/admin/${randomUUID()}/delete`, owner, {})).status).toBe(404);
    expect((await call('/api/fr', owner, { title: 'x', body: 'y'.repeat(40_000) })).status).toBe(413);
    expect((await call('/api/stripe/webhook', null, { type: 'checkout.session.completed' })).status).toBe(400);
    expect((await call('/api/fr/build-callback', null, {})).status).toBe(404);
  });

  it('serves the board to guests and votes, unvotes and reports for signed-in players', async () => {
    const { call, signIn, fr, base } = await setup({ board: true, voteMinAccountDays: 0, voteMinPlaySeconds: 0 });
    const player = await signIn();
    const voter = await signIn();
    const id = (await call('/api/fr', player, { title: 'Fishing pier', body: 'A pier on Harbor Key where you can fish.' })).json.id as string;
    await fr.idle();
    const guest = await call('/api/fr/board?sort=new', null);
    expect(guest.status).toBe(200);
    expect(guest.json).toMatchObject({ sort: 'new', canVote: false, whyNot: 'Sign in to vote', signedIn: false });
    expect(guest.json.items[0]).toMatchObject({ id, title: 'Fishing pier', votes: 0 });
    // A stale token still sees the board, as a guest.
    expect((await call('/api/fr/board', 'stale')).json.signedIn).toBe(false);
    expect((await call(`/api/fr/${id}/vote`, null, {})).status).toBe(401);
    expect((await call(`/api/fr/${id}/vote`, voter, { installId: 'install-123456' })).json).toEqual({ votes: 1, voted: true, votesLeft: 9 });
    expect((await call('/api/fr/board', voter)).json.items[0]).toMatchObject({ voted: true, votes: 1 });
    const preflight = await fetch(`${base}/api/fr/${id}/vote`, { method: 'OPTIONS' });
    expect(preflight.headers.get('access-control-allow-methods')).toContain('DELETE');
    const unvote = await fetch(`${base}/api/fr/${id}/vote`, { method: 'DELETE', headers: { authorization: `Bearer ${voter}` } });
    expect(await unvote.json()).toEqual({ votes: 0, voted: false, votesLeft: 10 });
    expect((await call(`/api/fr/${id}/report`, voter, { reason: 'spam' })).json).toEqual({ reported: true });
    const owner = await signIn('owner');
    expect((await call(`/api/fr/admin/votes/${id}`, voter)).status).toBe(403);
    expect((await call(`/api/fr/admin/votes/${id}`, owner)).json.voters).toEqual([]);
    expect((await call(`/api/fr/admin/${id}/hide`, owner, { reason: 'look' })).json.status).toBe('review');
    expect((await call(`/api/fr/admin/${id}/open-voting`, owner, { publicTitle: 'A fishing pier', publicSummary: 'A wooden pier on Harbor Key for fishing.' })).json).toMatchObject({ status: 'voting', publicTitle: 'A fishing pier' });
  });

  it('serves the inbox and marks it read', async () => {
    const { call, signIn, fr } = await setup({ board: true, voteMinAccountDays: 0, voteMinPlaySeconds: 0 });
    const player = await signIn();
    expect((await call('/api/fr/inbox', null)).status).toBe(401);
    const id = (await call('/api/fr', player, { title: 'Fishing pier', body: 'A pier on Harbor Key where you can fish.' })).json.id as string;
    await fr.idle();
    const inbox = (await call('/api/fr/inbox', player)).json;
    expect(inbox.unread).toBe(1);
    expect(inbox.items[0]).toMatchObject({ requestId: id, kind: 'on_board', read: false, mine: true });
    expect((await call('/api/fr/inbox/read', player, { upTo: 'x' })).status).toBe(400);
    expect((await call('/api/fr/inbox/read', player, { upTo: inbox.items[0].id })).json).toEqual({ unread: 0 });
    expect((await call('/api/fr/inbox', player)).json.items[0].read).toBe(true);
  });

  it('has no board unless it is switched on', async () => {
    const { call } = await setup();
    expect((await call('/api/fr/board', null)).status).toBe(404);
  });
});
