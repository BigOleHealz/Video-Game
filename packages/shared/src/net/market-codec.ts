import { GOODS, MARKET_NOTICES, type Inventory, type StallView } from '../market';

/** Wire bodies for the market messages. codec.ts owns the header and dispatches here. */
export const MARKET_ACTION_TYPE = 8;
export const MARKET_STATE_TYPE = 9;

/** Client → server: a MarketActionCode, the counter (for Buy, Take and TakeAll) and the good's index in GOODS. */
export interface MarketActionMessage {
  type: typeof MARKET_ACTION_TYPE;
  action: number;
  stall: number;
  item: number;
}

/** Server → client: every counter (to everyone, when one changes), plus that player's inventory and last reply. About 30 bytes. */
export interface MarketStateMessage {
  type: typeof MARKET_STATE_TYPE;
  revision: number;
  stalls: StallView[];
  you: { items: Inventory; notice: number; noticeSeq: number };
}

export type MarketMessage = MarketActionMessage | MarketStateMessage;

export const MAX_MARKET_STALLS = 16;
const STALL = 1 + GOODS.length;
const TAIL = GOODS.length + 2;

export class MarketCodecError extends Error {}

export function marketSize(m: MarketMessage): number {
  if (m.type === MARKET_ACTION_TYPE) return 3;
  return 4 + 1 + Math.min(m.stalls.length, MAX_MARKET_STALLS) * STALL + TAIL;
}

const u8 = (v: number): number => Math.max(0, Math.min(0xff, Math.round(v)));

function writeStock(view: DataView, o: number, stock: Inventory): number {
  for (const g of GOODS) view.setUint8(o++, u8(stock[g]));
  return o;
}

function readStock(view: DataView, o: number): Inventory {
  const out = {} as Inventory;
  for (const g of GOODS) out[g] = view.getUint8(o++);
  return out;
}

export function writeMarket(m: MarketMessage, view: DataView, start: number): void {
  let o = start;
  if (m.type === MARKET_ACTION_TYPE) {
    view.setUint8(o++, m.action);
    view.setUint8(o++, m.stall);
    view.setUint8(o, m.item);
    return;
  }
  const stalls = m.stalls.slice(0, MAX_MARKET_STALLS);
  view.setUint32(o, m.revision >>> 0); o += 4;
  view.setUint8(o++, stalls.length);
  for (const s of stalls) {
    view.setUint8(o++, s.down ? 1 : 0);
    o = writeStock(view, o, s.stock);
  }
  o = writeStock(view, o, m.you.items);
  view.setUint8(o++, m.you.notice);
  view.setUint8(o, m.you.noticeSeq & 0xff);
}

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readMarket(type: number, view: DataView, start: number, need: (bytes: number) => void): MarketMessage {
  let o = start;
  if (type === MARKET_ACTION_TYPE) {
    need(3);
    return { type, action: view.getUint8(o), stall: view.getUint8(o + 1), item: view.getUint8(o + 2) };
  }
  need(5);
  const revision = view.getUint32(o); o += 4;
  const count = view.getUint8(o++);
  if (count > MAX_MARKET_STALLS) throw new MarketCodecError('bad market state');
  if (o + count * STALL + TAIL > view.byteLength) throw new MarketCodecError('message truncated');
  const stalls: StallView[] = [];
  for (let i = 0; i < count; i++) {
    const down = view.getUint8(o++) !== 0;
    stalls.push({ down, stock: readStock(view, o) });
    o += GOODS.length;
  }
  const items = readStock(view, o); o += GOODS.length;
  const notice = view.getUint8(o++);
  const noticeSeq = view.getUint8(o);
  if (notice >= MARKET_NOTICES.length) throw new MarketCodecError('bad market notice');
  return { type: MARKET_STATE_TYPE, revision, stalls, you: { items, notice, noticeSeq } };
}
