/**
 * The Beach Club's playlist as a pure function of the world clock, so every player in a room hears the same song at
 * the same second without the server sending anything: the clock picks the round, the round picks a seeded shuffle,
 * and the offset into the round picks the song and the second within it.
 */

export interface ClubSlot {
  /** Index into the track list. */
  track: number;
  /** Seconds into that track. */
  offset: number;
  /** Seconds until that track ends. */
  remaining: number;
}

/** Seeded Fisher-Yates over 0..count-1 that never opens with `avoidFirst` (the last song of the round before). */
export function clubOrder(count: number, round: number, avoidFirst = -1): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  let s = (Math.imul(round + 1, 2654435761) ^ 0x9e3779b9) >>> 0 || 1;
  for (let i = count - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  if (count > 1 && order[0] === avoidFirst) [order[0], order[1]] = [order[1]!, order[0]!];
  return order;
}

/** What is playing at `clock` seconds, or null with no usable durations. Rounds are one pass through every track. */
export function clubSlot(clock: number, durations: readonly number[]): ClubSlot | null {
  const count = durations.length;
  if (count === 0 || !durations.every((d) => Number.isFinite(d) && d > 0) || !Number.isFinite(clock)) return null;
  const total = durations.reduce((a, b) => a + b, 0);
  const t = Math.max(0, clock);
  const round = Math.floor(t / total);
  let into = t - round * total;
  const previous = round > 0 ? clubOrder(count, round - 1)[count - 1]! : -1;
  for (const track of clubOrder(count, round, previous)) {
    const length = durations[track]!;
    if (into < length) return { track, offset: into, remaining: length - into };
    into -= length;
  }
  const last = clubOrder(count, round, previous)[count - 1]!;
  return { track: last, offset: durations[last]! - 1e-3, remaining: 1e-3 };
}
