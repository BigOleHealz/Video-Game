import { FISH, type FishKind } from '../spearfish';
import { FISH_BAG_COUNT, FISH_NOTICES, FishSale, type BagFish } from '../fish-market';

/** Wire bodies for the fish market. codec.ts owns the header and dispatches here. */
export const FISH_MARKET_ACTION_TYPE = 33;
export const FISH_MARKET_STATE_TYPE = 34;

/** Client → server: sell the bag at the stall (the server checks they're standing at it and sells what *it* holds). */
export interface FishMarketActionMessage {
  type: typeof FISH_MARKET_ACTION_TYPE;
  sale: FishSale;
}

/** One line of a receipt. */
export interface ReceiptLine {
  fish: BagFish;
  price: number;
}

/**
 * Server → client: the shared list of who is hauling a heavy fish (everyone gets it when it changes), and that player's
 * own bag, price demand, the last stall reply and the last receipt. The bag is a handful of bytes; nothing here rides
 * the snapshot.
 */
export interface FishMarketStateMessage {
  type: typeof FISH_MARKET_STATE_TYPE;
  /** Who is hauling a heavy fish, and which (everyone draws it on their shoulder). */
  haulers: Hauler[];
  bag: BagFish[];
  /** Per species in FishKind order, 0.5..1 (sent in 1/255 steps). */
  demand: number[];
  notice: number;
  noticeSeq: number;
  receiptSeq: number;
  receipt: ReceiptLine[];
}

/** A player carrying a fish heavier than the bag. */
export interface Hauler {
  id: number;
  kind: FishKind;
  lengthCm: number;
}

export type FishMarketMessage = FishMarketActionMessage | FishMarketStateMessage;

export class FishMarketCodecError extends Error {}

export const MAX_HAULERS = 32;
const FISH_BYTES = 1 + 2 + 1;
const HAULER_BYTES = 2 + 1 + 2;
const LINE_BYTES = FISH_BYTES + 4;
const TROPHY = 1;
const BOUNTY = 2;

export function fishMarketSize(m: FishMarketMessage): number {
  if (m.type === FISH_MARKET_ACTION_TYPE) return 1;
  return 1 + Math.min(m.haulers.length, MAX_HAULERS) * HAULER_BYTES + 1 + Math.min(m.bag.length, FISH_BAG_COUNT) * FISH_BYTES + FISH.length + 4 + Math.min(m.receipt.length, FISH_BAG_COUNT) * LINE_BYTES;
}

const u8 = (n: number): number => Math.max(0, Math.min(255, Math.round(n)));
const u16 = (n: number): number => Math.max(0, Math.min(0xffff, Math.round(n)));

function writeFish(view: DataView, o: number, f: BagFish): number {
  view.setUint8(o, f.kind);
  view.setUint16(o + 1, u16(f.lengthCm));
  view.setUint8(o + 3, (f.trophy ? TROPHY : 0) | (f.bounty ? BOUNTY : 0));
  return o + FISH_BYTES;
}

function readFish(view: DataView, o: number): BagFish {
  const kind = view.getUint8(o);
  if (kind >= FISH.length) throw new FishMarketCodecError('bad fish kind');
  const flags = view.getUint8(o + 3);
  return { kind: kind as FishKind, lengthCm: view.getUint16(o + 1), trophy: !!(flags & TROPHY), bounty: !!(flags & BOUNTY) };
}

export function writeFishMarket(m: FishMarketMessage, view: DataView, start: number): void {
  let o = start;
  if (m.type === FISH_MARKET_ACTION_TYPE) {
    view.setUint8(o, m.sale);
    return;
  }
  const haulers = m.haulers.slice(0, MAX_HAULERS);
  view.setUint8(o++, haulers.length);
  for (const h of haulers) {
    view.setUint16(o, h.id);
    view.setUint8(o + 2, h.kind);
    view.setUint16(o + 3, u16(h.lengthCm));
    o += HAULER_BYTES;
  }
  const bag = m.bag.slice(0, FISH_BAG_COUNT);
  view.setUint8(o++, bag.length);
  for (const f of bag) o = writeFish(view, o, f);
  for (let i = 0; i < FISH.length; i++) view.setUint8(o++, u8((m.demand[i] ?? 1) * 255));
  view.setUint8(o++, m.notice);
  view.setUint8(o++, m.noticeSeq & 0xff);
  view.setUint8(o++, m.receiptSeq & 0xff);
  const lines = m.receipt.slice(0, FISH_BAG_COUNT);
  view.setUint8(o++, lines.length);
  for (const l of lines) {
    o = writeFish(view, o, l.fish);
    view.setUint32(o, Math.max(0, Math.min(0xffffffff, Math.round(l.price))));
    o += 4;
  }
}

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readFishMarket(type: number, view: DataView, start: number, need: (bytes: number) => void): FishMarketMessage {
  let o = start;
  if (type === FISH_MARKET_ACTION_TYPE) {
    need(1);
    const sale = view.getUint8(o);
    if (sale !== FishSale.All && sale !== FishSale.KeepTrophies) throw new FishMarketCodecError('bad sale');
    return { type, sale };
  }
  need(1);
  const nHaulers = view.getUint8(o++);
  if (nHaulers > MAX_HAULERS) throw new FishMarketCodecError('too many haulers');
  need(nHaulers * HAULER_BYTES + 1);
  const haulers: Hauler[] = [];
  for (let i = 0; i < nHaulers; i++) {
    const kind = view.getUint8(o + 2);
    if (kind >= FISH.length) throw new FishMarketCodecError('bad fish kind');
    haulers.push({ id: view.getUint16(o), kind: kind as FishKind, lengthCm: view.getUint16(o + 3) });
    o += HAULER_BYTES;
  }
  const nBag = view.getUint8(o++);
  if (nBag > FISH_BAG_COUNT) throw new FishMarketCodecError('bag too big');
  need(nBag * FISH_BYTES + FISH.length + 4);
  const bag: BagFish[] = [];
  for (let i = 0; i < nBag; i++) {
    bag.push(readFish(view, o));
    o += FISH_BYTES;
  }
  const demand: number[] = [];
  for (let i = 0; i < FISH.length; i++) demand.push(view.getUint8(o++) / 255);
  const notice = view.getUint8(o++);
  if (notice >= FISH_NOTICES.length) throw new FishMarketCodecError('bad notice');
  const noticeSeq = view.getUint8(o++);
  const receiptSeq = view.getUint8(o++);
  const nLines = view.getUint8(o++);
  if (nLines > FISH_BAG_COUNT) throw new FishMarketCodecError('receipt too long');
  need(nLines * LINE_BYTES);
  const receipt: ReceiptLine[] = [];
  for (let i = 0; i < nLines; i++) {
    const fish = readFish(view, o);
    o += FISH_BYTES;
    receipt.push({ fish, price: view.getUint32(o) });
    o += 4;
  }
  return { type: FISH_MARKET_STATE_TYPE, haulers, bag, demand, notice, noticeSeq, receiptSeq, receipt };
}
