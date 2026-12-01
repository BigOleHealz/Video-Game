import { unset } from './shape';
import type { InputCommand } from './input';
import { Buttons, type PlayerState } from './movement';

/**
 * Crouching and going prone. C toggles a crouch and Z toggles prone (the touch CROUCH and PRONE buttons do the same).
 * Low bodies move slower and are harder to hit (combat.ts hit shapes) and aim from lower down. Getting down onto the
 * belly and back up takes a moment in which the body can't move or shoot, so dropping prone isn't a free dodge.
 * Jumping or sprinting off from a crouch stands you up instead. Anything that isn't plain walking (a car, a ride,
 * swimming, a jump, a fall, a knockdown) stands you back up.
 */
export const Stance = { Stand: 0, Crouch: 1, Prone: 2 } as const;

/** Top speeds (m/s): a crouch-walk (Alt slows it further) and a crawl on the belly, about as fast as people manage. */
export const CROUCH_SPEED = 1.3;
export const CROUCH_WALK_SPEED = 0.7;
export const PRONE_SPEED = 0.5;

/** Ticks (30 Hz) getting down onto the belly and back up off it: no moving or firing meanwhile. A crouch is instant. */
export const PRONE_DOWN_TICKS = 18;
export const PRONE_UP_TICKS = 15;

/** Height of the aim (the camera's pivot and where shots leave from) above the feet, by stance. */
export const AIM_HEIGHTS = [1.5, 0.9, 0.35] as const;

/** How tall the body is (m, feet to the top), by stance: a crouch ducks under a jet's wing, prone under its belly. */
export const BODY_HEIGHTS = [1.8, 1.2, 0.6] as const;

export const stanceOf = (p: Pick<PlayerState, 'stance'>): number => p.stance ?? Stance.Stand;
/** Still getting down onto the belly or back up off it: can't move or shoot. */
export const stanceBusy = (p: Pick<PlayerState, 'stanceTicks'>): boolean => (p.stanceTicks ?? 0) > 0;
export const aimHeight = (p: Pick<PlayerState, 'stance'>): number => AIM_HEIGHTS[stanceOf(p)] ?? AIM_HEIGHTS[0];
export const bodyHeight = (p: Pick<PlayerState, 'stance'>): number => BODY_HEIGHTS[stanceOf(p)] ?? BODY_HEIGHTS[0];

/** Back on their feet at once (got into a car, started swimming, knocked down...). */
export function clearStance(p: PlayerState): void {
  unset(p, 'stance');
  unset(p, 'stanceTicks');
}

function setStance(p: PlayerState, next: number): void {
  const was = stanceOf(p);
  if (next === was) return;
  // Onto the belly or up off it takes a moment; between standing and a crouch is instant.
  const ticks = next === Stance.Prone ? PRONE_DOWN_TICKS : was === Stance.Prone ? PRONE_UP_TICKS : 0;
  if (next === Stance.Stand) unset(p, 'stance');
  else p.stance = next;
  if (ticks) p.stanceTicks = ticks;
  else unset(p, 'stanceTicks');
}

/**
 * One tick of stance for someone walking on their feet: counts down a stance change, then takes the C and Z presses,
 * and a jump or a sprint off from a crouch. Returns the buttons the rest of the step should see (a jump that stood
 * someone up isn't also a jump) and the top speed for this tick: undefined for the usual gaits, 0 while busy.
 */
export function stepStance(p: PlayerState, input: InputCommand): { buttons: number; speed: number | undefined } {
  let buttons = input.buttons;
  if (p.stanceTicks) {
    p.stanceTicks--;
    if (!p.stanceTicks) unset(p, 'stanceTicks');
  }
  if (!stanceBusy(p)) {
    const stance = stanceOf(p);
    const moving = input.moveX !== 0 || input.moveZ !== 0;
    if (buttons & Buttons.Prone) setStance(p, stance === Stance.Prone ? Stance.Stand : Stance.Prone);
    else if (buttons & Buttons.Crouch) setStance(p, stance === Stance.Crouch ? Stance.Stand : Stance.Crouch);
    else if (stance !== Stance.Stand && buttons & Buttons.Jump) setStance(p, stance === Stance.Prone ? Stance.Crouch : Stance.Stand);
    else if (stance === Stance.Crouch && buttons & Buttons.Sprint && moving) setStance(p, Stance.Stand);
    if (stance !== Stance.Stand) buttons &= ~Buttons.Jump;
  }
  const stance = stanceOf(p);
  if (stance === Stance.Stand && !stanceBusy(p)) return { buttons, speed: undefined };
  buttons &= ~(Buttons.Jump | Buttons.Sprint);
  if (stanceBusy(p)) return { buttons, speed: 0 };
  return { buttons, speed: stance === Stance.Prone ? PRONE_SPEED : buttons & Buttons.Walk ? CROUCH_WALK_SPEED : CROUCH_SPEED };
}
