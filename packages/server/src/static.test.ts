import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, get as httpGet, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync, brotliDecompressSync, gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { byteRange, cacheControl, createStaticHandler } from './static';

describe('static client', () => {
  let dir: string;
  let server: Server;
  let base: string;
  const script = 'console.log("game");\n'.repeat(200);

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'static-'));
    writeFileSync(join(dir, 'with-br.js'), script);
    writeFileSync(join(dir, 'with-br.js.br'), brotliCompressSync(script));
    writeFileSync(join(dir, 'plain.js'), script);
    writeFileSync(join(dir, 'model.glb'), script);
    writeFileSync(join(dir, 'model.glb.br'), brotliCompressSync(script));
    writeFileSync(join(dir, 'raw.glb'), script);
    writeFileSync(join(dir, 'manifest.webmanifest'), '{}');
    writeFileSync(join(dir, 'favicon.ico'), 'ico');
    const handle = createStaticHandler(dir);
    server = createServer((req, res) => void handle(req, res).then((ok) => { if (!ok) res.writeHead(404).end(); }));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const address = server.address();
    base = `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
  });

  afterAll(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('sends nosniff, same-origin framing and a referrer policy with every file', async () => {
    const r = await fetch(base + '/plain.js');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(r.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
  });

  it('serves the web manifest and favicon with their own content types', async () => {
    const manifest = await fetch(base + '/manifest.webmanifest');
    expect(manifest.headers.get('content-type')).toBe('application/manifest+json');
    const ico = await fetch(base + '/favicon.ico');
    expect(ico.headers.get('content-type')).toBe('image/x-icon');
  });

  // node:http, not fetch: fetch decodes the body and hides which encoding came back.
  const get = (path: string, encoding: string) =>
    new Promise<{ encoding: string | undefined; body: Buffer }>((resolve, reject) => {
      httpGet(base + path, { headers: { 'accept-encoding': encoding } }, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve({ encoding: res.headers['content-encoding'], body: Buffer.concat(chunks) }));
      }).on('error', reject);
    });

  it('sends the build\'s Brotli copy to browsers that accept it', async () => {
    const r = await get('/with-br.js', 'gzip, deflate, br');
    expect(r.encoding).toBe('br');
    expect(brotliDecompressSync(r.body).toString()).toBe(script);
  });

  it('falls back to gzip without a Brotli copy or Brotli support', async () => {
    for (const [path, enc] of [['/plain.js', 'gzip, br'], ['/with-br.js', 'gzip']] as const) {
      const r = await get(path, enc);
      expect(r.encoding).toBe('gzip');
      expect(gunzipSync(r.body).toString()).toBe(script);
    }
  });

  it('sends a model\'s Brotli copy, and the model as it is otherwise (never gzipped on the fly)', async () => {
    const br = await get('/model.glb', 'gzip, deflate, br');
    expect(br.encoding).toBe('br');
    expect(brotliDecompressSync(br.body).toString()).toBe(script);
    for (const [path, enc] of [['/model.glb', 'gzip'], ['/raw.glb', 'gzip, br']] as const) {
      const r = await get(path, enc);
      expect(r.encoding).toBeUndefined();
      expect(r.body.toString()).toBe(script);
    }
  });

  it('keeps hashed files immutable and the manifest revalidated', () => {
    expect(cacheControl('/assets/index-abc.js')).toContain('immutable');
    expect(cacheControl('/game-assets/manifest.json')).toBe('no-cache');
    // The offline cache's worker and its file list keep one name: browsers must revalidate them (client src/offline).
    expect(cacheControl('/offline-sw.js')).toBe('no-cache');
    expect(cacheControl('/offline-bundle.json')).toBe('no-cache');
  });

  it('serves byte ranges of media, as Safari needs to play a video', async () => {
    writeFileSync(join(dir, 'clip.mp4'), Buffer.from('0123456789'));
    const res = await new Promise<{ status: number; type: string | undefined; range: string | undefined; body: string }>((resolve, reject) => {
      httpGet(base + '/clip.mp4', { headers: { range: 'bytes=2-5' } }, (r) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => resolve({ status: r.statusCode ?? 0, type: r.headers['content-type'], range: r.headers['content-range'], body: Buffer.concat(chunks).toString() }));
      }).on('error', reject);
    });
    expect(res).toEqual({ status: 206, type: 'video/mp4', range: 'bytes 2-5/10', body: '2345' });
    expect(byteRange('bytes=4-', 10)).toEqual({ start: 4, end: 9 });
    expect(byteRange('bytes=-3', 10)).toEqual({ start: 7, end: 9 });
    expect(byteRange('bytes=0-99', 10)).toEqual({ start: 0, end: 9 });
    expect(byteRange('bytes=12-', 10)).toBe('invalid');
    expect(byteRange('', 10)).toBeNull();
    expect(byteRange('bytes=0-1,4-5', 10)).toBeNull();
  });
});
