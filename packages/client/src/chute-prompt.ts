import { CHUTE_MIN_TICKS, FALL_HARM, fallDistance, FLARE_TICKS, fuelShare, isChute, isJetWing, isWing, MoveMode, sinkSpeed, WING_MIN_CLEARANCE, WING_MIN_TICKS } from '@game/shared';
import { holdHint, pressHint } from './input-hints';

/** How far below the feeler looks for the ground to judge a fall (m). Past it, the ground is "far" and so is the sea. */
export const CHUTE_LOOK = 120;
/** Under this much ground below, there's no time left to open one. */
const TOO_LATE = 4;
/** Under canopy and this close to the ground, remind them to flare. */
const FLARE_HEIGHT = 14;
/** In a wingsuit this close to the ground (m), the only thing worth saying is the parachute. */
const PULL_HEIGHT = 70;

interface Faller {
  mode?: number;
  side?: number;
  move?: number;
  wingFuel?: number;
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
  if (isChute(p)) return !touch && clearance !== null && clearance < FLARE_HEIGHT ? `${holdHint('jump', touch)} to flare` : null;
  // Flying the jet wing: the fuel left and how to fly it while there's height, then only the parachute.
  if (isJetWing(p)) {
    if (clearance !== null && clearance < TOO_LATE) return null;
    if (clearance !== null && clearance < PULL_HEIGHT * 0.6) return `${pressHint('jump', touch)} to open parachute`;
    const fuel = Math.round(fuelShare(p.wingFuel ?? 0) * 100);
    if (fuel <= 0) return touch ? 'Out of fuel · glide · JUMP for parachute' : 'Out of fuel · glide · Space parachute';
    return touch ? `Fuel ${fuel}% · stick up throttle · drag to pitch · JUMP for parachute` : `Fuel ${fuel}% · W/S throttle · mouse pitch · A/D roll · C nose down · Space parachute`;
  }
  // Flying the wingsuit: how to fly it while there's height, then only the parachute.
  if (isWing(p)) {
    if (clearance !== null && clearance < TOO_LATE) return null;
    if (clearance !== null && clearance < PULL_HEIGHT) return `${pressHint('jump', touch)} to open parachute`;
    return touch ? 'Stick to fly · JUMP for parachute' : 'W dive · S pull up · A/D bank · X jets · Space parachute';
  }
  if (p.mode !== MoveMode.Fall || (p.move ?? 0) < CHUTE_MIN_TICKS) return null;
  // Room below to fly: the wingsuit is offered too.
  if ((p.move ?? 0) >= WING_MIN_TICKS && (clearance === null || clearance > WING_MIN_CLEARANCE + 8)) return touch ? 'Full stick wingsuit · JET jet wing · JUMP parachute' : 'Shift wingsuit · X jet wing · Space parachute';
  // What a fall from here would be: what they've dropped so far plus what's left to the ground.
  if (clearance !== null && (clearance < TOO_LATE || fallDistance(p.move ?? 0) + clearance <= FALL_HARM + 2)) return null;
  // Falling fast with no ground in sight (the sea, or far above it) still wants the offer.
  if (clearance === null && sinkSpeed(p.move ?? 0) < 8) return null;
  return `${pressHint('jump', touch)} to open parachute`;
}
