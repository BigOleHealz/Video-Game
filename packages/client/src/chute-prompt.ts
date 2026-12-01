import { CHUTE_MIN_TICKS, FALL_HARM, fallDistance, FLARE_TICKS, isChute, MoveMode, sinkSpeed } from '@game/shared';

/** How far below the feeler looks for the ground to judge a fall (m). Past it, the ground is "far" and so is the sea. */
export const CHUTE_LOOK = 120;
/** Under this much ground below, there's no time left to open one. */
const TOO_LATE = 4;
/** Under canopy and this close to the ground, remind them to flare. */
const FLARE_HEIGHT = 14;

interface Faller {
  mode?: number;
  side?: number;
  move?: number;
}

/** Whether this snapshot or predicted state is under an open canopy. */
export const underCanopy = (p: Faller): boolean => isChute(p);
/** Flaring: sinking at (or near) the flared rate. */
export const flared = (p: Faller): boolean => isChute(p) && (p.move ?? 99) <= FLARE_TICKS + 1;

/**
 * The line to show someone in the air: how to open the parachute when the drop would hurt, how to flare under it.
 * `clearance` is the ground below them in metres, null when there's none within CHUTE_LOOK (the sea, a long way
 * down). Pure, for tests.
 */
export function chutePrompt(p: Faller, clearance: number | null, touch: boolean): string | null {
  // Under canopy: a hint to flare near the ground (there's no held button on a phone; the 4.9 m/s sink lands soft anyway).
  if (isChute(p)) return !touch && clearance !== null && clearance < FLARE_HEIGHT ? 'Hold Space to flare' : null;
  if (p.mode !== MoveMode.Fall || (p.move ?? 0) < CHUTE_MIN_TICKS) return null;
  // What a fall from here would be: what they've dropped so far plus what's left to the ground.
  if (clearance !== null && (clearance < TOO_LATE || fallDistance(p.move ?? 0) + clearance <= FALL_HARM + 2)) return null;
  // Falling fast with no ground in sight (the sea, or far above it) still wants the offer.
  if (clearance === null && sinkSpeed(p.move ?? 0) < 8) return null;
  return touch ? 'Tap JUMP to open parachute' : 'Press Space to open parachute';
}
