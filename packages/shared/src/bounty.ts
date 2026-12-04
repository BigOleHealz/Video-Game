/**
 * Player bounties (docs/PLAN.md "Player bounties"). In a Free Roam room a streak of player kills puts a cash bounty on
 * the killer; it grows while they live, everyone sees where they are, and whoever kills them is paid.
 * Pure numbers: the server's `Bounties` class holds the state.
 */

/** Player kills in a row (since the last death) that put the first bounty on someone. */
export const BOUNTY_STREAK_START = 3;
/** Dollars on the first bounty. */
export const BOUNTY_BASE = 1000;
/** Dollars added for every kill past the first bounty's streak. */
export const BOUNTY_PER_KILL = 500;
/** Dollars added for every full minute the target stays alive with the bounty. */
export const BOUNTY_PER_MINUTE = 100;
/** No bounty is worth more than this. */
export const BOUNTY_CAP = 10000;
/** Humans needed in the room before bounties run (someone has to be able to claim). */
export const BOUNTY_MIN_PLAYERS = 2;
/** The same attacker killing the same victim again within this long (s) doesn't count toward a streak. */
export const BOUNTY_REPEAT_S = 60;
/** A bounty can't be claimed in its first seconds, so a kill that places it and a second one in the same breath don't double-pay. */
export const BOUNTY_CLAIM_DELAY_S = 10;
/** The wire position of the target is in cells this big (m). */
export const BOUNTY_CELL = 4;

/** What a bounty is worth: `streak` player kills so far, alive `seconds` since it was placed. 0 below the starting streak. */
export function bountyAt(streak: number, seconds: number): number {
  if (streak < BOUNTY_STREAK_START) return 0;
  const raw = BOUNTY_BASE + (streak - BOUNTY_STREAK_START) * BOUNTY_PER_KILL + Math.floor(Math.max(0, seconds) / 60) * BOUNTY_PER_MINUTE;
  return Math.min(BOUNTY_CAP, raw);
}
