import type { Topple, ToppleDir } from '../topple';

/** Wire body for towers toppling (topple.ts, DESTRUCTION.md phase 5b). codec.ts owns the header. */
export const TOPPLE_TYPE = 32;

/** Most topples one message carries. */
export const MAX_TOPPLES = 64;

/**
 * Bytes per topple: building u32 (a lazy district's index carries its slot; a Miami polygon building's is POLY_INDEX +
 * its blockout index), storey u8, dir u8, seed u16, start tick u32, stop u8.
 */
const TOPPLE_BYTES = 13;

/**
 * Server → everyone in the room: these towers started to topple (or, in a joiner's baseline, toppled and haven't been
 * rebuilt). Sent before the snapshot that carries the block's chunks, on the same socket, so a client knows the pieces
 * it is about to lose fall sideways. The client works the fall out from the tick (topple.ts), and its field from when it lands.
 */
export interface ToppleMessage {
  type: typeof TOPPLE_TYPE;
  topples: Topple[];
}

export class ToppleCodecError extends Error {}

export const toppleSize = (m: ToppleMessage): number => 1 + Math.min(m.topples.length, MAX_TOPPLES) * TOPPLE_BYTES;

export function writeTopple(m: ToppleMessage, view: DataView, start: number): void {
  let o = start;
  const list = m.topples.slice(0, MAX_TOPPLES);
  view.setUint8(o, list.length); o += 1;
  for (const t of list) {
    view.setUint32(o, t.building >>> 0); o += 4;
    view.setUint8(o, t.storey); o += 1;
    view.setUint8(o, t.dir); o += 1;
    view.setUint16(o, t.seed & 0xffff); o += 2;
    view.setUint32(o, t.start >>> 0); o += 4;
    view.setUint8(o, Math.max(0, Math.min(255, Math.round(t.stop)))); o += 1;
  }
}

/** `need(n)` throws if fewer than n bytes remain after the body's start. */
export function readTopple(view: DataView, start: number, need: (bytes: number) => void): ToppleMessage {
  let o = start;
  need(1);
  const count = view.getUint8(o); o += 1;
  if (o + count * TOPPLE_BYTES > view.byteLength) throw new ToppleCodecError('message truncated');
  const topples: Topple[] = [];
  for (let i = 0; i < count; i++) {
    const building = view.getUint32(o); o += 4;
    const storey = view.getUint8(o); o += 1;
    const dir = view.getUint8(o); o += 1;
    if (dir > 3) throw new ToppleCodecError('bad direction');
    const seed = view.getUint16(o); o += 2;
    const start = view.getUint32(o); o += 4;
    const stop = view.getUint8(o); o += 1;
    topples.push({ building, storey, dir: dir as ToppleDir, seed, start, stop });
  }
  return { type: TOPPLE_TYPE, topples };
}
