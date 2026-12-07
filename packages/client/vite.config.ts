import { createHash } from 'node:crypto';
import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import { build, defineConfig, type Plugin } from 'vite';

import { CITY_WITH_BASE } from '../shared/src/world/military';
import { isleField } from '../shared/src/viaduct-physics';

const root = import.meta.dirname;
const basisDir = resolve(root, 'node_modules/three/examples/jsm/libs/basis');
/** Built by tools/assets. Not committed. */
const builtAssets = resolve(root, '../../dist-assets');

/** Bake the same Rapier heights a room generates. The client bundle names its matching grid by content hash. */
function islandTerrain(): Plugin {
  const grids = CITY_WITH_BASE.lands.filter((land) => land.outline).map((land) => {
    const { heights } = isleField(land);
    return Buffer.from(heights.buffer, heights.byteOffset, heights.byteLength);
  });
  const bytes = gzipSync(Buffer.concat(grids));
  const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
  const fileName = `assets/isle-heights-${hash}.bin.gz`;
  return {
    name: 'island-terrain',
    config: () => ({ define: { 'import.meta.env.ISLE_HEIGHTS_FILE': JSON.stringify(fileName) } }),
    generateBundle() { this.emitFile({ type: 'asset', fileName, source: bytes }); },
    configureServer(server) {
      server.middlewares.use('/' + fileName, (_req, res) => {
        res.setHeader('content-type', 'application/octet-stream');
        res.end(bytes);
      });
    },
  };
}

/** Serves and ships the KTX2 transcoder and the built assets without committing copies to the repo. */
function staticDirs(): Plugin {
  const dirs = [
    { url: '/basis/', dir: basisDir },
    { url: '/game-assets/', dir: builtAssets },
  ];
  return {
    name: 'game-static-dirs',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const match = dirs.find((d) => req.url?.startsWith(d.url));
        if (!match || !req.url) return next();
        const file = join(match.dir, decodeURIComponent(req.url.slice(match.url.length).split('?')[0] ?? ''));
        if (!file.startsWith(match.dir) || !existsSync(file)) return next();
        if (file.endsWith('.wasm')) res.setHeader('content-type', 'application/wasm');
        res.end(readFileSync(file));
      });
    },
    writeBundle(options) {
      const out = options.dir ?? resolve(root, 'dist');
      for (const d of dirs) {
        if (existsSync(d.dir) && readdirSync(d.dir).length) cpSync(d.dir, join(out, d.url), { recursive: true });
      }
    },
  };
}

/**
 * Writes a Brotli copy (`.br`, quality 11) beside each built script and stylesheet. The game server
 * sends it to browsers that accept Brotli (packages/server/src/static.ts): the main bundle is about
 * 1.65 MB instead of 2.19 MB gzipped. Done here, once per build, because quality 11 takes seconds.
 */
function brotli(): Plugin {
  const TEXT = new Set(['.js', '.mjs', '.css', '.html', '.svg', '.wasm']);
  return {
    name: 'game-brotli',
    apply: 'build',
    writeBundle(options, bundle) {
      const out = options.dir ?? resolve(root, 'dist');
      for (const name of Object.keys(bundle)) {
        const file = join(out, name);
        if (!TEXT.has(extname(name)) || !existsSync(file) || statSync(file).size < 1024) continue;
        const raw = readFileSync(file);
        writeFileSync(file + '.br', brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }));
      }
    },
  };
}

/**
 * Ships Rapier's WebAssembly as its own file instead of the base64 string the compat package inlines in its script.
 * Base64 Brotli-compresses badly: the engine was ~1.17 MB of the first download as text and is ~0.86 MB as a `.wasm`
 * (Brotli beside it, see brotli()), and the browser compiles it as it streams in instead of decoding a 4 MB string first.
 * wasm-bindgen's init fetches a URL it's given. Build only: dev keeps the package as it is.
 */
function rapierWasm(): Plugin {
  const INLINED = /([A-Za-z_$][\w$]*)\.toByteArray\("([A-Za-z0-9+/=]{100000,})"\)\.buffer/;
  return {
    name: 'game-rapier-wasm',
    apply: 'build',
    transform(code, id) {
      if (!/rapier3d[\w-]*compat[\\/]dist[\\/]rapier\.mjs$/.test(id.split('?')[0] ?? '')) return null;
      const m = INLINED.exec(code);
      if (!m) throw new Error(`rapier wasm: no inlined module found in ${id} (the package changed: update rapierWasm())`);
      const ref = this.emitFile({ type: 'asset', name: 'rapier.wasm', source: Buffer.from(m[2]!, 'base64') });
      return { code: code.slice(0, m.index) + `import.meta.ROLLUP_FILE_URL_${ref}` + code.slice(m.index + m[0].length), map: null };
    },
  };
}

/** The opt-in asset cache's worker (src/offline/sw.ts), bundled on its own into one classic script. */
async function bundleWorker(): Promise<string> {
  const out = await build({
    configFile: false,
    logLevel: 'warn',
    build: {
      write: false,
      target: 'es2022',
      minify: true,
      lib: { entry: resolve(root, 'src/offline/sw.ts'), formats: ['iife'], name: 'offlineWorker', fileName: () => 'offline-sw.js' },
    },
  });
  const outputs = (Array.isArray(out) ? out : [out]) as { output: { type: string; code?: string }[] }[];
  const chunk = outputs[0]?.output.find((o) => o.type === 'chunk');
  if (!chunk?.code) throw new Error('offline worker did not build');
  return chunk.code;
}

/**
 * `/offline-sw.js` (the worker, unhashed so browsers find its updates) and `/offline-bundle.json` (every file this
 * build wrote, so the worker can drop an older build's files). Both are revalidated on each load (server static.ts:
 * not under an immutable prefix).
 */
function offlineWorker(): Plugin {
  let code: Promise<string> | null = null;
  return {
    name: 'game-offline-worker',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== '/offline-sw.js') return next();
        bundleWorker().then((js) => {
          res.setHeader('content-type', 'text/javascript');
          res.setHeader('cache-control', 'no-cache');
          res.end(js);
        }, next);
      });
    },
    buildStart() {
      code = null;
    },
    async generateBundle(_options, bundle) {
      code ??= bundleWorker();
      const files = Object.keys(bundle).filter((f) => f.startsWith('assets/'));
      this.emitFile({ type: 'asset', fileName: 'offline-sw.js', source: await code });
      this.emitFile({ type: 'asset', fileName: 'offline-bundle.json', source: JSON.stringify(files) });
    },
  };
}

export default defineConfig({
  plugins: [islandTerrain(), staticDirs(), brotli(), offlineWorker(), rapierWasm()],
  server: {
    port: 5173,
    proxy: { '/ws': { target: 'ws://127.0.0.1:8787', ws: true }, '/api': { target: 'http://127.0.0.1:8787' } },
  },
  preview: {
    port: 4174,
    proxy: { '/ws': { target: 'ws://127.0.0.1:8787', ws: true }, '/api': { target: 'http://127.0.0.1:8787' } },
  },
  // admin.html: the owner's feature-request page (src/admin.ts), its own small bundle.
  build: { target: 'es2023', chunkSizeWarningLimit: 1500, rollupOptions: { input: { main: resolve(root, 'index.html'), admin: resolve(root, 'admin.html') } } },
});
