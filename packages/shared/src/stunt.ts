/**
 * Stunt jump scoring (the rules; the server's `Stunts` watches the cars). Pure, so the pay is tested without a room.
 *
 * A clean jump is leaving a stunt ramp's lip, flying at least the ramp's minimum distance and landing on the wheels
 * without a crash. It pays $100 at the minimum and a little more for every metre past it, to a cap; landing inside the
 * ramp's landing circle (the bullseye) adds a quarter. A ramp pays in full the first time each player does it in a
 * room's session; after that it pays a quarter. Doing every ramp pays a one-off bonus.
 */

export const STUNT_CASH_BASE = 100;
export const STUNT_CASH_PER_METRE = 8;
export const STUNT_CASH_CAP = 500;
export const STUNT_BULLSEYE_BONUS = 0.25;
export const STUNT_REPEAT_SHARE = 0.25;
/** Paid once, on the jump that completes every ramp. */
export const STUNT_ALL_BONUS = 2000;

/** How a jump ended. Only Clean pays. */
export const StuntResult = { Clean: 0, Crashed: 1, Short: 2, Abandoned: 3 } as const;
export type StuntResultCode = (typeof StuntResult)[keyof typeof StuntResult];
export const STUNT_RESULT_COUNT = 4;

/** A jump has to be in the air at least this long (ticks) to be judged: a bump over the lip is not a jump. */
export const STUNT_MIN_AIR_TICKS = 6;
/** A jump that hasn't come down by now (ticks) is dropped: a car that fell in the bay, or got stuck. */
export const STUNT_MAX_AIR_TICKS = 30 * 8;
/** Health lost from a landing that makes it a crash, as a share of full health. */
export const STUNT_CRASH_SHARE = 0.05;
/** A car landing rolled past this (rad) did not land on its wheels. */
export const STUNT_ROLL_LIMIT = 0.9;

/** What a clean landing `distance` metres past the lip pays, before the first-time and bullseye adjustments (whole dollars). */
export function stuntBase(distance: number, minDistance: number): number {
  return Math.min(STUNT_CASH_CAP, Math.round(STUNT_CASH_BASE + Math.max(0, distance - minDistance) * STUNT_CASH_PER_METRE));
}

/** The cash a clean jump pays (whole dollars). */
export function stuntCash(distance: number, minDistance: number, bullseye: boolean, first: boolean): number {
  const base = stuntBase(distance, minDistance) * (bullseye ? 1 + STUNT_BULLSEYE_BONUS : 1) * (first ? 1 : STUNT_REPEAT_SHARE);
  return Math.round(base);
}
