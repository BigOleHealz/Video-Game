/**
 * Render-plan load test, server side. Starts the game server as production does (main.ts's defaults: the whole city,
 * traffic, pedestrians, dogs, police, sea life, bridges, the warm-up room) and, while bots on real sockets play
 * (perf/render-load-bots.ts, run outside the container), a director puts each player where the heavy work is:
 *
 *   role 0, demolisher: stood in front of a destructible building, which is blown open every few seconds until it
 *     collapses (then the next building); the bot fires its RPG, grenades, molotovs and flamethrower too.
 *   role 1, driver: put beside a vehicle (cars, the tank, boats, jet skis, aircraft in turn), which the bot boards and
 *     drives flat out.
 *   role 2, diver: put in open water beside a shark, where it swims and dives (and gets eaten, and goes back in).
 *
 * Meant to run bundled inside `docker run --cpus=0.5 --memory=512m` like Render's starter plan. Prints one JSON line
 * every STATS_SECONDS: tick cost percentiles, late and dropped ticks, process CPU share, RSS and heap.
 */
import { wasmBytes } from './wasm-probe';
import { performance } from 'node:perf_hooks';
import { MAX_HEALTH, MoveMode, openWater, SPECIES, Species, SWIM_REST_Y, FROZEN_DAY_HOUR } from '@game/shared';
import { startGameServer } from '../src/game-server';
import { TRAFFIC_COUNT } from '../src/traffic';
import { PED_COUNT } from '../src/pedestrians';
import { dogsFor } from '../src/dogs';
import { WARM_UP_TICKS } from '../src/warmup';
import type { Room } from '../src/room';

const STATS_SECONDS = Number(process.env.STATS_SECONDS ?? 10);
const BLAST_EVERY = Number(process.env.BLAST_EVERY ?? 3);
const DIRECTOR = process.env.DIRECTOR !== '0';

const server = await startGameServer({
  port: Number(process.env.PORT ?? 8787),
  host: '0.0.0.0',
  staticDir: process.env.STATIC_DIR,
  traffic: TRAFFIC_COUNT,
  peds: PED_COUNT,
  police: true,
  marine: true,
  dogs: dogsFor(PED_COUNT),
  drawbridges: true,
  dayLength: 0,
  dayStartHour: FROZEN_DAY_HOUR,
  warmUpTicks: Number(process.env.WARMUP_TICKS ?? WARM_UP_TICKS),
});
console.log(JSON.stringify({ event: 'listening', url: server.url }));

// Tick cost per room step and the loop's lateness (gap between ticks beyond the 33.3 ms step).
let samples: number[] = [];
let gaps: number[] = [];
let lastTickAt = 0;
const wrapped = new WeakSet<Room>();
function wrap(room: Room): void {
  if (wrapped.has(room)) return;
  wrapped.add(room);
  const step = room.step.bind(room);
  room.step = () => {
    const t = performance.now();
    if (lastTickAt) gaps.push(t - lastTickAt);
    lastTickAt = t;
    step();
    samples.push(performance.now() - t);
  };
}

const pct = (xs: number[], p: number): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))]!;
};
let cpuAt = process.cpuUsage();
let wallAt = performance.now();
let droppedAt = 0;
let peakRss = 0;
const startedAt = performance.now();

setInterval(() => {
  const cpu = process.cpuUsage(cpuAt);
  const wall = performance.now() - wallAt;
  cpuAt = process.cpuUsage();
  wallAt = performance.now();
  const mem = process.memoryUsage();
  peakRss = Math.max(peakRss, mem.rss);
  const rooms = [...server.rooms.slots.values()];
  const room = rooms[0]?.room;
  const mean = samples.length ? samples.reduce((a, b) => a + b, 0) / samples.length : 0;
  console.log(JSON.stringify({
    t: Math.round((performance.now() - startedAt) / 1000),
    players: server.rooms.players,
    rooms: rooms.length,
    ticks: samples.length,
    meanMs: +mean.toFixed(2),
    p50Ms: +pct(samples, 0.5).toFixed(2),
    p99Ms: +pct(samples, 0.99).toFixed(2),
    maxMs: +pct(samples, 1).toFixed(2),
    // Ticks that started more than one step late (the loop catches up, so these are hitches players may feel).
    lateTicks: gaps.filter((g) => g > 66.7).length,
    maxGapMs: +pct(gaps, 1).toFixed(1),
    dropped: server.loop.stats.droppedTicks - droppedAt,
    // Share of one core: Render's 0.5 CPU caps this at 50%.
    cpuPct: +(((cpu.user + cpu.system) / 1000 / wall) * 100).toFixed(1),
    rssMb: +(mem.rss / 1048576).toFixed(1),
    heapMb: +(mem.heapUsed / 1048576).toFixed(1),
    heapTotalMb: +(mem.heapTotal / 1048576).toFixed(1),
    extMb: +((mem.external + mem.arrayBuffers) / 1048576).toFixed(1),
    wasmMb: +(wasmBytes() / 1048576).toFixed(1),
    peakRssMb: +(peakRss / 1048576).toFixed(1),
    chunksDown: room?.sim.destruction.destroyedCount ?? 0,
    vehicles: room?.sim.vehicles.size ?? 0,
    // What the players are doing at this moment: the model of each vehicle driven, 's' swimming, 'f' on foot.
    doing: room ? [...room.sim.players.entries()].filter(([id]) => room.players.has(id)).map(([, p]) => (p.vehicle ? `v${room.sim.vehicles.get(p.vehicle)?.model ?? '?'}` : p.mode === MoveMode.Swim ? 's' : 'f')).join('') : '',
  }));
  droppedAt = server.loop.stats.droppedTicks;
  samples = [];
  gaps = [];
}, STATS_SECONDS * 1000).unref();

// --- The director ---------------------------------------------------------------------------------------------------

interface Plan { role: number; until: number; target?: number }
const plans = new Map<string, Plan>();
let buildingCursor = 0;
let vehicleCursor = 0;
let lastBlast = 0;

function demolish(room: Room, id: number, plan: Plan, now: number): void {
  const d = room.sim.destruction;
  const p = room.sim.players.get(id)!;
  let b = plan.target !== undefined ? d.buildings[plan.target] : undefined;
  // A building that's mostly down: move on to the next one.
  if (!b || d.downIn(b) > b.count * 0.6 || now > plan.until) {
    plan.target = buildingCursor++ % d.buildings.length;
    plan.until = now + 45;
    b = d.buildings[plan.target]!;
    const f = b.footprint;
    room.sim.setPlayer(id, { ...p, x: f.x, y: 0, z: f.z + f.d / 2 + 14, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: 0 });
  }
  if (now - lastBlast >= BLAST_EVERY) {
    lastBlast = now;
    const f = b.footprint;
    // Round the base of its destructible part (a tower's lower storeys never fall), on a random face, three RPGs' worth.
    const side = Math.floor(Math.random() * 4);
    const x = f.x + (side === 1 ? f.w / 2 : side === 3 ? -f.w / 2 : (Math.random() - 0.5) * f.w);
    const z = f.z + (side === 0 ? f.d / 2 : side === 2 ? -f.d / 2 : (Math.random() - 0.5) * f.d);
    room.combat.blast(x, b.ground + 1 + Math.random() * 3, z, room.tick, 0, id, 3);
  }
}

function drive(room: Room, id: number, plan: Plan, now: number): void {
  const p = room.sim.players.get(id)!;
  if (p.vehicle && now < plan.until) return;
  if (!p.vehicle && plan.target !== undefined && now < plan.until - 50) return; // still boarding
  // Next vehicle nobody is in, cycling through every model the world has.
  const taken = new Set([...room.sim.players.values()].map((q) => q.vehicle).filter(Boolean));
  const all = [...room.sim.vehicles.values()].filter((v) => !taken.has(v.id) && !(v as { wrecked?: boolean }).wrecked);
  if (!all.length) return;
  const byModel = new Map<number, typeof all>();
  for (const v of all) byModel.set(v.model ?? 0, [...(byModel.get(v.model ?? 0) ?? []), v]);
  const models = [...byModel.keys()].sort((a, b) => a - b);
  const list = byModel.get(models[vehicleCursor++ % models.length]!)!;
  const v = list[Math.floor(Math.random() * list.length)]!;
  plan.target = v.id;
  plan.until = now + 60;
  room.sim.setPlayer(id, { ...p, x: v.x + 2, y: v.y ?? 0, z: v.z, vx: 0, vz: 0, yaw: v.yaw, vehicle: 0, health: MAX_HEALTH, mode: 0 });
}

function dive(room: Room, id: number, plan: Plan, now: number): void {
  const p = room.sim.players.get(id)!;
  if (p.mode === MoveMode.Swim && (p.health ?? 1) > 0 && now < plan.until) return;
  if ((p.health ?? 1) <= 0) return; // dead: let the respawn play out
  const sharks = room.marine.animals.filter((a) => a.species === Species.Shark);
  const a = sharks[Math.floor(Math.random() * sharks.length)] ?? room.marine.animals[0];
  if (!a) return;
  for (let tries = 0; tries < 40; tries++) {
    const x = a.x + (Math.random() - 0.5) * 30;
    const z = a.z + (Math.random() - 0.5) * 30;
    if (!openWater(room.sim.layout.lands, x, z, SPECIES[Species.Shark].minDepth ?? 4, 6)) continue;
    room.sim.setPlayer(id, { ...p, x, y: SWIM_REST_Y, z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Swim, air: 25 });
    plan.until = now + 90;
    return;
  }
}

if (DIRECTOR) {
  setInterval(() => {
    const now = performance.now() / 1000;
    for (const slot of server.rooms.slots.values()) {
      const room = slot.room;
      wrap(room);
      const ids = [...room.players.keys()].sort((a, b) => a - b);
      ids.forEach((id, i) => {
        const key = `${slot.id}:${id}`;
        let plan = plans.get(key);
        if (!plan) plans.set(key, (plan = { role: i % 3, until: 0 }));
        if (!room.sim.players.get(id)) return;
        if (plan.role === 0) demolish(room, id, plan, now);
        else if (plan.role === 1) drive(room, id, plan, now);
        else dive(room, id, plan, now);
      });
    }
  }, 500).unref();
} else {
  setInterval(() => { for (const slot of server.rooms.slots.values()) wrap(slot.room); }, 500).unref();
}

process.on('SIGTERM', () => { void server.close().then(() => process.exit(0)); });
