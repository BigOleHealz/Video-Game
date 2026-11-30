import { describe, expect, it } from 'vitest';
import { createRng } from '../rng';
import { ACT_TICKS, BETTING_TICKS, BlackjackTable, DEALER_STEP_TICKS, RESULT_TICKS } from './blackjack';
import { handValue, isNatural, shuffledDeck } from './cards';

// Cards: rank = card % 13 (0 ace, 1..8 two..nine, 9 ten, 10 J, 11 Q, 12 K).
const A = 0, T = 9, K = 12, N2 = 1, N5 = 4, N6 = 5, N7 = 6, N8 = 7, N9 = 8, N10 = T;

/** A deck that deals exactly `cards` first, in order. Deal order is: seat 1, dealer up, seat 1, dealer hole, ... */
const stacked = (cards: number[]) => () => [...Array.from({ length: 52 }, (_, i) => (i * 7) % 52).filter((c) => !cards.includes(c)), ...[...cards].reverse()];

function table(cards: number[], players = [1]) {
  const t = new BlackjackTable(stacked(cards));
  players.forEach((p, i) => expect(t.sit(p, i)).toBe(true));
  return t;
}
/** Runs the clock until the table reaches `phase` (or fails). */
function runTo(t: BlackjackTable, phase: string, from: number): number {
  let tick = from;
  for (; tick < from + 5000 && t.phase !== phase; tick++) t.step(tick);
  expect(t.phase).toBe(phase);
  return tick;
}

describe('hand values', () => {
  it('counts aces as 11 until that would bust', () => {
    expect(handValue([A, K])).toEqual({ total: 21, soft: true });
    expect(handValue([A, A, N8])).toEqual({ total: 20, soft: true });
    expect(handValue([A, K, N5])).toEqual({ total: 16, soft: false });
    expect(handValue([K, K, N2])).toEqual({ total: 22, soft: false });
  });
  it('ignores face-down cards and knows a natural from a three-card 21', () => {
    expect(handValue([K, -1]).total).toBe(10);
    expect(isNatural([A, K])).toBe(true);
    expect(isNatural([N7, N7, N7])).toBe(false);
  });
  it('shuffles the same way for the same seed, and keeps all 52 cards', () => {
    const a = shuffledDeck(createRng(7).next);
    expect(a).toEqual(shuffledDeck(createRng(7).next));
    expect([...a].sort((x, y) => x - y)).toEqual(Array.from({ length: 52 }, (_, i) => i));
    expect(a).not.toEqual(shuffledDeck(createRng(8).next));
  });
});

describe('a round', () => {
  it('deals two cards each and hides the dealer hole card while players act', () => {
    const t = table([N10, N6, N7, N9]);
    expect(t.phase).toBe('betting');
    expect(t.bet(1, 10, 0)).toBe(true); // the only player bet: deals at once
    expect(t.phase).toBe('playing');
    expect(t.seats[0]!.hand).toEqual([N10, N7]);
    expect(t.view().dealer).toEqual([N6, -1]);
    expect(t.active).toBe(0);
  });

  it('pays 2:1 on a win and the dealer stands on 17', () => {
    // Player 10+9 = 19, dealer 10+7 = 17.
    const t = table([T, T, N9, N7]);
    t.bet(1, 20, 0);
    t.stand(1, 1);
    const end = runTo(t, 'result', 1);
    expect(end).toBeGreaterThan(1);
    expect(t.view().dealer).toEqual([T, N7]);
    expect(t.seats[0]!.outcome).toBe('win');
    expect(t.takePayouts()).toEqual([{ player: 1, amount: 40 }]);
    expect(t.takeResults()).toEqual([{ player: 1, outcome: 'win', bet: 20, payout: 40 }]);
  });

  it('returns the wager on a push and nothing on a loss', () => {
    const push = table([T, T, N8, N8]);
    push.bet(1, 10, 0);
    push.stand(1, 1);
    runTo(push, 'result', 1);
    expect(push.takePayouts()).toEqual([{ player: 1, amount: 10 }]);

    const lose = table([T, T, N7, N9]);
    lose.bet(1, 10, 0);
    lose.stand(1, 1);
    runTo(lose, 'result', 1);
    expect(lose.seats[0]!.outcome).toBe('lose');
    expect(lose.takePayouts()).toEqual([]);
  });

  it('busts the player on a hit and does not draw for the dealer', () => {
    // Player 10+6, dealer 10+7; the next card is a king.
    const t = table([T, T, N6, N7, K]);
    t.bet(1, 10, 0);
    t.hit(1, 1);
    expect(t.seats[0]!.state).toBe('bust');
    runTo(t, 'result', 1);
    expect(t.view().dealer).toHaveLength(2);
    expect(t.seats[0]!.outcome).toBe('bust');
    expect(t.takePayouts()).toEqual([]);
  });

  it('makes the dealer draw to 17 and pays when the dealer busts', () => {
    // Player 10+8. Dealer 10+6, draws a king: 26.
    const t = table([T, T, N8, N6, K]);
    t.bet(1, 10, 0);
    t.stand(1, 1);
    runTo(t, 'result', 1);
    expect(t.view().dealer).toEqual([T, N6, K]);
    expect(t.seats[0]!.outcome).toBe('win');
  });

  it('pays blackjack 3:2 and ends the round at once', () => {
    const t = table([A, T, K, N7]);
    t.bet(1, 10, 0);
    expect(t.phase).toBe('dealer');
    runTo(t, 'result', 0);
    expect(t.seats[0]!.outcome).toBe('blackjack');
    expect(t.takePayouts()).toEqual([{ player: 1, amount: 25 }]);
  });

  it('settles at once when the dealer has blackjack: a player natural pushes, anything else loses', () => {
    const push = table([A, A, K, K]);
    push.bet(1, 10, 0);
    expect(push.phase).toBe('result');
    expect(push.view().dealer).toEqual([A, K]);
    expect(push.seats[0]!.outcome).toBe('push');
    expect(push.takePayouts()).toEqual([{ player: 1, amount: 10 }]);

    const lose = table([T, A, N7, K]);
    lose.bet(1, 10, 0);
    expect(lose.phase).toBe('result');
    expect(lose.seats[0]!.outcome).toBe('lose');
    expect(lose.takePayouts()).toEqual([]);
  });

  it('double down: one more card, a second wager, then stand', () => {
    // Player 5+6 = 11, doubles into a 10 = 21. Dealer 10+7.
    const t = table([N5, T, N6, N7, T]);
    t.bet(1, 10, 0);
    expect(t.canDouble(1)).toBe(true);
    expect(t.double(1, 1)).toBe(true);
    expect(t.seats[0]!.bet).toBe(20);
    runTo(t, 'result', 1);
    expect(t.takePayouts()).toEqual([{ player: 1, amount: 40 }]);
    expect(t.canDouble(1)).toBe(false);
  });

  it('only doubles on the first two cards', () => {
    const t = table([N2, T, N2, N7, N2, N2]);
    t.bet(1, 10, 0);
    t.hit(1, 1);
    expect(t.canDouble(1)).toBe(false);
    expect(t.double(1, 2)).toBe(false);
  });

  it('a free practice hand charges and pays nothing', () => {
    const t = table([T, T, N9, N7]);
    t.bet(1, 0, 0);
    t.stand(1, 1);
    runTo(t, 'result', 1);
    expect(t.seats[0]!.outcome).toBe('win');
    expect(t.takePayouts()).toEqual([]);
    expect(t.takeResults()).toHaveLength(1);
  });

  it('rejects wagers that are not stakes, out-of-turn moves, and seats that are taken', () => {
    const t = table([T, T, N9, N7], [1, 2]);
    expect(t.canBet(1, 15)).toBe(false);
    expect(t.bet(1, 15, 0)).toBe(false);
    expect(t.stand(1, 0)).toBe(false);
    expect(t.sit(3, 0)).toBe(false);
    expect(t.sit(1, 3)).toBe(false); // already seated
    expect(t.sit(3, 9)).toBe(false);
  });
});

describe('several players', () => {
  // Deal order: seat0, seat1, dealer up, seat0, seat1, dealer hole.
  const deck = [T, T, N6, N9, N8, N7, N5];

  it('waits for everyone to bet, or the betting window to close', () => {
    const t = table(deck, [1, 2]);
    t.bet(1, 10, 100);
    expect(t.phase).toBe('betting');
    expect(t.deadline).toBe(100 + BETTING_TICKS);
    t.step(100 + BETTING_TICKS - 1);
    expect(t.phase).toBe('betting');
    t.step(100 + BETTING_TICKS);
    expect(t.phase).toBe('playing');
    expect(t.seats[1]!.state).toBe('sitting'); // sat the round out
    expect(t.seats[1]!.hand).toEqual([]);
  });

  it('takes turns in seat order and times a turn out as a stand', () => {
    const t = table(deck, [1, 2]);
    t.bet(1, 10, 0);
    t.bet(2, 10, 0);
    expect(t.active).toBe(0);
    expect(t.hit(2, 1)).toBe(false); // not seat 2's turn
    t.stand(1, 1);
    expect(t.active).toBe(1);
    t.step(1 + ACT_TICKS - 1);
    expect(t.seats[1]!.state).toBe('playing');
    t.step(1 + ACT_TICKS);
    expect(t.seats[1]!.state).toBe('stand');
    expect(t.phase).toBe('dealer');
  });

  it('refunds a wager left before the deal and forfeits one left mid-hand', () => {
    const t = table(deck, [1, 2]);
    t.bet(1, 20, 0);
    t.leave(1, 1);
    expect(t.takePayouts()).toEqual([{ player: 1, amount: 20 }]);
    t.bet(2, 10, 2); // alone now: deals
    expect(t.phase).toBe('playing');
    t.leave(2, 3);
    expect(t.takePayouts()).toEqual([]);
    expect(t.takeResults()).toEqual([{ player: 2, outcome: 'lose', bet: 10, payout: 0 }]);
    expect(t.phase).toBe('idle');
  });

  it('moves the turn on when the active player leaves', () => {
    const t = table(deck, [1, 2]);
    t.bet(1, 10, 0);
    t.bet(2, 10, 0);
    t.leave(1, 1);
    expect(t.active).toBe(1);
  });

  it('starts the next round after the result, keeping the seats', () => {
    const t = table(deck, [1, 2]);
    t.bet(1, 10, 0);
    t.bet(2, 10, 0);
    t.stand(1, 1);
    t.stand(2, 1);
    const end = runTo(t, 'result', 1);
    runTo(t, 'betting', end + RESULT_TICKS - 1);
    expect(t.seats.map((s) => [s.player, s.state, s.hand.length])).toEqual([[1, 'sitting', 0], [2, 'sitting', 0], [0, 'empty', 0], [0, 'empty', 0]]);
    expect(DEALER_STEP_TICKS).toBeGreaterThan(0);
  });

  it('bumps the revision on every visible change and not while idle', () => {
    const t = table(deck, [1]);
    const before = t.revision;
    t.step(5);
    expect(t.revision).toBe(before);
    t.bet(1, 10, 6);
    expect(t.revision).toBeGreaterThan(before);
  });
});
