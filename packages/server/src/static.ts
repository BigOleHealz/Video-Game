import { createReadStream, existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

/**
 * Sent with every file: no MIME sniffing (a .glb served as a script), no framing by other sites (clickjacking the
 * game page, which keeps the session token), and only the origin in the Referer sent to other sites.
 */
export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'SAMEORIGIN',
  'referrer-policy': 'strict-origin-when-cross-origin',
};

/** A file removed between the stat and the read would emit 'error' on an unwatched stream and exit the process. */
function streamTo(stream: ReturnType<typeof createReadStream>, res: ServerResponse): void {
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.ktx2': 'image/ktx2',
  '.webp': 'image/webp',
  '.hdr': 'image/vnd.radiance',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.svg', '.txt', '.wasm']);
/**
 * Models and HDR environments go out as Brotli only when the asset build wrote a `.br` copy (tools/assets
 * precompress.ts), streamed from disk: they are tens of MB in all, too much to hold in the server's 512 MB,
 * and gzipping them here would cost the tick's half CPU. Without a copy they go out as they are.
 */
const PRECOMPRESSED_ONLY = new Set(['.glb', '.hdr']);
/** Files under these prefixes are content-hashed or versioned by the build, so browsers may keep them. */
const IMMUTABLE_PREFIXES = ['/assets/', '/game-assets/', '/basis/'];
/**
 * Files under those prefixes that keep one name across builds. The asset manifest is the index of
 * every hashed file, so it must be revalidated each load: cached as immutable, phones kept a manifest
 * from before the building kit existed and drew grey boxes.
 */
const UNHASHED = /\/manifest\.json$/;

export function cacheControl(pathname: string): string {
  return IMMUTABLE_PREFIXES.some((p) => pathname.startsWith(p)) && !UNHASHED.test(pathname) ? 'public, max-age=31536000, immutable' : 'no-cache';
}

/**
 * Serves the built client from a directory. Text files go out as Brotli when the build wrote a
 * `.br` copy beside them (the client build does, at quality 11: a quarter smaller than gzip on the
 * main bundle, and compressing at that level here would cost seconds of the server's half CPU).
 * Otherwise they are gzipped once and kept in memory (the client is a few MB), so steady-state cost
 * per request is a stream or a buffer write.
 */
export function createStaticHandler(dir: string): (req: IncomingMessage, res: ServerResponse) => Promise<boolean> {
  const root = resolve(dir);
  const gzipCache = new Map<string, Buffer>();
  const brCache = new Map<string, Buffer>();

  return async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    } catch {
      return false;
    }
    // /preview is a page of the client (the lobby, no play), not a file.
    if (pathname === '/preview' || pathname === '/preview/') pathname = '/index.html';
    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = join(root, normalize(pathname));
    if (file !== root && !file.startsWith(root + sep)) return false;
    if (!existsSync(file) || !statSync(file).isFile()) return false;

    const ext = extname(file);
    const headers: Record<string, string | number> = {
      'content-type': TYPES[ext] ?? 'application/octet-stream',
      'cache-control': cacheControl(pathname),
      ...SECURITY_HEADERS,
    };
    const accepts = String(req.headers['accept-encoding'] ?? '');
    if (COMPRESSIBLE.has(ext) && /\bbr\b/.test(accepts) && existsSync(file + '.br')) {
      let body = brCache.get(file);
      if (!body) {
        body = await readFile(file + '.br');
        brCache.set(file, body);
      }
      res.writeHead(200, { ...headers, 'content-encoding': 'br', vary: 'accept-encoding', 'content-length': body.length });
      res.end(req.method === 'HEAD' ? undefined : body);
      return true;
    }
    if (PRECOMPRESSED_ONLY.has(ext) && /\bbr\b/.test(accepts) && existsSync(file + '.br')) {
      res.writeHead(200, { ...headers, 'content-encoding': 'br', vary: 'accept-encoding', 'content-length': statSync(file + '.br').size });
      if (req.method === 'HEAD') res.end();
      else streamTo(createReadStream(file + '.br'), res);
      return true;
    }
    const wantsGzip = COMPRESSIBLE.has(ext) && /\bgzip\b/.test(accepts);
    if (wantsGzip) {
      let body = gzipCache.get(file);
      if (!body) {
        body = gzipSync(await readFile(file), { level: 9 });
        gzipCache.set(file, body);
      }
      res.writeHead(200, { ...headers, 'content-encoding': 'gzip', vary: 'accept-encoding', 'content-length': body.length });
      res.end(req.method === 'HEAD' ? undefined : body);
      return true;
    }
    const size = statSync(file).size;
    // Media is fetched in ranges (Safari won't play a video from a server that ignores them).
    const range = byteRange(String(req.headers.range ?? ''), size);
    if (range === 'invalid') {
      res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
      return true;
    }
    if (range) {
      res.writeHead(206, { ...headers, 'accept-ranges': 'bytes', 'content-range': `bytes ${range.start}-${range.end}/${size}`, 'content-length': range.end - range.start + 1 });
      if (req.method === 'HEAD') res.end();
      else streamTo(createReadStream(file, { start: range.start, end: range.end }), res);
      return true;
    }
    res.writeHead(200, { ...headers, 'accept-ranges': 'bytes', 'content-length': size });
    if (req.method === 'HEAD') res.end();
    else streamTo(createReadStream(file), res);
    return true;
  };
}

/** A single `Range: bytes=a-b` (or `a-`, or `-n` for the last n), clamped to the file; null when absent or not a single byte range. */
export function byteRange(header: string, size: number): { start: number; end: number } | null | 'invalid' {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (!m[1] && !m[2])) return null;
  let start: number;
  let end: number;
  if (!m[1]) {
    start = Math.max(0, size - Number(m[2]));
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  }
  return start > end || start >= size ? 'invalid' : { start, end };
}
