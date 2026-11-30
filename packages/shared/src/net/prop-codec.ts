/** Wire body for the knockable props' state. codec.ts owns the header and dispatches here. */
export const PROP_STATE_TYPE = 21;

/** Most props one message carries (the field's whole knocked list; far more than a room knocks in 45 s). */
export const MAX_KNOCKED_PROPS = 1024;

/**
 * Server → everyone, when it changes (and to a newcomer): every knocked prop, with the tick it was hit and the push
 * it took. Props not listed stand. 6 bytes plus 10 a knocked prop.
 */
export interface PropStateMessage {
  type: typeof PROP_STATE_TYPE;
  revision: number;
  knocked: { id: number; at: number; vx: number; vz: number }[];
}

const KNOCK_BYTES = 2 + 4 + 2 + 2;

export class PropCodecError extends Error {}

export const propSize = (m: PropStateMessage): number => 4 + 2 + Math.min(m.knocked.length, MAX_KNOCKED_PROPS) * KNOCK_BYTES;

/** Pushes go as centimetres a second, clamped to an int16. */
const cm = (v: number): number => Math.max(-32768, Math.min(32767, Math.round(v * 100)));

export function writeProps(m: PropStateMessage, view: DataView, start: number): void {
  let o = start;
  view.setUint32(o, m.revision >>> 0); o += 4;
  const list = m.knocked.slice(0, MAX_KNOCKED_PROPS);
  view.setUint16(o, list.length); o += 2;
  for (const k of list) {
    view.setUint16(o, k.id); o += 2;
    view.setUint32(o, k.at >>> 0); o += 4;
    view.setInt16(o, cm(k.vx)); o += 2;
    view.setInt16(o, cm(k.vz)); o += 2;
  }
}

/** `need(n)` throws if fewer than n bytes remain after the body's start. */
export function readProps(view: DataView, start: number, need: (bytes: number) => void): PropStateMessage {
  let o = start;
  need(6);
  const revision = view.getUint32(o); o += 4;
  const count = view.getUint16(o); o += 2;
  if (count > MAX_KNOCKED_PROPS) throw new PropCodecError('bad knocked count');
  if (o + count * KNOCK_BYTES > view.byteLength) throw new PropCodecError('message truncated');
  const knocked: PropStateMessage['knocked'] = [];
  for (let i = 0; i < count; i++) {
    const id = view.getUint16(o); o += 2;
    const at = view.getUint32(o); o += 4;
    const vx = view.getInt16(o) / 100; o += 2;
    const vz = view.getInt16(o) / 100; o += 2;
    knocked.push({ id, at, vx, vz });
  }
  return { type: PROP_STATE_TYPE, revision, knocked };
}
