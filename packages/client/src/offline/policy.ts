/**
 * Rules for the opt-in asset cache (`?offline`): which requests the service worker may answer from disk, what
 * the background download fetches, and when it may run. Pure, so it is unit tested and shared by the worker
 * (sw.ts) and the page (register.ts). Nothing here touches the default game: without `?offline` in the page's
 * URL no worker is registered and an old one is removed.
 */

/** The URL flag that turns the cache on, for that page only. */
export const OFFLINE_PARAM = 'offline';
/** The worker's script, at the site root so its scope covers the whole game. Not hashed: browsers revalidate it. */
export const SW_URL = '/offline-sw.js';
/** Content-hashed files (game assets, the client bundle). Kept until a build no longer lists them. */
export const ASSET_CACHE = 'game-offline-assets-v1';
/** Files that keep one name across builds (the page, the asset manifest, the KTX2 transcoder): network first. */
export const SHELL_CACHE = 'game-offline-shell-v1';
export const CACHES = [ASSET_CACHE, SHELL_CACHE] as const;

/** Whether a page at this URL asked for the cache. */
export function optedIn(url: string): boolean {
  try {
    return new URL(url).searchParams.has(OFFLINE_PARAM);
  } catch {
    return false;
  }
}

/**
 * - `cache-first`: the name changes whenever the content does, so a cached copy can never be stale.
 * - `network-first`: one name across builds. Always asked of the server (a new build shows at once); the cached
 *   copy is only for when the network is down. The asset manifest is here on purpose: cached as immutable it once
 *   drew every building as a grey box on phones (server static.ts UNHASHED).
 * - `bypass`: the worker leaves it alone (the socket, the API, dev modules, streamed media).
 */
export type Strategy = 'cache-first' | 'network-first' | 'bypass';

export interface RequestInfo {
  url: string;
  method: string;
  /** A navigation (the page itself). */
  navigate: boolean;
  /** Has a Range header: <audio> streams songs in ranges, which a whole cached response would break on Safari. */
  range: boolean;
}

const HASHED = /\.[0-9a-f]{8,}\.[a-z0-9]+$|-[A-Za-z0-9_-]{8}\.(?:js|css|wasm)$/;

export function strategyFor(req: RequestInfo, origin: string): Strategy {
  if (req.method !== 'GET' || req.range) return 'bypass';
  let url: URL;
  try {
    url = new URL(req.url);
  } catch {
    return 'bypass';
  }
  if (url.origin !== origin) return 'bypass';
  if (req.navigate) return 'network-first';
  const path = url.pathname;
  if (path === '/game-assets/manifest.json') return 'network-first';
  // Built assets and the bundle are hashed by the build; anything there without a hash is treated as mutable.
  if (path.startsWith('/game-assets/') || path.startsWith('/assets/')) return HASHED.test(path) ? 'cache-first' : 'network-first';
  if (path.startsWith('/basis/')) return 'network-first';
  return 'bypass';
}

/** The cache key: navigations drop the query, so `/?offline&play` and `/?offline` share one cached page. */
export function cacheKey(req: RequestInfo): string {
  const url = new URL(req.url);
  if (req.navigate) return url.origin + url.pathname;
  return url.href;
}

export function cacheFor(strategy: Exclude<Strategy, 'bypass'>): string {
  return strategy === 'cache-first' ? ASSET_CACHE : SHELL_CACHE;
}

/** The parts of the asset manifest the download reads (tools/assets/src/manifest.ts). */
export interface ManifestFiles {
  models?: Record<string, { lods: { file: string; bytes?: number }[] }>;
  clips?: Record<string, { file: string }>;
  materials?: Record<string, { sizes: Record<string, Record<string, string>> }>;
  environments?: Record<string, string>;
  audio?: { sounds?: Record<string, { files: Record<string, string>[] }> };
}

/**
 * Every built file the game can load, as site paths: all model LODs, clip sets, both material sizes, the interior
 * environments and the sound effects. Songs are left out: <audio> streams them in ranges, which the worker passes
 * through (see `RequestInfo.range`).
 */
export function worldFiles(manifest: ManifestFiles, base = '/game-assets/'): string[] {
  const files = new Set<string>();
  for (const m of Object.values(manifest.models ?? {})) for (const l of m.lods) files.add(l.file);
  for (const c of Object.values(manifest.clips ?? {})) files.add(c.file);
  for (const m of Object.values(manifest.materials ?? {})) for (const maps of Object.values(m.sizes)) for (const f of Object.values(maps)) files.add(f);
  for (const f of Object.values(manifest.environments ?? {})) files.add(f);
  for (const s of Object.values(manifest.audio?.sounds ?? {})) for (const take of s.files) for (const f of Object.values(take)) files.add(f);
  return [...files].map((f) => base + f);
}

/**
 * Cached URLs a build no longer uses: those under one of `prefixes` that `keep` doesn't list. Only the prefixes
 * the caller has a full list for are touched, and an empty list removes nothing, so a failed fetch of the list
 * can't empty the cache.
 */
export function staleEntries(cached: readonly string[], keep: ReadonlySet<string>, prefixes: readonly string[]): string[] {
  if (keep.size === 0 || prefixes.length === 0) return [];
  return cached.filter((url) => prefixes.some((p) => url.startsWith(p)) && !keep.has(url));
}

export interface DownloadConditions {
  /** navigator.connection, where the browser has it (Chrome; not Safari or Firefox). */
  connection?: { saveData?: boolean; effectiveType?: string; type?: string };
  /** navigator.storage.estimate(). */
  storage?: { usage?: number; quota?: number };
  /** Bytes the download still needs. */
  need: number;
  hidden: boolean;
}

/** Headroom left free in the origin's quota for everything else the browser keeps. */
export const QUOTA_MARGIN = 200 * 1024 * 1024;

/** Why the background download may not run now, or null when it may. */
export function downloadBlocked(c: DownloadConditions): string | null {
  if (c.hidden) return 'hidden';
  const conn = c.connection;
  if (conn?.saveData) return 'save-data';
  if (conn?.type === 'cellular') return 'cellular';
  if (conn?.effectiveType && conn.effectiveType !== '4g') return 'slow-network';
  const quota = c.storage?.quota;
  if (quota !== undefined && quota - (c.storage?.usage ?? 0) < c.need + QUOTA_MARGIN) return 'quota';
  return null;
}
