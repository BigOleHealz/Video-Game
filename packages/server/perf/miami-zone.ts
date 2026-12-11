/**
 * Real Miami's lazy zone (docs/MIAMI-ISLAND.md, MI1 gate): what Miami costs a room idle (its lands are in every
 * room's layout, its colliders aren't) and awake (a player there), in memory and tick time, and that the zone gives
 * everything back when it sleeps. Each case is a fresh room with the production population, two players at the spawn.
 *
 *   pnpm --filter @game/server perf:miami          # 30 s of ticks per phase
 *   PERF_SECONDS=10 pnpm --filter @game/server perf:miami
 *   PERF_LAYOUT=without pnpm --filter @game/server perf:miami   # the same room before Miami, to compare
 */
import { performance } from 'node:perf_hooks';
import { CITY_WITH_BASE, initPhysics, type BlockLayout } from '@game/shared';
import { Room } from '../src/room';
import { TRAFFIC_COUNT } from '../src/traffic';
import { PED_COUNT } from '../src/pedestrians';

const SECONDS = Number(process.env.PERF_SECONDS ?? 30);
const TICKS = SECONDS * 30;
await initPhysics();

const gc = (globalThis as { gc?: () => void }).gc ?? (() => {});
const mem = () => {
  gc();
  gc();
  const m = process.memoryUsage();
  return { heap: m.heapUsed / 2 ** 20, rss: m.rss / 2 ** 20, buffers: m.arrayBuffers / 2 ** 20 };
};
const run = (room: Room, ticks: number) => {
  const times: number[] = [];
  for (let i = 0; i < ticks; i++) {
    const t = performance.now();
    room.step();
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  return { mean: times.reduce((s, t) => s + t, 0) / times.length, p99: times[Math.floor(times.length * 0.99)]! };
};
const fmt = (m: { heap: number; rss: number; buffers: number }) => `heap ${m.heap.toFixed(1)} MB, wasm/buffers ${m.buffers.toFixed(1)} MB, rss ${m.rss.toFixed(0)} MB`;
const make = (layout: BlockLayout) => {
  const room = new Room(layout, { traffic: TRAFFIC_COUNT, peds: PED_COUNT, police: true, marine: true, seed: 7, miamiLingerSeconds: 5 });
  room.addPlayer();
  room.addPlayer();
  return room;
};

// One layout per process (PERF_LAYOUT=without runs the room as it was before Miami): caches kept per layout would
// otherwise count against whichever ran second.
const withoutMiami: BlockLayout = { ...CITY_WITH_BASE, lands: CITY_WITH_BASE.lands.filter((l) => !l.zone) };
if (process.env.PERF_LAYOUT === 'without' || process.env.PERF_LAYOUT === 'idle') {
  const base = mem();
  const before = make(process.env.PERF_LAYOUT === 'idle' ? CITY_WITH_BASE : withoutMiami);
  run(before, 300);
  const idleBefore = run(before, TICKS);
  console.log(`Room ${process.env.PERF_LAYOUT === 'idle' ? 'with Miami idle' : 'without Miami'}, ${SECONDS} s: tick mean ${idleBefore.mean.toFixed(3)} ms, p99 ${idleBefore.p99.toFixed(3)} ms; ${fmt(mem())} (process before the room: ${fmt(base)})`);
  before.dispose();
  process.exit(0);
}
const base0 = mem();
const room = make(CITY_WITH_BASE);
run(room, 300);
const idle = run(room, TICKS);
const memIdle = mem();
const wakeStart = performance.now();
const start = room.startAt('miami')!;
const wakeMs = performance.now() - wakeStart;
const visitor = room.addPlayer(start);
// The buildings fill in a couple of tiles a tick (miami-zone.ts): the worst tick while they do, and how long it takes.
let fillTicks = 0;
let fillWorst = 0;
const fillTimes: number[] = [];
while (!room.miami.filled && fillTicks < 3000) {
  const t = performance.now();
  room.step();
  fillTimes.push(performance.now() - t);
  fillWorst = Math.max(fillWorst, performance.now() - t);
  fillTicks++;
}
fillTimes.sort((a, b) => a - b);
const fillP99 = fillTimes[Math.floor(fillTimes.length * 0.99)] ?? 0;
const fillMean = fillTimes.reduce((s, t) => s + t, 0) / Math.max(1, fillTimes.length);
run(room, 60);
const awake = run(room, TICKS);
const memAwake = mem();
const colliders = room.sim.physics.zoneBuilt('miami');
const meshes = room.sim.physics.zoneMeshCount('miami');
room.removePlayer(visitor.id);
run(room, 6 * 30);
const memAfter = mem();
const asleep = !room.miami.active;
room.dispose();

console.log(`Miami zone, ${SECONDS} s a phase, ${TRAFFIC_COUNT} cars and ${PED_COUNT} people a room (base ${fmt(base0)})`);
console.log(`  room, Miami idle   : tick mean ${idle.mean.toFixed(3)} ms, p99 ${idle.p99.toFixed(3)} ms; ${fmt(memIdle)}`);
console.log(`  room, Miami awake  : tick mean ${awake.mean.toFixed(3)} ms, p99 ${awake.p99.toFixed(3)} ms; ${fmt(memAwake)}; ${colliders} zone colliders and ${meshes} building meshes; waking took ${wakeMs.toFixed(0)} ms (the start's buildings with it); the rest filled in over ${fillTicks} ticks (mean ${fillMean.toFixed(2)} ms, p99 ${fillP99.toFixed(2)} ms, worst ${fillWorst.toFixed(2)} ms)`);
console.log(`  after it slept     : ${asleep ? 'asleep' : 'STILL AWAKE'}; ${fmt(memAfter)}`);
