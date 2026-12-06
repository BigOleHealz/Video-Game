import { isAircraft, isBoat, isCoastalGun, isDestroyer, isHimars, isTank, seatCount, VehicleModel, type VehicleState } from '@game/shared';
import { control, holdHint, pressHint } from './input-hints';

type Craft = Pick<VehicleState, 'id' | 'model' | 'police' | 'driver' | 'occupant'>;

/** How long the shooting hint stays up after getting in (s). */
export const ABOARD_HINT_SECONDS = 6;

/**
 * What Use would do at the vehicle in reach, for someone on foot: take a boat's helm (nobody stops to ask about a
 * parked car; a boat is easy to miss as something you can drive), or ride along in any vehicle a player is driving, with
 * how many seats are left. `taken` is how many passenger seats are filled. `deck`: standing on the destroyer's deck,
 * where Use takes the station nearest (warship-deck.ts). Null when there's nothing to say. Pure.
 */
export function boardPrompt(v: Craft | null, taken: number, touch: boolean, deck = false): string | null {
  if (!v) return null;
  const use = pressHint('use', touch);
  if (deck) return `${use} to take a station`;
  // A Turtle Rocks battery gun (coastal-guns.ts): one gunner, and easy to take for scenery.
  if (isCoastalGun(v)) return v.driver ? null : `${use} to man the gun`;
  if (v.driver) {
    const free = seatCount(v) - 1 - taken;
    if (free <= 0) return null;
    return `${use} to ride along · ${free} ${free === 1 ? 'seat' : 'seats'} free`;
  }
  if (!isBoat(v) || v.occupant) return null;
  return `${use} to ${v.model === VehicleModel.JetSki ? 'ride the jet ski' : v.model === VehicleModel.Airboat ? 'drive the airboat' : v.model === VehicleModel.Sub ? 'pilot the submarine' : v.model === VehicleModel.Destroyer ? 'take the destroyer\'s helm' : 'take the helm'}`;
}

/**
 * For a few seconds after getting in: how to shoot out of it (the handgun out of a window or over a hull's side), and
 * for a passenger how to get out. No window gun in an aircraft (the Black Hawk's door gunners have their own panel),
 * or for a tank's, the HIMARS's or the destroyer's helmsman (they work their own weapons), or with nothing to shoot with. Pure.
 */
export function aboardPrompt(v: Craft, atControls: boolean, armed: boolean, touch: boolean): string | null {
  // At a battery gun: how to fire it and step off.
  if (isCoastalGun(v)) return `${holdHint('fire', touch, 'SHOOT')} to fire · ${pressHint('leave', touch)} to step off`;
  const window = armed && !isAircraft(v) && !(atControls && (isTank(v) || isHimars(v) || isDestroyer(v)));
  const out = atControls ? null : `${control('leave', touch)} to get out`;
  if (!window) return out ? `${pressHint('leave', touch)} to get out` : null;
  // A tap of the right button toggles the aim and holding it aims only while held (input.ts, rightDown/rightUp), for a
  // trackpad that can't hold one button while clicking another. On a phone the SHOOT button aims and fires at once.
  const shoot = touch ? `${holdHint('fire', true, 'SHOOT')} to shoot` : `Tap ${control('aim', false)} to toggle aim (or hold it), ${control('fire', false)} to shoot`;
  return out ? `${shoot} · ${out}` : shoot;
}
