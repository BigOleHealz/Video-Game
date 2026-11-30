import { TICK_HZ } from '../constants';

/**
 * European roulette (one zero), one wheel for the room. Players stand at the table and drop $10 chips on spots; when
 * the betting clock runs out the wheel spins, the number is revealed, and winning spots are paid. Pure and
 * deterministic for a given random source, so the server can test it and the client never needs the rules.
 */

export const ROULETTE_POCKETS = 37;
/** Every chip is this much. */
export const ROULETTE_CHIP = 10;
/** The most on one spot, and the most spots one player can cover (the wire carries this many). */
export const ROULETTE_MAX_SPOT = 100;
export const ROULETTE_MAX_SPOTS = 12;
export const ROULETTE_HISTORY = 10;
export const ROULETTE_BETTING_TICKS = 15 * TICK_HZ;
export const ROULETTE_SPIN_TICKS = 6 * TICK_HZ;
export const ROULETTE_RESULT_TICKS = 5 * TICK_HZ;

/** The red pockets; the rest (but 0) are black. */
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const isRedPocket = (n: number): boolean => RED.has(n);

/**
 * Spots: 0..36 are straight-up numbers, then the outside bets. Spot codes are what the wire carries.
 */
export const RouletteSpot = { Red: 37, Black: 38, Odd: 39, Even: 40, Low: 41, High: 42, Dozen1: 43, Dozen2: 44, Dozen3: 45 } as const;
export const ROULETTE_SPOTS = 46;

/** Cash returned (stake included) per $1 on `spot` when `n` comes up; 0 for a loss. Zero beats every outside bet. */
export function spotReturn(spot: number, n: number): number {
  if (spot < 37) return spot === n ? 36 : 0;
  if (n === 0) return 0;
  switch (spot) {
    case RouletteSpot.Red:
      return isRedPocket(n) ? 2 : 0;
    case RouletteSpot.Black:
      return isRedPocket(n) ? 0 : 2;
    case RouletteSpot.Odd:
      return n % 2 === 1 ? 2 : 0;
    case RouletteSpot.Even:
      return n % 2 === 0 ? 2 : 0;
    case RouletteSpot.Low:
      return n <= 18 ? 2 : 0;
    case RouletteSpot.High:
      return n >= 19 ? 2 : 0;
    default:
      return spot >= RouletteSpot.Dozen1 && spot <= RouletteSpot.Dozen3 && Math.ceil(n / 12) === spot - RouletteSpot.Dozen1 + 1 ? 3 : 0;
  }
}

/** The pockets in the order they sit round a European wheel, clockwise from zero. */
export const ROULETTE_WHEEL_ORDER: readonly number[] = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];

export type RoulettePhase = 'idle' | 'betting' | 'spin' | 'result';

export interface RouletteBet {
  spot: number;
  amount: number;
}

export interface RouletteRound {
  player: number;
  staked: number;
  returned: number;
}

export class RouletteTable {
  phase: RoulettePhase = 'idle';
  deadline = 0;
  /** The number that came up this round (-1 before the first spin). */
  winning = -1;
  /** Recent numbers, newest first. */
  history: number[] = [];
  revision = 0;
  private bets = new Map<number, Map<number, number>>();
  private payouts: { player: number; amount: number }[] = [];
  /** What each player staked and got back in the round just played, until the next one opens. */
  private rounds = new Map<number, RouletteRound>();

  constructor(private readonly random: () => number) {}

  betsOf(id: number): RouletteBet[] {
    return [...(this.bets.get(id) ?? [])].map(([spot, amount]) => ({ spot, amount }));
  }

  /** Every player's chips together, by spot, in spot order: what the felt shows. */
  totals(): RouletteBet[] {
    const sum = new Map<number, number>();
    for (const spots of this.bets.values()) for (const [spot, amount] of spots) sum.set(spot, (sum.get(spot) ?? 0) + amount);
    return [...sum].sort((a, b) => a[0] - b[0]).map(([spot, amount]) => ({ spot, amount }));
  }

  totalOf(id: number): number {
    let n = 0;
    for (const a of this.bets.get(id)?.values() ?? []) n += a;
    return n;
  }

  roundOf(id: number): RouletteRound | undefined {
    return this.rounds.get(id);
  }

  /** True if a chip on `spot` would be accepted right now. */
  canBet(id: number, spot: number): boolean {
    if (this.phase !== 'idle' && this.phase !== 'betting') return false;
    if (!Number.isInteger(spot) || spot < 0 || spot >= ROULETTE_SPOTS) return false;
    const mine = this.bets.get(id);
    const there = mine?.get(spot) ?? 0;
    if (there + ROULETTE_CHIP > ROULETTE_MAX_SPOT) return false;
    return there > 0 || (mine?.size ?? 0) < ROULETTE_MAX_SPOTS;
  }

  /** Puts one chip on `spot`. The caller has already taken the money. The first chip opens the betting clock. */
  bet(id: number, spot: number, tick: number): boolean {
    if (!this.canBet(id, spot)) return false;
    if (this.phase === 'idle') {
      this.phase = 'betting';
      this.deadline = tick + ROULETTE_BETTING_TICKS;
      this.rounds.clear();
    }
    const mine = this.bets.get(id) ?? new Map<number, number>();
    mine.set(spot, (mine.get(spot) ?? 0) + ROULETTE_CHIP);
    this.bets.set(id, mine);
    this.revision++;
    return true;
  }

  /** Takes a player's chips back while betting is open; returns the cash to refund (0 if none or too late). */
  clear(id: number): number {
    if (this.phase !== 'betting') return 0;
    const total = this.totalOf(id);
    if (total === 0) return 0;
    this.bets.delete(id);
    this.revision++;
    if (this.bets.size === 0) this.phase = 'idle';
    return total;
  }

  /** Cash owed (and the owed player) from rounds that have been settled; drains. */
  takePayouts(): { player: number; amount: number }[] {
    const out = this.payouts;
    this.payouts = [];
    return out;
  }

  step(tick: number): void {
    if (this.phase === 'idle' || tick < this.deadline) return;
    this.revision++;
    if (this.phase === 'betting') {
      this.winning = Math.min(ROULETTE_POCKETS - 1, Math.floor(this.random() * ROULETTE_POCKETS));
      this.phase = 'spin';
      this.deadline = tick + ROULETTE_SPIN_TICKS;
    } else if (this.phase === 'spin') {
      this.settle();
      this.phase = 'result';
      this.deadline = tick + ROULETTE_RESULT_TICKS;
    } else {
      this.phase = 'idle';
      this.deadline = 0;
    }
  }

  private settle(): void {
    this.history.unshift(this.winning);
    this.history.length = Math.min(this.history.length, ROULETTE_HISTORY);
    this.rounds.clear();
    for (const [player, spots] of this.bets) {
      let staked = 0;
      let returned = 0;
      for (const [spot, amount] of spots) {
        staked += amount;
        returned += amount * spotReturn(spot, this.winning);
      }
      if (returned > 0) this.payouts.push({ player, amount: returned });
      this.rounds.set(player, { player, staked, returned });
    }
    this.bets.clear();
  }

  /** Expected return per dollar on one spot, worked out exactly. */
  static returnToPlayer(spot: number): number {
    let total = 0;
    for (let n = 0; n < ROULETTE_POCKETS; n++) total += spotReturn(spot, n);
    return total / ROULETTE_POCKETS;
  }
}
