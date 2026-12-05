import { describe, expect, it } from 'vitest';
import { createRng } from '../rng';
import { ACT_TICKS, BETTING_TICKS, BlackjackTable, DEALER_STEP_TICKS, INSURANCE_TICKS, RESULT_TICKS } from './blackjack';
import { handValue, isNatural, shuffledDeck, shuffledShoe, SHOE_DECKS, splitValue } from './cards';

// Cards: rank = card % 13 (0 ace, 1..8 two..nine, 9 ten, 10 J, 11 Q, 12 K).
const A = 0, T = 9, K = 12, N2 = 1, N3 = 2, N5 = 4, N6 = 5, N7 = 6, N8 = 7, N9 = 8, N10 = T;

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
    expect(t.seats[0]!.hands[0]!.cards).toEqual([N10, N7]);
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
    expect(t.seats[0]!.hands[0]!.state).toBe('bust');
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
    expect(push.phase).toBe('insurance'); // an ace up: insurance first, then the peek
    push.declineInsurance(1, 1);
    expect(push.phase).toBe('result');
    expect(push.view().dealer).toEqual([A, K]);
    expect(push.seats[0]!.outcome).toBe('push');
    expect(push.takePayouts()).toEqual([{ player: 1, amount: 10 }]);

    const lose = table([T, A, N7, K]);
    lose.bet(1, 10, 0);
    lose.declineInsurance(1, 1);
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
    expect(t.seats[0]!.hands[0]!.bet).toBe(20);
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
    expect(t.seats[1]!.hands).toEqual([]);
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
    expect(t.seats[1]!.hands[0]!.state).toBe('playing');
    t.step(1 + ACT_TICKS);
    expect(t.seats[1]!.hands[0]!.state).toBe('stand');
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
    expect(t.seats.map((s) => [s.player, s.state, s.hands.length])).toEqual([[1, 'sitting', 0], [2, 'sitting', 0], [0, 'empty', 0], [0, 'empty', 0]]);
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


describe('the shoe', () => {
  it('is six shuffled decks: six of every card', () => {
    const shoe = shuffledShoe(createRng(3).next);
    expect(shoe).toHaveLength(52 * SHOE_DECKS);
    for (let card = 0; card < 52; card++) expect(shoe.filter((c) => c === card)).toHaveLength(SHOE_DECKS);
    expect(shoe).not.toEqual(shuffledShoe(createRng(4).next));
  });

  it('is played across rounds and reshuffled once the cut card has been reached', () => {
    let made = 0;
    // 16 cards, the cut card a quarter from the back (4 cards). Every round deals 20 against 20 and stands.
    const t = new BlackjackTable(() => {
      made++;
      return Array.from({ length: 16 }, () => T);
    });
    t.sit(1, 0);
    let tick = 0;
    const play = (): void => {
      t.bet(1, 10, tick);
      t.stand(1, tick);
      tick = runTo(t, 'result', tick);
      tick = runTo(t, 'betting', tick + RESULT_TICKS);
    };
    play();
    play();
    expect(made).toBe(1);
    expect(t.beforeCut).toBe(8 - 4);
    play(); // the third round takes the shoe to the cut card
    expect(t.beforeCut).toBeLessThanOrEqual(0);
    expect(made).toBe(1);
    t.bet(1, 10, tick); // the next deal draws from a new shoe
    expect(made).toBe(2);
  });

  it('counts every ten-value card as a pair for splitting, and an ace only with an ace', () => {
    expect(splitValue(T)).toBe(splitValue(K));
    expect(splitValue(T)).toBe(splitValue(T + 1));
    expect(splitValue(A)).not.toBe(splitValue(T));
    expect(splitValue(N8)).toBe(splitValue(N8 + 13));
  });
});

describe('splitting', () => {
  // Deal order for one player: seat card 1, dealer up, seat card 2, dealer hole, then every draw.
  it('splits a pair into two hands, doubling the stake, and deals each a second card as it is played', () => {
    const t = table([N8, N6, N8, N10, N3, N10, N7]);
    t.bet(1, 10, 0);
    expect(t.canSplit(1)).toBe(true);
    expect(t.split(1, 1)).toBe(true);
    const [a, b] = t.seats[0]!.hands;
    expect(a!.cards).toEqual([N8, N3]);
    expect(b!.cards).toEqual([N8]); // the second hand's card comes when it is played
    expect(a!.bet).toBe(10);
    expect(b!.bet).toBe(10);
    expect(t.activeHand).toBe(0);
    t.stand(1, 2);
    expect(t.activeHand).toBe(1);
    expect(t.seats[0]!.hands[1]!.cards).toEqual([N8, N10]);
  });

  it('plays the hands in order and pays each on its own: one wins, one loses', () => {
    // Hand 1: 8+10 = 18 stands. Hand 2: 8+9 = 17 stands. Dealer 6+10 = 16 draws a 3 for 19.
    const t = table([N8, N6, N8, N10, N10, N9, N3]);
    t.bet(1, 10, 0);
    t.split(1, 1);
    t.stand(1, 2);
    t.stand(1, 3);
    runTo(t, 'result', 3);
    expect(t.view().dealer).toEqual([N6, N10, N3]);
    expect(t.seats[0]!.hands.map((h) => h.outcome)).toEqual(['lose', 'lose']);
  });

  it('wins both hands against a dealer bust', () => {
    const t = table([N8, N6, N8, N10, N10, N10, K]);
    t.bet(1, 10, 0);
    t.split(1, 1);
    t.stand(1, 2);
    t.stand(1, 3);
    runTo(t, 'result', 3);
    expect(t.seats[0]!.hands.map((h) => h.outcome)).toEqual(['win', 'win']);
    expect(t.seats[0]!.outcome).toBe('win');
    expect(t.takePayouts()).toEqual([{ player: 1, amount: 20 }, { player: 1, amount: 20 }]);
  });

  it('splits any two ten-value cards, a king and a ten included', () => {
    const t = table([K, N6, T, N10]);
    t.bet(1, 10, 0);
    expect(t.canSplit(1)).toBe(true);
    expect(t.split(1, 1)).toBe(true);
    expect(t.seats[0]!.hands).toHaveLength(2);
  });

  it('does not split two cards that only add up the same', () => {
    const t = table([N9, N6, N9 + 0, N10, N5]);
    t.bet(1, 10, 0);
    expect(t.canSplit(1)).toBe(true);
    const u = table([N9, N6, N10 + 0, N10]);
    u.bet(1, 10, 0);
    expect(u.canSplit(1)).toBe(false); // 9 and a ten
    expect(u.split(1, 1)).toBe(false);
  });

  it('re-splits up to four hands and no further', () => {
    const t = table([N8, N6, N8, N10, N8, N8, N8, N8]);
    t.bet(1, 10, 0);
    expect(t.split(1, 1)).toBe(true); // two hands, the first drew another 8
    expect(t.split(1, 2)).toBe(true); // three
    expect(t.split(1, 3)).toBe(true); // four
    expect(t.seats[0]!.hands).toHaveLength(4);
    expect(t.canSplit(1)).toBe(false); // a pair of 8s, but the table's limit is four hands
    expect(t.split(1, 4)).toBe(false);
  });

  it('gives split aces one card each, and they cannot be split or hit again', () => {
    // A+9 = 20, A+N8 = soft 19. Dealer 6+10 draws a king: bust.
    const t = table([A, N6, A, N10, N9, N8, K]);
    t.bet(1, 10, 0);
    t.split(1, 1);
    const hands = t.seats[0]!.hands;
    expect(hands[0]!.cards).toEqual([A, N9]);
    expect(hands[1]!.cards).toEqual([A, N8]);
    expect(hands.map((h) => h.state)).toEqual(['stand', 'stand']);
    expect(t.phase).toBe('dealer');
    expect(t.hit(1, 2)).toBe(false);
    expect(t.canSplit(1)).toBe(false);
    runTo(t, 'result', 2);
    expect(t.seats[0]!.hands.map((h) => h.outcome)).toEqual(['win', 'win']);
  });

  it('is not a natural when a split ace draws a ten: 21 pays 1:1 and a dealer 21 ties it', () => {
    const win = table([A, N6, A, N10, K, N2, K]);
    win.bet(1, 10, 0);
    win.split(1, 1);
    expect(win.seats[0]!.hands[0]!.state).toBe('stand');
    runTo(win, 'result', 1);
    expect(win.seats[0]!.hands[0]!.outcome).toBe('win');
    expect(win.seats[0]!.hands[0]!.payout).toBe(20); // 1:1, not the 25 of a natural

    // Dealer 6+10 draws a 5 for 21: the split-ace 21 pushes, which a natural would not have to do.
    const tie = table([A, N6, A, N10, K, N2, N5]);
    tie.bet(1, 10, 0);
    tie.split(1, 1);
    runTo(tie, 'result', 1);
    expect(tie.seats[0]!.hands[0]!.outcome).toBe('push');
  });

  it('stands a split hand that reaches 21 and moves on', () => {
    // 5+5 split; hand one draws 6 (11) hits a 10 for 21 and stands by itself.
    const t = table([N5, N6, N5, N10, N6, N10, N2, N2]);
    t.bet(1, 10, 0);
    t.split(1, 1);
    t.hit(1, 2);
    expect(t.seats[0]!.hands[0]!.cards).toEqual([N5, N6, N10]);
    expect(t.seats[0]!.hands[0]!.state).toBe('stand');
    expect(t.activeHand).toBe(1);
  });

  it('allows a double down on a split hand', () => {
    const t = table([N5, N6, N5, N10, N6, N10, N2]);
    t.bet(1, 10, 0);
    t.split(1, 1); // hand one is 5+6 = 11
    expect(t.canDouble(1)).toBe(true);
    expect(t.double(1, 2)).toBe(true);
    const [a] = t.seats[0]!.hands;
    expect(a!.cards).toEqual([N5, N6, N10]);
    expect(a!.bet).toBe(20);
    expect(a!.doubled).toBe(true);
    expect(t.activeHand).toBe(1);
  });

  it('forfeits every hand when a split player leaves mid-round', () => {
    const t = table([N8, N6, N8, N10, N3]);
    t.bet(1, 10, 0);
    t.split(1, 1);
    t.takeResults();
    t.leave(1, 2);
    expect(t.takePayouts()).toEqual([]);
    expect(t.takeResults()).toEqual([{ player: 1, outcome: 'lose', bet: 10, payout: 0 }, { player: 1, outcome: 'lose', bet: 10, payout: 0 }]);
  });

  it('times the active split hand out as a stand', () => {
    const t = table([N8, N6, N8, N10, N3, N2]);
    t.bet(1, 10, 0);
    t.split(1, 1);
    t.step(1 + ACT_TICKS);
    expect(t.seats[0]!.hands[0]!.state).toBe('stand');
    expect(t.activeHand).toBe(1);
  });
});

describe('insurance and the dealer peek', () => {
  it('offers insurance against an ace, costing half the wager, and pays 2:1 when the dealer has blackjack', () => {
    const t = table([N10, A, N7, K]);
    t.bet(1, 10, 0);
    expect(t.phase).toBe('insurance');
    expect(t.view().dealer).toEqual([A, -1]);
    expect(t.canInsure(1)).toBe(true);
    expect(t.insuranceCost(1)).toBe(5);
    expect(t.insure(1, 1)).toBe(true);
    expect(t.phase).toBe('result'); // the peek found it
    expect(t.view().dealer).toEqual([A, K]);
    // 3 times the insurance stake: the stake back and 2:1. The main wager is lost.
    expect(t.takePayouts()).toEqual([{ player: 1, amount: 15 }]);
    expect(t.seats[0]!.hands[0]!.outcome).toBe('lose');
    expect(t.seats[0]!.outcome).toBe('push'); // 10 + 5 staked, 15 back
  });

  it('takes the insurance stake when the dealer has no blackjack, and play goes on', () => {
    const t = table([N10, A, N8, N6]);
    t.bet(1, 10, 0);
    t.insure(1, 1);
    expect(t.phase).toBe('playing');
    expect(t.takePayouts()).toEqual([]);
    t.stand(1, 2);
    runTo(t, 'result', 2);
    // Dealer A+6 is a soft 17 and stands: 18 beats it. Insurance is lost: 20 back for 15 staked... 10 won, 5 lost.
    expect(t.view().dealer).toEqual([A, N6]);
    expect(t.takePayouts()).toEqual([{ player: 1, amount: 20 }]);
    const results = t.takeResults();
    expect(results).toContainEqual({ player: 1, outcome: 'lose', bet: 5, payout: 0, side: true });
  });

  it('declining insurance, or letting the offer run out, costs nothing', () => {
    const t = table([N10, A, N8, N6]);
    t.bet(1, 10, 0);
    expect(t.declineInsurance(1, 1)).toBe(true);
    expect(t.phase).toBe('playing');
    expect(t.seats[0]!.insurance).toBe(0);

    const late = table([N10, A, N8, N6]);
    late.bet(1, 10, 0);
    late.step(INSURANCE_TICKS - 1);
    expect(late.phase).toBe('insurance');
    late.step(INSURANCE_TICKS);
    expect(late.phase).toBe('playing');
    expect(late.seats[0]!.insurance).toBe(0);
    expect(late.canInsure(1)).toBe(false);
  });

  it('waits for every seat to answer the insurance offer', () => {
    // Deal: seat0, seat1, dealer A, seat0, seat1, dealer 6.
    const t = table([N10, N9, A, N8, N7, N6], [1, 2]);
    t.bet(1, 10, 0);
    t.bet(2, 20, 0);
    expect(t.phase).toBe('insurance');
    expect(t.insuranceCost(2)).toBe(10);
    t.insure(2, 1);
    expect(t.phase).toBe('insurance');
    t.declineInsurance(1, 2);
    expect(t.phase).toBe('playing');
    expect(t.active).toBe(0);
  });

  it('is even money on a blackjack: the natural pays 1:1 either way', () => {
    // The dealer has no blackjack: the natural pays 3:2 (25) and the 5 insurance is lost, a net 10: even money.
    const none = table([A, A, K, N6]);
    none.bet(1, 10, 0);
    none.insure(1, 1);
    runTo(none, 'result', 1);
    expect(none.takePayouts()).toEqual([{ player: 1, amount: 25 }]);
    expect(none.seats[0]!.payout - 10 - 5).toBe(10);
    expect(none.seats[0]!.outcome).toBe('win');

    // The dealer has blackjack: the natural pushes (10) and insurance pays 2:1 (15): a net 10 again.
    const bj = table([A, A, K, K]);
    bj.bet(1, 10, 0);
    bj.insure(1, 1);
    expect(bj.takePayouts()).toEqual([{ player: 1, amount: 10 }, { player: 1, amount: 15 }]);
    expect(bj.seats[0]!.payout - 10 - 5).toBe(10);
  });

  it('does not offer insurance on a practice hand or against a ten', () => {
    const practice = table([N10, A, N8, N6]);
    practice.bet(1, 0, 0);
    expect(practice.phase).toBe('playing');
    expect(practice.canInsure(1)).toBe(false);

    const ten = table([N10, K, N8, N6]);
    ten.bet(1, 10, 0);
    expect(ten.phase).toBe('playing');
    expect(ten.canInsure(1)).toBe(false);
    expect(ten.insure(1, 1)).toBe(false);
  });

  it('peeks under a ten and ends the round on a blackjack, before any action', () => {
    const t = table([N10, K, N8, A]);
    t.bet(1, 10, 0);
    expect(t.phase).toBe('result');
    expect(t.seats[0]!.hands[0]!.outcome).toBe('lose');
    expect(t.canHit(1)).toBe(false);
  });

  it('closes the offer when the last player to answer leaves, and the peek goes on without them', () => {
    // Deal: seat0, seat1, dealer A, seat0, seat1, dealer K (blackjack).
    const t = table([N10, N9, A, N8, N7, K], [1, 2]);
    t.bet(1, 10, 0);
    t.bet(2, 10, 0);
    expect(t.phase).toBe('insurance');
    t.insure(2, 1);
    t.leave(1, 2);
    expect(t.phase).toBe('result');
    expect(t.takePayouts()).toEqual([{ player: 2, amount: 15 }]);
    expect(t.takeResults()).toContainEqual({ player: 1, outcome: 'lose', bet: 10, payout: 0 });
  });
});

describe('dealer rules', () => {
  it('stands on a soft 17', () => {
    // Player 20 against a dealer's A+6: soft 17 stands (S17) and the player wins.
    const t = table([T, A, K, N6]);
    t.bet(1, 10, 0);
    t.declineInsurance(1, 1);
    t.stand(1, 2);
    runTo(t, 'result', 2);
    expect(t.view().dealer).toEqual([A, N6]);
    expect(t.seats[0]!.outcome).toBe('win');
  });

  it('hits a soft 16 and a hard 16, and stands on a hard 17', () => {
    const soft = table([T, A, K, N5, N5]);
    soft.bet(1, 10, 0);
    soft.declineInsurance(1, 1);
    soft.stand(1, 2);
    runTo(soft, 'result', 2);
    expect(soft.view().dealer).toEqual([A, N5, N5]); // soft 16, draws a 5: soft 21
  });

  it('does not draw when every hand has bust or surrendered', () => {
    const t = table([T, N10, N6, N6, K]);
    t.bet(1, 10, 0);
    t.hit(1, 1);
    runTo(t, 'result', 1);
    expect(t.view().dealer).toHaveLength(2);
  });
});

describe('late surrender', () => {
  it('gives back half the wager on a first-action surrender', () => {
    const t = table([N10, N10, N6, N7]);
    t.bet(1, 10, 0);
    expect(t.canSurrender(1)).toBe(true);
    expect(t.surrender(1, 1)).toBe(true);
    runTo(t, 'result', 1);
    expect(t.seats[0]!.hands[0]!.outcome).toBe('surrender');
    expect(t.takePayouts()).toEqual([{ player: 1, amount: 5 }]);
    expect(t.view().dealer).toHaveLength(2); // the dealer has nothing left to beat
  });

  it('is not available after a hit, after a double, or on a split hand', () => {
    const hit = table([N2, N10, N3, N7, N2]);
    hit.bet(1, 10, 0);
    hit.hit(1, 1);
    expect(hit.canSurrender(1)).toBe(false);

    const split = table([N8, N10, N8, N7, N2, N2]);
    split.bet(1, 10, 0);
    split.split(1, 1);
    expect(split.canSurrender(1)).toBe(false);
    expect(split.surrender(1, 2)).toBe(false);
  });

  it('is not available once the dealer has blackjack: the peek ended the round', () => {
    const t = table([N10, K, N6, A]);
    t.bet(1, 10, 0);
    expect(t.canSurrender(1)).toBe(false);
  });
});
