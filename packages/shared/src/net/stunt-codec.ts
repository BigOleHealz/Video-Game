import { STUNT_RESULT_COUNT } from '../stunt';

/** Wire body for stunt jumps. codec.ts owns the header and dispatches here. There is no action message: driving does everything. */
export const STUNT_EVENT_TYPE = 51;

/**
 * Server → the driver, when a jump ends (clean or not): which ramp, how it ended, how far, and what it paid. `tally` is
 * how many different ramps they have done this session out of `total`. 11 bytes.
 */
export interface StuntEventMessage {
  type: typeof STUNT_EVENT_TYPE;
  /** Index into STUNT_RAMPS. */
  ramp: number;
  /** StuntResult. */
  result: number;
  /** Metres past the lip, to a decimetre (0 for a jump that did not land). */
  distance: number;
  /** Seconds in the air, to a hundredth. */
  air: number;
  cash: number;
  bullseye: boolean;
  /** The first time this player has done this ramp. */
  first: boolean;
  tally: number;
  total: number;
}

export class StuntCodecError extends Error {}

const BYTES = 1 + 1 + 2 + 2 + 2 + 1 + 1 + 1;

export const stuntSize = (): number => BYTES;

export function writeStunt(m: StuntEventMessage, view: DataView, start: number): void {
  let o = start;
  view.setUint8(o++, m.ramp);
  view.setUint8(o++, m.result);
  view.setUint16(o, Math.min(0xffff, Math.max(0, Math.round(m.distance * 10)))); o += 2;
  view.setUint16(o, Math.min(0xffff, Math.max(0, Math.round(m.air * 100)))); o += 2;
  view.setUint16(o, Math.min(0xffff, Math.max(0, Math.round(m.cash)))); o += 2;
  view.setUint8(o++, (m.bullseye ? 1 : 0) | (m.first ? 2 : 0));
  view.setUint8(o++, m.tally);
  view.setUint8(o, m.total);
}

export function readStunt(view: DataView, start: number): StuntEventMessage {
  let o = start;
  if (o + BYTES > view.byteLength) throw new StuntCodecError('stunt event truncated');
  const ramp = view.getUint8(o++);
  const result = view.getUint8(o++);
  if (result >= STUNT_RESULT_COUNT) throw new StuntCodecError('unknown stunt result');
  const distance = view.getUint16(o) / 10; o += 2;
  const air = view.getUint16(o) / 100; o += 2;
  const cash = view.getUint16(o); o += 2;
  const flags = view.getUint8(o++);
  const tally = view.getUint8(o++);
  const total = view.getUint8(o);
  return { type: STUNT_EVENT_TYPE, ramp, result, distance, air, cash, bullseye: (flags & 1) !== 0, first: (flags & 2) !== 0, tally, total };
}
