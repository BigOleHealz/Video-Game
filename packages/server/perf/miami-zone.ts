/**
 * Real Miami's lazy zone (docs/MIAMI-ISLAND.md, MI1 gate): what Miami costs a room idle (its lands are in every
 * room's layout, its colliders aren't) and awake (a player there), in memory and tick time, and that the zone gives
 * everything back when it sleeps. Each case is a fresh room with the production population, two players at the spawn.
 *
 *   pnpm --filter @game/server perf:miami          # 30 s of ticks per phase
 *   PERF_SECONDS=10 pnpm --filter @game/server perf:miami
 *   PERF_LAYOUT=without pnpm --filter @game/server perf:miami   # the same room before Miami, to compare
 *   PERF_PRIME=0 pnpm --filter @game/server perf:miami         # without the warm-up's prime (a cold first wake)
 *   PERF_LAYOUT=rooms pnpm --filter @game/server perf:miami     # two rooms filling at once, then a drive (F4 #1572)
 *   PERF_LAYOUT=rooms PERF_HOLD=60 ...                          # and both rooms held in Miami 60 s (full GCs in steady state)
 *   PERF_LAMPS=1 pnpm --filter @game/server perf:miami          # with the street lights' posts (#1440; assets/miami/street-lights.json,
 *                                                               # as a build's miami/lamps table gives them)
 *   PERF_LAMPS=1 PERF_TREES=1 ...                               # and the street trees' solid trunks (#1445, assets/miami/street-trees.json)
 *
 * On the production box's budget, with the Dockerfile's node flags (F4's gate: two rooms filling, fill p99 under 8 ms,
 * worst under 25 ms; run it 10 times, a full GC lands in the fill only sometimes, #1663):
 *   docker run --rm --cpus=0.5 --memory=512m -e PERF_LAYOUT=rooms -v "$PWD":"$PWD" -w "$PWD/packages/server" node:22-slim \
 *     node --v8-pool-size=1 --max-semi-space-size=16 --expose-gc --import tsx perf/miami-zone.ts
 */
import { readFileSync } from 'node:fs';
import { performance, PerformanceObserver } from 'node:perf_hooks';
import { CITY_WITH_BASE, initPhysics, MIAMI_CHANNEL, MIAMI_ORIGIN, MIAMI_ZONE_REACH, miamiDistance, miamiToWorld, type BlockLayout } from '@game/shared';
import { lampRecordsOf, MIAMI_LAMP_TINTS, MIAMI_LAMP_TYPES, MIAMI_TREE_SOURCES, MIAMI_TREE_SPECIES, treeRecordsOf, type MiamiLampRecords, type MiamiTreeRecords } from '@game/shared/miami-tables';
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
// The street lights (PERF_LAMPS=1): the committed placement, in world metres, once for every room (as MiamiTables.lamps shares it).
let lamps: Promise<MiamiLampRecords> | null = null;
if (process.env.PERF_LAMPS === '1') {
  const doc = JSON.parse(readFileSync(new URL('../../../assets/miami/street-lights.json', import.meta.url), 'utf8')) as { lamps: [number, number, number, number, number, number, number][] };
  lamps = Promise.resolve(lampRecordsOf(doc.lamps.map(([x, z, yaw, type, tint, span, mapped]) => ({ x: x + MIAMI_ORIGIN.x, z: z + MIAMI_ORIGIN.z, yaw, type: MIAMI_LAMP_TYPES[type]!, tint: MIAMI_LAMP_TINTS[tint]!, span, mapped: mapped === 1 }))));
}
// The street trees (PERF_TREES=1): the committed placement, in world metres, shared by every room.
let trees: Promise<MiamiTreeRecords> | null = null;
if (process.env.PERF_TREES === '1') {
  const doc = JSON.parse(readFileSync(new URL('../../../assets/miami/street-trees.json', import.meta.url), 'utf8')) as { trees: number[][] };
  trees = Promise.resolve(treeRecordsOf(doc.trees.map(([x, z, yaw, species, height, lean, leanYaw, source, solid]) => ({ x: x! + MIAMI_ORIGIN.x, z: z! + MIAMI_ORIGIN.z, yaw: yaw!, species: MIAMI_TREE_SPECIES[species!]!, height: height!, lean: lean!, leanYaw: leanYaw!, source: MIAMI_TREE_SOURCES[source!]!, solid: solid === 1 }))));
}
const make = (layout: BlockLayout) => {
  const room = new Room(layout, { traffic: TRAFFIC_COUNT, peds: PED_COUNT, police: true, marine: true, seed: 7, miamiLingerSeconds: 5, ...(lamps ? { miamiLamps: () => lamps! } : {}), ...(trees ? { miamiTrees: () => trees! } : {}) });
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
if (process.env.PERF_LAYOUT === 'rooms') {
  // Two rooms, each with a player starting in Miami at once (Ocean Drive and Brickell), stepped in turn as the
  // server's loop does: every tick of each while their zones fill in, then the Ocean Drive player drives to Brickell
  // over the MacArthur Causeway and back at ~40 m/s (moved along the route: the tiles ahead load, those behind go).
  const rooms = [make(CITY_WITH_BASE), make(CITY_WITH_BASE)];
  if (process.env.PERF_PRIME !== '0') rooms[0]!.miami.prime();
  for (const r of rooms) run(r, 300);
  const places = ['ocean-drive', 'brickell-ave'];
  for (const r of rooms) await r.prepareStart(places[rooms.indexOf(r)]!);
  // (A rest after the unpaced warm-up, so a CPU quota's period starts fresh.)
  await new Promise((resolve) => setTimeout(resolve, 500));
  if (process.env.PERF_IDLE === '1') {
    // The same two rooms, paced the same, with nobody in Miami: what a tick costs on this box without the zone.
    const idle: number[] = [];
    let next = performance.now();
    for (let i = 0; i < 300; i++) {
      for (const r of rooms) {
        const t = performance.now();
        r.step();
        idle.push(performance.now() - t);
      }
      next += 1000 / 30;
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, next - performance.now())));
    }
    idle.sort((a, b) => a - b);
    console.log(`Two rooms, nobody in Miami, 300 ticks paced: mean ${(idle.reduce((s, t) => s + t, 0) / idle.length).toFixed(2)} ms, p99 ${idle[Math.floor(idle.length * 0.99)]!.toFixed(2)} ms, worst ${idle.at(-1)!.toFixed(2)} ms`);
    process.exit(0);
  }
  const joins = rooms.map((r, i) => {
    const t = performance.now();
    const start = r.startAt(places[i]!)!;
    const ms = performance.now() - t;
    return { player: r.addPlayer(start), ms };
  });
  const fill: number[] = [];
  let worst = 0;
  let ticks = 0;
  let worstAt = 0;
  // Full GCs (mark-compact) during the fill: a room-wide pause, not the zone's own work, said apart in the report.
  const gcs: { start: number; ms: number }[] = [];
  const gcSeen = new PerformanceObserver((list) => {
    for (const e of list.getEntries()) if (e.duration > 10) gcs.push({ start: e.startTime, ms: e.duration });
  });
  gcSeen.observe({ entryTypes: ['gc'] });
  let worstSpan = [0, 0];
  // Paced at 30 Hz as the server's loop runs them (FixedLoop): under a CPU quota (docker --cpus=0.5) back-to-back ticks
  // would spend the quota in a burst and be throttled for the rest of each 100 ms period, which no real tick sees.
  const pace = () => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, next - performance.now())));
  let next = performance.now();
  while (rooms.some((r) => !r.miami.filled) && ticks < 3000) {
    for (const r of rooms) {
      const t = performance.now();
      r.step();
      const dt = performance.now() - t;
      fill.push(dt);
      if (dt > worst) [worst, worstAt, worstSpan] = [dt, ticks, [t, t + dt]];
    }
    ticks++;
    next += 1000 / 30;
    await pace();
  }
  gcSeen.disconnect();
  const gcInWorst = gcs.filter((g) => g.start < worstSpan[1]! && g.start + g.ms > worstSpan[0]!).reduce((s, g) => s + g.ms, 0);
  fill.sort((a, b) => a - b);
  const p99 = fill[Math.floor(fill.length * 0.99)]!;
  const mean = fill.reduce((s, t) => s + t, 0) / fill.length;
  console.log(`Two rooms filling at once (${TRAFFIC_COUNT} cars and ${PED_COUNT} people each): joins ${joins.map((j) => j.ms.toFixed(1)).join(' and ')} ms; ${ticks} ticks a room to fill; a room's tick mean ${mean.toFixed(2)} ms, p99 ${p99.toFixed(2)} ms, worst ${worst.toFixed(2)} ms (tick ${worstAt}, ${gcInWorst.toFixed(0)} ms of it a full GC; ${gcs.length} GC pauses over 10 ms in the fill); tiles ${rooms.map((r) => `${r.miami.tiles.ground.loaded}/${r.miami.tiles.ground.total} ground, ${r.miami.tiles.buildings.loaded}/${r.miami.tiles.buildings.total} buildings`).join('; ')}`);
  if (process.env.PERF_HOLD) {
    // Both players stay in Miami and both rooms keep ticking, paced, for PERF_HOLD seconds: the full GCs a busy process
    // runs in steady state (how often, how long) and what they do to its ticks.
    const held: number[] = [];
    const majors: number[] = [];
    const seen = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) if ((e as unknown as { detail?: { kind?: number } }).detail?.kind === 4) majors.push(e.duration);
    });
    seen.observe({ entryTypes: ['gc'] });
    next = performance.now();
    for (let i = 0; i < Number(process.env.PERF_HOLD) * 30; i++) {
      for (const r of rooms) {
        const t = performance.now();
        r.step();
        held.push(performance.now() - t);
      }
      next += 1000 / 30;
      await pace();
    }
    seen.disconnect();
    held.sort((a, b) => a - b);
    console.log(`Both rooms held in Miami ${process.env.PERF_HOLD} s, paced: a room's tick mean ${(held.reduce((s, t) => s + t, 0) / held.length).toFixed(2)} ms, p99 ${held[Math.floor(held.length * 0.99)]!.toFixed(2)} ms, worst ${held.at(-1)!.toFixed(2)} ms; ${majors.length} full GCs (longest pause ${Math.max(0, ...majors).toFixed(1)} ms); ticks over 25 ms: ${held.filter((t) => t > 25).length}`);
  }
  // The drive: Ocean Drive, 5th Street, the MacArthur Causeway, Biscayne Boulevard, Brickell Avenue, and back.
  const route = [[80, -335], [185, 40], [-300, 40], [-1200, 80], [-2600, 120], [-4300, 60], [-5350, 0], [-5500, 400], [-5800, 800]].map(([x, z]) => miamiToWorld(x!, z!));
  const legs = [...route, ...route.slice(0, -1).reverse()];
  const driver = rooms[0]!.sim.players.get(joins[0]!.player.id)!;
  const drive: number[] = [];
  let driveWorst = 0;
  let mostTiles = 0;
  for (let i = 0; i + 1 < legs.length; i++) {
    const [a, b] = [legs[i]!, legs[i + 1]!];
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (40 * (1 / 30))));
    for (let k = 0; k < n; k++) {
      driver.x = a.x + ((b.x - a.x) * k) / n;
      driver.z = a.z + ((b.z - a.z) * k) / n;
      // (Only the zone follows the moved player: their own physics would pull them back to where they stood.)
      const t = performance.now();
      rooms[0]!.miami.update([driver]);
      const dt = performance.now() - t;
      drive.push(dt);
      driveWorst = Math.max(driveWorst, dt);
      mostTiles = Math.max(mostTiles, rooms[0]!.miami.tiles.ground.loaded);
      // (Paced too, the zone's share alone: a few hundred microseconds a tick, so ten to a period keeps well under the quota.)
      if (drive.length % 10 === 0) {
        next = performance.now() + 1000 / 30;
        await pace();
      }
    }
  }
  drive.sort((a, b) => a - b);
  console.log(`A drive Ocean Drive to Brickell and back at 40 m/s (${drive.length} ticks): the zone's share of a tick mean ${(drive.reduce((s, t) => s + t, 0) / drive.length).toFixed(3)} ms, p99 ${drive[Math.floor(drive.length * 0.99)]!.toFixed(3)} ms, worst ${driveWorst.toFixed(2)} ms; at most ${mostTiles} ground tiles loaded`);
  for (const r of rooms) r.dispose();
  process.exit(0);
}
const base0 = mem();
const room = make(CITY_WITH_BASE);
// As the server's warm-up does before taking players (warmup.ts): Miami's ground and seawalls worked out and made once.
// PERF_PRIME=0 measures a process that never warmed up.
if (process.env.PERF_PRIME !== '0') room.miami.prime();
run(room, 300);
const idle = run(room, TICKS);
const memIdle = mem();
// The wake: a boat coming north up the channel gets within MIAMI_ZONE_REACH of the coast (a tick of its own: what waking costs the tick), then a
// place link's join on Ocean Drive (Room.startAt, in the join handler: what's round the start is made before the spot's
// checked), then the rest fills in a share a tick (miami-zone.ts): its worst tick, p99, and how long it takes.
let boatZ = MIAMI_CHANNEL.south;
while (miamiDistance(4300, boatZ) > MIAMI_ZONE_REACH - 200) boatZ -= 10;
const boat = room.addPlayer({ x: 4300, z: boatZ, yaw: 0 });
const tWake = performance.now();
room.step();
const wakeTickMs = performance.now() - tWake;
if (!room.miami.active) throw new Error('the zone did not wake');
room.removePlayer(boat.id);
// (The buildings' data loads at the first wake, between ticks; a place link's join waits for it.)
await room.prepareStart('ocean-drive');
const wakeStart = performance.now();
const start = room.startAt('ocean-drive')!;
const wakeMs = performance.now() - wakeStart;
const visitor = room.addPlayer(start);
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
const tiles = room.miami.tiles;
const meshes = room.sim.physics.zoneMeshCount('miami');
const posts = room.sim.physics.zonePostCount('miami');
room.removePlayer(visitor.id);
run(room, 6 * 30);
const memAfter = mem();
const asleep = !room.miami.active;
room.dispose();

console.log(`Miami zone, ${SECONDS} s a phase, ${TRAFFIC_COUNT} cars and ${PED_COUNT} people a room (base ${fmt(base0)})`);
console.log(`  room, Miami idle   : tick mean ${idle.mean.toFixed(3)} ms, p99 ${idle.p99.toFixed(3)} ms; ${fmt(memIdle)}`);
console.log(`  room, Miami awake  : tick mean ${awake.mean.toFixed(3)} ms, p99 ${awake.p99.toFixed(3)} ms; ${fmt(memAwake)}; ${colliders} zone colliders, ${meshes} building meshes and ${posts} lamp posts and trunks (${tiles.ground.loaded} of ${tiles.ground.total} ground tiles, ${tiles.buildings.loaded} of ${tiles.buildings.total} building tiles, ${tiles.lamps.loaded} of ${tiles.lamps.total} lamp tiles, ${tiles.trees.loaded} of ${tiles.trees.total} tree tiles); the wake tick ${wakeTickMs.toFixed(2)} ms; a place link's start ${wakeMs.toFixed(1)} ms; the rest filled in over ${fillTicks} ticks (mean ${fillMean.toFixed(2)} ms, p99 ${fillP99.toFixed(2)} ms, worst ${fillWorst.toFixed(2)} ms)`);
console.log(`  after it slept     : ${asleep ? 'asleep' : 'STILL AWAKE'}; ${fmt(memAfter)}`);
