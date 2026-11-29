import { startGameServer } from './game-server';

const port = Number(process.env.PORT ?? 8787);
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);

const server = await startGameServer({ port, allowedOrigins, staticDir: process.env.STATIC_DIR });
console.log(`Game server listening on :${port}${allowedOrigins.length ? ` (origins: ${allowedOrigins.join(', ')})` : ''}`);

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    void server.close().then(() => process.exit(0));
  });
}
