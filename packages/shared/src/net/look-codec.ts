import { LOOK_BYTES, readLook, writeLook, type Look } from '../look';

/** Wire bodies for the look messages. codec.ts owns the header and dispatches here. */
export const SET_LOOK_TYPE = 28;
export const LOOKS_TYPE = 29;
export const OWNER_UNLOCK_TYPE = 31;

/** Longest owner code on the wire. Codes are ASCII, one byte a character. */
export const MAX_OWNER_CODE_BYTES = 64;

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

/** Client → server: the owner code (OWNER_CODE), to unlock the hidden bodies for this player. Length-prefixed ASCII. */
export interface OwnerUnlockMessage {
  type: typeof OWNER_UNLOCK_TYPE;
  code: string;
}

export type LookMessage = SetLookMessage | LooksMessage | OwnerUnlockMessage;

export class LookCodecError extends Error {}

/** More than any room holds; a bound on what a forged message can make the client allocate. */
export const MAX_LOOKS = 255;

/** ASCII only (one byte a character), so shared code needs no text codec; anything else is refused. */
const asciiBytes = (text: string): number[] => {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c > 127) throw new LookCodecError('owner code is ASCII');
    out.push(c);
  }
  return out;
};

export const lookSize = (m: LookMessage): number => {
  if (m.type === SET_LOOK_TYPE) return LOOK_BYTES;
  if (m.type === OWNER_UNLOCK_TYPE) return 1 + m.code.length;
  return 1 + m.looks.length * (2 + LOOK_BYTES);
};

export function writeLookMessage(m: LookMessage, view: DataView, o: number): void {
  if (m.type === SET_LOOK_TYPE) {
    writeLook(m.look, view, o);
    return;
  }
  if (m.type === OWNER_UNLOCK_TYPE) {
    const bytes = asciiBytes(m.code);
    if (bytes.length > MAX_OWNER_CODE_BYTES) throw new LookCodecError('owner code too long');
    view.setUint8(o++, bytes.length);
    bytes.forEach((b, i) => view.setUint8(o + i, b));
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
  if (type === OWNER_UNLOCK_TYPE) {
    need(1);
    const n = view.getUint8(o);
    if (n > MAX_OWNER_CODE_BYTES) throw new LookCodecError('owner code too long');
    // `need` counts from the message cursor, which doesn't move with `o`: the length byte is part of it.
    need(1 + n);
    o++;
    let code = '';
    for (let i = 0; i < n; i++) code += String.fromCharCode(view.getUint8(o + i));
    return { type, code };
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
