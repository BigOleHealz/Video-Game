/**
 * Lazy destruction districts (docs/MIAMI-ISLAND.md MI2): what a district costs a room while built, in memory and in
 * the time to build it, and that freeing it gives everything back. Uses the development test block (eight of Isla
 * Larga's walk-ins copied into Miami, world/miami/test-block.ts), and reports per chunk so later phases can scale it.
 *
 *   pnpm --filter @game/server perf:districts
 */
import { performance } from 'node:perf_hooks';
import { CITY_WITH_BASE, initPhysics, withMiamiTestBlock } from '@game/shared';
import { Room } from '../src/room';

await initPhysics();
const gc = (globalThis as { gc?: () => void }).gc ?? (() => {});
const mem = () => {
  gc();
  gc();
  const m = process.memoryUsage();
  return { heap: m.heapUsed / 2 ** 20, buffers: m.arrayBuffers / 2 ** 20 };
};
const layout = withMiamiTestBlock(CITY_WITH_BASE);
const room = new Room(layout, { traffic: 0, peds: 0, police: false, marine: false, districtLingerSeconds: 1 });
for (let i = 0; i < 30; i++) room.step();
const d = room.sim.destruction;
const idle = mem();
const idleColliders = room.sim.physics.colliderCount;
const times: number[] = [];
let chunks = 0;
for (const district of d.districts) {
  const t = performance.now();
  const built = room.sim.wakeDistrict(district.name)!;
  times.push(performance.now() - t);
  chunks += built.reduce((n, b) => n + b.count, 0);
}
const awake = mem();
const colliders = room.sim.physics.colliderCount - idleColliders;
for (const district of d.districts) room.sim.freeDistrict(district.name);
const freed = mem();
// Again, warm (the JIT has seen it once): what a player's approach costs the tick it happens in.
const warm: number[] = [];
for (const district of d.districts) {
  const t = performance.now();
  room.sim.wakeDistrict(district.name);
  warm.push(performance.now() - t);
}
for (const district of d.districts) room.sim.freeDistrict(district.name);
const again = mem();
room.dispose();

const f = (n: number) => n.toFixed(2);
console.log(`Lazy districts (test block): ${d.districts.length} districts, ${chunks} chunks, ${colliders} colliders`);
console.log(`  build, cold: ${times.map(f).join(' + ')} ms; warm: ${warm.map(f).join(' + ')} ms`);
console.log(`  built:  heap +${f(awake.heap - idle.heap)} MB, wasm/buffers +${f(awake.buffers - idle.buffers)} MB (${f(((awake.heap - idle.heap + awake.buffers - idle.buffers) * 1024) / chunks)} KB a chunk)`);
console.log(`  freed:  heap ${f(freed.heap - idle.heap)} MB, wasm/buffers ${f(freed.buffers - idle.buffers)} MB vs idle; after a second build and free: heap ${f(again.heap - idle.heap)} MB, wasm/buffers ${f(again.buffers - idle.buffers)} MB`);
