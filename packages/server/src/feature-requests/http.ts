import type { IncomingMessage, ServerResponse } from 'node:http';
import { AccountError } from '../accounts/errors';
import type { AccountService } from '../accounts/service';
import { FakePayments } from './payments';
import type { FeatureRequestService } from './service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A request with a 6,000-character spec plus JSON escaping fits easily. */
const MAX_JSON = 32 * 1024;
/** Stripe events are a few kB; a build callback is tiny. */
const MAX_RAW = 256 * 1024;
const ADMIN_ACTIONS = new Set(['approve', 'reject', 'spec', 'retry', 'built', 'ship', 'reject-result', 'refund', 'open-voting', 'hide', 'veto', 'release', 'void']);

async function readRaw(req: IncomingMessage, max: number): Promise<Buffer> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > max) throw new AccountError(413, 'Too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const raw = await readRaw(req, MAX_JSON);
  try {
    const body: unknown = JSON.parse(raw.toString('utf8') || '{}');
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  } catch {
    throw new AccountError(400, 'Bad JSON');
  }
}

const bearer = (req: IncomingMessage): string | null => {
  const header = req.headers.authorization;
  return header?.startsWith('Bearer ') ? header.slice(7).trim() || null : null;
};

/** This server's own base URL as the browser reached it (Render's proxy sets x-forwarded-proto). */
function serverBase(req: IncomingMessage): string {
  const proto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim() || 'http';
  const host = req.headers['x-forwarded-host'] ?? req.headers.host ?? 'localhost';
  return `${proto}://${Array.isArray(host) ? host[0] : host}`;
}

/**
 * Where to send a payer back: the page's own origin when the browser vouches for it (the Origin header matches) or it
 * is an allowed client origin; otherwise this server.
 */
function returnTo(req: IncomingMessage, asked: unknown, allowedOrigins: readonly string[]): string {
  const base = serverBase(req);
  if (typeof asked !== 'string') return base;
  let origin: string;
  try {
    origin = new URL(asked).origin;
  } catch {
    return base;
  }
  // The caller's own Origin header counts only in dev (no allow-list): anyone can send any Origin from a script, and a
  // checkout that returns to a site of their choosing is a phishing link with our name on the payment page.
  if (allowedOrigins.includes(origin) || origin === base || (allowedOrigins.length === 0 && origin === req.headers.origin)) return origin;
  return base;
}

const escapeHtml = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * The feature-request API (docs/FEATURE-REQUESTS.md, "API"). Returns false for paths it doesn't own.
 * - `GET /api/fr`, `POST /api/fr`, `POST /api/fr/:id/cancel`, `POST /api/fr/:id/checkout`: players.
 * - `GET /api/fr/board[?sort=]` (anyone), `POST|DELETE /api/fr/:id/vote`, `POST /api/fr/:id/report`: the public board (FR6);
 *   `POST /api/fr/:id/preview {up}`: a thumb on the shared preview (FR9);
 *   `POST|DELETE /api/fr/:id/pledge`, `POST /api/fr/pledges/:id/retry`: pledges (FR10).
 * - `GET /api/fr/admin[?status=]`, `POST /api/fr/admin/:id/<action>`, `GET /api/fr/admin/votes/:id`: owner and admins.
 * - `POST /api/stripe/webhook`: the payment provider (signature checked).
 * - `POST /api/fr/build-callback`: the build workflow (signature checked).
 * - `GET /api/fr/dev/checkout`, `POST /api/fr/dev/checkout`: the fake provider's checkout page (dev only).
 */
export function createFeatureRequestRoutes(
  fr: FeatureRequestService,
  accounts: AccountService,
  headers: (req: IncomingMessage) => Record<string, string>,
  allowedOrigins: readonly string[] = [],
  addressOf: (req: IncomingMessage) => string = (req) => req.socket.remoteAddress ?? '',
): (req: IncomingMessage, res: ServerResponse, path: string) => boolean {
  return (req, res, path) => {
    if (!(path === '/api/fr' || path.startsWith('/api/fr/') || path === '/api/stripe/webhook')) return false;
    const send = (status: number, body: unknown): void => {
      if (res.headersSent) return void res.end();
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers(req) });
      res.end(JSON.stringify(body));
    };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { ...headers(req), 'access-control-allow-methods': 'GET, POST, DELETE', 'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '600' });
      res.end();
      return true;
    }
    const method = req.method ?? 'GET';
    const handle = async (): Promise<void> => {
      if (path === '/api/stripe/webhook' && method === 'POST') {
        if (!fr.payments) return send(404, { error: 'Payments are off' });
        const raw = await readRaw(req, MAX_RAW);
        let event;
        try {
          event = fr.payments.parseWebhook(raw, req.headers);
        } catch {
          return send(400, { error: 'Bad signature' });
        }
        await fr.applyPaymentEvent(event);
        return send(200, { received: true });
      }
      if (path === '/api/fr/build-callback' && method === 'POST') {
        if (!fr.builds?.parseCallback) return send(404, { error: 'Builds call back only from a build runner' });
        const raw = await readRaw(req, MAX_RAW);
        let result;
        try {
          result = fr.builds.parseCallback(raw, req.headers, Date.now());
        } catch {
          return send(401, { error: 'Bad signature' });
        }
        await fr.applyBuildResult(result);
        return send(200, { ok: true });
      }
      if (path === '/api/fr/dev/checkout') return devCheckout(req, res, fr);

      // The board is public: guests see it (and are told to sign in to vote).
      if (path === '/api/fr/board' && method === 'GET') {
        const token = bearer(req);
        const viewer = token ? await accounts.identify(token).catch(() => null) : null;
        return send(200, await fr.board(viewer, new URL(req.url ?? '/', 'http://x').searchParams.get('sort')));
      }

      const { account } = await accounts.identifySession(bearer(req));
      if (path === '/api/fr' && method === 'GET') return send(200, await fr.list(account));
      if (path === '/api/fr' && method === 'POST') return send(200, await fr.submit(account, await readJson(req)));
      if (path === '/api/fr/inbox' && method === 'GET') return send(200, await fr.inbox(account));
      if (path === '/api/fr/inbox/read' && method === 'POST') return send(200, await fr.markInboxRead(account, (await readJson(req)).upTo));
      if (path === '/api/fr/admin' && method === 'GET') return send(200, await fr.adminList(account, new URL(req.url ?? '/', 'http://x').searchParams.get('status')));
      const parts = path.split('/').slice(3); // after /api/fr/
      if (path === '/api/fr/admin/auto-build' && method === 'POST') return send(200, await fr.setAutoPaused(account, (await readJson(req)).paused));
      if (parts[0] === 'admin' && parts[1] === 'votes' && parts.length === 3 && method === 'GET') {
        if (!UUID.test(parts[2]!)) return send(404, { error: 'Not found' });
        return send(200, { voters: await fr.voters(account, parts[2]!) });
      }
      if (parts.length === 2 && UUID.test(parts[0]!) && parts[1] === 'vote') {
        if (method === 'POST') return send(200, await fr.vote(account, parts[0]!, { ip: addressOf(req), installId: (await readJson(req)).installId }));
        if (method === 'DELETE') return send(200, await fr.unvote(account, parts[0]!));
      }
      if (parts.length === 2 && UUID.test(parts[0]!) && parts[1] === 'pledge') {
        if (method === 'POST') {
          const body = await readJson(req);
          return send(200, await fr.pledge(account, parts[0]!, body, { returnTo: returnTo(req, body.returnTo, allowedOrigins), serverBase: serverBase(req) }));
        }
        if (method === 'DELETE') return send(200, await fr.unpledge(account, parts[0]!));
      }
      if (parts.length === 3 && parts[0] === 'pledges' && UUID.test(parts[1]!) && parts[2] === 'retry' && method === 'POST') {
        const body = await readJson(req);
        return send(200, await fr.retryPledge(account, parts[1]!, { returnTo: returnTo(req, body.returnTo, allowedOrigins), serverBase: serverBase(req) }));
      }
      if (parts[0] === 'admin' && parts.length === 3 && method === 'POST') {
        const [, id, action] = parts as [string, string, string];
        if (!UUID.test(id) || !ADMIN_ACTIONS.has(action)) return send(404, { error: 'Not found' });
        const body = await readJson(req);
        if (action === 'approve') return send(200, await fr.approve(account, id, body));
        if (action === 'spec') return send(200, await fr.saveDraft(account, id, body));
        if (action === 'reject') return send(200, await fr.reject(account, id, body.reason));
        if (action === 'retry') return send(200, await fr.retry(account, id));
        if (action === 'built') return send(200, await fr.markBuilt(account, id, body.prNumber));
        if (action === 'ship') return send(200, await fr.ship(account, id));
        if (action === 'reject-result') return send(200, await fr.rejectResult(account, id, body.reason));
        if (action === 'open-voting') return send(200, await fr.openVoting(account, id, body));
        if (action === 'hide') return send(200, await fr.hide(account, id, body.reason));
        if (action === 'void') return send(200, await fr.voidVotes(account, id, body));
        if (action === 'veto') return send(200, await fr.veto(account, id, body.reason));
        if (action === 'release') return send(200, await fr.releaseNow(account, id));
        return send(200, await fr.refund(account, id));
      }
      if (parts.length === 2 && UUID.test(parts[0]!) && method === 'POST') {
        const id = parts[0]!;
        if (parts[1] === 'cancel') return send(200, await fr.cancel(account, id));
        if (parts[1] === 'report') return send(200, await fr.reportRequest(account, id, (await readJson(req)).reason));
        if (parts[1] === 'preview') return send(200, await fr.react(account, id, (await readJson(req)).up));
        if (parts[1] === 'sponsor') {
          const body = await readJson(req);
          return send(200, await fr.sponsor(account, id, body.acceptTerms, { returnTo: returnTo(req, body.returnTo, allowedOrigins), serverBase: serverBase(req) }));
        }
        if (parts[1] === 'checkout') {
          const body = await readJson(req);
          return send(200, await fr.checkout(account, id, body.acceptTerms, { returnTo: returnTo(req, body.returnTo, allowedOrigins), serverBase: serverBase(req) }));
        }
      }
      send(404, { error: 'Not found' });
    };
    handle().catch((error: unknown) => {
      if (error instanceof AccountError) return send(error.status, { error: error.message });
      console.error('feature request API error', error);
      send(500, { error: 'Something went wrong. Try again in a moment.' });
    });
    return true;
  };
}

/** The fake provider's checkout page: what Stripe's hosted page does, in two buttons. Dev and tests only. */
async function devCheckout(req: IncomingMessage, res: ServerResponse, fr: FeatureRequestService): Promise<void> {
  const fake = fr.payments instanceof FakePayments ? fr.payments : null;
  if (!fake) {
    res.writeHead(404).end();
    return;
  }
  if (req.method === 'POST') {
    const form = new URLSearchParams((await readRaw(req, 4096)).toString('utf8'));
    const sessionId = form.get('session') ?? '';
    const session = fake.sessions.get(sessionId);
    if (!session) {
      res.writeHead(404).end();
      return;
    }
    fake.sessions.delete(sessionId);
    if (form.get('pay') === '1' && session.kind === 'setup') await fr.applyPaymentEvent({ id: `fake_evt_${sessionId}`, type: 'pledge_saved', sessionId, customerId: 'fake_cus', paymentMethod: `fake_pm_${sessionId}` });
    else if (form.get('pay') === '1') await fr.applyPaymentEvent({ id: `fake_evt_${sessionId}`, type: 'paid', sessionId, paymentIntent: `fake_pi_${sessionId}`, amountCents: session.amountCents });
    else await fr.applyPaymentEvent({ id: `fake_evt_${sessionId}`, type: 'expired', sessionId });
    res.writeHead(303, { location: form.get('pay') === '1' ? session.successUrl : session.cancelUrl }).end();
    return;
  }
  const sessionId = new URL(req.url ?? '/', 'http://x').searchParams.get('session') ?? '';
  const session = fake.sessions.get(sessionId);
  if (!session) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('This test checkout has finished or expired.');
    return;
  }
  const amount = `$${(session.amountCents / 100).toFixed(2)}`;
  const setup = session.kind === 'setup';
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Test checkout</title>
<style>body{margin:0;background:#f5f6f8;font:16px/1.5 system-ui,sans-serif;color:#1a1d21}main{max-width:420px;margin:48px auto;padding:24px 16px;background:#fff;border-radius:12px;box-shadow:0 2px 12px #0002}
h1{font-size:20px;margin:0 0 4px}.amt{font-size:32px;font-weight:700;margin:12px 0}.note{background:#fff4d6;padding:8px 12px;border-radius:8px;font-size:14px}
button{font:inherit;padding:12px;border:0;border-radius:8px;width:100%;margin-top:12px;cursor:pointer}.pay{background:#2b6ef2;color:#fff;font-weight:600}.cancel{background:#e9ebef}</style></head>
<body><main><h1>${escapeHtml(session.title)}</h1><div class="amt">${amount}</div><p class="note">${setup ? 'Test pledge: saves a pretend card. You’d be charged only if the request ships.' : 'Test checkout: no real payment is taken.'} In production this is Stripe's page.</p>
<form method="post"><input type="hidden" name="session" value="${escapeHtml(sessionId)}"><input type="hidden" name="pay" value="1"><button class="pay" type="submit">${setup ? `Save card for a ${amount} pledge` : `Pay ${amount}`}</button></form>
<form method="post"><input type="hidden" name="session" value="${escapeHtml(sessionId)}"><input type="hidden" name="pay" value="0"><button class="cancel" type="submit">Cancel</button></form></main></body></html>`);
}
