/**
 * The opt-in asset cache's service worker, built to /offline-sw.js (vite.config.ts offlineWorker). It answers
 * only pages opened with `?offline`: requests from any other page go to the network untouched, so the default
 * game behaves exactly as without it. Rules are in policy.ts.
 */
import { ASSET_CACHE, CACHES, cacheFor, cacheKey, optedIn, staleEntries, strategyFor, type RequestInfo } from './policy';

// The worker's globals, typed here: the client compiles against the DOM library, which doesn't have them.
interface ExtendableEvent extends Event {
  waitUntil(p: Promise<unknown>): void;
}
interface FetchEvent extends ExtendableEvent {
  request: Request;
  clientId: string;
  respondWith(r: Promise<Response>): void;
}
interface ExtendableMessageEvent extends ExtendableEvent {
  data: unknown;
  ports: readonly MessagePort[];
}
interface WorkerScope {
  location: Location;
  registration: { unregister(): Promise<boolean> };
  clients: { claim(): Promise<void>; get(id: string): Promise<{ url: string } | undefined> };
  skipWaiting(): Promise<void>;
  addEventListener(type: 'install' | 'activate', fn: (e: ExtendableEvent) => void): void;
  addEventListener(type: 'fetch', fn: (e: FetchEvent) => void): void;
  addEventListener(type: 'message', fn: (e: ExtendableMessageEvent) => void): void;
}
const scope = self as unknown as WorkerScope;
const origin = scope.location.origin;

scope.addEventListener('install', (e) => e.waitUntil(scope.skipWaiting()));
scope.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      // A future cache version drops the old ones here.
      for (const name of await caches.keys()) if (name.startsWith('game-offline-') && !(CACHES as readonly string[]).includes(name)) await caches.delete(name);
      await scope.clients.claim();
    })(),
  );
});

/** Whether each page (by client id) opted in. A page's URL is fixed for its life, so one lookup is enough. */
const pages = new Map<string, boolean>();
async function pageOptedIn(clientId: string): Promise<boolean> {
  if (!clientId) return false;
  let on = pages.get(clientId);
  if (on === undefined) {
    const client = await scope.clients.get(clientId);
    on = !!client && optedIn(client.url);
    if (client) pages.set(clientId, on);
    if (pages.size > 64) pages.delete(pages.keys().next().value!);
  }
  return on;
}

async function cacheFirst(request: Request, key: string): Promise<Response> {
  const cache = await caches.open(ASSET_CACHE);
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.status === 200 && res.type === 'basic') await cache.put(key, res.clone()).catch(() => undefined);
  return res;
}

async function networkFirst(request: Request, key: string, cacheName: string): Promise<Response> {
  try {
    const res = await fetch(request);
    if (res.status === 200 && res.type === 'basic') {
      const copy = res.clone();
      void caches.open(cacheName).then((c) => c.put(key, copy)).catch(() => undefined);
    }
    return res;
  } catch (error) {
    const hit = await (await caches.open(cacheName)).match(key);
    if (hit) return hit;
    throw error;
  }
}

async function handle(e: FetchEvent, info: RequestInfo): Promise<Response> {
  const strategy = strategyFor(info, origin);
  const key = cacheKey(info);
  if (strategy === 'cache-first') return cacheFirst(e.request, key);
  return networkFirst(e.request, key, cacheFor('network-first'));
}

scope.addEventListener('fetch', (e) => {
  const request = e.request;
  const info: RequestInfo = { url: request.url, method: request.method, navigate: request.mode === 'navigate', range: request.headers.has('range') };
  if (strategyFor(info, origin) === 'bypass') return;
  if (info.navigate) {
    // A page without the flag: leave it to the network, and step aside for good (that page unregisters too).
    if (!optedIn(request.url)) {
      void scope.registration.unregister();
      return;
    }
    e.respondWith(handle(e, info));
    return;
  }
  // Answer only for pages that opted in. Deciding needs the page's URL, which is async, so this answers
  // every in-scope request and passes the others straight to the network.
  e.respondWith(pageOptedIn(e.clientId).then((on) => (on ? handle(e, info) : fetch(request))));
});

/** Messages from the page (register.ts): download a batch, drop files a build no longer uses, or count. */
type Message = { kind: 'download'; urls: string[] } | { kind: 'prune'; keep: string[]; prefixes: string[] } | { kind: 'missing'; urls: string[] };

scope.addEventListener('message', (e) => {
  const msg = e.data as Message;
  const port = e.ports[0];
  if (!port || !msg || typeof msg !== 'object') return;
  e.waitUntil(
    (async () => {
      const cache = await caches.open(ASSET_CACHE);
      if (msg.kind === 'missing') {
        const missing: string[] = [];
        for (const url of msg.urls) if (!(await cache.match(new URL(url, origin).href))) missing.push(url);
        port.postMessage({ missing });
      } else if (msg.kind === 'download') {
        let bytes = 0;
        let failed = 0;
        for (const url of msg.urls) {
          const key = new URL(url, origin).href;
          if (await cache.match(key)) continue;
          try {
            const res = await fetch(key, { priority: 'low' } as RequestInit);
            if (res.status !== 200) throw new Error(String(res.status));
            const body = await res.arrayBuffer();
            bytes += body.byteLength;
            // Only the type: the body is already decoded, so the wire's encoding and length no longer apply.
            await cache.put(key, new Response(body, { headers: { 'content-type': res.headers.get('content-type') ?? 'application/octet-stream' } }));
          } catch {
            failed++;
          }
        }
        port.postMessage({ bytes, failed });
      } else if (msg.kind === 'prune') {
        const keep = new Set(msg.keep.map((u) => new URL(u, origin).href));
        const prefixes = msg.prefixes.map((p) => new URL(p, origin).href);
        const stale = staleEntries((await cache.keys()).map((r) => r.url), keep, prefixes);
        for (const url of stale) await cache.delete(url);
        port.postMessage({ removed: stale.length });
      }
    })().catch((error: unknown) => port.postMessage({ error: String(error) })),
  );
});
