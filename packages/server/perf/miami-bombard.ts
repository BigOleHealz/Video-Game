/**
 * A bombardment of real Miami (F6 #1574, docs/DESTRUCTION.md "Miami's polygon buildings"): what the tick and the heap
 * pay while a block of real buildings round a tower is shelled without pause. A room with the production population,
 * the zone awake and filled, one player watching from the street; then BLASTS_A_SECOND explosions a second for
 * SECONDS (three rockets and a HIMARS warhead in every four), each on a wall or a roof of the next building of the
 * block, and a third of a second in one side of the tower's base is knocked out so it topples: first hits, collapses, a
 * topple and its landing, and the hand-over's slices all happen in it. Then the player walks off and the room's
 * rebuild stands everything up.
 *
 * It runs twice: the first is what a fresh process pays (after the warm-up's prime), the second what it pays from then on.
 *
 *   pnpm --filter @game/server perf:bombard
 *   PERF_SECONDS=10 PERF_BLASTS=20 PERF_BLOCK=90 PERF_PASSES=2 pnpm --filter @game/server perf:bombard
 *   PERF_TRACE=1 pnpm --filter @game/server perf:bombard   # each pass's worst ticks and what happened in them
 *   PERF_QUIET=1 PERF_PASSES=8 pnpm --filter @game/server perf:bombard   # an empty room: the heap after each rebuild is the leak check
 */
import { performance } from 'node:perf_hooks';
import { CITY_WITH_BASE, initPhysics, MAX_HEALTH, POLY_INDEX, polyOfChunk, TICK_HZ } from '@game/shared';
import { MIAMI_POLY_CAP } from '../src/rebuilds';
import { Room } from '../src/room';
import { TRAFFIC_COUNT } from '../src/traffic';
import { PED_COUNT } from '../src/pedestrians';
import { facade, MIAMI, polyAt, SOURCE } from '../src/miami-poly-util';

const SECONDS = Number(process.env.PERF_SECONDS ?? 10);
const BLASTS_A_SECOND = Number(process.env.PERF_BLASTS ?? 20);
const BLOCK = Number(process.env.PERF_BLOCK ?? 90);
const PASSES = Number(process.env.PERF_PASSES ?? 2);
const REBUILD_SECONDS = 20;
const TOPPLE_DIR = Number(process.env.PERF_TOPPLE_DIR ?? 0) as 0 | 1 | 2 | 3;
const TOWER = 'bk-w294683622';

await initPhysics();
const gc = (globalThis as { gc?: () => void }).gc ?? (() => {});
const heap = (): number => {
  gc();
  gc();
  return process.memoryUsage().heapUsed / 2 ** 20;
};
const stats = (times: number[]) => {
  const sorted = [...times].sort((a, b) => a - b);
  return { mean: times.reduce((s, t) => s + t, 0) / times.length, p99: sorted[Math.floor(sorted.length * 0.99)]!, worst: sorted[sorted.length - 1]! };
};
const fmt = (s: { mean: number; p99: number; worst: number }): string => `mean ${s.mean.toFixed(2)} ms, p99 ${s.p99.toFixed(2)} ms, worst ${s.worst.toFixed(2)} ms`;

// PERF_QUIET=1: an empty room and explosions at nobody's hand, so the heap over several passes is the buildings' alone
// (no chase, no bodies, no crime record): what the leak check reads.
const QUIET = process.env.PERF_QUIET === '1';
const room = new Room(CITY_WITH_BASE, QUIET ? { traffic: 0, peds: 0, police: false, marine: false, dogs: 0, truck: false, smuggling: false, warships: 0, seed: 7, rebuildAfter: REBUILD_SECONDS * TICK_HZ } : { traffic: TRAFFIC_COUNT, peds: PED_COUNT, police: true, marine: true, seed: 7, rebuildAfter: REBUILD_SECONDS * TICK_HZ });
// As the server's warm-up does: the zone's ground worked out, a made-up building's first hit run.
room.miami.prime(await import('@game/shared/miami-poly'));

// The watcher, 30 m out from the tower's longest wall; the block is every destructible building within BLOCK m of the
// tower's middle whose footprint is more than 20 m from where the watcher stands (a blast's reach on a person is less).
const tower = polyAt(TOWER);
const f = facade(tower);
const stand = { x: f.x + f.nx * 30, z: f.z + f.nz * 30 };
const mid = { x: (SOURCE.bounds[tower * 4]! + SOURCE.bounds[tower * 4 + 2]!) / 2, z: (SOURCE.bounds[tower * 4 + 1]! + SOURCE.bounds[tower * 4 + 3]!) / 2 };
const block = SOURCE.near(mid.x, mid.z, BLOCK).filter((b) => SOURCE.distance(b, stand.x, stand.z) > 20);
if (!block.includes(tower)) block.unshift(tower);
const chunksOf = new Map(block.map((b) => [b, SOURCE.fracture(b, 0).chunks.length]));

const watcher = room.addPlayer({ x: stand.x, z: stand.z, yaw: Math.atan2(-f.nx, -f.nz) });
room.step();
await room.miami.ready();
for (let i = 0; i < 3000 && !room.miami.filled; i++) room.step();
if (!room.miami.filled || !room.sim.miamiPolyOn) throw new Error('the zone did not fill');
const timed = (ticks: number, each?: (i: number) => void): number[] => {
  const times: number[] = [];
  for (let i = 0; i < ticks; i++) {
    const t = performance.now();
    each?.(i);
    room.step();
    times.push(performance.now() - t);
  }
  return times;
};
timed(120);
const quiet = stats(timed(SECONDS * TICK_HZ));

// The bombardment. Blast i is on building i of the block (round and round), on its wall i / n (its four longest in
// turn), at a spot along it and a height that move with i; every fourth is a HIMARS warhead, on the roof when i is odd.
const d = room.sim.destruction;
const cut = new Set<number>();
const told = room.sim.onPolyWake;
room.sim.onPolyWake = (b) => {
  cut.add(b.index);
  told?.(b);
};
const fire = (i: number): void => {
  const b = block[i % block.length]!;
  const round = Math.floor(i / block.length);
  const ring = SOURCE.prisms(b)[0]!.rings[0]!;
  const wall = facade(b, round % Math.min(4, ring.length));
  const along = (((i * 0.618034) % 1) - 0.5) * wall.length * 0.8;
  const x = wall.x - wall.nz * along + wall.nx * 0.3;
  const z = wall.z + wall.nx * along + wall.nz * 0.3;
  const top = SOURCE.top[b]!;
  const y = Math.min(top - 0.5, 1.5 + ((i * 7) % 5) * 3.2);
  const by = QUIET ? 0 : watcher.id;
  if (i % 4 === 3) room.combat.himarsBurst(i % 8 === 7 ? { x: wall.x - wall.nx * 3, y: top + 0.2, z: wall.z - wall.nz * 3 } : { x, y, z }, room.tick, by);
  else room.combat.blast(x, y, z, room.tick, 0, by);
};
const keepWatcher = (x: number, z: number): void => {
  // (The watcher stays alive and where it is put: the measurement is the buildings.)
  const p = room.sim.players.get(watcher.id)!;
  if ((p.health ?? MAX_HEALTH) < MAX_HEALTH || Math.hypot(p.x - x, p.z - z) > 1) room.sim.setPlayer(watcher.id, { x, y: 0, z, vx: 0, vz: 0, yaw: p.yaw, vehicle: 0, health: MAX_HEALTH });
};

/**
 * The room's colliders less the zone's own ground, seawalls and shared building parts, which load and free per tile as
 * the watcher walks off and back (F4 #1572): what is left is the room's and the cut buildings' chunks, rubble and mounds.
 */
const colliders = (): number => room.sim.physics.colliderCount - room.sim.physics.zoneBuilt('miami') - room.sim.physics.zoneMeshCount('miami');

/** One bombardment of the block and its rebuild. Returns false if the rebuild left anything behind. */
function bombard(label: string): boolean {
  const heapBefore = heap();
  const collidersBefore = colliders();
  // (Two seconds for V8 to finish what that forced collection started, so its marking isn't timed as the first hits.)
  timed(2 * TICK_HZ, () => keepWatcher(stand.x, stand.z));
  let blasts = 0;
  let blastMs = 0;
  let peakTables = 0;
  let peakChunks = 0;
  let peakPending = 0;
  let peakDamaged = 0;
  cut.clear();
  const toppled = new Set<number>();
  const before = d.order.length;
  let due = 0;
  /** Per tick: chunks down, buildings cut and topples at its start, and what its explosions took, for the worst ticks' trace (PERF_TRACE=1). */
  const trace: { fell: number; cut: number; topples: number; blastMs: number }[] = [];
  const shelling = timed(SECONDS * TICK_HZ, () => {
    const row = { fell: d.order.length, cut: cut.size, topples: d.topples.size, blastMs: 0 };
    trace.push(row);
    due += BLASTS_A_SECOND / TICK_HZ;
    const t = performance.now();
    while (due >= 1) {
      fire(blasts++);
      due--;
    }
    // A third of a second in, one side of the tower's base goes (Room.knockOutHalfBase, as TOPPLE_AT does it): it
    // topples onto whatever stands that way while the shelling goes on.
    if (trace.length === 10) room.knockOutHalfBase(TOWER, TOPPLE_DIR);
    row.blastMs = performance.now() - t;
    blastMs += row.blastMs;
    const counts = d.polyCounts;
    peakTables = Math.max(peakTables, counts.tables);
    peakChunks = Math.max(peakChunks, counts.chunks);
    peakPending = Math.max(peakPending, room.sim.polyPending);
    peakDamaged = Math.max(peakDamaged, room.rebuilds.polyDamaged);
    for (const index of d.topples.keys()) toppled.add(index);
    keepWatcher(stand.x, stand.z);
  });
  const fell = d.order.length - before;
  const downNow = new Set(d.order.slice(before).map((id) => POLY_INDEX + polyOfChunk(id))).size;
  // The dust settles (topples land, the hand-over ends), then the heap at its peak.
  const settle = stats(timed(3 * TICK_HZ, () => keepWatcher(stand.x, stand.z)));
  const heapPeak = heap();
  const tablesAfter = d.polyCounts.tables;
  const collidersPeak = colliders();

  // The watcher walks 400 m off (still in reach of Miami, so the zone stays awake): nobody is near, and the room's
  // rebuild stands every building up REBUILD_SECONDS after its last damage; the sweep frees the ones only cut.
  const away = { x: stand.x + f.nx * 400, z: stand.z + f.nz * 400 };
  const rebuilding = timed(1, () => keepWatcher(away.x, away.z));
  while ((d.polyCounts.tables > 0 || d.topples.size > 0) && rebuilding.length < 120 * TICK_HZ) rebuilding.push(...timed(1, () => keepWatcher(away.x, away.z)));
  const left = d.polyCounts;
  timed(60);
  const heapAfter = heap();
  const collidersAfter = colliders();
  // Back to the street for the next.
  timed(30, () => keepWatcher(stand.x, stand.z));

  console.log(`  ${label}`);
  console.log(`    the bombardment : ${fmt(stats(shelling))} (${blasts} explosions; themselves ${(blastMs / shelling.length).toFixed(2)} ms a tick of it)`);
  console.log(`    the 3 s after   : ${fmt(settle)}`);
  console.log(`    the rebuild     : ${fmt(stats(rebuilding))} (${(rebuilding.length / TICK_HZ).toFixed(0)} s of ticks)`);
  console.log(`    buildings cut ${cut.size} (first hits), ${downNow} with pieces down at the end, ${toppled.size} toppled; ${fell} chunks fell; at most ${peakTables} cut at once (${peakChunks} chunks), ${peakDamaged} damaged (the cap is ${MIAMI_POLY_CAP}), ${peakPending} colliders waiting in the hand-over`);
  console.log(`    heap: ${heapBefore.toFixed(1)} MB before, ${heapPeak.toFixed(1)} MB after the bombardment with ${tablesAfter} buildings cut (${(((heapPeak - heapBefore) * 1024) / Math.max(1, tablesAfter)).toFixed(0)} KB a building), ${heapAfter.toFixed(1)} MB after the rebuild`);
  console.log(`    colliders (less the zone's tiles): ${collidersBefore} before, ${collidersPeak} after the bombardment, ${collidersAfter} after the rebuild; left cut: ${left.tables} tables, ${left.chunks} chunks, ${left.deferred} kept aside; zone ${room.miami.active ? 'awake' : 'ASLEEP'}`);
  if (process.env.PERF_TRACE === '1') {
    const worst = shelling.map((ms, i) => ({ ms, i })).sort((a, b) => b.ms - a.ms).slice(0, 8);
    for (const { ms, i } of worst) {
      const now = trace[i]!;
      const next = trace[i + 1] ?? { fell: before + fell, cut: cut.size, topples: now.topples };
      console.log(`      tick ${i}: ${ms.toFixed(2)} ms (its explosions ${now.blastMs.toFixed(2)}); ${next.fell - now.fell} chunks fell, ${next.cut - now.cut} buildings cut, topples ${now.topples} -> ${next.topples}`);
    }
  }
  return !(left.tables || left.chunks || left.deferred || collidersAfter !== collidersBefore);
}

const sizes = [...chunksOf.values()].sort((a, b) => a - b);
console.log(`Miami bombardment: ${BLASTS_A_SECOND} explosions a second for ${SECONDS} s (a HIMARS warhead every fourth) on ${block.length} real buildings within ${BLOCK} m of ${TOWER} (${MIAMI.ids.length} in the blockout; the block's are ${sizes[0]} to ${sizes[sizes.length - 1]} chunks, ${sizes.reduce((s, n) => s + n, 0)} in all); ${QUIET ? 'an empty room' : `${TRAFFIC_COUNT} cars and ${PED_COUNT} people in the room`}; ms on this machine (Render is about three times slower)`);
console.log(`  zone awake, nothing happening: ${fmt(quiet)}`);
let clean = true;
for (let pass = 0; pass < PASSES; pass++) clean = bombard(pass === 0 ? "the process's first bombardment" : 'again, the same block (everything it runs has run before)') && clean;
room.dispose();
if (!clean) {
  console.error('a rebuild did not free everything');
  process.exit(1);
}
