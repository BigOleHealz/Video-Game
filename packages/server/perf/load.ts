/**
 * Server load check: 16 bot players on a real game server for a fixed time. Fifteen walk
 * laps of the block; one gets in the Cheetah and drives it into the café, so the run
 * includes a crash and a collapse. Reports tick cost (p50, p99, max), snapshot size and
 * memory, and exits non-zero over budget.
 *
 *   pnpm --filter @game/server perf            # 20 s
 *   PERF_SECONDS=120 pnpm --filter @game/server perf
 *   PERF_WARMUP_TICKS=0 pnpm --filter @game/server perf   # without production's warm-up room (warmup.ts), to see cold JIT
 *
 * Budgets (docs/PLAN.md) are for Render's 0.5 CPU. Unthrottled CI runs about twice as fast,
 * so the gate here is half the budget: mean tick under 2 ms and p99 under 4 ms.
 *
 * It also times the whole bay's sea life alone (Marine.step) against MARINE_BUDGET_MS. That check lived in the unit
 * tests, where a shared runner's noise (0.04 to 0.10 ms whatever the code) swamped a real cost near 0.01 ms; here it
 * runs on the perf job's runner, before the bots start.
 */
import { performance } from 'node:perf_hooks';
import { CRASH_CAR } from './run-in';
import { startBot } from './bots';
import { startGameServer } from '../src/game-server';
import { TRAFFIC_COUNT } from '../src/traffic';
import { PED_COUNT } from '../src/pedestrians';
import { CITY, createRng, initPhysics, MAX_HEALTH, ZOMBIE_ZONE } from '@game/shared';
import { Marine } from '../src/marine';
import { Room } from '../src/room';
import { WARM_UP_TICKS } from '../src/warmup';
import { calibrationWork } from '../src/cpu-calibration';
import { cpus } from 'node:os';

const SECONDS = Number(process.env.PERF_SECONDS ?? 20);
const BOTS = 16;
const MEAN_BUDGET_MS = Number(process.env.PERF_MEAN_MS ?? 2);
const HEAP_GROWTH_MB = 5;
const P99_BUDGET_MS = Number(process.env.PERF_P99_MS ?? 4);
const MARINE_BUDGET_MS = Number(process.env.PERF_MARINE_MS ?? 0.05);
/** The outbreak's own share of a Zombie Survival room's tick (Zombies.step) with the infected at their cap. */
const OUTBREAK_BUDGET_MS = Number(process.env.PERF_OUTBREAK_MS ?? 0.25);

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

/**
 * How fast this machine is: one run of the calibration workload (cpu-calibration.ts), in ms, the best of 40 batches.
 * GitHub's runners come in a fast and a slow kind, and the slow kind ran this check's tick 1.4-1.6x slower with no code
 * change (warm-up 1.5 s against 2.3 s for the same 600 ticks), which flipped the gate red and green by runner. The tick
 * figures gated below are scaled to the reference runner (REF_CALIBRATION_MS), the fast kind the 2 ms gate was set on:
 * a slow runner's tick counts for what it would cost on a fast one, and a machine faster than the reference is held to
 * more. The raw figures are printed too.
 */
function calibrationMs(): number {
  let sink = 0;
  for (let i = 0; i < 50; i++) sink += calibrationWork();
  let best = Infinity;
  for (let batch = 0; batch < 40; batch++) {
    const start = performance.now();
    for (let i = 0; i < 20; i++) sink += calibrationWork();
    best = Math.min(best, (performance.now() - start) / 20);
  }
  if (Number.isNaN(sink)) throw new Error('calibration workload returned NaN');
  return best;
}
const REF_CALIBRATION_MS = Number(process.env.PERF_REF_CALIBRATION_MS ?? 0.1);
const calibrationBefore = calibrationMs();

/**
 * One Zombies.step in a Zombie Survival room with the whole city (traffic, pedestrians, police) and four players held
 * up at the plaza while the waves are kept full, so the infected sit at their cap, biting and turning people: the best
 * of five 600-tick batches after a minute of game time.
 */
function outbreakStepMs(): { ms: number; alive: number } {
  const room = new Room(CITY, { traffic: TRAFFIC_COUNT, peds: PED_COUNT, police: true, mode: 'zombies', seed: 3 });
  const ids = [0, 1, 2, 3].map(() => room.addPlayer().id);
  ids.forEach((id, i) => room.sim.setPlayer(id, { ...room.state(id)!, x: ZOMBIE_ZONE.x + i * 3, y: 0, z: ZOMBIE_ZONE.z, vx: 0, vz: 0, vehicle: 0 }));
  const zombies = room.zombies;
  let spent = 0;
  const step = zombies.step.bind(zombies);
  zombies.step = (tick: number) => {
    const t = performance.now();
    step(tick);
    spent += performance.now() - t;
  };
  const tick = (): void => {
    for (const id of ids) room.sim.players.get(id)!.health = MAX_HEALTH;
    if (zombies.waves.phase === 'wave') {
      zombies.waves.wave = 8;
      zombies.waves.toSpawn = 200;
    }
    room.step();
  };
  for (let i = 0; i < 1800; i++) tick();
  let ms = Infinity;
  for (let batch = 0; batch < 5; batch++) {
    spent = 0;
    for (let i = 0; i < 600; i++) tick();
    ms = Math.min(ms, spent / 600);
  }
  const alive = [...zombies.zombies.values()].filter((z) => z.health > 0).length;
  room.dispose();
  return { ms, alive };
}
const outbreak = outbreakStepMs();

// One room holding every bot: this measures a full room's tick, not the room manager's spread. It warms up first as
// production does (main.ts), so the run measures the tick, not V8 compiling it.
const server = await startGameServer({ carAt: CRASH_CAR, port: 0, host: '127.0.0.1', traffic: TRAFFIC_COUNT, peds: Number(process.env.PEDS ?? PED_COUNT), police: true, marine: true, roomCapacity: BOTS, roomReserve: 0, maxRooms: 1, warmUpTicks: Number(process.env.PERF_WARMUP_TICKS ?? WARM_UP_TICKS) });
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
/** Where the driver bot ended up, printed if it never broke the café (to tell a missed run from a stuck car). */
const driverAtEnd = bots[0]!.describe();
for (const b of bots) b.stop();
const heapEnd = heap();
const calibration = Math.min(calibrationBefore, calibrationMs());
const speed = REF_CALIBRATION_MS / calibration;
const rssEnd = process.memoryUsage().rss;
await server.close();

const sorted = samples.slice(Math.floor(samples.length * 0.1)).sort((a, b) => a - b); // skip warm-up
const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!;
const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
const result = {
  bots: BOTS,
  seconds: SECONDS,
  ticks: samples.length,
  // On the reference runner (calibrationMs above): what's gated.
  meanTickMs: +(mean * speed).toFixed(3),
  p50TickMs: +(pct(0.5) * speed).toFixed(3),
  p99TickMs: +(pct(0.99) * speed).toFixed(3),
  maxTickMs: +(sorted.at(-1)! * speed).toFixed(3),
  // As measured on this machine.
  rawMeanTickMs: +mean.toFixed(3),
  rawP99TickMs: +pct(0.99).toFixed(3),
  calibrationMs: +calibration.toFixed(4),
  speed: +speed.toFixed(3),
  cpu: cpus()[0]?.model ?? 'unknown',
  chunksDestroyed: server.room.sim.destruction.destroyedCount,
  meanSnapshotBytes: Math.round(snapshotBytes / Math.max(1, snapshotCount)),
  rssMb: +(rssEnd / 1e6).toFixed(1), // includes the 16 bot clients in this process
  heapGrowthMb: +((heapEnd - heapStart) / 1e6).toFixed(2),
  marineStepMs: +(marineMs * speed).toFixed(4),
  outbreakStepMs: +(outbreak.ms * speed).toFixed(4),
  outbreakAlive: outbreak.alive,
};
console.log(JSON.stringify(result, null, 2));
const failures: string[] = [];
if (result.meanTickMs > MEAN_BUDGET_MS) failures.push(`mean tick ${result.meanTickMs} ms > ${MEAN_BUDGET_MS} ms`);
if (result.p99TickMs > P99_BUDGET_MS) failures.push(`p99 tick ${result.p99TickMs} ms > ${P99_BUDGET_MS} ms`);
if (gc && result.heapGrowthMb > HEAP_GROWTH_MB) failures.push(`heap grew ${result.heapGrowthMb} MB after GC (> ${HEAP_GROWTH_MB} MB): something is leaking`);
if (result.marineStepMs > MARINE_BUDGET_MS) failures.push(`sea life ${result.marineStepMs} ms a tick > ${MARINE_BUDGET_MS} ms`);
if (result.outbreakStepMs > OUTBREAK_BUDGET_MS) failures.push(`zombie outbreak ${result.outbreakStepMs} ms a tick > ${OUTBREAK_BUDGET_MS} ms`);
if (result.outbreakAlive < 10) failures.push(`only ${result.outbreakAlive} infected alive in the outbreak check: it did not load the server`);
if (result.chunksDestroyed === 0) failures.push(`the driver bot never hit the café, so the run did not include destruction (driver at the end: ${driverAtEnd})`);
if (failures.length) {
  console.error('Server perf over budget:\n- ' + failures.join('\n- '));
  process.exit(1);
}
