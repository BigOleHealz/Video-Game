import { GUN_STORE, GUN_STORE_NOTICES, GUN_STORE_WEAPONS, STORE_ARMOR_MAX } from '../gun-store';

/** Wire bodies for the gun store's messages (gun-store.ts). codec.ts owns the header and dispatches here. */
export const GUN_STORE_ACTION_TYPE = 72;
export const GUN_STORE_STATE_TYPE = 73;

/**
 * Client → server: a StoreAction on catalogue item `item`. `seq` counts the buyer's requests (wrapping at 16 bits): the
 * server serves each seq once, so a resent or replayed request can't spend twice.
 */
export interface GunStoreActionMessage {
  type: typeof GUN_STORE_ACTION_TYPE;
  action: number;
  item: number;
  seq: number;
}

/** No spare-round count: the weapon reloads free in this room (or isn't carried). */
export const FREE_RELOADS = 0xffff;

/**
 * Server → one player, when it changes: their armor, the guns they bought (kept on death, a bit per WEAPONS index), the
 * spare rounds for each weapon the store sells (GUN_STORE_WEAPONS order, FREE_RELOADS where reloads are free), and
 * the reply to their last request with what it cost. No text: the notice is an index into GUN_STORE_NOTICES.
 */
export interface GunStoreStateMessage {
  type: typeof GUN_STORE_STATE_TYPE;
  armor: number;
  bought: number;
  spare: number[];
  notice: number;
  noticeSeq: number;
  /** The catalogue item the last purchase was, -1 for none; and what it cost. */
  receiptItem: number;
  receiptPrice: number;
  /** The counter is shut to this player (they drew on the clerk) or there is no one behind it. */
  closed: boolean;
}

export type GunStoreMessage = GunStoreActionMessage | GunStoreStateMessage;

export class GunStoreCodecError extends Error {}

const STATE_BYTES = 1 + 4 + GUN_STORE_WEAPONS.length * 2 + 1 + 1 + 1 + 4 + 1;

export const gunStoreSize = (m: GunStoreMessage): number => (m.type === GUN_STORE_ACTION_TYPE ? 4 : STATE_BYTES);

export function writeGunStore(m: GunStoreMessage, view: DataView, o: number): void {
  if (m.type === GUN_STORE_ACTION_TYPE) {
    view.setUint8(o, m.action);
    view.setUint8(o + 1, m.item);
    view.setUint16(o + 2, m.seq & 0xffff);
    return;
  }
  view.setUint8(o++, Math.max(0, Math.min(255, Math.round(m.armor))));
  view.setUint32(o, m.bought >>> 0);
  o += 4;
  for (let i = 0; i < GUN_STORE_WEAPONS.length; i++) {
    view.setUint16(o, Math.max(0, Math.min(FREE_RELOADS, m.spare[i] ?? FREE_RELOADS)));
    o += 2;
  }
  view.setUint8(o++, m.notice);
  view.setUint8(o++, m.noticeSeq & 0xff);
  view.setUint8(o++, m.receiptItem < 0 ? 255 : m.receiptItem);
  view.setUint32(o, Math.max(0, Math.round(m.receiptPrice)) >>> 0);
  o += 4;
  view.setUint8(o, m.closed ? 1 : 0);
}

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readGunStore(type: number, view: DataView, o: number, need: (bytes: number) => void): GunStoreMessage {
  if (type === GUN_STORE_ACTION_TYPE) {
    need(4);
    return { type, action: view.getUint8(o), item: view.getUint8(o + 1), seq: view.getUint16(o + 2) };
  }
  need(STATE_BYTES);
  const armor = view.getUint8(o++);
  const bought = view.getUint32(o);
  o += 4;
  const spare: number[] = [];
  for (let i = 0; i < GUN_STORE_WEAPONS.length; i++) {
    spare.push(view.getUint16(o));
    o += 2;
  }
  const notice = view.getUint8(o++);
  const noticeSeq = view.getUint8(o++);
  const item = view.getUint8(o++);
  const receiptPrice = view.getUint32(o);
  o += 4;
  const closed = view.getUint8(o) !== 0;
  if (armor > STORE_ARMOR_MAX || notice >= GUN_STORE_NOTICES.length || (item !== 255 && item >= GUN_STORE.length)) throw new GunStoreCodecError('bad gun store state');
  return { type: GUN_STORE_STATE_TYPE, armor, bought, spare, notice, noticeSeq, receiptItem: item === 255 ? -1 : item, receiptPrice, closed };
}
