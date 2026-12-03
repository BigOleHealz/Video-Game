import { LOOK_BYTES, readLook, writeLook, type Look } from '../look';

/** Wire bodies for the look messages. codec.ts owns the header and dispatches here. */
export const SET_LOOK_TYPE = 28;
export const LOOKS_TYPE = 29;

/** Client → server: the look this player wants (normalized on the server). 8 bytes. */
export interface SetLookMessage {
  type: typeof SET_LOOK_TYPE;
  look: Look;
}

/** Server → clients: players' looks. The whole room to a newcomer, one entry to everyone when someone changes. */
export interface LooksMessage {
  type: typeof LOOKS_TYPE;
  looks: { id: number; look: Look }[];
}

export type LookMessage = SetLookMessage | LooksMessage;

export class LookCodecError extends Error {}

/** More than any room holds; a bound on what a forged message can make the client allocate. */
export const MAX_LOOKS = 255;

export const lookSize = (m: LookMessage): number => (m.type === SET_LOOK_TYPE ? LOOK_BYTES : 1 + m.looks.length * (2 + LOOK_BYTES));

export function writeLookMessage(m: LookMessage, view: DataView, o: number): void {
  if (m.type === SET_LOOK_TYPE) {
    writeLook(m.look, view, o);
    return;
  }
  if (m.looks.length > MAX_LOOKS) throw new LookCodecError('too many looks');
  view.setUint8(o++, m.looks.length);
  for (const { id, look } of m.looks) {
    view.setUint16(o, id);
    writeLook(look, view, o + 2);
    o += 2 + LOOK_BYTES;
  }
}

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readLookMessage(type: number, view: DataView, o: number, need: (bytes: number) => void): LookMessage {
  if (type === SET_LOOK_TYPE) {
    need(LOOK_BYTES);
    return { type, look: readLook(view, o) };
  }
  need(1);
  const n = view.getUint8(o++);
  need(1 + n * (2 + LOOK_BYTES));
  const looks: LooksMessage['looks'] = [];
  for (let i = 0; i < n; i++) {
    looks.push({ id: view.getUint16(o), look: readLook(view, o + 2) });
    o += 2 + LOOK_BYTES;
  }
  return { type: LOOKS_TYPE, looks };
}
