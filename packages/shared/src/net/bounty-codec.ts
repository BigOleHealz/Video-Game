import { BOUNTY_CELL } from '../bounty';

/** Wire body for the player bounty (bounty.ts, docs/PLAN.md "Player bounties"). codec.ts owns the header. */
export const BOUNTY_STATE_TYPE = 48;

export const BountyKind = {
  /** The public bounty is on `target` (0 = none) for `amount`, last seen in cell (cx, cz). */
  State: 0,
  /** `killer` claimed `target`'s bounty of `amount`. */
  Claimed: 1,
  /** The bounty on `target` ended with no payout (they left or died to nobody). */
  Cleared: 2,
} as const;

/** Server → everyone in the room, on change and each few seconds while a bounty is live; the whole picture to a joiner. */
export interface BountyStateMessage {
  type: typeof BOUNTY_STATE_TYPE;
  kind: number;
  target: number;
  killer: number;
  amount: number;
  /** The target's last position in BOUNTY_CELL-metre cells. */
  cx: number;
  cz: number;
  /** Display names (printable ASCII, at most BOUNTY_NAME_MAX) of the target and the killer, '' when unknown or none. */
  targetName: string;
  killerName: string;
}

/** Longest name on the wire. */
export const BOUNTY_NAME_MAX = 16;

/** Printable ASCII only (shared code has no text codec), cut to the limit; anything else becomes '?'. */
export const wireName = (name: string): string => name.slice(0, BOUNTY_NAME_MAX).replace(/[^\x20-\x7e]/g, '?');

export class BountyCodecError extends Error {}

/** kind u8, target u16, killer u16, amount u32, cx i16, cz i16, then two length-prefixed names. */
export const bountySize = (m: BountyStateMessage): number => 13 + 2 + wireName(m.targetName).length + wireName(m.killerName).length;

export const toCell = (metres: number): number => Math.max(-32768, Math.min(32767, Math.round(metres / BOUNTY_CELL)));

export function writeBounty(m: BountyStateMessage, view: DataView, start: number): void {
  let o = start;
  view.setUint8(o, m.kind); o += 1;
  view.setUint16(o, m.target); o += 2;
  view.setUint16(o, m.killer); o += 2;
  view.setUint32(o, m.amount >>> 0); o += 4;
  view.setInt16(o, m.cx); o += 2;
  view.setInt16(o, m.cz); o += 2;
  for (const name of [wireName(m.targetName), wireName(m.killerName)]) {
    view.setUint8(o, name.length); o += 1;
    for (let i = 0; i < name.length; i++) view.setUint8(o + i, name.charCodeAt(i));
    o += name.length;
  }
}

/** `need(n)` throws if fewer than n bytes remain after the body's start. */
export function readBounty(view: DataView, start: number, need: (bytes: number) => void): BountyStateMessage {
  let o = start;
  need(13);
  const kind = view.getUint8(o); o += 1;
  if (kind > BountyKind.Cleared) throw new BountyCodecError('bad bounty kind');
  const target = view.getUint16(o); o += 2;
  const killer = view.getUint16(o); o += 2;
  const amount = view.getUint32(o); o += 4;
  const cx = view.getInt16(o); o += 2;
  const cz = view.getInt16(o); o += 2;
  const names: string[] = [];
  for (let n = 0; n < 2; n++) {
    need(o - start + 1);
    const len = view.getUint8(o); o += 1;
    if (len > BOUNTY_NAME_MAX) throw new BountyCodecError('bounty name too long');
    need(o - start + len);
    let text = '';
    for (let i = 0; i < len; i++) text += String.fromCharCode(view.getUint8(o + i));
    o += len;
    names.push(text);
  }
  return { type: BOUNTY_STATE_TYPE, kind, target, killer, amount, cx, cz, targetName: names[0]!, killerName: names[1]! };
}
