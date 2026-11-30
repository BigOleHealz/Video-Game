import { TIMINGS, type Ball, type Timing } from '../leisure/basketball';

/** Wire body for the basketball court's state. codec.ts owns the header and dispatches here. */
export const COURT_STATE_TYPE = 10;

export const CourtPhase = { Held: 0, Flight: 1, Final: 2 } as const;
export type CourtPhase = (typeof CourtPhase)[keyof typeof CourtPhase];

/** Bits of a shot result's flags. */
export const ResultFlag = { Made: 1, Bonus: 2, Heated: 4, Cooled: 8 } as const;

export interface CourtShot extends Ball {
  /** Counts shots, so a client plays each one once. */
  serial: number;
  side: number;
  /** The server tick the ball left the shooter's hands. */
  tick: number;
  points: number;
  timing: Timing;
}

/**
 * Server → client, to everyone near the court, with each snapshot: the score, who is playing, who holds the ball and
 * the shot in the air. A client replays the shot's flight from `shot` with the shared stepFlight, so the ball it
 * draws drops through (or off) the rim exactly as the server scored it. About 80 bytes.
 */
export interface CourtStateMessage {
  type: typeof COURT_STATE_TYPE;
  tick: number;
  phase: CourtPhase;
  /** The side with the ball. */
  turn: number;
  scores: [number, number];
  streaks: [number, number];
  /** Player ids on each side, 0 for a court regular. */
  players: [number, number];
  /** Each side's regular (a pedestrian id), 0 while they're sidelined or a player has the side. */
  regulars: [number, number];
  /** Who has the ball in their hands (a player or a regular), 0 when nobody does. */
  holder: number;
  /** The holder's shot charge, 0..1. */
  charge: number;
  shot: CourtShot | null;
  /** The last shot's result: its serial, points scored and ResultFlag bits. */
  result: { serial: number; points: number; flags: number } | null;
  /** The last steal: a serial and the side that took the ball. */
  steal: { serial: number; side: number } | null;
  /** The last finished game: a serial, the winning side, the final score and the winner's prize. */
  final: { serial: number; winner: number; scores: [number, number]; prize: number } | null;
}

export class CourtCodecError extends Error {}

const SHOT = 2 + 1 + 4 + 6 * 4 + 1 + 1;
const FIXED = 4 + 1 + 1 + 2 + 2 + 4 + 4 + 2 + 1 + 1;

export function courtSize(m: CourtStateMessage): number {
  return FIXED + (m.shot ? SHOT : 0) + (m.result ? 4 : 0) + (m.steal ? 3 : 0) + (m.final ? 7 : 0);
}

const u8 = (v: number): number => Math.max(0, Math.min(0xff, Math.round(v)));

export function writeCourt(m: CourtStateMessage, view: DataView, start: number): void {
  let o = start;
  view.setUint32(o, m.tick >>> 0); o += 4;
  view.setUint8(o++, m.phase);
  view.setUint8(o++, m.turn);
  for (const s of m.scores) view.setUint8(o++, u8(s));
  for (const s of m.streaks) view.setUint8(o++, u8(s));
  for (const id of m.players) { view.setUint16(o, id); o += 2; }
  for (const id of m.regulars) { view.setUint16(o, id); o += 2; }
  view.setUint16(o, m.holder); o += 2;
  view.setUint8(o++, u8(m.charge * 255));
  view.setUint8(o++, (m.shot ? 1 : 0) | (m.result ? 2 : 0) | (m.steal ? 4 : 0) | (m.final ? 8 : 0));
  if (m.shot) {
    const s = m.shot;
    view.setUint16(o, s.serial & 0xffff); o += 2;
    view.setUint8(o++, s.side);
    view.setUint32(o, s.tick >>> 0); o += 4;
    for (const v of [s.x, s.y, s.z, s.vx, s.vy, s.vz]) { view.setFloat32(o, v); o += 4; }
    view.setUint8(o++, s.points);
    view.setUint8(o++, TIMINGS.indexOf(s.timing));
  }
  if (m.result) {
    view.setUint16(o, m.result.serial & 0xffff); o += 2;
    view.setUint8(o++, u8(m.result.points));
    view.setUint8(o++, m.result.flags);
  }
  if (m.steal) {
    view.setUint16(o, m.steal.serial & 0xffff); o += 2;
    view.setUint8(o++, m.steal.side);
  }
  if (m.final) {
    view.setUint16(o, m.final.serial & 0xffff); o += 2;
    view.setUint8(o++, m.final.winner);
    view.setUint8(o++, u8(m.final.scores[0]));
    view.setUint8(o++, u8(m.final.scores[1]));
    view.setUint16(o, Math.max(0, Math.min(0xffff, m.final.prize)));
  }
}

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readCourt(view: DataView, start: number, need: (bytes: number) => void): CourtStateMessage {
  let o = start;
  need(FIXED);
  const tick = view.getUint32(o); o += 4;
  const phase = view.getUint8(o++);
  if (phase > CourtPhase.Final) throw new CourtCodecError('bad court phase');
  const turn = view.getUint8(o++) & 1;
  const scores: [number, number] = [view.getUint8(o++), view.getUint8(o++)];
  const streaks: [number, number] = [view.getUint8(o++), view.getUint8(o++)];
  const players: [number, number] = [view.getUint16(o), view.getUint16(o + 2)]; o += 4;
  const regulars: [number, number] = [view.getUint16(o), view.getUint16(o + 2)]; o += 4;
  const holder = view.getUint16(o); o += 2;
  const charge = view.getUint8(o++) / 255;
  const flags = view.getUint8(o++);
  const rest = (flags & 1 ? SHOT : 0) + (flags & 2 ? 4 : 0) + (flags & 4 ? 3 : 0) + (flags & 8 ? 7 : 0);
  if (o + rest > view.byteLength) throw new CourtCodecError('message truncated');
  let shot: CourtShot | null = null;
  if (flags & 1) {
    const serial = view.getUint16(o); o += 2;
    const side = view.getUint8(o++) & 1;
    const at = view.getUint32(o); o += 4;
    const v: number[] = [];
    for (let i = 0; i < 6; i++) { v.push(view.getFloat32(o)); o += 4; }
    const points = view.getUint8(o++);
    const timing = TIMINGS[view.getUint8(o++)];
    if (!timing) throw new CourtCodecError('bad shot timing');
    shot = { serial, side, tick: at, x: v[0]!, y: v[1]!, z: v[2]!, vx: v[3]!, vy: v[4]!, vz: v[5]!, points, timing };
  }
  let result: CourtStateMessage['result'] = null;
  if (flags & 2) {
    result = { serial: view.getUint16(o), points: view.getUint8(o + 2), flags: view.getUint8(o + 3) };
    o += 4;
  }
  let steal: CourtStateMessage['steal'] = null;
  if (flags & 4) {
    steal = { serial: view.getUint16(o), side: view.getUint8(o + 2) & 1 };
    o += 3;
  }
  let final: CourtStateMessage['final'] = null;
  if (flags & 8) {
    final = { serial: view.getUint16(o), winner: view.getUint8(o + 2) & 1, scores: [view.getUint8(o + 3), view.getUint8(o + 4)], prize: view.getUint16(o + 5) };
  }
  return { type: COURT_STATE_TYPE, tick, phase: phase as CourtPhase, turn, scores, streaks, players, regulars, holder, charge, shot, result, steal, final };
}
