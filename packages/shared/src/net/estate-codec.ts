import { SAFE_SITES } from '../estates/safe-sites';
import { SAFE_DIAL_STEPS, SAFE_NOTICES, SAFE_PHASES, type SafeView } from '../estates/rules';

/** Wire body for the estate state. codec.ts owns the header and dispatches here. Use at the safe starts the dial (the game's Use button); every number tried goes out as an EstateAction. */
export const ESTATE_STATE_TYPE = 11;
export const ESTATE_ACTION_TYPE = 27;

/** Server → client: every safe (to everyone, when one changes), and that player's last reply. About 20 bytes. */
export interface EstateStateMessage {
  type: typeof ESTATE_STATE_TYPE;
  revision: number;
  safes: SafeView[];
  /** `dialTarget`: the dial's next number while you crack it (0 to DIAL_RANGE - 1), -1 otherwise. The dial clicks near it. */
  you: { notice: number; noticeSeq: number; dialTarget: number };
}

/** Client → server: a number tried at the safe you are cracking, or SAFE_DIAL_STOP to put the dial down. */
export interface EstateActionMessage {
  type: typeof ESTATE_ACTION_TYPE;
  item: number;
}

export type EstateMessage = EstateActionMessage | EstateStateMessage;

const SAFE_BYTES = 1 + 1 + 2 + 4;

export class EstateCodecError extends Error {}

export function estateSize(m: EstateMessage): number {
  if (m.type === ESTATE_ACTION_TYPE) return 1;
  return 4 + 1 + Math.min(m.safes.length, SAFE_SITES.length) * SAFE_BYTES + 3;
}

export function writeEstate(m: EstateMessage, view: DataView, start: number): void {
  let o = start;
  if (m.type === ESTATE_ACTION_TYPE) {
    view.setUint8(o, m.item);
    return;
  }
  const safes = m.safes.slice(0, SAFE_SITES.length);
  view.setUint32(o, m.revision >>> 0); o += 4;
  view.setUint8(o++, safes.length);
  for (const s of safes) {
    view.setUint8(o++, SAFE_PHASES.indexOf(s.phase) | (s.alarm ? 0x80 : 0));
    view.setUint8(o++, Math.max(0, Math.min(SAFE_DIAL_STEPS, s.dial)));
    view.setUint16(o, s.cracker); o += 2;
    view.setUint32(o, s.restockAt >>> 0); o += 4;
  }
  view.setUint8(o++, m.you.notice);
  view.setUint8(o++, m.you.noticeSeq & 0xff);
  view.setInt8(o, m.you.dialTarget);
}

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readEstate(type: number, view: DataView, start: number, need: (bytes: number) => void): EstateMessage {
  let o = start;
  if (type === ESTATE_ACTION_TYPE) {
    need(1);
    return { type, item: view.getUint8(o) };
  }
  need(5);
  const revision = view.getUint32(o); o += 4;
  const count = view.getUint8(o++);
  if (count > SAFE_SITES.length) throw new EstateCodecError('bad estate state');
  // `need` measures from the body's start, so check the rest against the cursor here.
  if (o + count * SAFE_BYTES + 3 > view.byteLength) throw new EstateCodecError('message truncated');
  const safes: SafeView[] = [];
  for (let i = 0; i < count; i++) {
    const flags = view.getUint8(o++);
    const phase = SAFE_PHASES[flags & 0x7f];
    if (!phase) throw new EstateCodecError('bad safe phase');
    const dial = view.getUint8(o++);
    if (dial > SAFE_DIAL_STEPS) throw new EstateCodecError('bad safe dial');
    const cracker = view.getUint16(o); o += 2;
    const restockAt = view.getUint32(o); o += 4;
    safes.push({ phase, dial, cracker, alarm: (flags & 0x80) !== 0, restockAt });
  }
  const notice = view.getUint8(o++);
  const noticeSeq = view.getUint8(o++);
  const dialTarget = view.getInt8(o);
  if (notice >= SAFE_NOTICES.length) throw new EstateCodecError('bad estate notice');
  return { type: ESTATE_STATE_TYPE, revision, safes, you: { notice, noticeSeq, dialTarget } };
}
