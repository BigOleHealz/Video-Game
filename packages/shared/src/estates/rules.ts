import { DIAL_STEPS } from '../bank/rules';

/**
 * Safe cracking at the estates, the same dial as the bank vault (shared/bank/rules.ts): press Use at the safe to start,
 * turn the dial until it clicks loudest and try that number, DIAL_STEPS numbers in a row. DIAL_MISSES wrong tries trip the
 * house's silent alarm, which reaches the police (heat goes to the cracker), so they're waiting at the front door when
 * you come out. Stepping away from the safe puts the dial down with the numbers found so far kept; getting hurt, knocked
 * down, leaving the house or dying loses them. One cracker per safe. An opened safe pays its cash straight into the
 * cracker's wallet (which they drop if they die), then stays empty until it is restocked. The shipwreck's strongbox
 * (estates/safe-sites.ts) works the same, but has no alarm: its old dial jams instead, losing the numbers found.
 */

export type SafePhase = 'ready' | 'cracking' | 'empty';
export const SAFE_PHASES: readonly SafePhase[] = ['ready', 'cracking', 'empty'];

/** Seconds an emptied safe takes to be restocked. */
export const SAFE_RESTOCK_SECONDS = 480;
/** Numbers in a safe's combination. */
export const SAFE_DIAL_STEPS = DIAL_STEPS;
/** An action with this `item` puts the dial down (the numbers found so far are kept); any smaller number is a number tried. */
export const SAFE_DIAL_STOP = 254;

/** Replies to the player who used the safe. */
export const SAFE_NOTICES = ['none', 'started', 'stopped', 'interrupted', 'opened', 'taken', 'empty', 'alarm', 'missed', 'tumbler', 'jammed'] as const;
export type SafeNotice = (typeof SAFE_NOTICES)[number];

export interface SafeView {
  phase: SafePhase;
  /** Dial numbers found so far, 0 to SAFE_DIAL_STEPS. */
  dial: number;
  /** Player working it, or 0. */
  cracker: number;
  /** The silent alarm has gone off on this crack. */
  alarm: boolean;
  /** Tick it is restocked (when empty), else 0. */
  restockAt: number;
}
