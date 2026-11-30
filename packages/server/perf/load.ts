/**
 * Server load check: 16 bot players on a real game server for a fixed time. Fifteen walk
 * laps of the block; one gets in the Cheetah and drives it into the café, so the run
 * includes a crash and a collapse. Reports tick cost (p50, p99, max), snapshot size and
 * memory, and exits non-zero over budget.
 *
 *   pnpm --filter @game/server perf            # 20 s
 *   PERF_SECONDS=120 pnpm --filter @game/server perf
 *
 * Budgets (docs/PLAN.md) are for Render's 0.5 CPU. Unthrottled CI runs about twice as fast,
 * so the gate here is half the budget: mean tick under 2 ms and p99 under 4 ms.
 *
 * It also times the whole bay's sea life alone (Marine.step) against MARINE_BUDGET_MS. That check lived in the unit
 * tests, where a shared runner's noise (0.04 to 0.10 ms whatever the code) swamped a real cost near 0.01 ms; here it
 * runs on the perf job's runner, before the bots start.
 */
import { performance } from 'node:perf_hooks';
import { startBot } from './bots';
import { startGameServer } from '../src/game-server';
import { TRAFFIC_COUNT } from '../src/traffic';
import { PED_COUNT } from '../src/pedestrians';
import { CITY, createRng, initPhysics } from '@game/shared';
import { Marine } from '../src/marine';
import { Room } from '../src/room';

const SECONDS = Number(process.env.PERF_SECONDS ?? 20);
const BOTS = 16;
const MEAN_BUDGET_MS = Number(process.env.PERF_MEAN_MS ?? 2);
const HEAP_GROWTH_MB = 5;
const P99_BUDGET_MS = Number(process.env.PERF_P99_MS ?? 4);
const MARINE_BUDGET_MS = Number(process.env.PERF_MARINE_MS ?? 0.05);

/**
 * One Marine.step for the whole bay, in ms: the best of five 600-tick batches after 100 s of game time, so the JIT has
 * compiled the hot paths (a server runs for hours) and another process stealing a batch says nothing about the bay.
 */
async function marineStepMs(): Promise<number> {
  await initPhysics();
  const room = new Room(CITY);
  const marine = new Marine(room.sim, createRng(9));
  for (let t = 1; t < 3000; t++) marine.step(t);
  let ms = Infinity;
  let t = 3000;
  for (let batch = 0; batch < 5; batch++) {
    const start = performance.now();
    for (let i = 0; i < 600; i++) marine.step(t++);
    ms = Math.min(ms, (performance.now() - start) / 600);
  }
  room.sim.dispose();
  return ms;
}
const marineMs = await marineStepMs();

// One room holding every bot: this measures a full room's tick, not the room manager's spread.
const server = await startGameServer({ port: 0, host: '127.0.0.1', traffic: TRAFFIC_COUNT, peds: Number(process.env.PEDS ?? PED_COUNT), police: true, marine: true, roomCapacity: BOTS, roomReserve: 0, maxRooms: 1 });
const samples: number[] = [];
const step = server.room.step.bind(server.room);
server.room.step = () => {
  const t = performance.now();
  step();
  samples.push(performance.now() - t);
};

let snapshotBytes = 0;
let snapshotCount = 0;
const wsUrl = server.url.replace('http', 'ws') + '/ws';
const bots = await Promise.all(Array.from({ length: BOTS }, (_, i) =>
  startBot(wsUrl, i === 0 ? 'driver' : i, i === 1 ? (_m, bytes) => { snapshotBytes += bytes; snapshotCount++; } : undefined)));
const gc = (globalThis as { gc?: () => void }).gc;
const heap = (): number => { gc?.(); return process.memoryUsage().heapUsed; };
// Let the room warm up (Rapier, JIT) before taking the memory baseline.
await new Promise((r) => setTimeout(r, 3000));
const heapStart = heap();
await new Promise((r) => setTimeout(r, SECONDS * 1000));
for (const b of bots) b.stop();
const heapEnd = heap();
const rssEnd = process.memoryUsage().rss;
await server.close();

const sorted = samples.slice(Math.floor(samples.length * 0.1)).sort((a, b) => a - b); // skip warm-up
const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!;
const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
const result = {
  bots: BOTS,
  seconds: SECONDS,
  ticks: samples.length,
  meanTickMs: +mean.toFixed(3),
  p50TickMs: +pct(0.5).toFixed(3),
  p99TickMs: +pct(0.99).toFixed(3),
  maxTickMs: +sorted.at(-1)!.toFixed(3),
  chunksDestroyed: server.room.sim.destruction.destroyedCount,
  meanSnapshotBytes: Math.round(snapshotBytes / Math.max(1, snapshotCount)),
  rssMb: +(rssEnd / 1e6).toFixed(1), // includes the 16 bot clients in this process
  heapGrowthMb: +((heapEnd - heapStart) / 1e6).toFixed(2),
  marineStepMs: +marineMs.toFixed(4),
};
console.log(JSON.stringify(result, null, 2));
const failures: string[] = [];
if (result.meanTickMs > MEAN_BUDGET_MS) failures.push(`mean tick ${result.meanTickMs} ms > ${MEAN_BUDGET_MS} ms`);
if (result.p99TickMs > P99_BUDGET_MS) failures.push(`p99 tick ${result.p99TickMs} ms > ${P99_BUDGET_MS} ms`);
if (gc && result.heapGrowthMb > HEAP_GROWTH_MB) failures.push(`heap grew ${result.heapGrowthMb} MB after GC (> ${HEAP_GROWTH_MB} MB): something is leaking`);
if (result.marineStepMs > MARINE_BUDGET_MS) failures.push(`sea life ${result.marineStepMs} ms a tick > ${MARINE_BUDGET_MS} ms`);
if (result.chunksDestroyed === 0) failures.push('the driver bot never hit the café, so the run did not include destruction');
if (failures.length) {
  console.error('Server perf over budget:\n- ' + failures.join('\n- '));
  process.exit(1);
}
