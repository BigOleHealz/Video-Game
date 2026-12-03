import { POINT_REASONS, SHOT_KINDS, type PointReason, type Quality, type ShotKind, type VolleyFlight } from '../leisure/volleyball';

/** Wire body for the beach volleyball court's state. codec.ts owns the header and dispatches here. */
export const VOLLEY_STATE_TYPE = 12;

export const VolleyPhase = { Serve: 0, Rally: 1, Point: 2, Game: 3, Interrupted: 4 } as const;
export type VolleyPhase = (typeof VolleyPhase)[keyof typeof VolleyPhase];

/** What a point is called, beyond its reason. */
export const CALLOUTS = ['', 'Ace', 'Kill', 'Long rally', 'Stuff block'] as const;
export type Callout = (typeof CALLOUTS)[number];

export interface VolleyShot extends VolleyFlight {
  /** Counts hits, so a client plays each one's sound once. */
  serial: number;
}

/**
 * Server → client, to everyone near the court, with each snapshot: the score, who plays each slot, who serves and the
 * ball in the air, with how well it was hit. The flight is a pure function of the tick (shared sampleFlight), so a client draws exactly the ball
 * the server is judging. About 70 bytes in a rally.
 */
export interface VolleyStateMessage {
  type: typeof VOLLEY_STATE_TYPE;
  tick: number;
  phase: VolleyPhase;
  scores: [number, number];
  /** Player ids in slots 0..3 (0, 1 Surf; 2, 3 Coral), 0 for an athlete. */
  players: [number, number, number, number];
  /** Each slot's athlete (a pedestrian id), 0 while a player has the slot or they're sidelined. */
  athletes: [number, number, number, number];
  /** The slot serving (or about to). */
  server: number;
  /** The teams have changed ends: Surf plays the south half. */
  swapped: boolean;
  /** Touches the side that touched last has made in this possession (1..3), 0 before the serve. */
  touches: number;
  /** The tick the serve clock runs out, or the pause after a point ends. */
  until: number;
  /** Touches in the rally so far. */
  hits: number;
  flight: VolleyShot | null;
  /** A spike being wound up: who is jumping and when they left the sand. */
  windup: { slot: number; tick: number } | null;
  /** The last point: its serial, winning side, why, what it's called, the rally's touches and where the ball stopped. */
  point: { serial: number; winner: number; reason: PointReason; callout: Callout; touches: number; x: number; y: number; z: number } | null;
  /** The last finished game: a serial, the winning side, the final score and each winning player's prize. */
  final: { serial: number; winner: number; scores: [number, number]; prize: number } | null;
}

export class VolleyCodecError extends Error {}

const FLIGHT = 2 + 4 + 1 + 7 * 4 + 1 + 1 + 1;
const WINDUP = 1 + 4;
const POINT = 2 + 1 + 1 + 1 + 1 + 3 * 4;
const FINAL = 2 + 1 + 1 + 1 + 2;
const FIXED = 4 + 1 + 2 + 8 + 8 + 1 + 4 + 1 + 1 + 1;

export function volleySize(m: VolleyStateMessage): number {
  return FIXED + (m.flight ? FLIGHT : 0) + (m.windup ? WINDUP : 0) + (m.point ? POINT : 0) + (m.final ? FINAL : 0);
}

const u8 = (v: number): number => Math.max(0, Math.min(0xff, Math.round(v)));

export function writeVolley(m: VolleyStateMessage, view: DataView, start: number): void {
  let o = start;
  view.setUint32(o, m.tick >>> 0); o += 4;
  view.setUint8(o++, m.phase);
  for (const s of m.scores) view.setUint8(o++, u8(s));
  for (const id of m.players) { view.setUint16(o, id); o += 2; }
  for (const id of m.athletes) { view.setUint16(o, id); o += 2; }
  view.setUint8(o++, m.server);
  view.setUint32(o, m.until >>> 0); o += 4;
  view.setUint8(o++, u8(m.hits));
  view.setUint8(o++, u8(m.touches));
  view.setUint8(o++, (m.flight ? 1 : 0) | (m.windup ? 2 : 0) | (m.point ? 4 : 0) | (m.final ? 8 : 0) | (m.swapped ? 16 : 0));
  if (m.flight) {
    const f = m.flight;
    view.setUint16(o, f.serial & 0xffff); o += 2;
    view.setUint32(o, f.tick >>> 0); o += 4;
    view.setUint8(o++, u8(f.duration));
    for (const v of [...f.from, ...f.to, f.lift]) { view.setFloat32(o, v); o += 4; }
    view.setUint8(o++, f.slot);
    view.setUint8(o++, SHOT_KINDS.indexOf(f.kind));
    view.setUint8(o++, (f.quality & 3) | (f.dive ? 4 : 0));
  }
  if (m.windup) {
    view.setUint8(o++, m.windup.slot);
    view.setUint32(o, m.windup.tick >>> 0); o += 4;
  }
  if (m.point) {
    const p = m.point;
    view.setUint16(o, p.serial & 0xffff); o += 2;
    view.setUint8(o++, p.winner);
    view.setUint8(o++, POINT_REASONS.indexOf(p.reason));
    view.setUint8(o++, CALLOUTS.indexOf(p.callout));
    view.setUint8(o++, u8(p.touches));
    for (const v of [p.x, p.y, p.z]) { view.setFloat32(o, v); o += 4; }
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
export function readVolley(view: DataView, start: number, need: (bytes: number) => void): VolleyStateMessage {
  let o = start;
  need(FIXED);
  const tick = view.getUint32(o); o += 4;
  const phase = view.getUint8(o++);
  if (phase > VolleyPhase.Interrupted) throw new VolleyCodecError('bad volleyball phase');
  const scores: [number, number] = [view.getUint8(o++), view.getUint8(o++)];
  const players = [0, 1, 2, 3].map((i) => view.getUint16(o + 2 * i)) as VolleyStateMessage['players']; o += 8;
  const athletes = [0, 1, 2, 3].map((i) => view.getUint16(o + 2 * i)) as VolleyStateMessage['athletes']; o += 8;
  const server = view.getUint8(o++) & 3;
  const until = view.getUint32(o); o += 4;
  const hits = view.getUint8(o++);
  const touches = view.getUint8(o++);
  const flags = view.getUint8(o++);
  const rest = (flags & 1 ? FLIGHT : 0) + (flags & 2 ? WINDUP : 0) + (flags & 4 ? POINT : 0) + (flags & 8 ? FINAL : 0);
  if (o + rest > view.byteLength) throw new VolleyCodecError('message truncated');
  let flight: VolleyShot | null = null;
  if (flags & 1) {
    const serial = view.getUint16(o); o += 2;
    const at = view.getUint32(o); o += 4;
    const duration = view.getUint8(o++);
    const v: number[] = [];
    for (let i = 0; i < 7; i++) { v.push(view.getFloat32(o)); o += 4; }
    const slot = view.getUint8(o++) & 3;
    const kind: ShotKind | undefined = SHOT_KINDS[view.getUint8(o++)];
    const touch = view.getUint8(o++);
    if (!kind || duration === 0 || (touch & 3) > 2) throw new VolleyCodecError('bad volleyball shot');
    flight = { serial, tick: at, duration, from: [v[0]!, v[1]!, v[2]!], to: [v[3]!, v[4]!, v[5]!], lift: v[6]!, slot, kind, quality: (touch & 3) as Quality, dive: (touch & 4) !== 0 };
  }
  let windup: VolleyStateMessage['windup'] = null;
  if (flags & 2) {
    windup = { slot: view.getUint8(o) & 3, tick: view.getUint32(o + 1) };
    o += WINDUP;
  }
  let point: VolleyStateMessage['point'] = null;
  if (flags & 4) {
    const reason = POINT_REASONS[view.getUint8(o + 3)];
    const callout = CALLOUTS[view.getUint8(o + 4)];
    if (reason === undefined || callout === undefined) throw new VolleyCodecError('bad volleyball point');
    point = { serial: view.getUint16(o), winner: view.getUint8(o + 2) & 1, reason, callout, touches: view.getUint8(o + 5), x: view.getFloat32(o + 6), y: view.getFloat32(o + 10), z: view.getFloat32(o + 14) };
    o += POINT;
  }
  let final: VolleyStateMessage['final'] = null;
  if (flags & 8) {
    final = { serial: view.getUint16(o), winner: view.getUint8(o + 2) & 1, scores: [view.getUint8(o + 3), view.getUint8(o + 4)], prize: view.getUint16(o + 5) };
  }
  return { type: VOLLEY_STATE_TYPE, tick, phase: phase as VolleyPhase, scores, players, athletes, server, swapped: (flags & 16) !== 0, until, hits, touches, flight, windup, point, final };
}
