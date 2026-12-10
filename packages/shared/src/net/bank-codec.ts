import { HOSTAGE_STATES, TELLER_OUTCOMES, TELLER_PHASES, VAULT_METHODS, VAULT_PHASES, type BankView, type BankYou } from '../bank/rules';

/** Wire bodies for the bank messages. codec.ts owns the header and dispatches here. */
export const BANK_ACTION_TYPE = 6;
export const BANK_STATE_TYPE = 7;

/** Client → server, one per prompt button. `item` is the loot id for Grab, and the number tried (or DIAL_START) for Dial. The doors answer to the Use button. */
export const BankActionCode = { Rob: 1, Collect: 2, Drill: 3, Charge: 4, Restart: 5, Cut: 6, Grab: 7, Keycard: 8, Dial: 9 } as const;

export interface BankActionMessage {
  type: typeof BANK_ACTION_TYPE;
  /** Which branch (an index into BANK_SITES): 0 Biscayne Mutual on Harbor Key, 1 Ephue Bank on Cayo Pilar. */
  site: number;
  action: number;
  item: number;
}

/**
 * Server → client: the branch, sent to everyone when it changes (and once on joining), plus that player's own bag.
 * About 30 bytes, and only on a change, so it costs nothing while the bank is quiet.
 */
export interface BankStateMessage extends BankView {
  type: typeof BANK_STATE_TYPE;
  /** Which branch this is (an index into BANK_SITES). */
  site: number;
  revision: number;
  you: BankYou;
}

export type BankMessage = BankActionMessage | BankStateMessage;

/** Carriers on the wire. More than this many bags at once is out of reach anyway (four carry the whole vault). */
export const MAX_BANK_CARRIERS = 16;
/** site, revision, teller, teller deadline, claimant, outcome, vault, vault deadline, method, drilled, drill since, loot, flags, hostages, keycard, dial, carrier count. */
const HEAD = 1 + 4 + 1 + 4 + 2 + 1 + 1 + 4 + 1 + 2 + 4 + 2 + 1 + 1 + 2 + 1 + 1;
const CARRIER = 2 + 2;
const TAIL = 2 + 1 + 1;

export class BankCodecError extends Error {}

export function bankSize(m: BankMessage): number {
  if (m.type === BANK_ACTION_TYPE) return 3;
  return HEAD + Math.min(m.carriers.length, MAX_BANK_CARRIERS) * CARRIER + TAIL;
}

const index = <T>(list: readonly T[], value: T): number => {
  const i = list.indexOf(value);
  if (i < 0) throw new BankCodecError('unknown bank value');
  return i;
};
const u16 = (v: number): number => Math.max(0, Math.min(0xffff, Math.round(v)));

export function writeBank(m: BankMessage, view: DataView, start: number): void {
  let o = start;
  if (m.type === BANK_ACTION_TYPE) {
    view.setUint8(o++, m.site);
    view.setUint8(o++, m.action);
    view.setUint8(o, m.item);
    return;
  }
  const carriers = m.carriers.slice(0, MAX_BANK_CARRIERS);
  view.setUint8(o++, m.site);
  view.setUint32(o, m.revision >>> 0); o += 4;
  view.setUint8(o++, index(TELLER_PHASES, m.teller));
  view.setUint32(o, m.tellerDeadline >>> 0); o += 4;
  view.setUint16(o, m.claimant); o += 2;
  view.setUint8(o++, index(TELLER_OUTCOMES, m.outcome));
  view.setUint8(o++, index(VAULT_PHASES, m.vault));
  view.setUint32(o, m.vaultDeadline >>> 0); o += 4;
  view.setUint8(o++, index(VAULT_METHODS, m.method));
  view.setUint16(o, u16(m.drilled)); o += 2;
  view.setUint32(o, m.drillSince >>> 0); o += 4;
  view.setUint16(o, m.loot & 0xffff); o += 2;
  view.setUint8(o++, (m.alarm ? 1 : 0) | (m.silent ? 2 : 0) | (m.holdup ? 4 : 0));
  view.setUint8(o++, index(HOSTAGE_STATES, m.hostages));
  view.setUint16(o, m.keycard); o += 2;
  view.setUint8(o++, m.dial);
  view.setUint8(o++, carriers.length);
  for (const c of carriers) {
    view.setUint16(o, c.id); o += 2;
    view.setUint16(o, u16(c.value)); o += 2;
  }
  view.setUint16(o, u16(m.you.bag)); o += 2;
  view.setInt8(o++, m.you.bagging);
  view.setInt8(o, m.you.dialTarget);
}

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readBank(type: number, view: DataView, start: number, need: (bytes: number) => void): BankMessage {
  let o = start;
  if (type === BANK_ACTION_TYPE) {
    need(3);
    return { type, site: view.getUint8(o), action: view.getUint8(o + 1), item: view.getUint8(o + 2) };
  }
  need(HEAD);
  const site = view.getUint8(o++);
  const revision = view.getUint32(o); o += 4;
  const teller = TELLER_PHASES[view.getUint8(o++)];
  const tellerDeadline = view.getUint32(o); o += 4;
  const claimant = view.getUint16(o); o += 2;
  const outcome = TELLER_OUTCOMES[view.getUint8(o++)];
  const vault = VAULT_PHASES[view.getUint8(o++)];
  const vaultDeadline = view.getUint32(o); o += 4;
  const method = VAULT_METHODS[view.getUint8(o++)];
  const drilled = view.getUint16(o); o += 2;
  const drillSince = view.getUint32(o); o += 4;
  const loot = view.getUint16(o); o += 2;
  const flags = view.getUint8(o++);
  const hostages = HOSTAGE_STATES[view.getUint8(o++)];
  const keycard = view.getUint16(o); o += 2;
  const dial = view.getUint8(o++);
  const count = view.getUint8(o++);
  if (!teller || !outcome || !vault || !method || !hostages || count > MAX_BANK_CARRIERS) throw new BankCodecError('bad bank state');
  if (o + count * CARRIER + TAIL > view.byteLength) throw new BankCodecError('message truncated');
  const carriers: BankView['carriers'] = [];
  for (let i = 0; i < count; i++) {
    const id = view.getUint16(o); o += 2;
    const value = view.getUint16(o); o += 2;
    carriers.push({ id, value });
  }
  const bag = view.getUint16(o); o += 2;
  const bagging = view.getInt8(o++);
  const dialTarget = view.getInt8(o);
  return {
    type: BANK_STATE_TYPE, site, revision, teller, tellerDeadline, claimant, outcome, vault, vaultDeadline, method, drilled, drillSince, loot,
    alarm: (flags & 1) !== 0, silent: (flags & 2) !== 0, holdup: (flags & 4) !== 0, hostages, keycard, dial, carriers, you: { bag, bagging, dialTarget },
  };
}
