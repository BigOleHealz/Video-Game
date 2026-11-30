import { ESTATES } from '../estates/geometry';
import { SAFE_NOTICES, SAFE_PHASES, SAFE_PROGRESS_STEPS, type SafeView } from '../estates/rules';

/** Wire body for the estate state. codec.ts owns the header and dispatches here. There is no action message: Use does everything. */
export const ESTATE_STATE_TYPE = 10;

/** Server → client: every safe (to everyone, when one changes), and that player's last reply. About 20 bytes. */
export interface EstateStateMessage {
  type: typeof ESTATE_STATE_TYPE;
  revision: number;
  safes: SafeView[];
  you: { notice: number; noticeSeq: number };
}

const SAFE_BYTES = 1 + 1 + 2 + 4;

export class EstateCodecError extends Error {}

export function estateSize(m: EstateStateMessage): number {
  return 4 + 1 + Math.min(m.safes.length, ESTATES.length) * SAFE_BYTES + 2;
}

export function writeEstate(m: EstateStateMessage, view: DataView, start: number): void {
  let o = start;
  const safes = m.safes.slice(0, ESTATES.length);
  view.setUint32(o, m.revision >>> 0); o += 4;
  view.setUint8(o++, safes.length);
  for (const s of safes) {
    view.setUint8(o++, SAFE_PHASES.indexOf(s.phase) | (s.alarm ? 0x80 : 0));
    view.setUint8(o++, Math.max(0, Math.min(SAFE_PROGRESS_STEPS, Math.floor(s.progress * SAFE_PROGRESS_STEPS))));
    view.setUint16(o, s.cracker); o += 2;
    view.setUint32(o, s.restockAt >>> 0); o += 4;
  }
  view.setUint8(o++, m.you.notice);
  view.setUint8(o, m.you.noticeSeq & 0xff);
}

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readEstate(view: DataView, start: number, need: (bytes: number) => void): EstateStateMessage {
  let o = start;
  need(5);
  const revision = view.getUint32(o); o += 4;
  const count = view.getUint8(o++);
  if (count > ESTATES.length) throw new EstateCodecError('bad estate state');
  // `need` measures from the body's start, so check the rest against the cursor here.
  if (o + count * SAFE_BYTES + 2 > view.byteLength) throw new EstateCodecError('message truncated');
  const safes: SafeView[] = [];
  for (let i = 0; i < count; i++) {
    const flags = view.getUint8(o++);
    const phase = SAFE_PHASES[flags & 0x7f];
    if (!phase) throw new EstateCodecError('bad safe phase');
    const steps = view.getUint8(o++);
    if (steps > SAFE_PROGRESS_STEPS) throw new EstateCodecError('bad safe progress');
    const cracker = view.getUint16(o); o += 2;
    const restockAt = view.getUint32(o); o += 4;
    safes.push({ phase, progress: steps / SAFE_PROGRESS_STEPS, cracker, alarm: (flags & 0x80) !== 0, restockAt });
  }
  const notice = view.getUint8(o++);
  const noticeSeq = view.getUint8(o);
  if (notice >= SAFE_NOTICES.length) throw new EstateCodecError('bad estate notice');
  return { type: ESTATE_STATE_TYPE, revision, safes, you: { notice, noticeSeq } };
}
