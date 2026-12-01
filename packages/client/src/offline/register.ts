/**
 * The page's side of the opt-in asset cache. `?offline` registers the worker (sw.ts) and, once a world is running,
 * downloads the rest of the world in the background. Any page without the flag removes the worker, so the default
 * game never runs with one, even after an `?offline` visit. The cached files stay on disk for the next `?offline`
 * visit; without a worker nothing reads them.
 */
import { downloadBlocked, optedIn, SW_URL, worldFiles, type ManifestFiles } from './policy';

/** Debug state for tests and the console: `window.__offline`. */
export interface OfflineState {
  enabled: boolean;
  /** The worker answers this page's requests. False on the very first visit until it activates. */
  controlled: boolean;
  /** World files in the background download, and how many are on disk. */
  total: number;
  cached: number;
  /** Bytes the download fetched on this visit. */
  bytes: number;
  /** Why the download is waiting or stopped ('done' when every file is on disk). */
  status: string;
  /** Files that failed twice, with the reason; the next visit tries them again. */
  failed: string[];
  persisted?: boolean;
}

declare global {
  interface Window {
    __offline?: OfflineState;
  }
}

function isOurs(reg: ServiceWorkerRegistration): boolean {
  const script = reg.active?.scriptURL ?? reg.waiting?.scriptURL ?? reg.installing?.scriptURL ?? '';
  return script.endsWith(SW_URL);
}

/** Registers the worker on `?offline` pages and removes it everywhere else. Call once, first thing on the page. */
export function setupOfflineCache(href = location.href): OfflineState | null {
  if (!('serviceWorker' in navigator)) return null;
  if (!optedIn(href)) {
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.filter(isOurs).map((r) => r.unregister())))
      .catch(() => undefined);
    return null;
  }
  const state: OfflineState = { enabled: true, controlled: !!navigator.serviceWorker.controller, total: 0, cached: 0, bytes: 0, status: 'waiting', failed: [] };
  window.__offline = state;
  navigator.serviceWorker.addEventListener('controllerchange', () => (state.controlled = true));
  void navigator.serviceWorker.register(SW_URL, { scope: '/', updateViaCache: 'none' }).catch((error: unknown) => {
    state.status = `register failed: ${String(error)}`;
  });
  // Ask the browser not to evict the cache under storage pressure (granted silently or not at all).
  void navigator.storage?.persist?.().then((p) => (state.persisted = p), () => undefined);
  return state;
}

function ask<T>(worker: ServiceWorker, message: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = (e) => {
      const data = e.data as T & { error?: string };
      if (data.error) reject(new Error(data.error));
      else resolve(data);
    };
    worker.postMessage(message, [channel.port2]);
  });
}

const idle = (): Promise<void> =>
  new Promise((resolve) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(() => resolve(), { timeout: 2000 }) : setTimeout(resolve, 200)));
const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Files per message: small enough that one batch never holds the worker long, large enough to keep the line busy. */
const BATCH = 4;

/**
 * Downloads every world file not yet on disk, a few at a time in idle moments, after `delayMs` (so it never competes
 * with the first load). Pauses while the tab is hidden; stops on a metered or slow connection or when the quota is
 * short. Also drops cached files the current build no longer lists. Runs once per page.
 */
let started = false;
export async function downloadWorld(state: OfflineState, delayMs = 20_000): Promise<void> {
  if (started) return;
  started = true;
  const reg = await navigator.serviceWorker.ready;
  const worker = reg.active;
  if (!worker) return;
  const res = await fetch('/game-assets/manifest.json', { cache: 'no-cache' }).catch(() => null);
  if (!res?.ok) {
    state.status = 'no manifest';
    return;
  }
  const manifest = (await res.json()) as ManifestFiles;
  const files = worldFiles(manifest);
  const sizes = new Map<string, number>();
  for (const m of Object.values(manifest.models ?? {})) for (const l of m.lods) if (l.bytes) sizes.set('/game-assets/' + l.file, l.bytes);
  const bundle = await fetch('/offline-bundle.json', { cache: 'no-cache' }).then((r) => (r.ok ? (r.json() as Promise<string[]>) : []), () => []);
  // The build's own list of its files: anything older under these prefixes is from a previous build.
  await ask(worker, { kind: 'prune', keep: [...files, ...bundle.map((f) => '/' + f)], prefixes: bundle.length ? ['/game-assets/', '/assets/'] : ['/game-assets/'] }).catch(() => undefined);
  const bundleFiles = bundle.map((f) => '/' + f).filter((f) => f.startsWith('/assets/'));
  const all = [...bundleFiles, ...files];
  let missing = (await ask<{ missing: string[] }>(worker, { kind: 'missing', urls: all })).missing;
  state.total = all.length;
  state.cached = all.length - missing.length;
  if (!missing.length) {
    state.status = 'done';
    return;
  }
  state.status = 'waiting';
  await wait(delayMs);
  const retry: string[] = [];
  let retried = false;
  while (missing.length || (!retried && retry.length)) {
    if (!missing.length) {
      // One more try for the files that failed (a dropped connection mid-file).
      retried = true;
      missing = retry.splice(0);
    }
    const need = missing.reduce((sum, f) => sum + (sizes.get(f) ?? 200_000), 0);
    const nav = navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string; type?: string } };
    const storage = await navigator.storage?.estimate?.().catch(() => undefined);
    const blocked = downloadBlocked({ ...(nav.connection ? { connection: nav.connection } : {}), ...(storage ? { storage } : {}), need, hidden: document.hidden });
    if (blocked === 'hidden') {
      state.status = 'paused (tab hidden)';
      await new Promise<void>((resolve) => document.addEventListener('visibilitychange', () => resolve(), { once: true }));
      continue;
    }
    if (blocked) {
      state.status = `stopped (${blocked})`;
      return;
    }
    state.status = 'downloading';
    await idle();
    const batch = missing.slice(0, BATCH);
    const result = await ask<{ bytes: number; failed: string[] }>(worker, { kind: 'download', urls: batch }).catch((error: unknown) => ({ bytes: 0, failed: batch.map((u) => `${u}: ${String(error)}`) }));
    state.bytes += result.bytes;
    missing = missing.slice(BATCH);
    state.cached += batch.length - result.failed.length;
    if (retried) state.failed.push(...result.failed);
    else retry.push(...result.failed.map((f) => f.slice(0, f.indexOf(': '))));
    if (result.failed.length === batch.length && batch.length > 1) {
      state.status = 'stopped (network)';
      return;
    }
  }
  state.status = state.failed.length ? `done (${state.failed.length} failed)` : 'done';
}
