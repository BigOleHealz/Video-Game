/**
 * Safe cracking at the estates. Designed here (the old game had no safes): press Use at the safe to start
 * working its dial and keep still; the dial turns while you stand within reach and barely move. Walking away
 * pauses it, pressing Use again stops, and getting hurt, leaving the study or dying loses the work. One
 * cracker per safe. Part way through, the house's silent alarm reaches the police (heat goes to the cracker),
 * so they're waiting at the front door when you come out. An opened safe pays its cash straight into the
 * cracker's wallet (which they drop if they die), then stays empty until it is restocked.
 */

export type SafePhase = 'ready' | 'cracking' | 'empty';
export const SAFE_PHASES: readonly SafePhase[] = ['ready', 'cracking', 'empty'];

/** Seconds an emptied safe takes to be restocked. */
export const SAFE_RESTOCK_SECONDS = 480;
/** Share of the dial work at which the silent alarm goes off. */
export const SAFE_ALARM_AT = 0.6;
/** Speed (m/s) above which the cracker counts as moving: the dial doesn't turn. */
export const SAFE_STILL_SPEED = 0.35;
/** Progress is sent in steps of 1/SAFE_PROGRESS_STEPS, so a crack costs a few messages a second, not 30. */
export const SAFE_PROGRESS_STEPS = 64;

/** Replies to the player who used the safe. */
export const SAFE_NOTICES = ['none', 'started', 'stopped', 'interrupted', 'opened', 'taken', 'empty', 'alarm'] as const;
export type SafeNotice = (typeof SAFE_NOTICES)[number];

export interface SafeView {
  phase: SafePhase;
  /** 0..1 of the dial work done. */
  progress: number;
  /** Player working it, or 0. */
  cracker: number;
  /** The silent alarm has gone off on this crack. */
  alarm: boolean;
  /** Tick it is restocked (when empty), else 0. */
  restockAt: number;
}
