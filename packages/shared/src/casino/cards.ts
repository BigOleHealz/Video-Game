/** Cards are 0..51: rank = card % 13 (0 ace, 1 two … 12 king), suit = floor(card / 13) (0 spades, 1 hearts, 2 diamonds, 3 clubs). -1 is a face-down card. */
export const HOLE = -1;

export const rankOf = (card: number): number => card % 13;
export const suitOf = (card: number): number => Math.floor(card / 13);
export const isRed = (card: number): boolean => suitOf(card) === 1 || suitOf(card) === 2;

const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['♠', '♥', '♦', '♣'];
export const cardName = (card: number): string => (card < 0 ? '🂠' : `${RANKS[rankOf(card)]}${SUITS[suitOf(card)]}`);

export interface HandValue {
  /** Best total, counting aces as 11 where that doesn't bust. */
  total: number;
  /** An ace is still counted as 11. */
  soft: boolean;
}

/** Face-down cards are ignored, so the dealer's visible total is just the up card. */
export function handValue(cards: readonly number[]): HandValue {
  let total = 0;
  let aces = 0;
  for (const card of cards) {
    if (card < 0) continue;
    const rank = rankOf(card);
    total += rank === 0 ? 11 : Math.min(rank + 1, 10);
    if (rank === 0) aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 };
}

/** A two-card 21. */
export const isNatural = (cards: readonly number[]): boolean => cards.length === 2 && handValue(cards).total === 21;

/** A fresh 52-card deck shuffled with the given source of randomness (Fisher–Yates). The server passes a cryptographic source; tests pass a seeded one. */
export function shuffledDeck(random: () => number): number[] {
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j]!, deck[i]!];
  }
  return deck;
}

/** Decks in the shoe: a six-deck shoe, as on the Strip. */
export const SHOE_DECKS = 6;

/** Cards that count the same for splitting: every ten-value card (10, J, Q, K) matches, an ace only matches an ace. */
export const splitValue = (card: number): number => Math.min(rankOf(card) + 1, 10);

/** A shoe of `decks` decks shuffled together with the given source of randomness. Dealt from the end. */
export function shuffledShoe(random: () => number, decks = SHOE_DECKS): number[] {
  const shoe = Array.from({ length: 52 * decks }, (_, i) => i % 52);
  for (let i = shoe.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shoe[i], shoe[j]] = [shoe[j]!, shoe[i]!];
  }
  return shoe;
}
