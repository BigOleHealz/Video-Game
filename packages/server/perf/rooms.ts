/**
 * Multi-room load check (docs/ONLINE.md, O1): ROOMS rooms of PER_ROOM bot players on one server, the production
 * population of traffic, pedestrians, police and sea life in each. Reports what one scheduler tick costs for every
 * room together (mean, p99, max), and what that says about MAX_ROOMS on Render's 0.5 CPU.
 *
 *   pnpm --filter @game/server perf:rooms             # MAX_ROOMS (default 2) rooms of 10, 20 s
 *   PERF_ROOMS=3 PERF_SECONDS=60 pnpm --filter @game/server perf:rooms
 *
 * The budget: a 33 ms tick at 0.5 CPU gives about 16 ms of CPU, and half of that is kept for snapshots, sockets
 * and GC, so all rooms' simulation together gets 8 ms. Render's 0.5 CPU runs about twice as slow as an unthrottled
 * runner, so the gate here is half: mean under 4 ms for the whole tick.
 *
 * Measured 2026-11-30 in a cloud container: 3 rooms of 10 took 4.1 ms a tick (1.36 ms a room), over budget; 2 rooms
 * took 3.0 ms. So the default MAX_ROOMS is 2. The bots run in this process too, so this errs on the safe side.
 */
import { performance } from 'node:perf_hooks';
import { CRASH_CAR } from './run-in';
import { startBot, type Bot } from './bots';
import { startGameServer } from '../src/game-server';
import { TRAFFIC_COUNT } from '../src/traffic';
import { PED_COUNT } from '../src/pedestrians';
import { DEFAULT_ROOM_OPTIONS } from '../src/room-manager';

const SECONDS = Number(process.env.PERF_SECONDS ?? 20);
const ROOMS = Number(process.env.PERF_ROOMS ?? DEFAULT_ROOM_OPTIONS.maxRooms);
const PER_ROOM = Number(process.env.PERF_PER_ROOM ?? 10);
const MEAN_BUDGET_MS = Number(process.env.PERF_ROOMS_MEAN_MS ?? 4);
// p99 is looser: an unlucky GC or a café collapse in one room lands on everyone's tick, and 10 ms here is about 20 ms on
// Render, still inside the 33 ms tick.
const P99_BUDGET_MS = Number(process.env.PERF_ROOMS_P99_MS ?? 10);
/** Simulation CPU a 0.5 CPU instance has per tick, at Render's speed. */
const RENDER_SIM_MS = 8;
/** How much slower Render's 0.5 CPU runs than this machine (the perf gates' assumption). */
const RENDER_SLOWDOWN = 2;

// No reserve, so quick join fills each room to exactly PER_ROOM before opening the next.
const server = await startGameServer({ carAt: CRASH_CAR, port: 0, host: '127.0.0.1', traffic: TRAFFIC_COUNT, peds: PED_COUNT, police: true, marine: true, roomCapacity: PER_ROOM, roomReserve: 0, maxRooms: ROOMS });

// Time each scheduler tick: every room's step together, which is what competes for the CPU.
const loop = server.loop as unknown as { tick: () => void };
const samples: number[] = [];
const tick = loop.tick;
loop.tick = () => {
  const t = performance.now();
  tick();
  samples.push(performance.now() - t);
};

const wsUrl = server.url.replace('http', 'ws') + '/ws';
const bots: Bot[] = [];
for (let r = 0; r < ROOMS; r++) {
  // One driver per room crashes the Cheetah into the café, so every room has destruction in it.
  for (let i = 0; i < PER_ROOM; i++) bots.push(await startBot(wsUrl, i === 0 ? 'driver' : i));
}
await new Promise((r) => setTimeout(r, 3000));
samples.length = 0;
await new Promise((r) => setTimeout(r, SECONDS * 1000));
const rooms = server.rooms.list();
for (const b of bots) b.stop();
const rssMb = process.memoryUsage().rss / 1e6;
await server.close();

const sorted = [...samples].sort((a, b) => a - b);
const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!;
const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
const perRoom = mean / ROOMS;
const result = {
  rooms: rooms.map((r) => `${r.id} ${r.players}/${r.capacity}`),
  seconds: SECONDS,
  ticks: samples.length,
  meanTickMs: +mean.toFixed(3),
  p99TickMs: +pct(0.99).toFixed(3),
  maxTickMs: +sorted.at(-1)!.toFixed(3),
  meanPerRoomMs: +perRoom.toFixed(3),
  // Includes the bot clients running in this process.
  rssMb: +rssMb.toFixed(1),
  /** Full rooms that fit Render's 0.5 CPU, from this run's per-room cost: what MAX_ROOMS should be. */
  maxRoomsAtHalfCpu: Math.floor(RENDER_SIM_MS / (perRoom * RENDER_SLOWDOWN)),
};
console.log(JSON.stringify(result, null, 2));
const failures: string[] = [];
if (rooms.length !== ROOMS || rooms.some((r) => r.players !== PER_ROOM)) failures.push(`expected ${ROOMS} rooms of ${PER_ROOM}, got ${result.rooms.join(', ')}`);
if (result.meanTickMs > MEAN_BUDGET_MS) failures.push(`mean tick ${result.meanTickMs} ms > ${MEAN_BUDGET_MS} ms for ${ROOMS} rooms`);
if (result.p99TickMs > P99_BUDGET_MS) failures.push(`p99 tick ${result.p99TickMs} ms > ${P99_BUDGET_MS} ms for ${ROOMS} rooms`);
if (failures.length) {
  console.error('Multi-room perf over budget:\n- ' + failures.join('\n- '));
  process.exit(1);
}
