import { FISH, FISH_TOTAL, SCHOOLS, type Catch, type FishKind, type Startle } from '../spearfish';

/** Wire body for the reef's spearfishing state. codec.ts owns the header and dispatches here. Fire does everything: no action message. */
export const SPEAR_STATE_TYPE = 13;

/** What a spear shot ended on. */
export const SpearHit = { Miss: 0, Fish: 1, Animal: 2 } as const;
export type SpearHit = (typeof SpearHit)[keyof typeof SpearHit];

/** A spear shot, for everyone to draw: from the diver's chest to where it stopped. */
export interface SpearShot {
  shooter: number;
  tick: number;
  from: [number, number, number];
  to: [number, number, number];
  hit: SpearHit;
}

/** A diver's own spearfishing: their last catch (with a sequence so a repeat still shows), totals and bests. */
export interface SpearTally {
  seq: number;
  last: Catch | null;
  points: number;
  catches: number;
  /** The current run of catches without a miss. */
  streak: number;
  /** Longest of each species so far, centimetres (0 for none), in FishKind order. */
  best: number[];
}

/**
 * Server → client: the schools' startles, which fish are speared (and the tick they come back), the shots since the
 * last message, and that diver's tally. Everyone gets it when anything changes (a shot, a catch, a restock); a diver
 * whose tally changed also gets their own copy. About 120 bytes plus 5 a speared fish and 31 a shot.
 */
export interface SpearStateMessage {
  type: typeof SPEAR_STATE_TYPE;
  revision: number;
  /** One per school in SCHOOLS order; null for none. */
  startles: (Startle | null)[];
  speared: { key: number; until: number }[];
  shots: SpearShot[];
  you: SpearTally;
}

export const MAX_SPEAR_SHOTS = 16;
const STARTLE_BYTES = 4 + 4 + 4;
const SPEARED_BYTES = 1 + 4;
const SHOT_BYTES = 2 + 4 + 6 * 4 + 1;
const CATCH_BYTES = 1 + 2 + 1 + 2 + 2 + 1 + 1;
const TALLY_BYTES = 1 + CATCH_BYTES + 4 + 2 + 1 + FISH.length * 2;
const CATCH_TROPHY = 1;
const CATCH_BOUNTY = 2;
const CATCH_BEST = 4;
const CATCH_SOME = 0x80;

export class SpearCodecError extends Error {}

export function spearSize(m: SpearStateMessage): number {
  return 4 + 1 + SCHOOLS.length * STARTLE_BYTES + 1 + Math.min(m.speared.length, FISH_TOTAL) * SPEARED_BYTES + 1 + Math.min(m.shots.length, MAX_SPEAR_SHOTS) * SHOT_BYTES + TALLY_BYTES;
}

const u8 = (n: number): number => Math.max(0, Math.min(255, Math.round(n)));
const u16 = (n: number): number => Math.max(0, Math.min(0xffff, Math.round(n)));

export function writeSpear(m: SpearStateMessage, view: DataView, start: number): void {
  let o = start;
  view.setUint32(o, m.revision >>> 0); o += 4;
  view.setUint8(o++, SCHOOLS.length);
  for (let i = 0; i < SCHOOLS.length; i++) {
    const s = m.startles[i];
    // Tick 0 is "none": no startle happens on the server's first tick.
    view.setUint32(o, s ? s.tick >>> 0 : 0); o += 4;
    view.setFloat32(o, s?.x ?? 0); o += 4;
    view.setFloat32(o, s?.z ?? 0); o += 4;
  }
  const speared = m.speared.slice(0, FISH_TOTAL);
  view.setUint8(o++, speared.length);
  for (const f of speared) {
    view.setUint8(o++, f.key);
    view.setUint32(o, f.until >>> 0); o += 4;
  }
  const shots = m.shots.slice(0, MAX_SPEAR_SHOTS);
  view.setUint8(o++, shots.length);
  for (const s of shots) {
    view.setUint16(o, s.shooter); o += 2;
    view.setUint32(o, s.tick >>> 0); o += 4;
    for (const v of [...s.from, ...s.to]) { view.setFloat32(o, v); o += 4; }
    view.setUint8(o++, s.hit);
  }
  const y = m.you;
  view.setUint8(o++, y.seq & 0xff);
  const c = y.last;
  view.setUint8(o++, c ? c.kind : 0);
  view.setUint16(o, c ? u16(c.lengthCm) : 0); o += 2;
  view.setUint8(o++, c ? (CATCH_SOME | (c.trophy ? CATCH_TROPHY : 0) | (c.bounty ? CATCH_BOUNTY : 0) | (c.best ? CATCH_BEST : 0)) : 0);
  view.setUint16(o, c ? u16(c.points) : 0); o += 2;
  view.setUint16(o, c ? u16(c.cash) : 0); o += 2;
  view.setUint8(o++, c ? u8(c.streak) : 0);
  o++; // spare
  view.setUint32(o, y.points >>> 0); o += 4;
  view.setUint16(o, u16(y.catches)); o += 2;
  view.setUint8(o++, u8(y.streak));
  for (let k = 0; k < FISH.length; k++) { view.setUint16(o, u16(y.best[k] ?? 0)); o += 2; }
}

/** `need(n)` throws if fewer than n bytes remain after the body's start. */
export function readSpear(view: DataView, start: number, need: (bytes: number) => void): SpearStateMessage {
  let o = start;
  need(5);
  const revision = view.getUint32(o); o += 4;
  const schools = view.getUint8(o++);
  if (schools !== SCHOOLS.length) throw new SpearCodecError('bad school count');
  const left = (bytes: number): void => {
    if (o + bytes > view.byteLength) throw new SpearCodecError('message truncated');
  };
  left(schools * STARTLE_BYTES + 1);
  const startles: (Startle | null)[] = [];
  for (let i = 0; i < schools; i++) {
    const tick = view.getUint32(o); o += 4;
    const x = view.getFloat32(o); o += 4;
    const z = view.getFloat32(o); o += 4;
    startles.push(tick ? { tick, x, z } : null);
  }
  const spearedCount = view.getUint8(o++);
  if (spearedCount > FISH_TOTAL) throw new SpearCodecError('bad speared count');
  left(spearedCount * SPEARED_BYTES + 1);
  const speared: { key: number; until: number }[] = [];
  for (let i = 0; i < spearedCount; i++) {
    const key = view.getUint8(o++);
    if (key >= FISH_TOTAL) throw new SpearCodecError('bad fish key');
    speared.push({ key, until: view.getUint32(o) }); o += 4;
  }
  const shotCount = view.getUint8(o++);
  if (shotCount > MAX_SPEAR_SHOTS) throw new SpearCodecError('bad shot count');
  left(shotCount * SHOT_BYTES + TALLY_BYTES);
  const shots: SpearShot[] = [];
  for (let i = 0; i < shotCount; i++) {
    const shooter = view.getUint16(o); o += 2;
    const tick = view.getUint32(o); o += 4;
    const v: number[] = [];
    for (let k = 0; k < 6; k++) { v.push(view.getFloat32(o)); o += 4; }
    const hit = view.getUint8(o++);
    if (hit > SpearHit.Animal) throw new SpearCodecError('bad spear hit');
    shots.push({ shooter, tick, from: [v[0]!, v[1]!, v[2]!], to: [v[3]!, v[4]!, v[5]!], hit: hit as SpearHit });
  }
  const seq = view.getUint8(o++);
  const kind = view.getUint8(o++);
  const lengthCm = view.getUint16(o); o += 2;
  const flags = view.getUint8(o++);
  const points = view.getUint16(o); o += 2;
  const cash = view.getUint16(o); o += 2;
  const streak = view.getUint8(o++);
  o++;
  if (flags & CATCH_SOME && kind >= FISH.length) throw new SpearCodecError('bad fish kind');
  const last: Catch | null = flags & CATCH_SOME ? { kind: kind as FishKind, lengthCm, points, cash, trophy: (flags & CATCH_TROPHY) !== 0, bounty: (flags & CATCH_BOUNTY) !== 0, best: (flags & CATCH_BEST) !== 0, streak } : null;
  const total = view.getUint32(o); o += 4;
  const catches = view.getUint16(o); o += 2;
  const run = view.getUint8(o++);
  const best: number[] = [];
  for (let k = 0; k < FISH.length; k++) { best.push(view.getUint16(o)); o += 2; }
  return { type: SPEAR_STATE_TYPE, revision, startles, speared, shots, you: { seq, last, points: total, catches, streak: run, best } };
}
