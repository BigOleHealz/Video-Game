import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { isRole } from '@game/shared';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
import { AccountError, type AccountService } from './service';

/** A Google ID token is about 1.2 kB. */
const MAX_BODY = 4096;

const bearer = (req: IncomingMessage): string | null => {
  const header = req.headers.authorization;
  return header?.startsWith('Bearer ') ? header.slice(7).trim() || null : null;
};

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY) throw new AccountError(413, 'Too large');
    chunks.push(chunk);
  }
  try {
    const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    throw new AccountError(400, 'Bad JSON');
  }
}

/**
 * The account API (docs/ONLINE.md, O2), on the directory (today the only game service):
 * - `GET /api/config`: how to sign in (off, Google with our public client id, or dev).
 * - `POST /api/auth/google {credential}`: a Google ID token in, our session token and the account out.
 * - `GET /api/me`: the signed-in account, its role and saved progress (made on first sight).
 * - `GET /api/username?name=`: whether a name is free and allowed.
 * - `POST /api/username {username}`: pick or change your username.
 * - `POST /api/ticket`: a signed join ticket for the Join message.
 * - `DELETE /api/me`: delete your account and everything saved with it.
 * - `POST /api/admin/role {username, role}`: owner only.
 * - `POST /api/dev/sign-in {id?}`: dev auth only, a session token with no Google.
 * The rest need `Authorization: Bearer <session token>`. Returns false for paths it doesn't own.
 */
export function createAccountRoutes(service: AccountService | null, headers: (req: IncomingMessage) => Record<string, string>): (req: IncomingMessage, res: ServerResponse, path: string) => boolean {
  return (req, res, path) => {
    if (path !== '/api/config' && path !== '/api/me' && path !== '/api/username' && path !== '/api/ticket' && path !== '/api/admin/role' && path !== '/api/dev/sign-in' && path !== '/api/auth/google') return false;
    const send = (status: number, body: unknown): void => {
      if (res.headersSent) return void res.end();
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers(req) });
      res.end(status === 204 ? undefined : JSON.stringify(body));
    };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { ...headers(req), 'access-control-allow-methods': 'GET, POST, DELETE', 'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '600' });
      res.end();
      return true;
    }
    if (path === '/api/config') {
      send(200, service?.config ?? { auth: 'off' });
      return true;
    }
    if (!service) {
      send(404, { error: 'Accounts are off on this server' });
      return true;
    }
    const handle = async (): Promise<void> => {
      const method = req.method ?? 'GET';
      if (path === '/api/username' && method === 'GET') {
        const name = new URL(req.url ?? '/', 'http://x').searchParams.get('name') ?? '';
        const token = bearer(req);
        const account = token ? await service.identify(token).catch(() => undefined) : undefined;
        const problem = await service.check(name, account);
        return send(200, { available: problem === null, problem });
      }
      if (path === '/api/dev/sign-in' && method === 'POST') {
        // Dev auth only (AUTH_DEV_SECRET, never with SUPABASE_URL): a token for a new account, or for `id` to sign in as it again.
        const body = await readJson(req);
        const id = typeof body.id === 'string' && UUID.test(body.id) ? body.id : randomUUID();
        const { token, account } = await service.devSignIn(id);
        return send(200, await service.view(account, token));
      }
      if (path === '/api/auth/google' && method === 'POST') {
        const body = await readJson(req);
        const { token, account } = await service.signInWithGoogle(typeof body.credential === 'string' ? body.credential : '');
        return send(200, await service.view(account, token));
      }
      const { account, refreshed } = await service.identifySession(bearer(req));
      if (path === '/api/me' && method === 'GET') return send(200, await service.view(account, refreshed));
      if (path === '/api/me' && method === 'DELETE') {
        await service.delete(account);
        return send(204, null);
      }
      if (path === '/api/username' && method === 'POST') {
        const body = await readJson(req);
        const name = typeof body.username === 'string' ? body.username.trim() : '';
        return send(200, await service.view(await service.setUsername(account, name)));
      }
      if (path === '/api/ticket' && method === 'POST') return send(200, { ticket: service.ticket(account), name: account.username });
      if (path === '/api/admin/role' && method === 'POST') {
        const body = await readJson(req);
        if (typeof body.username !== 'string' || !isRole(body.role)) throw new AccountError(400, 'username and role please');
        await service.setRole(account, body.username, body.role);
        return send(200, { ok: true });
      }
      send(405, { error: 'Method not allowed' });
    };
    handle().catch((error: unknown) => {
      if (error instanceof AccountError) return send(error.status, { error: error.message });
      console.error('account API error', error);
      send(500, { error: 'Something went wrong. Try again in a moment.' });
    });
    return true;
  };
}
