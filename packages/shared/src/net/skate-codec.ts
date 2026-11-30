import type { Ride } from '../ride';

/** Wire bodies for the skateboards and bicycles, and the skate park's runs. codec.ts owns the header and dispatches here. */
export const RIDES_TYPE = 12;
export const SKATE_RUN_TYPE = 13;

/**
 * Server → client: every ride, where it stands and who is on it. Sent on joining and whenever one is taken, left or
 * put back (not every tick: a ridden one goes where its rider goes). About 17 bytes each.
 */
export interface RidesMessage {
  type: typeof RIDES_TYPE;
  rides: Ride[];
}

/** What a run's last call says (SKATE_CALLS[last]). */
export const SKATE_CALLS = ['', 'Ollie', 'Kickflip', 'Shove-it', 'Incomplete', 'Grinding', 'Rail grind', 'Bail', 'Time', 'Run ended'] as const;
export const SkateCall = { None: 0, Ollie: 1, Kickflip: 2, Shove: 3, Incomplete: 4, Grinding: 5, RailGrind: 6, Bail: 7, Time: 8, Ended: 9 } as const;

/**
 * Server → one rider in the skate park, whenever their run changes: the clock, the score, what they just landed.
 * `serial` counts calls, so the client shows each one once.
 */
export interface SkateRunMessage {
  type: typeof SKATE_RUN_TYPE;
  /** Tenths of a second left in the run, 0 once it's over. */
  left: number;
  score: number;
  best: number;
  /** Points waiting on a clean landing (a trick in the air, a grind in progress). */
  pending: number;
  last: number;
  /** Points the last landing banked. */
  award: number;
  serial: number;
  /** Cash paid for the run just finished (0 until then). */
  prize: number;
}

export class SkateCodecError extends Error {}

const RIDE = 2 + 1 + 4 * 3 + 2 + 2;
const TWO_PI = Math.PI * 2;
const yawQ = (yaw: number): number => Math.round((((yaw % TWO_PI) + TWO_PI) % TWO_PI) / TWO_PI * 65536) & 0xffff;
const yawOf = (q: number): number => {
  const a = (q / 65536) * TWO_PI;
  return a > Math.PI ? a - TWO_PI : a;
};
const u16 = (v: number): number => Math.max(0, Math.min(0xffff, Math.round(v)));

export function ridesSize(m: RidesMessage): number {
  return 1 + m.rides.length * RIDE;
}

export function writeRides(m: RidesMessage, view: DataView, start: number): void {
  if (m.rides.length > 255) throw new SkateCodecError('too many rides');
  let o = start;
  view.setUint8(o++, m.rides.length);
  for (const r of m.rides) {
    view.setUint16(o, r.id); o += 2;
    view.setUint8(o++, r.kind);
    view.setFloat32(o, r.x); o += 4;
    view.setFloat32(o, r.y); o += 4;
    view.setFloat32(o, r.z); o += 4;
    view.setUint16(o, yawQ(r.yaw)); o += 2;
    view.setUint16(o, r.rider); o += 2;
  }
}

export function readRides(view: DataView, start: number): RidesMessage {
  let o = start;
  if (o + 1 > view.byteLength) throw new SkateCodecError('rides truncated');
  const count = view.getUint8(o++);
  if (o + count * RIDE > view.byteLength) throw new SkateCodecError('rides truncated');
  const rides: Ride[] = [];
  for (let i = 0; i < count; i++) {
    const id = view.getUint16(o); o += 2;
    const kind = view.getUint8(o++);
    const x = view.getFloat32(o); o += 4;
    const y = view.getFloat32(o); o += 4;
    const z = view.getFloat32(o); o += 4;
    const yaw = yawOf(view.getUint16(o)); o += 2;
    const rider = view.getUint16(o); o += 2;
    rides.push({ id, kind, x, y, z, yaw, rider });
  }
  return { type: RIDES_TYPE, rides };
}

const RUN = 2 + 4 + 4 + 2 + 1 + 2 + 2 + 2;

export function skateRunSize(): number {
  return RUN;
}

export function writeSkateRun(m: SkateRunMessage, view: DataView, start: number): void {
  let o = start;
  view.setUint16(o, u16(m.left)); o += 2;
  view.setUint32(o, Math.max(0, Math.round(m.score)) >>> 0); o += 4;
  view.setUint32(o, Math.max(0, Math.round(m.best)) >>> 0); o += 4;
  view.setUint16(o, u16(m.pending)); o += 2;
  view.setUint8(o++, m.last & 0xff);
  view.setUint16(o, u16(m.award)); o += 2;
  view.setUint16(o, m.serial & 0xffff); o += 2;
  view.setUint16(o, u16(m.prize)); o += 2;
}

export function readSkateRun(view: DataView, start: number): SkateRunMessage {
  let o = start;
  if (o + RUN > view.byteLength) throw new SkateCodecError('skate run truncated');
  const left = view.getUint16(o); o += 2;
  const score = view.getUint32(o); o += 4;
  const best = view.getUint32(o); o += 4;
  const pending = view.getUint16(o); o += 2;
  const last = view.getUint8(o++);
  if (last >= SKATE_CALLS.length) throw new SkateCodecError('unknown skate call');
  const award = view.getUint16(o); o += 2;
  const serial = view.getUint16(o); o += 2;
  const prize = view.getUint16(o); o += 2;
  return { type: SKATE_RUN_TYPE, left, score, best, pending, last, award, serial, prize };
}
