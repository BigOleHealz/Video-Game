import { RACE_PHASE_COUNT } from '../race';

/** Wire bodies for checkpoint races. codec.ts owns the header and dispatches here. */
export const RACE_STATE_TYPE = 52;
export const RACE_ACTION_TYPE = 53;

/** A finished racer: their id, and their time in ticks (0 for DNF). */
export interface RaceResult {
  player: number;
  time: number;
}

/**
 * Server → each racer, whenever the race or their place in it changes (and each second while the clock runs, so the
 * HUD's position stays current). About 30 bytes plus 6 for each result.
 */
export interface RaceStateMessage {
  type: typeof RACE_STATE_TYPE;
  /** Index into RACE_ROUTES. */
  route: number;
  /** RacePhase. */
  phase: number;
  /** Ticks until the race starts (lobby or countdown), 0 once it is running. */
  wait: number;
  /** The server tick the race started on (0 until it does). */
  goTick: number;
  /** The next gate to take (index into the route's gates, counting laps: 0..gatesToTake), and the lap it is on (1-based). */
  gate: number;
  lap: number;
  place: number;
  racers: number;
  /** Ticks of penalty carried (resets). */
  penalty: number;
  /** The racer's finishing time in ticks (0 until they finish), and what it paid. */
  finish: number;
  cash: number;
  /** The best time this session on this route, in ticks (0 if none). */
  best: number;
  results: RaceResult[];
}

export interface RaceActionMessage {
  type: typeof RACE_ACTION_TYPE;
  /** RaceActionCode. */
  action: number;
}

export class RaceCodecError extends Error {}

const FIXED = 1 + 1 + 2 + 4 + 2 + 1 + 1 + 1 + 2 + 4 + 2 + 4 + 1;
const RESULT = 2 + 4;
const MAX_RESULTS = 8;

export const raceStateSize = (m: RaceStateMessage): number => FIXED + Math.min(m.results.length, MAX_RESULTS) * RESULT;
export const raceActionSize = (): number => 1;

export function writeRaceState(m: RaceStateMessage, view: DataView, start: number): void {
  let o = start;
  view.setUint8(o++, m.route);
  view.setUint8(o++, m.phase);
  view.setUint16(o, Math.min(0xffff, m.wait)); o += 2;
  view.setUint32(o, m.goTick >>> 0); o += 4;
  view.setUint16(o, Math.min(0xffff, m.gate)); o += 2;
  view.setUint8(o++, m.lap);
  view.setUint8(o++, m.place);
  view.setUint8(o++, m.racers);
  view.setUint16(o, Math.min(0xffff, m.penalty)); o += 2;
  view.setUint32(o, m.finish >>> 0); o += 4;
  view.setUint16(o, Math.min(0xffff, m.cash)); o += 2;
  view.setUint32(o, m.best >>> 0); o += 4;
  const results = m.results.slice(0, MAX_RESULTS);
  view.setUint8(o++, results.length);
  for (const r of results) {
    view.setUint16(o, r.player); o += 2;
    view.setUint32(o, r.time >>> 0); o += 4;
  }
}

export function readRaceState(view: DataView, start: number): RaceStateMessage {
  let o = start;
  if (o + FIXED > view.byteLength) throw new RaceCodecError('race state truncated');
  const route = view.getUint8(o++);
  const phase = view.getUint8(o++);
  if (phase >= RACE_PHASE_COUNT) throw new RaceCodecError('unknown race phase');
  const wait = view.getUint16(o); o += 2;
  const goTick = view.getUint32(o); o += 4;
  const gate = view.getUint16(o); o += 2;
  const lap = view.getUint8(o++);
  const place = view.getUint8(o++);
  const racers = view.getUint8(o++);
  const penalty = view.getUint16(o); o += 2;
  const finish = view.getUint32(o); o += 4;
  const cash = view.getUint16(o); o += 2;
  const best = view.getUint32(o); o += 4;
  const count = view.getUint8(o++);
  if (count > MAX_RESULTS) throw new RaceCodecError('too many race results');
  if (o + count * RESULT > view.byteLength) throw new RaceCodecError('race results truncated');
  const results: RaceResult[] = [];
  for (let i = 0; i < count; i++) {
    results.push({ player: view.getUint16(o), time: view.getUint32(o + 2) });
    o += RESULT;
  }
  return { type: RACE_STATE_TYPE, route, phase, wait, goTick, gate, lap, place, racers, penalty, finish, cash, best, results };
}

export function writeRaceAction(m: RaceActionMessage, view: DataView, start: number): void {
  view.setUint8(start, m.action);
}

export function readRaceAction(view: DataView, start: number): RaceActionMessage {
  if (start + 1 > view.byteLength) throw new RaceCodecError('race action truncated');
  const action = view.getUint8(start);
  if (action < 1 || action > 2) throw new RaceCodecError('unknown race action');
  return { type: RACE_ACTION_TYPE, action };
}
