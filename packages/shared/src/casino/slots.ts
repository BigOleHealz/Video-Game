import { CASINO_PARTITION, CASINO_ROOM, SLOT_ISLANDS } from './geometry';

/** Reel symbols, by index. */
export const SLOT_SYMBOLS = ['cherry', 'lemon', 'bell', 'bar', 'seven', 'diamond'] as const;
export type SlotSymbol = (typeof SLOT_SYMBOLS)[number];
/** How many of 24 stops on each reel show each symbol. Cherries are common, a diamond is one stop in 24. */
export const SLOT_WEIGHTS: readonly number[] = [8, 6, 4, 3, 2, 1];
const TOTAL_STOPS = SLOT_WEIGHTS.reduce((n, w) => n + w, 0);

/** What a wager of $10, $20 or $50 can be. */
export const SLOT_STAKES: readonly number[] = [10, 20, 50];
/** What a wager at a high-limit salon machine can be. The reels and payouts are the same, so the return is too. */
export const SLOT_SALON_STAKES: readonly number[] = [100, 250, 500];
/** Three of a kind pays this many times the stake (stake included), by symbol. */
export const SLOT_TRIPLES: readonly number[] = [5, 10, 20, 50, 100, 500];
/** Exactly two cherries pay this many times the stake. */
export const SLOT_TWO_CHERRIES = 1.5;
/** Ticks between spins for one player (the reels take a moment to stop). */
export const SLOT_COOLDOWN_TICKS = 45;
/** How close you must stand to a machine's front to play it. */
export const SLOT_REACH = 1.5;

export type Reels = readonly [number, number, number];

/** One reel's stop, from a uniform [0, 1). */
export function reelStop(roll: number): number {
  let at = Math.floor(roll * TOTAL_STOPS);
  for (let i = 0; i < SLOT_WEIGHTS.length; i++) {
    at -= SLOT_WEIGHTS[i]!;
    if (at < 0) return i;
  }
  return SLOT_WEIGHTS.length - 1;
}

export const spinReels = (random: () => number): Reels => [reelStop(random()), reelStop(random()), reelStop(random())];

/** Cash returned for a spin (0 for a loss). */
export function slotPayout(reels: Reels, stake: number): number {
  const [a, b, c] = reels;
  if (a === b && b === c) return stake * SLOT_TRIPLES[a]!;
  const cherries = reels.filter((r) => r === 0).length;
  return cherries === 2 ? Math.round(stake * SLOT_TWO_CHERRIES) : 0;
}

/** Expected return per dollar staked, worked out exactly. */
export function slotReturnToPlayer(): number {
  let total = 0;
  for (let a = 0; a < SLOT_WEIGHTS.length; a++) {
    for (let b = 0; b < SLOT_WEIGHTS.length; b++) {
      for (let c = 0; c < SLOT_WEIGHTS.length; c++) {
        const p = (SLOT_WEIGHTS[a]! * SLOT_WEIGHTS[b]! * SLOT_WEIGHTS[c]!) / TOTAL_STOPS ** 3;
        total += (p * slotPayout([a, b, c], 10)) / 10;
      }
    }
  }
  return total;
}

export interface SlotMachine {
  x: number;
  z: number;
  /** Which way its screen faces along Z. */
  facing: 1 | -1;
  /** Where a player stands to play it. */
  front: { x: number; z: number };
  /** A high-limit machine: it takes the salon stakes instead of the floor's. */
  salon: boolean;
}

/** The stakes a machine takes. */
export const slotStakesFor = (salon: boolean): readonly number[] => (salon ? SLOT_SALON_STAKES : SLOT_STAKES);

/** The high-limit salon: how many machines, and where the first one stands (they sit 2 m apart). */
export const SALON_COUNT = 4;
export const SALON_X0 = -57.5;

/** A bank of six along the gaming floor's north wall, and five a side on each of the two islands. */
export const SLOT_MACHINES: readonly SlotMachine[] = (() => {
  const out: SlotMachine[] = [];
  const north = CASINO_ROOM.z - CASINO_ROOM.hz;
  const add = (x: number, z: number, facing: 1 | -1, salon = false): void => {
    out.push({ x, z, facing, front: { x, z: z + facing * 0.95 }, salon });
  };
  for (let i = 0; i < 6; i++) add(CASINO_ROOM.x - 9 + i * 3.4, north + 0.5, 1);
  for (const island of SLOT_ISLANDS) {
    for (let i = 0; i < 5; i++) {
      const x = island.x - island.hx + 0.5 + i * ((island.hx * 2 - 1) / 4);
      add(x, island.z - island.hz + 0.3, -1);
      add(x, island.z + island.hz - 0.3, 1);
    }
  }
  // The high-limit salon: four machines on the gaming floor's south wall, east of the archway, facing north.
  for (let i = 0; i < SALON_COUNT; i++) add(SALON_X0 + i * 2, CASINO_PARTITION.z - 0.6, -1, true);
  return out;
})();

/** The machine whose front is within reach of (x, z), nearest first, or -1. */
export function slotMachineAt(x: number, z: number): number {
  let best = -1;
  let bestDistance = SLOT_REACH;
  SLOT_MACHINES.forEach((m, i) => {
    const d = Math.hypot(x - m.front.x, z - m.front.z);
    if (d <= bestDistance) {
      best = i;
      bestDistance = d;
    }
  });
  return best;
}
