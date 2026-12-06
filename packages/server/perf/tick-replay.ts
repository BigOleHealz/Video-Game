/**
 * Plays a recording from perf/tick-record.ts back into fresh Rooms, after production's warm-up room, and reports
 * room.step's cost plus a hash of the simulation's state. Same recording, same code: same hash. An optimisation that
 * keeps the hash keeps gameplay bit-identical.
 *
 *   node --import tsx perf/tick-replay.ts [rec.json] [runs]     # default /tmp/tick-record.json, 3 runs
 *   PROFILE=1 ... wraps one more run in the inspector's CPU profiler and writes /tmp/tick.cpuprofile
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { CITY_WITH_BASE, initPhysics } from '@game/shared';
import { CRASH_CAR } from './run-in';
import { Room } from '../src/room';
import { TRAFFIC_COUNT } from '../src/traffic';
import { PED_COUNT } from '../src/pedestrians';
import { warmUp, WARM_UP_TICKS } from '../src/warmup';
import type { Recording } from './tick-record';

const rec = JSON.parse(readFileSync(process.argv[2] ?? '/tmp/tick-record.json', 'utf8')) as Recording;
const RUNS = Number(process.argv[3] ?? 3);
if (process.env.TF) (await import('node:v8')).setFlagsFromString('--invocation-count-for-turbofan=' + process.env.TF);
await initPhysics();
// As game-server.ts builds a perf server's rooms (load.ts's options).
const options = { traffic: TRAFFIC_COUNT, peds: PED_COUNT, police: true, startingCash: 0, startingHeat: 0, marine: true, drawbridges: true, carAt: CRASH_CAR, smuggling: false, truck: true } as const;
warmUp((extra) => new Room(CITY_WITH_BASE, { ...options, ...extra, mode: 'free', day: rec.day }), WARM_UP_TICKS);

/** FNV-1a over every number reachable from the room's people and vehicles (a cheap, order-stable fingerprint). */
function hashRoom(room: Room): string {
  let h = 0x811c9dc5;
  const mix = (n: number): void => {
    const s = Number.isFinite(n) ? n.toPrecision(17) : String(n);
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  };
  const walk = (v: unknown, depth: number): void => {
    if (typeof v === 'number') mix(v);
    else if (typeof v === 'boolean') mix(v ? 1 : 0);
    else if (v && typeof v === 'object' && depth < 4) for (const k of Object.keys(v).sort()) walk((v as Record<string, unknown>)[k], depth + 1);
  };
  for (const [id, p] of room.sim.players) { mix(id); walk(p, 0); }
  for (const [id, v] of room.sim.vehicles) { mix(id); walk(v, 0); }
  const traffic = room.traffic as unknown as { drivers?: Iterable<unknown> };
  if (traffic.drivers) for (const d of traffic.drivers) walk(d, 0);
  const peds = room.peds as unknown as { peds?: Iterable<unknown> };
  if (peds.peds) for (const p of peds.peds) walk(p, 0);
  mix(room.sim.destruction.destroyedCount);
  return (h >>> 0).toString(16);
}

function run(): { ms: number[]; hash: string; mid: string } {
  const room = new Room(CITY_WITH_BASE, { ...options, mode: 'free', day: rec.day });
  const ms: number[] = [];
  let mid = '';
  rec.ticks.forEach((events, i) => {
    for (const e of events) {
      if (e[0] === 'add') room.addPlayer(e[1]);
      else if (e[0] === 'in') room.receiveInputs(e[1], e[2]);
      else room.removePlayer(e[1]);
    }
    const t = performance.now();
    room.step();
    ms.push(performance.now() - t);
    if (i === rec.ticks.length >> 1) mid = hashRoom(room);
  });
  const hash = hashRoom(room);
  room.dispose();
  return { ms, hash, mid };
}

const stats = (ms: number[]): { mean: number; p50: number; p99: number } => {
  const s = ms.slice(Math.floor(ms.length * 0.1)).sort((a, b) => a - b);
  return { mean: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(3), p50: +s[s.length >> 1]!.toFixed(3), p99: +s[Math.floor(s.length * 0.99)]!.toFixed(3) };
};
const all: number[][] = [];
for (let r = 0; r < RUNS; r++) {
  const out = run();
  all.push(out.ms);
  console.log(JSON.stringify({ run: r, ticks: out.ms.length, ...stats(out.ms), mid: out.mid, hash: out.hash }));
}
// Per tick, the fastest of the runs: preemption and GC land on different ticks each run, the code's cost doesn't.
const best = (all[0] ?? []).map((_, i) => Math.min(...all.map((m) => m[i]!)));
if (best.length) console.log(JSON.stringify({ bestOfRuns: stats(best) }));

if (process.env.PROFILE) {
  const { Session } = await import('node:inspector/promises');
  const session = new Session();
  session.connect();
  await session.post('Profiler.enable');
  await session.post('Profiler.setSamplingInterval', { interval: 100 });
  await session.post('Profiler.start');
  run();
  const { profile } = await session.post('Profiler.stop');
  writeFileSync('/tmp/tick.cpuprofile', JSON.stringify(profile));
  console.log('profile: /tmp/tick.cpuprofile');
}
if (process.env.PHASES) {
  const seg = (m: number[], a: number, b: number): string => (m.slice(a, b).reduce((x, y) => x + y, 0) / (b - a)).toFixed(3);
  for (let a = 0; a < all[0]!.length; a += 60) console.log(a, all.map((m) => seg(m, a, Math.min(m.length, a + 60))).join(' '));
}
if (process.env.HEAP) {
  const { Session } = await import('node:inspector/promises');
  const session = new Session();
  session.connect();
  await session.post('HeapProfiler.enable');
  await session.post('HeapProfiler.startSampling', { samplingInterval: 4096, includeObjectsCollectedByMinorGC: true, includeObjectsCollectedByMajorGC: true });
  run();
  const { profile } = await session.post('HeapProfiler.stopSampling');
  writeFileSync('/tmp/tick.heapprofile', JSON.stringify(profile));
  console.log('heap profile: /tmp/tick.heapprofile');
}
