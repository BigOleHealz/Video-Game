/** How far behind the news the first round of a burst is heard (s): room for a snapshot to arrive late without a gap. */
export const BURST_LEAD = 0.09;
/** A stream that has fallen behind (or been scheduled further ahead than this, s) starts again. */
const MAX_AHEAD = 0.3;

/**
 * When a robot dog gun's next round is heard (audio clock, s). Rounds arrive in lumps with each snapshot, so each is laid
 * one `period` after the last instead of when it arrived: an unbroken burst is steady, a new one starts `BURST_LEAD` behind
 * the news, and one that fell behind (a late snapshot) or ran far ahead starts afresh. `next` is the previous slot's end
 * (0 for none); the round's start comes back with the slot after it.
 */
export function robotSlot(next: number, now: number, period: number): { start: number; next: number } {
  const start = next < now + 0.01 || next > now + MAX_AHEAD ? now + BURST_LEAD : next;
  return { start, next: start + period };
}
