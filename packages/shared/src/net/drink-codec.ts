import { BARS, DRINK_NOTICES } from '../drink';

/** Wire bodies for the bar messages. codec.ts owns the header and dispatches here. */
export const DRINK_ACTION_TYPE = 23;
export const DRINK_STATE_TYPE = 24;

/** Client → server: order a drink at the bar (its index in BARS). The server checks they are standing at it. */
export interface DrinkActionMessage {
  type: typeof DRINK_ACTION_TYPE;
  bar: number;
}

/** Server → one player: the reply to their last order. 2 bytes. */
export interface DrinkStateMessage {
  type: typeof DRINK_STATE_TYPE;
  notice: number;
  noticeSeq: number;
}

export type DrinkMessage = DrinkActionMessage | DrinkStateMessage;

export class DrinkCodecError extends Error {}

export const drinkSize = (m: DrinkMessage): number => (m.type === DRINK_ACTION_TYPE ? 1 : 2);

export function writeDrink(m: DrinkMessage, view: DataView, o: number): void {
  if (m.type === DRINK_ACTION_TYPE) {
    view.setUint8(o, m.bar);
    return;
  }
  view.setUint8(o, m.notice);
  view.setUint8(o + 1, m.noticeSeq & 0xff);
}

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readDrink(type: number, view: DataView, o: number, need: (bytes: number) => void): DrinkMessage {
  if (type === DRINK_ACTION_TYPE) {
    need(1);
    const bar = view.getUint8(o);
    if (bar >= BARS.length) throw new DrinkCodecError('bad bar');
    return { type, bar };
  }
  need(2);
  const notice = view.getUint8(o);
  if (notice >= DRINK_NOTICES.length) throw new DrinkCodecError('bad drink notice');
  return { type: DRINK_STATE_TYPE, notice, noticeSeq: view.getUint8(o + 1) };
}
