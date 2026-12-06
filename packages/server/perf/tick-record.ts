/**
 * Records the server perf's bot run (perf/load.ts: 16 bots, one crashing into the café) as the inputs each tick took,
 * so perf/tick-replay.ts can play it back into a fresh Room with no sockets, timers or wall clock: the same tick, every
 * run, for A/B timing and for checking an optimisation leaves the simulation bit-identical.
 *
 *   node --import tsx perf/tick-record.ts [out.json]     # default /tmp/tick-record.json, PERF_SECONDS=20
 */
import { writeFileSync } from 'node:fs';
import type { InputCommand } from '@game/shared';
import { CRASH_CAR } from './run-in';
import { startBot } from './bots';
import { startGameServer } from '../src/game-server';
import { TRAFFIC_COUNT } from '../src/traffic';
import { PED_COUNT } from '../src/pedestrians';

const SECONDS = Number(process.env.PERF_SECONDS ?? 20);
const OUT = process.argv[2] ?? '/tmp/tick-record.json';
const BOTS = 16;

export type RecordedEvent = ['add', { x: number; z: number; yaw: number } | undefined] | ['in', number, InputCommand[]] | ['rm', number];
export interface Recording {
  day: { length: number; start: number };
  /** Events before each step, in order. */
  ticks: RecordedEvent[][];
}

const server = await startGameServer({ carAt: CRASH_CAR, port: 0, host: '127.0.0.1', traffic: TRAFFIC_COUNT, peds: PED_COUNT, police: true, marine: true, roomCapacity: BOTS, roomReserve: 0, maxRooms: 1, warmUpTicks: 0 });
const room = server.room;
const rec: Recording = { day: { ...room.day }, ticks: [] };
let pending: RecordedEvent[] = [];
const add = room.addPlayer.bind(room);
room.addPlayer = (start) => { pending.push(['add', start ? { ...start } : undefined]); return add(start); };
const recv = room.receiveInputs.bind(room);
room.receiveInputs = (id, inputs) => { pending.push(['in', id, inputs.map((i) => ({ ...i }))]); recv(id, inputs); };
const rm = room.removePlayer.bind(room);
room.removePlayer = (id) => { pending.push(['rm', id]); rm(id); };
const step = room.step.bind(room);
let started = false;
room.step = () => {
  // The room idles (no step) until someone joins; record from the first step that has a player in it.
  if (!started && room.players.size === 0) return step();
  started = true;
  rec.ticks.push(pending);
  pending = [];
  step();
};

const wsUrl = server.url.replace('http', 'ws') + '/ws';
const bots = await Promise.all(Array.from({ length: BOTS }, (_, i) => startBot(wsUrl, i === 0 ? 'driver' : i)));
await new Promise((r) => setTimeout(r, SECONDS * 1000));
for (const b of bots) b.stop();
const chunks = room.sim.destruction.destroyedCount;
await server.close();
writeFileSync(OUT, JSON.stringify(rec));
console.log(`recorded ${rec.ticks.length} ticks, ${chunks} chunks down, to ${OUT}`);
