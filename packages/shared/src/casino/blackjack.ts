import { handValue, HOLE, isNatural } from './cards';
import { SEAT_COUNT } from './geometry';

/** Allowed wagers. 0 is a free practice hand: nothing is charged or paid. */
export const STAKES: readonly number[] = [0, 10, 20, 50];

/** Ticks (30 per second). */
export const BETTING_TICKS = 450;
export const ACT_TICKS = 600;
export const DEALER_STEP_TICKS = 24;
export const RESULT_TICKS = 105;

export type Phase = 'idle' | 'betting' | 'playing' | 'dealer' | 'result';
/** sitting: in the seat, no wager yet (or sitting this round out). bet: wager placed, waiting for the deal. */
export type SeatState = 'empty' | 'sitting' | 'bet' | 'playing' | 'stand' | 'bust' | 'blackjack';
export type Outcome = 'none' | 'win' | 'lose' | 'push' | 'blackjack' | 'bust';

export interface Seat {
  /** Player id, 0 when empty. */
  player: number;
  bet: number;
  state: SeatState;
  hand: number[];
  doubled: boolean;
  outcome: Outcome;
  /** What came back to the player this round (their wager included). */
  payout: number;
}

/** Money the table owes a player. The server hands it to the wallet. */
export interface Payout {
  player: number;
  amount: number;
}

/** One finished hand, for win/loss records. */
export interface RoundResult {
  player: number;
  outcome: Outcome;
  bet: number;
  payout: number;
}

export interface TableView {
  phase: Phase;
  /** Tick at which the current phase times out, 0 for none. */
  deadline: number;
  /** Seat whose turn it is, -1 for none. */
  active: number;
  /** The hole card is HOLE (-1) until the dealer plays. */
  dealer: number[];
  seats: Seat[];
}

const emptySeat = (): Seat => ({ player: 0, bet: 0, state: 'empty', hand: [], doubled: false, outcome: 'none', payout: 0 });

/**
 * One blackjack table. Pure rules: no clock, no sockets, no money. It is driven by `step(tick)` and the player calls below,
 * and says what it owes through `takePayouts()`. The caller charges wagers *before* `bet()` and `double()`, and pays out what
 * the table returns.
 *
 * House rules, ported from the old game: one fresh deck per round, the dealer stands on every 17, blackjack pays 3:2,
 * a natural on either side ends the round at once (the dealer peeks), and doubling is on the first two cards for one more card.
 * New: up to four players share the dealer, with a betting window, a turn timer and a short dealer reveal.
 */
export class BlackjackTable {
  readonly seats: Seat[] = Array.from({ length: SEAT_COUNT }, emptySeat);
  phase: Phase = 'idle';
  deadline = 0;
  active = -1;
  /** Bumps on every visible change, so the server only broadcasts when something happened. */
  revision = 0;
  private dealer: number[] = [];
  private deck: number[] = [];
  private dealerAt = 0;
  private payouts: Payout[] = [];
  private results: RoundResult[] = [];

  /**
   * `makeDeck` returns a shuffled deck, dealt from the end. The server shuffles with a cryptographic source so nobody
   * can recover the deck from the cards they see; tests hand in a stacked one.
   */
  constructor(private readonly makeDeck: () => number[]) {}

  seatOf(player: number): number {
    return this.seats.findIndex((s) => s.player === player);
  }

  /** The wager waiting for the deal (refunded if the player re-bets or leaves), or 0. */
  betOf(player: number): number {
    const seat = this.seats[this.seatOf(player)];
    return seat?.state === 'bet' ? seat.bet : 0;
  }

  canBet(player: number, amount: number): boolean {
    const seat = this.seats[this.seatOf(player)];
    return !!seat && this.phase === 'betting' && (seat.state === 'sitting' || seat.state === 'bet') && STAKES.includes(amount);
  }

  canDouble(player: number): boolean {
    const i = this.seatOf(player);
    const seat = this.seats[i];
    return !!seat && this.phase === 'playing' && this.active === i && seat.state === 'playing' && seat.hand.length === 2;
  }

  sit(player: number, index: number): boolean {
    if (!Number.isInteger(index) || index < 0 || index >= this.seats.length || this.seats[index]!.player !== 0 || this.seatOf(player) >= 0) return false;
    this.seats[index] = { ...emptySeat(), player, state: 'sitting' };
    if (this.phase === 'idle') this.phase = 'betting';
    this.revision++;
    return true;
  }

  /** Stands up. A wager that hasn't been dealt yet is refunded; one in a live hand is forfeited. */
  leave(player: number, tick: number): void {
    const i = this.seatOf(player);
    if (i < 0) return;
    const seat = this.seats[i]!;
    const live = this.phase === 'playing' || this.phase === 'dealer';
    if (seat.state === 'bet' && this.phase === 'betting' && seat.bet > 0) this.payouts.push({ player, amount: seat.bet });
    else if (live && (seat.state === 'playing' || seat.state === 'stand' || seat.state === 'blackjack')) this.results.push({ player, outcome: 'lose', bet: seat.bet, payout: 0 });
    this.seats[i] = emptySeat();
    this.revision++;
    if (this.seats.every((s) => s.player === 0)) return this.reset();
    if (this.phase === 'betting') this.dealIfReady(tick);
    else if (this.phase === 'playing' && this.active === i) this.advance(tick);
  }

  /** The caller has already charged `amount`. Replaces an earlier wager (the caller refunds it from `betOf`). */
  bet(player: number, amount: number, tick: number): boolean {
    if (!this.canBet(player, amount)) return false;
    const seat = this.seats[this.seatOf(player)]!;
    seat.bet = amount;
    seat.state = 'bet';
    if (!this.deadline) this.deadline = tick + BETTING_TICKS;
    this.revision++;
    this.dealIfReady(tick);
    return true;
  }

  hit(player: number, tick: number): boolean {
    const seat = this.turnOf(player);
    if (!seat) return false;
    seat.hand.push(this.deck.pop()!);
    const total = handValue(seat.hand).total;
    if (total > 21) seat.state = 'bust';
    else if (total === 21) seat.state = 'stand';
    this.revision++;
    if (seat.state === 'playing') this.deadline = tick + ACT_TICKS;
    else this.advance(tick);
    return true;
  }

  stand(player: number, tick: number): boolean {
    const seat = this.turnOf(player);
    if (!seat) return false;
    seat.state = 'stand';
    this.revision++;
    this.advance(tick);
    return true;
  }

  /** The caller has already charged a second wager. One more card, then the hand stands. */
  double(player: number, tick: number): boolean {
    if (!this.canDouble(player)) return false;
    const seat = this.seats[this.seatOf(player)]!;
    seat.bet *= 2;
    seat.doubled = true;
    seat.hand.push(this.deck.pop()!);
    seat.state = handValue(seat.hand).total > 21 ? 'bust' : 'stand';
    this.revision++;
    this.advance(tick);
    return true;
  }

  /** Advances timers. Costs nothing while the table is idle. */
  step(tick: number): void {
    switch (this.phase) {
      case 'idle':
        return;
      case 'betting':
        if (this.deadline && tick >= this.deadline) this.deal(tick);
        return;
      case 'playing': {
        if (!this.deadline || tick < this.deadline) return;
        // Out of time: the hand stands.
        const seat = this.seats[this.active];
        if (seat) seat.state = 'stand';
        this.revision++;
        this.advance(tick);
        return;
      }
      case 'dealer': {
        if (tick < this.dealerAt) return;
        const needsBeating = this.seats.some((s) => s.state === 'stand');
        if (needsBeating && handValue(this.dealer).total < 17) {
          this.dealer.push(this.deck.pop()!);
          this.dealerAt = tick + DEALER_STEP_TICKS;
          this.revision++;
        } else this.settle(tick);
        return;
      }
      case 'result':
        if (tick >= this.deadline) this.nextRound();
        return;
    }
  }

  takePayouts(): Payout[] {
    const out = this.payouts;
    this.payouts = [];
    return out;
  }

  takeResults(): RoundResult[] {
    const out = this.results;
    this.results = [];
    return out;
  }

  view(): TableView {
    const hidden = this.phase === 'playing';
    return {
      phase: this.phase,
      deadline: this.deadline,
      active: this.active,
      dealer: this.dealer.map((card, i) => (hidden && i === 1 ? HOLE : card)),
      seats: this.seats.map((s) => ({ ...s, hand: [...s.hand] })),
    };
  }

  private turnOf(player: number) {
    const i = this.seatOf(player);
    const seat = this.seats[i];
    return seat && this.phase === 'playing' && this.active === i && seat.state === 'playing' ? seat : undefined;
  }

  private dealIfReady(tick: number): void {
    const occupied = this.seats.filter((s) => s.player !== 0);
    if (occupied.length > 0 && occupied.every((s) => s.state === 'bet')) this.deal(tick);
  }

  private deal(tick: number): void {
    const bettors = this.seats.filter((s) => s.state === 'bet');
    if (bettors.length === 0) {
      this.deadline = 0;
      return;
    }
    this.deck = this.makeDeck();
    this.dealer = [];
    for (const s of bettors) s.hand = [];
    for (let round = 0; round < 2; round++) {
      for (const s of bettors) s.hand.push(this.deck.pop()!);
      this.dealer.push(this.deck.pop()!);
    }
    for (const s of bettors) s.state = isNatural(s.hand) ? 'blackjack' : 'playing';
    this.phase = 'playing';
    this.deadline = 0;
    this.revision++;
    if (isNatural(this.dealer)) return this.settle(tick);
    this.active = -1;
    this.advance(tick);
  }

  /** Moves to the next seat still playing, or to the dealer. */
  private advance(tick: number): void {
    const next = this.seats.findIndex((s, i) => i > this.active && s.state === 'playing');
    this.revision++;
    if (next >= 0) {
      this.active = next;
      this.deadline = tick + ACT_TICKS;
      return;
    }
    this.active = -1;
    this.deadline = 0;
    this.phase = 'dealer';
    this.dealerAt = tick + DEALER_STEP_TICKS;
  }

  private settle(tick: number): void {
    const dealer = handValue(this.dealer).total;
    const dealerNatural = isNatural(this.dealer);
    for (const s of this.seats) {
      if (s.state === 'empty' || s.state === 'sitting' || s.state === 'bet') continue;
      const total = handValue(s.hand).total;
      let outcome: Outcome;
      let payout = 0;
      if (s.state === 'bust') outcome = 'bust';
      else if (s.state === 'blackjack') {
        outcome = dealerNatural ? 'push' : 'blackjack';
        payout = dealerNatural ? s.bet : Math.floor((s.bet * 5) / 2);
      } else if (dealerNatural) outcome = 'lose';
      else if (dealer > 21 || total > dealer) {
        outcome = 'win';
        payout = s.bet * 2;
      } else if (total === dealer) {
        outcome = 'push';
        payout = s.bet;
      } else outcome = 'lose';
      s.outcome = outcome;
      s.payout = payout;
      if (payout > 0) this.payouts.push({ player: s.player, amount: payout });
      this.results.push({ player: s.player, outcome, bet: s.bet, payout });
    }
    this.phase = 'result';
    this.active = -1;
    this.deadline = tick + RESULT_TICKS;
    this.revision++;
  }

  private nextRound(): void {
    for (const s of this.seats) {
      if (s.player === 0) continue;
      Object.assign(s, { bet: 0, state: 'sitting', hand: [], doubled: false, outcome: 'none', payout: 0 });
    }
    this.dealer = [];
    this.deck = [];
    this.phase = 'betting';
    this.deadline = 0;
    this.revision++;
  }

  private reset(): void {
    this.dealer = [];
    this.deck = [];
    this.phase = 'idle';
    this.deadline = 0;
    this.active = -1;
    this.revision++;
  }
}
