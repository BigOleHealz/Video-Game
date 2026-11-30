import { GEAR, GEAR_NOTICES } from '../gear';

/** Wire bodies for the gear messages. codec.ts owns the header and dispatches here. */
export const GEAR_ACTION_TYPE = 18;
export const GEAR_STATE_TYPE = 19;

/** Client → server: a GearActionCode and the item's index in GEAR. */
export interface GearActionMessage {
  type: typeof GEAR_ACTION_TYPE;
  action: number;
  item: number;
}

/** Server → one player: the gear they own and wear (bit masks over GEAR), and their last reply. 4 bytes. */
export interface GearStateMessage {
  type: typeof GEAR_STATE_TYPE;
  owned: number;
  worn: number;
  notice: number;
  noticeSeq: number;
}

export type GearMessage = GearActionMessage | GearStateMessage;

export class GearCodecError extends Error {}

export const gearSize = (m: GearMessage): number => (m.type === GEAR_ACTION_TYPE ? 2 : 4);

const ALL = (1 << GEAR.length) - 1;

export function writeGear(m: GearMessage, view: DataView, o: number): void {
  if (m.type === GEAR_ACTION_TYPE) {
    view.setUint8(o, m.action);
    view.setUint8(o + 1, m.item);
    return;
  }
  view.setUint8(o, m.owned & ALL);
  view.setUint8(o + 1, m.worn & ALL);
  view.setUint8(o + 2, m.notice);
  view.setUint8(o + 3, m.noticeSeq & 0xff);
}

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readGear(type: number, view: DataView, o: number, need: (bytes: number) => void): GearMessage {
  if (type === GEAR_ACTION_TYPE) {
    need(2);
    return { type, action: view.getUint8(o), item: view.getUint8(o + 1) };
  }
  need(4);
  const owned = view.getUint8(o);
  const worn = view.getUint8(o + 1);
  const notice = view.getUint8(o + 2);
  if ((owned | worn) & ~ALL || notice >= GEAR_NOTICES.length) throw new GearCodecError('bad gear state');
  return { type: GEAR_STATE_TYPE, owned, worn, notice, noticeSeq: view.getUint8(o + 3) };
}
