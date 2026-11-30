import { ARMORIES } from '@game/shared';
import { startGameServer } from './game-server';
import { TRAFFIC_COUNT } from './traffic';
import { PED_COUNT } from './pedestrians';

const port = Number(process.env.PORT ?? 8787);
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);

const traffic = Number(process.env.TRAFFIC ?? TRAFFIC_COUNT);
const peds = Number(process.env.PEDS ?? PED_COUNT);
const police = process.env.POLICE !== '0';
const casinoSeed = process.env.CASINO_SEED === undefined ? undefined : Number(process.env.CASINO_SEED);
const marine = process.env.MARINE !== '0';
const startingCash = Number(process.env.STARTING_CASH ?? 0) || 0;
const startingHeat = Number(process.env.STARTING_HEAT ?? 0) || 0;
// SPAWN=x,z[,yaw] starts players somewhere else (an e2e server that begins on the basketball court).
const [sx, sz, syaw] = (process.env.SPAWN ?? '').split(',').map(Number);
const spawn = Number.isFinite(sx) && Number.isFinite(sz) && process.env.SPAWN ? { x: sx!, z: sz!, yaw: Number.isFinite(syaw) ? syaw! : 0 } : undefined;

// ARMORY=street: everyone starts with a bat, guns are map pickups and police drops (the planned launch rule; off for now).
const armory = ARMORIES.find((a) => a === process.env.ARMORY);
if (process.env.ARMORY && !armory) console.warn(`ARMORY=${process.env.ARMORY} is not one of ${ARMORIES.join(', ')}: using testing`);

const server = await startGameServer({ port, allowedOrigins, staticDir: process.env.STATIC_DIR, traffic, peds, police, startingCash, startingHeat, casinoSeed, spawn, marine, armory });
console.log(`Game server listening on :${port}${allowedOrigins.length ? ` (origins: ${allowedOrigins.join(', ')})` : ''}`);

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    void server.close().then(() => process.exit(0));
  });
}
