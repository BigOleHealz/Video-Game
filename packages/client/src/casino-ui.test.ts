import { describe, expect, it } from 'vitest';
import { BLACKJACK_SEATS, CASINO_DOOR, CASINO_EXIT_PAD, ROULETTE_TABLE, SLOT_MACHINES } from '@game/shared';
import { casinoPrompt, legalMoves, money } from './casino-ui';

const free = [false, false, false, false];

describe('casinoPrompt', () => {
  it('needs no prompt at the street door: it opens as you walk in', () => {
    expect(casinoPrompt({ x: CASINO_DOOR.x, z: CASINO_DOOR.z, inside: false, seated: false, taken: free, touch: false })).toBeNull();
    expect(casinoPrompt({ x: CASINO_DOOR.x, z: CASINO_DOOR.z, inside: false, seated: false, taken: free, touch: true })).toBeNull();
  });

  it('offers a free seat, not a taken one, and nothing once seated', () => {
    const seat = BLACKJACK_SEATS[2]!;
    const at = { x: seat.x, z: seat.z, inside: true, seated: false, touch: false };
    expect(casinoPrompt({ ...at, taken: free })).toBe('Press E to sit at the blackjack table');
    expect(casinoPrompt({ ...at, taken: [true, true, true, true] })).toBeNull();
    expect(casinoPrompt({ ...at, taken: free, seated: true })).toBeNull();
  });

  it('needs no prompt at the exit: the doorway opens as you walk out', () => {
    expect(casinoPrompt({ x: CASINO_EXIT_PAD.x, z: CASINO_EXIT_PAD.z, inside: true, seated: false, taken: free, touch: false })).toBeNull();
  });

  it('offers the slots at a machine and nowhere else on the floor', () => {
    const front = SLOT_MACHINES[0]!.front;
    expect(casinoPrompt({ x: front.x, z: front.z, inside: true, seated: false, taken: free, touch: false })).toBe('Pick a stake to spin the slots');
    expect(casinoPrompt({ x: front.x, z: front.z + 1.7, inside: true, seated: false, taken: free, touch: false })).toBeNull();
  });

  it('offers to play roulette beside the roulette table, not across the room, and goes quiet once playing', () => {
    const near = { x: ROULETTE_TABLE.x, z: ROULETTE_TABLE.z + ROULETTE_TABLE.hz + 1, inside: true, seated: false, taken: free, touch: false };
    expect(casinoPrompt(near)).toBe('Press E to play roulette');
    expect(casinoPrompt({ ...near, touch: true })).toBe('Tap ENTER to play roulette');
    expect(casinoPrompt({ ...near, atWheel: true })).toBeNull();
    expect(casinoPrompt({ ...near, z: near.z - 8 })).toBeNull();
  });

  it('calls the salon\'s machines high limit', () => {
    const front = SLOT_MACHINES.find((m) => m.salon)!.front;
    expect(casinoPrompt({ x: front.x, z: front.z, inside: true, seated: false, taken: free, touch: false })).toBe('High-limit slots: pick a stake');
  });
});

describe('legalMoves: the buttons a seat gets', () => {
  const hand = (cards: number[], over: object = {}) => ({ bet: 10, state: 'playing' as const, outcome: 'none' as const, payout: 0, doubled: false, cards, ...over });
  const seat = (hands: ReturnType<typeof hand>[], over: object = {}) => ({ player: 5, bet: 10, state: 'playing' as const, outcome: 'none' as const, payout: 0, insurance: 0, insuranceOpen: false, hands, ...over });
  const A = 0, T = 9, K = 12, N6 = 5, N8 = 7;
  const turn = { phase: 'playing' as const, active: 1, activeHand: 0 };

  it('gives hit, stand and double on a first two cards, with no split on a mixed hand', () => {
    expect(legalMoves(turn, 1, seat([hand([T, N6])]))).toMatchObject({ turn: true, hit: true, double: true, split: false, surrender: true });
  });

  it('offers a split only on a pair, any two ten-value cards included, and not at four hands', () => {
    expect(legalMoves(turn, 1, seat([hand([N8, N8 + 13])])).split).toBe(true);
    expect(legalMoves(turn, 1, seat([hand([K, T])])).split).toBe(true);
    expect(legalMoves(turn, 1, seat([hand([A, K])])).split).toBe(false);
    const four = seat([hand([N8, N8]), hand([N6]), hand([N6]), hand([N6])]);
    expect(legalMoves(turn, 1, four).split).toBe(false);
  });

  it('takes double and surrender away after a hit, and surrender after a split', () => {
    expect(legalMoves(turn, 1, seat([hand([N6, N6, N6])]))).toMatchObject({ hit: true, double: false, split: false, surrender: false });
    expect(legalMoves(turn, 1, seat([hand([N8, N6]), hand([N8])]))).toMatchObject({ double: true, surrender: false });
  });

  it('gives nothing out of turn, between hands or on a hand that has finished', () => {
    expect(legalMoves(turn, 0, seat([hand([T, N6])])).turn).toBe(false);
    expect(legalMoves({ ...turn, activeHand: 1 }, 1, seat([hand([T, N6])])).turn).toBe(false);
    expect(legalMoves(turn, 1, seat([hand([T, N6], { state: 'stand' })])).turn).toBe(false);
    expect(legalMoves({ ...turn, phase: 'dealer' }, 1, seat([hand([T, N6])])).turn).toBe(false);
  });

  it('offers insurance for half the wager, or even money on a blackjack, only while it is open', () => {
    const ask = { phase: 'insurance' as const, active: -1, activeHand: 0 };
    expect(legalMoves(ask, 1, seat([hand([T, N6])], { bet: 20, insuranceOpen: true }))).toMatchObject({ insurance: 10, evenMoney: false, turn: false });
    expect(legalMoves(ask, 1, seat([hand([A, K], { state: 'blackjack' })], { insuranceOpen: true }))).toMatchObject({ insurance: 5, evenMoney: true });
    expect(legalMoves(ask, 1, seat([hand([T, N6])], { insuranceOpen: false })).insurance).toBe(0);
  });
});

describe('money', () => {
  it('formats dollars the way the HUD does, with thousands separators', () => {
    expect(money(50000)).toBe('$50,000');
    expect(money(0)).toBe('$0');
    expect(money(1234567)).toBe('$1,234,567');
  });
});
