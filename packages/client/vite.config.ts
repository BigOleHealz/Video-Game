import { cpSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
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

export default defineConfig({
  plugins: [staticDirs()],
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
