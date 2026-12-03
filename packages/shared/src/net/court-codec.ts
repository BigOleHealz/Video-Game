import { SLOTS, TIMINGS, type Ball, type Timing } from '../leisure/basketball';

/** Wire body for the basketball court's state. codec.ts owns the header and dispatches here. */
export const COURT_STATE_TYPE = 10;

/** Held: someone has the ball. Flight: a shot, or a loose ball (off the rim, a block). Pass: a pass in the air. */
export const CourtPhase = { Held: 0, Flight: 1, Final: 2, Pass: 3 } as const;
export type CourtPhase = (typeof CourtPhase)[keyof typeof CourtPhase];

/** Bits of a shot result's flags. */
export const ResultFlag = { Made: 1 } as const;

/** What a ball in the air is: a jump shot, a dunk, or a loose ball (off a block) that can't score. */
export const HoopShot = { Shot: 0, Dunk: 1, Loose: 2 } as const;
export type HoopShot = (typeof HoopShot)[keyof typeof HoopShot];

/** What happened on the court (a play's news): who did it is `by`, and `side` is the side that has the ball after. */
export const CourtEvent = { Steal: 0, Intercept: 1, Block: 2, Rebound: 3, OffensiveRebound: 4, ShotClock: 5, OutOfBounds: 6 } as const;
export type CourtEvent = (typeof CourtEvent)[keyof typeof CourtEvent];

export interface CourtShot extends Ball {
  /** Counts shots (and loose balls), so a client plays each one once. */
  serial: number;
  side: number;
  /** Who shot (a player or a regular), or who blocked it for a loose ball. */
  by: number;
  /** The server tick the shooter let go (a loose ball: the block). A dunk's ball leaves the hand DUNK_RELEASE later, from (x, y, z). */
  tick: number;
  points: number;
  timing: Timing;
  kind: HoopShot;
}

/** A pass: from one teammate to another, leaving at `tick` and caught `ticks` later (by `to`, or a defender who cut it off). */
export interface CourtPass {
  serial: number;
  from: number;
  to: number;
  tick: number;
  ticks: number;
}

/**
 * Server → client, to everyone near the court, with each snapshot: the score, who is playing, who holds the ball, the
 * shot clock, how contested the holder is, and the shot or pass in the air. A client replays the shot's flight from
 * `shot` with the shared stepFlight, so the ball it draws drops through (or off) the rim exactly as the server scored
 * it. About 120 bytes.
 */
export interface CourtStateMessage {
  type: typeof COURT_STATE_TYPE;
  tick: number;
  phase: CourtPhase;
  /** The side with the ball (or that shot it). */
  turn: number;
  scores: [number, number];
  /** Player ids in each slot (side * 3 + k, see SLOTS), 0 where a court regular plays. */
  players: number[];
  /** Each slot's regular (a pedestrian id), 0 while they're sidelined or a player has the slot. */
  regulars: number[];
  /** Who has the ball in their hands (a player or a regular), 0 when nobody does. */
  holder: number;
  /** The holder's shot charge, 0..1. */
  charge: number;
  /** How hard the holder is guarded right now (0..1): the gold window narrows by it (shotWindow). */
  contest: number;
  /** Seconds left on the shot clock. */
  clock: number;
  /** False until a new possession has taken the ball back past the arc: it can't shoot before. */
  cleared: boolean;
  shot: CourtShot | null;
  /** The last pass (kept after the catch, so its serial tells clients it's been played). */
  pass: CourtPass | null;
  /** The last shot's result: its serial, points scored, ResultFlag bits and who passed for it (0 for nobody). */
  result: { serial: number; points: number; flags: number; assist: number } | null;
  /** The last thing that happened on the court (a steal, a block, a rebound...). */
  event: { serial: number; kind: CourtEvent; side: number; by: number } | null;
  /** The last finished game: a serial, the winning side, the final score, the prize and the slots paid it (bits). */
  final: { serial: number; winner: number; scores: [number, number]; prize: number; paid: number } | null;
}

export class CourtCodecError extends Error {}

const SHOT = 2 + 1 + 2 + 4 + 6 * 4 + 1 + 1;
const PASS = 2 + 2 + 2 + 4 + 1;
const RESULT = 2 + 1 + 1 + 2;
const EVENT = 2 + 1 + 1 + 2;
const FINAL = 2 + 1 + 2 + 2 + 1;
const FIXED = 4 + 1 + 1 + 2 + SLOTS * 2 * 2 + 2 + 1 + 1 + 1 + 1;

export function courtSize(m: CourtStateMessage): number {
  return FIXED + (m.shot ? SHOT : 0) + (m.result ? RESULT : 0) + (m.event ? EVENT : 0) + (m.final ? FINAL : 0) + (m.pass ? PASS : 0);
}

const u8 = (v: number): number => Math.max(0, Math.min(0xff, Math.round(v)));

export function writeCourt(m: CourtStateMessage, view: DataView, start: number): void {
  let o = start;
  view.setUint32(o, m.tick >>> 0); o += 4;
  view.setUint8(o++, m.phase);
  view.setUint8(o++, m.turn);
  for (const s of m.scores) view.setUint8(o++, u8(s));
  for (let i = 0; i < SLOTS; i++) { view.setUint16(o, m.players[i] ?? 0); o += 2; }
  for (let i = 0; i < SLOTS; i++) { view.setUint16(o, m.regulars[i] ?? 0); o += 2; }
  view.setUint16(o, m.holder); o += 2;
  view.setUint8(o++, u8(m.charge * 255));
  view.setUint8(o++, u8(m.contest * 255));
  view.setUint8(o++, u8(m.clock * 10));
  view.setUint8(o++, (m.shot ? 1 : 0) | (m.result ? 2 : 0) | (m.event ? 4 : 0) | (m.final ? 8 : 0) | (m.pass ? 16 : 0) | (m.cleared ? 32 : 0));
  if (m.shot) {
    const s = m.shot;
    view.setUint16(o, s.serial & 0xffff); o += 2;
    view.setUint8(o++, s.side);
    view.setUint16(o, s.by); o += 2;
    view.setUint32(o, s.tick >>> 0); o += 4;
    for (const v of [s.x, s.y, s.z, s.vx, s.vy, s.vz]) { view.setFloat32(o, v); o += 4; }
    view.setUint8(o++, s.points);
    view.setUint8(o++, TIMINGS.indexOf(s.timing) | (s.kind << 4));
  }
  if (m.result) {
    view.setUint16(o, m.result.serial & 0xffff); o += 2;
    view.setUint8(o++, u8(m.result.points));
    view.setUint8(o++, m.result.flags);
    view.setUint16(o, m.result.assist); o += 2;
  }
  if (m.event) {
    view.setUint16(o, m.event.serial & 0xffff); o += 2;
    view.setUint8(o++, m.event.kind);
    view.setUint8(o++, m.event.side);
    view.setUint16(o, m.event.by); o += 2;
  }
  if (m.final) {
    view.setUint16(o, m.final.serial & 0xffff); o += 2;
    view.setUint8(o++, m.final.winner);
    view.setUint8(o++, u8(m.final.scores[0]));
    view.setUint8(o++, u8(m.final.scores[1]));
    view.setUint16(o, Math.max(0, Math.min(0xffff, m.final.prize))); o += 2;
    view.setUint8(o++, m.final.paid & 0xff);
  }
  if (m.pass) {
    const p = m.pass;
    view.setUint16(o, p.serial & 0xffff); o += 2;
    view.setUint16(o, p.from); o += 2;
    view.setUint16(o, p.to); o += 2;
    view.setUint32(o, p.tick >>> 0); o += 4;
    view.setUint8(o, u8(p.ticks));
  }
}

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readCourt(view: DataView, start: number, need: (bytes: number) => void): CourtStateMessage {
  let o = start;
  need(FIXED);
  const tick = view.getUint32(o); o += 4;
  const phase = view.getUint8(o++);
  if (phase > CourtPhase.Pass) throw new CourtCodecError('bad court phase');
  const turn = view.getUint8(o++) & 1;
  const scores: [number, number] = [view.getUint8(o++), view.getUint8(o++)];
  const players: number[] = [];
  for (let i = 0; i < SLOTS; i++) { players.push(view.getUint16(o)); o += 2; }
  const regulars: number[] = [];
  for (let i = 0; i < SLOTS; i++) { regulars.push(view.getUint16(o)); o += 2; }
  const holder = view.getUint16(o); o += 2;
  const charge = view.getUint8(o++) / 255;
  const contest = view.getUint8(o++) / 255;
  const clock = view.getUint8(o++) / 10;
  const flags = view.getUint8(o++);
  const rest = (flags & 1 ? SHOT : 0) + (flags & 2 ? RESULT : 0) + (flags & 4 ? EVENT : 0) + (flags & 8 ? FINAL : 0) + (flags & 16 ? PASS : 0);
  if (o + rest > view.byteLength) throw new CourtCodecError('message truncated');
  let shot: CourtShot | null = null;
  if (flags & 1) {
    const serial = view.getUint16(o); o += 2;
    const side = view.getUint8(o++) & 1;
    const by = view.getUint16(o); o += 2;
    const at = view.getUint32(o); o += 4;
    const v: number[] = [];
    for (let i = 0; i < 6; i++) { v.push(view.getFloat32(o)); o += 4; }
    const points = view.getUint8(o++);
    const bits = view.getUint8(o++);
    const timing = TIMINGS[bits & 0x0f];
    const kind = bits >> 4;
    if (!timing || kind > HoopShot.Loose) throw new CourtCodecError('bad shot kind');
    shot = { serial, side, by, tick: at, x: v[0]!, y: v[1]!, z: v[2]!, vx: v[3]!, vy: v[4]!, vz: v[5]!, points, timing, kind: kind as HoopShot };
  }
  let result: CourtStateMessage['result'] = null;
  if (flags & 2) {
    result = { serial: view.getUint16(o), points: view.getUint8(o + 2), flags: view.getUint8(o + 3), assist: view.getUint16(o + 4) };
    o += RESULT;
  }
  let event: CourtStateMessage['event'] = null;
  if (flags & 4) {
    const kind = view.getUint8(o + 2);
    if (kind > CourtEvent.OutOfBounds) throw new CourtCodecError('bad court event');
    event = { serial: view.getUint16(o), kind: kind as CourtEvent, side: view.getUint8(o + 3) & 1, by: view.getUint16(o + 4) };
    o += EVENT;
  }
  let final: CourtStateMessage['final'] = null;
  if (flags & 8) {
    final = { serial: view.getUint16(o), winner: view.getUint8(o + 2) & 1, scores: [view.getUint8(o + 3), view.getUint8(o + 4)], prize: view.getUint16(o + 5), paid: view.getUint8(o + 7) };
    o += FINAL;
  }
  let pass: CourtPass | null = null;
  if (flags & 16) {
    pass = { serial: view.getUint16(o), from: view.getUint16(o + 2), to: view.getUint16(o + 4), tick: view.getUint32(o + 6), ticks: view.getUint8(o + 10) };
  }
  return { type: COURT_STATE_TYPE, tick, phase: phase as CourtPhase, turn, scores, players, regulars, holder, charge, contest, clock, cleared: (flags & 32) !== 0, shot, pass, result, event, final };
}
