import { handValue, HOLE, isNatural, splitValue } from './cards';
import { SEAT_COUNT } from './geometry';

/** Allowed wagers. 0 is a free practice hand: nothing is charged or paid. */
export const STAKES: readonly number[] = [0, 10, 20, 50];

/** Ticks (30 per second). */
export const BETTING_TICKS = 450;
export const ACT_TICKS = 600;
export const INSURANCE_TICKS = 300;
export const DEALER_STEP_TICKS = 24;
export const RESULT_TICKS = 105;

/** A player may split up to this many hands (the first split plus three re-splits). */
export const MAX_HANDS = 4;
/** The shoe is shuffled after the round in which fewer than this share of it is left (the cut card, a quarter from the back). */
export const CUT_FRACTION = 0.25;

/** What the felt says. The rules below are exactly these. */
export const TABLE_RULES = [
  'Blackjack pays 3 to 2',
  'Dealer stands on all 17s (S17)',
  'Insurance pays 2 to 1',
  'Double on any two cards, also after a split',
  'Split any pair, up to 4 hands · split aces get one card',
  'Late surrender',
  '6 decks',
] as const;

export type Phase = 'idle' | 'betting' | 'insurance' | 'playing' | 'dealer' | 'result';
/** sitting: in the seat, no wager yet (or sitting this round out). bet: wager placed, waiting for the deal. playing: has hands in the round. */
export type SeatState = 'empty' | 'sitting' | 'bet' | 'playing';
export type HandState = 'playing' | 'stand' | 'bust' | 'blackjack' | 'surrender';
export type Outcome = 'none' | 'win' | 'lose' | 'push' | 'blackjack' | 'bust' | 'surrender';

export interface Hand {
  cards: number[];
  /** This hand's wager (doubled when doubled). */
  bet: number;
  state: HandState;
  doubled: boolean;
  /** Came from a split: a 21 on it is not a natural. */
  split: boolean;
  /** Came from splitting aces: one card only. */
  aces: boolean;
  outcome: Outcome;
  /** What came back for this hand (its wager included). */
  payout: number;
}

export interface Seat {
  /** Player id, 0 when empty. */
  player: number;
  /** The wager placed before the deal. */
  bet: number;
  state: SeatState;
  hands: Hand[];
  /** Insurance stake taken this round (half the wager), 0 for none. */
  insurance: number;
  /** The seat still has to answer the insurance offer. */
  insuranceOpen: boolean;
  /** The round as a whole for this seat: the one hand's outcome, or net across split hands. */
  outcome: Outcome;
  /** Everything that came back to the player this round (insurance included). */
  payout: number;
}

/** Money the table owes a player. The server hands it to the wallet. */
export interface Payout {
  player: number;
  amount: number;
}

/** One finished hand, for win/loss records. `side` marks the insurance bet, which only moves the net. */
export interface RoundResult {
  player: number;
  outcome: Outcome;
  bet: number;
  payout: number;
  side?: boolean;
}

export interface TableView {
  phase: Phase;
  /** Tick at which the current phase times out, 0 for none. */
  deadline: number;
  /** Seat whose turn it is, -1 for none. */
  active: number;
  /** Which of that seat's hands is being played. */
  activeHand: number;
  /** The hole card is HOLE (-1) until the dealer plays. */
  dealer: number[];
  seats: Seat[];
}

const newHand = (cards: number[], bet: number, split = false, aces = false): Hand => ({ cards, bet, state: 'playing', doubled: false, split, aces, outcome: 'none', payout: 0 });
const emptySeat = (): Seat => ({ player: 0, bet: 0, state: 'empty', hands: [], insurance: 0, insuranceOpen: false, outcome: 'none', payout: 0 });

/**
 * One blackjack table, played to Las Vegas rules. Pure rules: no clock, no sockets, no money. It is driven by `step(tick)` and
 * the player calls below, and says what it owes through `takePayouts()`. The caller charges wagers *before* `bet()`,
 * `double()`, `split()` and `insure()`, and pays out what the table returns.
 *
 * Rules (also printed on the felt, see TABLE_RULES): a six-deck shoe, shuffled after the cut card is reached; blackjack
 * pays 3:2; the dealer stands on every 17, soft ones too; the dealer peeks for blackjack under an ace or a ten and the round
 * ends at once if there is one; insurance (half the wager) is offered against an ace and pays 2:1, and on a player's
 * blackjack it is "even money"; doubling is on any first two cards, also after a split; pairs split (any two ten-value cards
 * count as a pair) into up to four hands, split aces get one card each and can't be re-split, and a 21 on a split hand
 * is not a natural; late surrender gives back half the wager on the first two cards, after the peek, before any other action.
 * Up to four players share the dealer, with a betting window, a turn timer and a short dealer reveal.
 */
export class BlackjackTable {
  readonly seats: Seat[] = Array.from({ length: SEAT_COUNT }, emptySeat);
  phase: Phase = 'idle';
  deadline = 0;
  active = -1;
  activeHand = 0;
  /** Bumps on every visible change, so the server only broadcasts when something happened. */
  revision = 0;
  private dealer: number[] = [];
  private shoe: number[] = [];
  private shoeSize = 0;
  private dealerAt = 0;
  private payouts: Payout[] = [];
  private results: RoundResult[] = [];

  /** `makeShoe` returns a shuffled shoe, dealt from the end. The server shuffles with a cryptographic source so nobody can recover it from the cards they see; tests hand in a stacked one. */
  constructor(private readonly makeShoe: () => number[]) {}

  /** Cards left before the cut card. Negative once it has been passed. */
  get beforeCut(): number {
    return this.shoe.length - Math.floor(this.shoeSize * CUT_FRACTION);
  }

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

  /** The hand being played, when it is this player's turn. */
  private turn(player: number): Hand | undefined {
    const i = this.seatOf(player);
    const seat = this.seats[i];
    const hand = seat?.hands[this.activeHand];
    return seat && this.phase === 'playing' && this.active === i && hand?.state === 'playing' ? hand : undefined;
  }

  canHit(player: number): boolean {
    return !!this.turn(player);
  }

  canDouble(player: number): boolean {
    return this.turn(player)?.cards.length === 2;
  }

  canSplit(player: number): boolean {
    const hand = this.turn(player);
    const seat = this.seats[this.seatOf(player)];
    return !!hand && !!seat && hand.cards.length === 2 && splitValue(hand.cards[0]!) === splitValue(hand.cards[1]!) && seat.hands.length < MAX_HANDS;
  }

  /** Late surrender: the first two cards of the only hand, before anything else was done with it (never after a split). */
  canSurrender(player: number): boolean {
    const hand = this.turn(player);
    const seat = this.seats[this.seatOf(player)];
    return !!hand && !!seat && seat.hands.length === 1 && hand.cards.length === 2 && !hand.split && !hand.doubled;
  }

  /** Insurance is on offer to this player now: the dealer shows an ace and they have not answered. */
  canInsure(player: number): boolean {
    const seat = this.seats[this.seatOf(player)];
    return !!seat && this.phase === 'insurance' && seat.insuranceOpen;
  }

  /** What insurance costs this player (half the wager), 0 when it isn't on offer. */
  insuranceCost(player: number): number {
    const seat = this.seats[this.seatOf(player)];
    return seat && this.canInsure(player) ? seat.bet / 2 : 0;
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
    const live = this.phase === 'insurance' || this.phase === 'playing' || this.phase === 'dealer';
    if (seat.state === 'bet' && this.phase === 'betting' && seat.bet > 0) this.payouts.push({ player, amount: seat.bet });
    else if (live && seat.state === 'playing') {
      for (const h of seat.hands) if (h.state !== 'bust' && h.state !== 'surrender') this.results.push({ player, outcome: 'lose', bet: h.bet, payout: 0 });
      if (seat.insurance) this.results.push({ player, outcome: 'lose', bet: seat.insurance, payout: 0, side: true });
    }
    this.seats[i] = emptySeat();
    this.revision++;
    if (this.seats.every((s) => s.player === 0)) return this.reset();
    if (this.phase === 'betting') this.dealIfReady(tick);
    else if (this.phase === 'insurance') this.insuranceDone(tick);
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
    const hand = this.turn(player);
    if (!hand) return false;
    this.draw(hand);
    this.revision++;
    if (hand.state === 'playing') this.deadline = tick + ACT_TICKS;
    else this.advance(tick);
    return true;
  }

  stand(player: number, tick: number): boolean {
    const hand = this.turn(player);
    if (!hand) return false;
    hand.state = 'stand';
    this.revision++;
    this.advance(tick);
    return true;
  }

  /** The caller has already charged a second wager of the hand's size. One more card, then the hand stands. */
  double(player: number, tick: number): boolean {
    if (!this.canDouble(player)) return false;
    const hand = this.turn(player)!;
    hand.bet *= 2;
    hand.doubled = true;
    hand.cards.push(this.card());
    hand.state = handValue(hand.cards).total > 21 ? 'bust' : 'stand';
    this.revision++;
    this.advance(tick);
    return true;
  }

  /** The caller has already charged a wager as big as the hand's. The pair becomes two hands, each with a second card dealt as it is played. */
  split(player: number, tick: number): boolean {
    if (!this.canSplit(player)) return false;
    const seat = this.seats[this.seatOf(player)]!;
    const hand = seat.hands[this.activeHand]!;
    const aces = handValue([hand.cards[0]!]).total === 11;
    const second = newHand([hand.cards.pop()!], hand.bet, true, aces);
    hand.split = true;
    hand.aces = aces;
    seat.hands.splice(this.activeHand + 1, 0, second);
    this.draw(hand);
    this.revision++;
    if (hand.state === 'playing') this.deadline = tick + ACT_TICKS;
    else this.advance(tick);
    return true;
  }

  /** Late surrender: half the wager comes back, the hand is over. */
  surrender(player: number, tick: number): boolean {
    if (!this.canSurrender(player)) return false;
    this.turn(player)!.state = 'surrender';
    this.revision++;
    this.advance(tick);
    return true;
  }

  /** The caller has already charged `insuranceCost()`. */
  insure(player: number, tick: number): boolean {
    if (!this.canInsure(player)) return false;
    const seat = this.seats[this.seatOf(player)]!;
    seat.insurance = seat.bet / 2;
    seat.insuranceOpen = false;
    this.revision++;
    this.insuranceDone(tick);
    return true;
  }

  declineInsurance(player: number, tick: number): boolean {
    if (!this.canInsure(player)) return false;
    this.seats[this.seatOf(player)]!.insuranceOpen = false;
    this.revision++;
    this.insuranceDone(tick);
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
      case 'insurance':
        if (tick >= this.deadline) {
          for (const s of this.seats) s.insuranceOpen = false;
          this.revision++;
          this.insuranceDone(tick);
        }
        return;
      case 'playing': {
        if (!this.deadline || tick < this.deadline) return;
        // Out of time: the hand stands.
        const hand = this.seats[this.active]?.hands[this.activeHand];
        if (hand) hand.state = 'stand';
        this.revision++;
        this.advance(tick);
        return;
      }
      case 'dealer': {
        if (tick < this.dealerAt) return;
        const needsBeating = this.seats.some((s) => s.hands.some((h) => h.state === 'stand'));
        // S17: the dealer draws to 16 and stands on every 17, soft or hard.
        if (needsBeating && handValue(this.dealer).total < 17) {
          this.dealer.push(this.card());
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
    // The hole card stays down until the dealer plays (and through the insurance offer and the peek).
    const hidden = this.phase === 'playing' || this.phase === 'insurance';
    return {
      phase: this.phase,
      deadline: this.deadline,
      active: this.active,
      activeHand: this.activeHand,
      dealer: this.dealer.map((card, i) => (hidden && i === 1 ? HOLE : card)),
      seats: this.seats.map((s) => ({ ...s, hands: s.hands.map((h) => ({ ...h, cards: [...h.cards] })) })),
    };
  }

  /** The next card of the shoe. A shoe that somehow runs dry is replaced rather than dealing nothing. */
  private card(): number {
    if (this.shoe.length === 0) {
      this.shoe = this.makeShoe();
      this.shoeSize = this.shoe.length;
    }
    return this.shoe.pop()!;
  }

  /** One card onto a hand, which stands on 21 and busts over it. A split ace stands on its one card. */
  private draw(hand: Hand): void {
    hand.cards.push(this.card());
    const total = handValue(hand.cards).total;
    if (total > 21) hand.state = 'bust';
    else if (total === 21 || (hand.aces && hand.cards.length >= 2)) hand.state = 'stand';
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
    // The cut card came out in the last round (or there is no shoe yet): a fresh, shuffled shoe.
    if (this.shoe.length === 0 || this.beforeCut <= 0) {
      this.shoe = this.makeShoe();
      this.shoeSize = this.shoe.length;
    }
    this.dealer = [];
    const cards = new Map<Seat, number[]>(bettors.map((s) => [s, []]));
    for (let round = 0; round < 2; round++) {
      for (const s of bettors) cards.get(s)!.push(this.card());
      this.dealer.push(this.card());
    }
    for (const s of bettors) {
      const hand = newHand(cards.get(s)!, s.bet);
      if (isNatural(hand.cards)) hand.state = 'blackjack';
      s.hands = [hand];
      s.state = 'playing';
    }
    this.phase = 'playing';
    this.deadline = 0;
    this.active = -1;
    this.activeHand = 0;
    this.revision++;
    // An ace up: insurance is offered to everyone with money on the table. Otherwise the dealer peeks at once.
    if (handValue([this.dealer[0]!]).total === 11) {
      const open = bettors.filter((s) => s.bet > 0);
      for (const s of open) s.insuranceOpen = true;
      if (open.length > 0) {
        this.phase = 'insurance';
        this.deadline = tick + INSURANCE_TICKS;
        return;
      }
    }
    this.peek(tick);
  }

  private insuranceDone(tick: number): void {
    if (this.seats.some((s) => s.insuranceOpen)) return;
    this.phase = 'playing';
    this.deadline = 0;
    this.peek(tick);
  }

  /** The dealer looks under an ace or a ten: a blackjack ends the round, otherwise play goes on. */
  private peek(tick: number): void {
    if (isNatural(this.dealer)) return this.settle(tick);
    this.active = -1;
    this.activeHand = 0;
    this.advance(tick);
  }

  /** Moves to the next hand still playing (a split hand gets its second card now), or to the dealer. */
  private advance(tick: number): void {
    this.revision++;
    let seatIndex = this.active;
    let handIndex = this.activeHand + 1;
    for (;;) {
      const seat = this.seats[seatIndex];
      if (seat && handIndex < seat.hands.length) {
        const hand = seat.hands[handIndex]!;
        if (hand.state === 'playing') {
          this.active = seatIndex;
          this.activeHand = handIndex;
          if (hand.cards.length === 1) this.draw(hand);
          if (hand.state === 'playing') {
            this.deadline = tick + ACT_TICKS;
            return;
          }
        }
        handIndex++;
        continue;
      }
      seatIndex++;
      handIndex = 0;
      if (seatIndex >= this.seats.length) break;
    }
    this.active = -1;
    this.activeHand = 0;
    this.deadline = 0;
    this.phase = 'dealer';
    this.dealerAt = tick + DEALER_STEP_TICKS;
  }

  private settle(tick: number): void {
    const dealer = handValue(this.dealer).total;
    const dealerNatural = isNatural(this.dealer);
    for (const s of this.seats) {
      if (s.state !== 'playing') continue;
      let back = 0;
      let staked = 0;
      for (const h of s.hands) {
        const total = handValue(h.cards).total;
        let payout = 0;
        if (h.state === 'bust') h.outcome = 'bust';
        else if (h.state === 'surrender') {
          h.outcome = 'surrender';
          payout = Math.floor(h.bet / 2);
        } else if (h.state === 'blackjack') {
          h.outcome = dealerNatural ? 'push' : 'blackjack';
          payout = dealerNatural ? h.bet : Math.floor((h.bet * 5) / 2);
        } else if (dealerNatural) h.outcome = 'lose';
        else if (dealer > 21 || total > dealer) {
          h.outcome = 'win';
          payout = h.bet * 2;
        } else if (total === dealer) {
          h.outcome = 'push';
          payout = h.bet;
        } else h.outcome = 'lose';
        h.payout = payout;
        back += payout;
        staked += h.bet;
        if (payout > 0) this.payouts.push({ player: s.player, amount: payout });
        this.results.push({ player: s.player, outcome: h.outcome, bet: h.bet, payout });
      }
      if (s.insurance > 0) {
        const insurancePayout = dealerNatural ? s.insurance * 3 : 0;
        back += insurancePayout;
        staked += s.insurance;
        if (insurancePayout > 0) this.payouts.push({ player: s.player, amount: insurancePayout });
        this.results.push({ player: s.player, outcome: dealerNatural ? 'win' : 'lose', bet: s.insurance, payout: insurancePayout, side: true });
      }
      s.payout = back;
      s.outcome = s.hands.length === 1 && !s.insurance ? s.hands[0]!.outcome : back > staked ? 'win' : back < staked ? 'lose' : 'push';
      // Insurance beside a natural is even money: show it as the win it is.
      if (s.hands.length === 1 && s.insurance && s.hands[0]!.state === 'blackjack' && !dealerNatural) s.outcome = 'win';
    }
    this.phase = 'result';
    this.active = -1;
    this.activeHand = 0;
    this.deadline = tick + RESULT_TICKS;
    this.revision++;
  }

  private nextRound(): void {
    for (const s of this.seats) {
      if (s.player === 0) continue;
      Object.assign(s, { bet: 0, state: 'sitting', hands: [], insurance: 0, insuranceOpen: false, outcome: 'none', payout: 0 });
    }
    this.dealer = [];
    this.phase = 'betting';
    this.deadline = 0;
    this.revision++;
  }

  private reset(): void {
    this.dealer = [];
    this.phase = 'idle';
    this.deadline = 0;
    this.active = -1;
    this.activeHand = 0;
    this.revision++;
  }
}
