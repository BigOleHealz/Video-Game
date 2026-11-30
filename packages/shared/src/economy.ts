/**
 * The cash economy, ported from the old game's wallet rules: every player has a cash wallet
 * starting at $0. Whoever dies drops all their cash in a bag; pedestrians and officers carry a
 * little. Anyone on foot who walks over a bag takes it. Bags lie for three minutes.
 */

/** Cash a new player starts with: $0, as in the old game. Tests and the e2e server pass their own. */
export const STARTING_CASH = 0;
/** A bag lies this long (ticks) before it's gone. */
export const DROP_LIFETIME_TICKS = 3 * 60 * 30;
/** Bags in the world at once; the oldest goes when a new one would pass this. */
export const MAX_DROPS = 160;
/** Walk within this of a bag (metres, on foot) to take it. */
export const PICKUP_RADIUS = 1.22;
/** And within this height of it. */
export const PICKUP_HEIGHT = 1.35;
/** What a pedestrian or officer carries: this much plus up to NPC_CASH_SPREAD more. */
export const NPC_CASH_MIN = 12;
export const NPC_CASH_SPREAD = 25;
/** Each client is sent the bags within this distance of them, the nearest first, at most this many. */
export const DROP_VIEW_RADIUS = 60;
export const MAX_DROPS_PER_SNAPSHOT = 32;

/** A bag of cash on the ground, as clients see it (the amount stays on the server). */
export interface CashDrop {
  id: number;
  x: number;
  y: number;
  z: number;
}
