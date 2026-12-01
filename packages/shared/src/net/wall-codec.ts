/** Wire body for the breakable walls' state (breakable-walls.ts). codec.ts owns the header and dispatches here. */
export const WALL_STATE_TYPE = 22;

/** Most broken panels one message carries (more than there are panels). */
export const MAX_BROKEN_PANELS = 1024;

/**
 * Server → everyone, when it changes (and to a newcomer): every broken wall panel, with the tick it was hit and the
 * push its blocks took. Panels not listed stand. 6 bytes plus 10 a broken panel.
 */
export interface WallStateMessage {
  type: typeof WALL_STATE_TYPE;
  revision: number;
  broken: { id: number; at: number; vx: number; vz: number }[];
}

const BREAK_BYTES = 2 + 4 + 2 + 2;

export class WallCodecError extends Error {}

export const wallSize = (m: WallStateMessage): number => 4 + 2 + Math.min(m.broken.length, MAX_BROKEN_PANELS) * BREAK_BYTES;

/** Pushes go as centimetres a second, clamped to an int16. */
const cm = (v: number): number => Math.max(-32768, Math.min(32767, Math.round(v * 100)));

export function writeWalls(m: WallStateMessage, view: DataView, start: number): void {
  let o = start;
  view.setUint32(o, m.revision >>> 0); o += 4;
  const list = m.broken.slice(0, MAX_BROKEN_PANELS);
  view.setUint16(o, list.length); o += 2;
  for (const k of list) {
    view.setUint16(o, k.id); o += 2;
    view.setUint32(o, k.at >>> 0); o += 4;
    view.setInt16(o, cm(k.vx)); o += 2;
    view.setInt16(o, cm(k.vz)); o += 2;
  }
}

/** `need(n)` throws if fewer than n bytes remain after the body's start. */
export function readWalls(view: DataView, start: number, need: (bytes: number) => void): WallStateMessage {
  let o = start;
  need(6);
  const revision = view.getUint32(o); o += 4;
  const count = view.getUint16(o); o += 2;
  if (count > MAX_BROKEN_PANELS) throw new WallCodecError('bad broken count');
  if (o + count * BREAK_BYTES > view.byteLength) throw new WallCodecError('message truncated');
  const broken: WallStateMessage['broken'] = [];
  for (let i = 0; i < count; i++) {
    const id = view.getUint16(o); o += 2;
    const at = view.getUint32(o); o += 4;
    const vx = view.getInt16(o) / 100; o += 2;
    const vz = view.getInt16(o) / 100; o += 2;
    broken.push({ id, at, vx, vz });
  }
  return { type: WALL_STATE_TYPE, revision, broken };
}
