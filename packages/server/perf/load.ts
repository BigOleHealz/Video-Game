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
 */
import { performance } from 'node:perf_hooks';
import { startBot } from './bots';
import { startGameServer } from '../src/game-server';
import { TRAFFIC_COUNT } from '../src/traffic';
import { PED_COUNT } from '../src/pedestrians';

const SECONDS = Number(process.env.PERF_SECONDS ?? 20);
const BOTS = 16;
const MEAN_BUDGET_MS = Number(process.env.PERF_MEAN_MS ?? 2);
const HEAP_GROWTH_MB = 5;
const P99_BUDGET_MS = Number(process.env.PERF_P99_MS ?? 4);

const server = await startGameServer({ port: 0, host: '127.0.0.1', traffic: TRAFFIC_COUNT, peds: Number(process.env.PEDS ?? PED_COUNT), police: true, marine: true });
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
};
console.log(JSON.stringify(result, null, 2));
const failures: string[] = [];
if (result.meanTickMs > MEAN_BUDGET_MS) failures.push(`mean tick ${result.meanTickMs} ms > ${MEAN_BUDGET_MS} ms`);
if (result.p99TickMs > P99_BUDGET_MS) failures.push(`p99 tick ${result.p99TickMs} ms > ${P99_BUDGET_MS} ms`);
if (gc && result.heapGrowthMb > HEAP_GROWTH_MB) failures.push(`heap grew ${result.heapGrowthMb} MB after GC (> ${HEAP_GROWTH_MB} MB): something is leaking`);
if (result.chunksDestroyed === 0) failures.push('the driver bot never hit the café, so the run did not include destruction');
if (failures.length) {
  console.error('Server perf over budget:\n- ' + failures.join('\n- '));
  process.exit(1);
}
