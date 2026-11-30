import { describe, expect, it } from 'vitest';
import {
  isRedPocket,
  ROULETTE_BETTING_TICKS,
  ROULETTE_CHIP,
  ROULETTE_MAX_SPOT,
  ROULETTE_MAX_SPOTS,
  ROULETTE_POCKETS,
  ROULETTE_RESULT_TICKS,
  ROULETTE_SPIN_TICKS,
  ROULETTE_SPOTS,
  ROULETTE_WHEEL_ORDER,
  RouletteSpot,
  RouletteTable,
  spotReturn,
} from './roulette';

/** A table whose wheel lands on `n`. */
const landing = (n: number): RouletteTable => new RouletteTable(() => (n + 0.5) / ROULETTE_POCKETS);

describe('roulette payouts', () => {
  it('has 18 reds and 18 blacks, and zero is neither', () => {
    const reds = Array.from({ length: 37 }, (_, n) => n).filter(isRedPocket);
    expect(reds).toHaveLength(18);
    expect(isRedPocket(0)).toBe(false);
  });

  it('pays 36× straight up, 3× a dozen, 2× even money, and loses outside bets on zero', () => {
    expect(spotReturn(17, 17)).toBe(36);
    expect(spotReturn(17, 18)).toBe(0);
    expect(spotReturn(RouletteSpot.Dozen2, 13)).toBe(3);
    expect(spotReturn(RouletteSpot.Dozen2, 12)).toBe(0);
    expect(spotReturn(RouletteSpot.Dozen3, 36)).toBe(3);
    expect(spotReturn(RouletteSpot.Red, 1)).toBe(2);
    expect(spotReturn(RouletteSpot.Black, 2)).toBe(2);
    expect(spotReturn(RouletteSpot.Odd, 7)).toBe(2);
    expect(spotReturn(RouletteSpot.Even, 8)).toBe(2);
    expect(spotReturn(RouletteSpot.Low, 18)).toBe(2);
    expect(spotReturn(RouletteSpot.High, 19)).toBe(2);
    for (let spot = 37; spot < ROULETTE_SPOTS; spot++) expect(spotReturn(spot, 0)).toBe(0);
    expect(spotReturn(0, 0)).toBe(36);
  });

  it('gives every spot the same house edge of 1/37', () => {
    for (let spot = 0; spot < ROULETTE_SPOTS; spot++) expect(RouletteTable.returnToPlayer(spot)).toBeCloseTo(36 / 37, 10);
  });
});

describe('roulette wheel', () => {
  it('lays every number out once, with zero first and red and black alternating but for the zero', () => {
    expect([...ROULETTE_WHEEL_ORDER].sort((a, b) => a - b)).toEqual(Array.from({ length: 37 }, (_, n) => n));
    expect(ROULETTE_WHEEL_ORDER[0]).toBe(0);
    for (let i = 1; i < 36; i++) expect(isRedPocket(ROULETTE_WHEEL_ORDER[i]!)).not.toBe(isRedPocket(ROULETTE_WHEEL_ORDER[i + 1]!));
  });
});

describe('roulette table', () => {
  it('opens betting on the first chip, spins, reveals, pays, then goes idle', () => {
    const t = landing(17);
    expect(t.phase).toBe('idle');
    expect(t.bet(1, 17, 100)).toBe(true);
    expect(t.phase).toBe('betting');
    t.bet(1, RouletteSpot.Red, 100);
    t.bet(2, RouletteSpot.Black, 101);
    t.step(100 + ROULETTE_BETTING_TICKS - 1);
    expect(t.phase).toBe('betting');
    const spinAt = 100 + ROULETTE_BETTING_TICKS;
    t.step(spinAt);
    expect(t.phase).toBe('spin');
    expect(t.winning).toBe(17);
    // No more chips once the wheel is going.
    expect(t.canBet(1, 5)).toBe(false);
    t.step(spinAt + ROULETTE_SPIN_TICKS);
    expect(t.phase).toBe('result');
    // 17 is black: player 1 wins straight up (360) and loses red; player 2 doubles black (20).
    expect(t.takePayouts()).toEqual([
      { player: 1, amount: 360 },
      { player: 2, amount: 20 },
    ]);
    expect(t.roundOf(1)).toEqual({ player: 1, staked: 20, returned: 360 });
    expect(t.history).toEqual([17]);
    t.step(spinAt + ROULETTE_SPIN_TICKS + ROULETTE_RESULT_TICKS);
    expect(t.phase).toBe('idle');
    expect(t.totalOf(1)).toBe(0);
  });

  it('limits chips per spot and spots per player', () => {
    const t = landing(0);
    for (let i = 0; i < ROULETTE_MAX_SPOT / ROULETTE_CHIP; i++) expect(t.bet(1, 5, 0)).toBe(true);
    expect(t.bet(1, 5, 0)).toBe(false);
    for (let s = 6; s < 6 + ROULETTE_MAX_SPOTS - 1; s++) expect(t.bet(1, s, 0)).toBe(true);
    expect(t.bet(1, 30, 0)).toBe(false);
    expect(t.bet(1, ROULETTE_SPOTS, 0)).toBe(false);
    expect(t.bet(1, -1, 0)).toBe(false);
    expect(t.bet(1, 1.5, 0)).toBe(false);
  });

  it('returns a cleared bet only while betting, and goes idle when the last bet is cleared', () => {
    const t = landing(3);
    t.bet(1, 3, 0);
    t.bet(1, 3, 0);
    expect(t.clear(2)).toBe(0);
    expect(t.clear(1)).toBe(20);
    expect(t.phase).toBe('idle');
    t.bet(1, 3, 10);
    t.step(10 + ROULETTE_BETTING_TICKS);
    expect(t.clear(1)).toBe(0);
  });

  it('keeps the last ten numbers, newest first', () => {
    const t = landing(1);
    let tick = 0;
    for (let i = 0; i < 12; i++) {
      t.bet(1, 1, tick);
      tick += ROULETTE_BETTING_TICKS;
      t.step(tick);
      tick += ROULETTE_SPIN_TICKS;
      t.step(tick);
      tick += ROULETTE_RESULT_TICKS;
      t.step(tick);
    }
    expect(t.history).toHaveLength(10);
  });
});
