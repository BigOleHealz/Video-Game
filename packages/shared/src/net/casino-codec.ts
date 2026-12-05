import { MAX_HANDS, type HandState, type Outcome, type Phase, type SeatState } from '../casino/blackjack';
import { SEAT_COUNT } from '../casino/geometry';
import { ROULETTE_HISTORY, ROULETTE_MAX_SPOTS, ROULETTE_POCKETS, ROULETTE_SPOTS, type RoulettePhase } from '../casino/roulette';
import { SLOT_SYMBOLS } from '../casino/slots';

/** Wire bodies for the casino messages. codec.ts owns the header and dispatches here. */
export const CASINO_ACTION_TYPE = 4;
export const CASINO_STATE_TYPE = 5;

/** Client → server, one per button press. `arg` is the tip in dollars for Tip (the dealer, blackjack or roulette), the wager for Bet and Spin (at the slot machine you are standing at) the seat for Sit, and the spot for Chip (one $10 chip on that roulette spot). Doors and seats also answer to the Use button. */
export const CasinoActionCode = { Bet: 1, Hit: 2, Stand: 3, Double: 4, Leave: 5, Sit: 6, Spin: 7, Chip: 8, ClearChips: 9, Split: 10, Insurance: 11, DeclineInsurance: 12, Surrender: 13, Tip: 14 } as const;

/** Why the last action did nothing, shown to the player once. */
export const CasinoNotice = { None: 0, NoFunds: 1, SeatTaken: 2, TooFar: 3, NotYourTurn: 4, Busy: 5, Tipped: 6 } as const;

/** The last slot spin a player made: `seq` counts their spins (0 for none yet), so a client sees each result once. */
export interface SlotSpinWire {
  seq: number;
  /** Index into SLOT_MACHINES. */
  machine: number;
  reels: [number, number, number];
  stake: number;
  payout: number;
}

/** The roulette table as one player sees it: the shared wheel, and their own chips and last round. */
export interface RouletteWire {
  phase: RoulettePhase;
  /** Server tick the phase times out, 0 for none. */
  deadline: number;
  /** The number the wheel is on or landed on, -1 before the first spin. */
  winning: number;
  /** Recent numbers, newest first. */
  history: number[];
  /** This player's chips on the table now. */
  bets: { spot: number; amount: number }[];
  /** Everyone's chips together, by spot, for drawing the felt. */
  table: { spot: number; amount: number }[];
  /** What this player staked and got back in the round that just finished (both 0 when they sat it out). */
  staked: number;
  returned: number;
}

export interface CasinoActionMessage {
  type: typeof CASINO_ACTION_TYPE;
  action: number;
  arg: number;
}

/** Dealer tips a player can leave, in dollars. */
export const TIP_AMOUNTS: readonly number[] = [5, 10, 25];

export interface CasinoHandWire {
  bet: number;
  state: HandState;
  outcome: Outcome;
  payout: number;
  doubled: boolean;
  cards: number[];
}

export interface CasinoSeatWire {
  player: number;
  /** The wager placed before the deal. */
  bet: number;
  state: SeatState;
  outcome: Outcome;
  payout: number;
  /** Insurance staked this round, 0 for none. */
  insurance: number;
  /** The seat still has to answer the insurance offer. */
  insuranceOpen: boolean;
  /** Up to MAX_HANDS: one, or more after a split. */
  hands: CasinoHandWire[];
}

export interface CasinoRecord {
  wins: number;
  losses: number;
  pushes: number;
  streak: number;
  net: number;
}

/**
 * Server → client: the table as one player sees it. Sent when the table changes (and once on entering or leaving the
 * room), only to players inside the casino. `you` is that player's own seat, wallet and record.
 */
export interface CasinoStateMessage {
  type: typeof CASINO_STATE_TYPE;
  /** False in the one message that tells a player they are back on the street. */
  inside: boolean;
  revision: number;
  phase: Phase;
  /** Server tick the current phase times out, 0 for none. */
  deadline: number;
  /** Seat on turn, -1 for none. */
  active: number;
  /** The hand of that seat being played. */
  activeHand: number;
  /** -1 is the face-down hole card. */
  dealer: number[];
  seats: CasinoSeatWire[];
  you: { seat: number; cash: number; notice: number; record: CasinoRecord; slot: SlotSpinWire };
  roulette: RouletteWire;
}

export type CasinoMessage = CasinoActionMessage | CasinoStateMessage;

const PHASES: readonly Phase[] = ['idle', 'betting', 'insurance', 'playing', 'dealer', 'result'];
const STATES: readonly SeatState[] = ['empty', 'sitting', 'bet', 'playing'];
const HAND_STATES: readonly HandState[] = ['playing', 'stand', 'bust', 'blackjack', 'surrender'];
const OUTCOMES: readonly Outcome[] = ['none', 'win', 'lose', 'push', 'blackjack', 'bust', 'surrender'];
const MAX_CARDS = 12;
/** player, bet, state, outcome, payout, insurance, insurance open, hand count; each hand follows. */
const SEAT_FIXED = 2 + 2 + 1 + 1 + 2 + 2 + 1 + 1;
/** bet, state, outcome, doubled, payout, card count; the cards follow. */
const HAND_FIXED = 2 + 1 + 1 + 1 + 2 + 1;
/** inside, revision, phase, deadline, active, active hand, dealer count. */
const STATE_HEAD = 1 + 4 + 1 + 4 + 1 + 1 + 1;
/** seat, cash, notice, wins, losses, pushes, streak, net, then the last slot spin: seq, machine, three reels, stake, payout. */
const SLOT_WIRE = 2 + 1 + 3 + 2 + 4;
const STATE_TAIL = 1 + 4 + 1 + 2 * 4 + 4 + SLOT_WIRE;
const ROULETTE_PHASES: readonly RoulettePhase[] = ['idle', 'betting', 'spin', 'result'];
/** phase, deadline, winning, history count, bet count (the lists follow), then staked and returned. */
const ROULETTE_FIXED = 1 + 4 + 1 + 1 + 1 + 2 + 4;
const roulette_size = (r: RouletteWire): number => ROULETTE_FIXED + 1 + r.history.length + r.bets.length * 3 + r.table.length * 3;

export class CasinoCodecError extends Error {}

export function casinoSize(m: CasinoMessage): number {
  if (m.type === CASINO_ACTION_TYPE) return 3;
  return STATE_HEAD + m.dealer.length + m.seats.reduce((n, s) => n + SEAT_FIXED + s.hands.reduce((k, h) => k + HAND_FIXED + h.cards.length, 0), 0) + STATE_TAIL + roulette_size(m.roulette);
}

const index = <T>(list: readonly T[], value: T): number => {
  const i = list.indexOf(value);
  if (i < 0) throw new CasinoCodecError('unknown casino value');
  return i;
};

export function writeCasino(m: CasinoMessage, view: DataView, start: number): void {
  let o = start;
  if (m.type === CASINO_ACTION_TYPE) {
    view.setUint8(o++, m.action);
    view.setUint16(o, m.arg);
    return;
  }
  if (m.seats.length !== SEAT_COUNT) throw new CasinoCodecError('wrong seat count');
  if (m.dealer.length > MAX_CARDS) throw new CasinoCodecError('too many dealer cards');
  view.setUint8(o++, m.inside ? 1 : 0);
  view.setUint32(o, m.revision >>> 0); o += 4;
  view.setUint8(o++, index(PHASES, m.phase));
  view.setUint32(o, m.deadline >>> 0); o += 4;
  view.setInt8(o++, m.active);
  view.setUint8(o++, m.activeHand);
  view.setUint8(o++, m.dealer.length);
  for (const c of m.dealer) view.setInt8(o++, c);
  for (const s of m.seats) {
    if (s.hands.length > MAX_HANDS) throw new CasinoCodecError('too many hands');
    view.setUint16(o, s.player); o += 2;
    view.setUint16(o, s.bet); o += 2;
    view.setUint8(o++, index(STATES, s.state));
    view.setUint8(o++, index(OUTCOMES, s.outcome));
    view.setUint16(o, Math.min(65535, s.payout)); o += 2;
    view.setUint16(o, s.insurance); o += 2;
    view.setUint8(o++, s.insuranceOpen ? 1 : 0);
    view.setUint8(o++, s.hands.length);
    for (const h of s.hands) {
      if (h.cards.length > MAX_CARDS) throw new CasinoCodecError('too many cards');
      view.setUint16(o, h.bet); o += 2;
      view.setUint8(o++, index(HAND_STATES, h.state));
      view.setUint8(o++, index(OUTCOMES, h.outcome));
      view.setUint8(o++, h.doubled ? 1 : 0);
      view.setUint16(o, Math.min(65535, h.payout)); o += 2;
      view.setUint8(o++, h.cards.length);
      for (const c of h.cards) view.setInt8(o++, c);
    }
  }
  view.setInt8(o++, m.you.seat);
  view.setUint32(o, m.you.cash >>> 0); o += 4;
  view.setUint8(o++, m.you.notice);
  const r = m.you.record;
  view.setUint16(o, Math.min(65535, r.wins)); o += 2;
  view.setUint16(o, Math.min(65535, r.losses)); o += 2;
  view.setUint16(o, Math.min(65535, r.pushes)); o += 2;
  view.setUint16(o, Math.min(65535, r.streak)); o += 2;
  view.setInt32(o, r.net); o += 4;
  const sp = m.you.slot;
  view.setUint16(o, sp.seq & 0xffff); o += 2;
  view.setInt8(o++, sp.machine);
  for (const reel of sp.reels) view.setUint8(o++, reel);
  view.setUint16(o, sp.stake); o += 2;
  view.setUint32(o, sp.payout >>> 0); o += 4;
  const ro = m.roulette;
  if (ro.history.length > ROULETTE_HISTORY || ro.bets.length > ROULETTE_MAX_SPOTS) throw new CasinoCodecError('too much roulette');
  view.setUint8(o++, index(ROULETTE_PHASES, ro.phase));
  view.setUint32(o, ro.deadline >>> 0); o += 4;
  view.setInt8(o++, ro.winning);
  view.setUint8(o++, ro.history.length);
  for (const n of ro.history) view.setUint8(o++, n);
  view.setUint8(o++, ro.bets.length);
  for (const b of ro.bets) {
    view.setUint8(o++, b.spot);
    view.setUint16(o, b.amount); o += 2;
  }
  if (ro.table.length > ROULETTE_SPOTS) throw new CasinoCodecError('too much roulette');
  view.setUint8(o++, ro.table.length);
  for (const b of ro.table) {
    view.setUint8(o++, b.spot);
    view.setUint16(o, Math.min(65535, b.amount)); o += 2;
  }
  view.setUint16(o, Math.min(65535, ro.staked)); o += 2;
  view.setUint32(o, ro.returned >>> 0);
}

/** `need(n)` throws if fewer than n bytes remain after the cursor. */
export function readCasino(type: number, view: DataView, start: number, need: (bytes: number) => void): CasinoMessage {
  let o = start;
  if (type === CASINO_ACTION_TYPE) {
    need(3);
    return { type, action: view.getUint8(o), arg: view.getUint16(o + 1) };
  }
  const check = (bytes: number): void => {
    if (o + bytes > view.byteLength) throw new CasinoCodecError('message truncated');
  };
  check(STATE_HEAD);
  const inside = view.getUint8(o++) === 1;
  const revision = view.getUint32(o); o += 4;
  const phase = PHASES[view.getUint8(o++)];
  const deadline = view.getUint32(o); o += 4;
  const active = view.getInt8(o++);
  const activeHand = view.getUint8(o++);
  const dealerCount = view.getUint8(o++);
  if (!phase || dealerCount > MAX_CARDS) throw new CasinoCodecError('bad casino state');
  check(dealerCount);
  const dealer: number[] = [];
  for (let i = 0; i < dealerCount; i++) dealer.push(view.getInt8(o++));
  const seats: CasinoSeatWire[] = [];
  for (let i = 0; i < SEAT_COUNT; i++) {
    check(SEAT_FIXED);
    const player = view.getUint16(o); o += 2;
    const bet = view.getUint16(o); o += 2;
    const state = STATES[view.getUint8(o++)];
    const outcome = OUTCOMES[view.getUint8(o++)];
    const payout = view.getUint16(o); o += 2;
    const insurance = view.getUint16(o); o += 2;
    const insuranceOpen = view.getUint8(o++) === 1;
    const handCount = view.getUint8(o++);
    if (!state || !outcome || handCount > MAX_HANDS) throw new CasinoCodecError('bad casino seat');
    const hands: CasinoHandWire[] = [];
    for (let k = 0; k < handCount; k++) {
      check(HAND_FIXED);
      const handBet = view.getUint16(o); o += 2;
      const handState = HAND_STATES[view.getUint8(o++)];
      const handOutcome = OUTCOMES[view.getUint8(o++)];
      const doubled = view.getUint8(o++) === 1;
      const handPayout = view.getUint16(o); o += 2;
      const count = view.getUint8(o++);
      if (!handState || !handOutcome || count > MAX_CARDS) throw new CasinoCodecError('bad casino hand');
      check(count);
      const cards: number[] = [];
      for (let c = 0; c < count; c++) cards.push(view.getInt8(o++));
      hands.push({ bet: handBet, state: handState, outcome: handOutcome, payout: handPayout, doubled, cards });
    }
    seats.push({ player, bet, state, outcome, payout, insurance, insuranceOpen, hands });
  }
  check(STATE_TAIL);
  const seat = view.getInt8(o++);
  const cash = view.getUint32(o); o += 4;
  const notice = view.getUint8(o++);
  const wins = view.getUint16(o); o += 2;
  const losses = view.getUint16(o); o += 2;
  const pushes = view.getUint16(o); o += 2;
  const streak = view.getUint16(o); o += 2;
  const net = view.getInt32(o); o += 4;
  const seq = view.getUint16(o); o += 2;
  const machine = view.getInt8(o++);
  const reels: [number, number, number] = [view.getUint8(o++), view.getUint8(o++), view.getUint8(o++)];
  if (reels.some((r) => r >= SLOT_SYMBOLS.length)) throw new CasinoCodecError('bad slot reel');
  const stake = view.getUint16(o); o += 2;
  const payout = view.getUint32(o); o += 4;
  check(ROULETTE_FIXED);
  const rphase = ROULETTE_PHASES[view.getUint8(o++)];
  const rdeadline = view.getUint32(o); o += 4;
  const winning = view.getInt8(o++);
  const historyCount = view.getUint8(o++);
  if (!rphase || winning >= ROULETTE_POCKETS || historyCount > ROULETTE_HISTORY) throw new CasinoCodecError('bad roulette state');
  check(historyCount + 1);
  const history: number[] = [];
  for (let i = 0; i < historyCount; i++) {
    const n = view.getUint8(o++);
    if (n >= ROULETTE_POCKETS) throw new CasinoCodecError('bad roulette number');
    history.push(n);
  }
  const betCount = view.getUint8(o++);
  if (betCount > ROULETTE_MAX_SPOTS) throw new CasinoCodecError('too many roulette bets');
  check(betCount * 3 + 6);
  const bets: { spot: number; amount: number }[] = [];
  for (let i = 0; i < betCount; i++) {
    const spot = view.getUint8(o++);
    if (spot >= ROULETTE_SPOTS) throw new CasinoCodecError('bad roulette spot');
    bets.push({ spot, amount: view.getUint16(o) });
    o += 2;
  }
  check(1);
  const tableCount = view.getUint8(o++);
  if (tableCount > ROULETTE_SPOTS) throw new CasinoCodecError('too many roulette spots');
  check(tableCount * 3 + 6);
  const table: { spot: number; amount: number }[] = [];
  for (let i = 0; i < tableCount; i++) {
    const spot = view.getUint8(o++);
    if (spot >= ROULETTE_SPOTS) throw new CasinoCodecError('bad roulette spot');
    table.push({ spot, amount: view.getUint16(o) });
    o += 2;
  }
  const staked = view.getUint16(o); o += 2;
  const returned = view.getUint32(o);
  return {
    type: CASINO_STATE_TYPE,
    inside,
    revision,
    phase,
    deadline,
    active,
    activeHand,
    dealer,
    seats,
    you: { seat, cash, notice, record: { wins, losses, pushes, streak, net }, slot: { seq, machine, reels, stake, payout } },
    roulette: { phase: rphase, deadline: rdeadline, winning, history, bets, table, staked, returned },
  };
}
