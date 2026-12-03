import { TICK_HZ } from './constants';
import { BAR_FRONT } from './leisure/beach-club';
import { LUCERO_BAR_SERVICE } from './world/club-interior';

/**
 * Drinks at the bar. Walk up to a bar, press E, and the bartender serves you a drink; each one builds drunkenness,
 * which fades over a few minutes, and past the cap you pass out. One module serves every bar (the Beach Club's and
 * Club Lucero's today, the casino's later): a bar is a service zone on its guest side and a counter spot where the
 * glass is put down.
 *
 * The server owns the level (server/drinks.ts) and sends it in the snapshot, so everyone sees the sway. The effects
 * on the drinker's own controls are the client's (client/drunk-fx.ts): it bends the input it sends, so prediction and
 * the server replay the same bent input and nothing rubber-bands.
 */

/**
 * What a drink costs, in dollars. Free for now: players start with $0, so the first rounds are on the house. The server
 * charges this through the economy, so raising it is one number.
 */
export const DRINK_PRICE = 0;
/** Drunkenness a drink adds, out of DRUNK_CAP. */
export const DRINK_POINTS = 18;
/** At this much drunkenness you pass out. */
export const DRUNK_CAP = 100;
/** Drunkenness lost each second: a full 100 clears in about five minutes, a single drink in under a minute. */
export const DRUNK_FADE_PER_SECOND = 0.35;
/** Ticks between one order and the next (the drink takes about this long to drink). */
export const DRINK_GAP_TICKS = 4 * TICK_HZ;
/** Ticks the drinking pose and the glass in hand last after being served. */
export const DRINKING_TICKS = Math.round(3.4 * TICK_HZ);
/** Ticks someone who passed out stays down. */
export const PASS_OUT_TICKS = 8 * TICK_HZ;
/** Drunkenness on waking: still well gone, but on their feet. */
export const WAKE_POINTS = 45;

export interface Bar {
  name: string;
  /** The guest side of the counter where you order (x, z ranges, metres). */
  zone: { x0: number; x1: number; z0: number; z1: number };
  /** Where the glass is set down on the counter. */
  counter: { x: number; y: number; z: number };
}

export const BARS: readonly Bar[] = [
  {
    name: 'Beach Club bar',
    zone: { x0: BAR_FRONT, x1: BAR_FRONT + 2.4, z0: -205.1, z1: -196.5 },
    counter: { x: BAR_FRONT - 0.3, y: 1.08, z: -200.8 },
  },
  {
    name: 'Club Lucero bar',
    ...LUCERO_BAR_SERVICE,
  },
  {
    // Low Tide, the beach bar in Harbor Key's north market hall (venues.ts): the guest side of its counter, which runs
    // along the back wall (walk-in-venues.ts beachBar; drink.test.ts checks it against the plan).
    name: 'Low Tide bar',
    zone: { x0: 10.93, x1: 12.4, z0: -202.9, z1: -192.3 },
    counter: { x: 10.55, y: 1.12, z: -197.6 },
  },
];

/** The bar whose service zone (x, z) is in, or -1. */
export function barAt(x: number, z: number): number {
  return BARS.findIndex((b) => x >= b.zone.x0 && x <= b.zone.x1 && z >= b.zone.z0 && z <= b.zone.z1);
}

/** What the server says back to someone who ordered (index into this list on the wire). */
export const DRINK_NOTICES = ['', 'Cheers.', 'Walk up to the bar.', 'Give it a minute.', 'You need more cash for that.', 'Last one. You’re out.', 'You wake up with a pounding head.'] as const;
export type DrinkNotice = (typeof DRINK_NOTICES)[number];
export const drinkNotice = (text: DrinkNotice): number => DRINK_NOTICES.indexOf(text);

/** Drunkenness as 0..1 (the strength the effects scale by). */
export const drunkStrength = (points: number): number => Math.max(0, Math.min(1, points / DRUNK_CAP));
