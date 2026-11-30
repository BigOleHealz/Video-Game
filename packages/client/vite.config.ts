import { cpSync, existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';
import { defineConfig, type Plugin } from 'vite';

const root = import.meta.dirname;
const basisDir = resolve(root, 'node_modules/three/examples/jsm/libs/basis');
/** Built by tools/assets. Not committed. */
const builtAssets = resolve(root, '../../dist-assets');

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

export default defineConfig({
  plugins: [staticDirs(), brotli()],
  server: {
    port: 5173,
    proxy: { '/ws': { target: 'ws://127.0.0.1:8787', ws: true }, '/api': { target: 'http://127.0.0.1:8787' } },
  },
  preview: {
    port: 4174,
    proxy: { '/ws': { target: 'ws://127.0.0.1:8787', ws: true }, '/api': { target: 'http://127.0.0.1:8787' } },
  },
  build: { target: 'es2023', chunkSizeWarningLimit: 1500 },
});
