import { startGameServer } from './game-server';
import { TRAFFIC_COUNT } from './traffic';
import { PED_COUNT } from './pedestrians';

const port = Number(process.env.PORT ?? 8787);
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);

const traffic = Number(process.env.TRAFFIC ?? TRAFFIC_COUNT);
const peds = Number(process.env.PEDS ?? PED_COUNT);
const police = process.env.POLICE !== '0';
const casinoSeed = process.env.CASINO_SEED === undefined ? undefined : Number(process.env.CASINO_SEED);
// "x,z;x,z": e2e servers put the estates' front doors on the mainland until Lantern Point is in the layout.
const estateTestDoors = process.env.ESTATE_TEST_DOORS?.split(';').map((p) => { const [x, z] = p.split(',').map(Number); return { x: x!, z: z! }; });
const startingCash = Number(process.env.STARTING_CASH ?? 0) || 0;
// SPAWN=x,z[,yaw] starts players somewhere else (an e2e server that begins on the basketball court).
const [sx, sz, syaw] = (process.env.SPAWN ?? '').split(',').map(Number);
const spawn = Number.isFinite(sx) && Number.isFinite(sz) && process.env.SPAWN ? { x: sx!, z: sz!, yaw: Number.isFinite(syaw) ? syaw! : 0 } : undefined;

const server = await startGameServer({ port, allowedOrigins, staticDir: process.env.STATIC_DIR, traffic, peds, police, startingCash, casinoSeed, spawn, estateTestDoors });
console.log(`Game server listening on :${port}${allowedOrigins.length ? ` (origins: ${allowedOrigins.join(', ')})` : ''}`);

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    void server.close().then(() => process.exit(0));
  });
}
