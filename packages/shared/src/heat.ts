/**
 * Police heat, ported from the old game's wanted rules: crimes add heat, heat thresholds give
 * stars, officers come while the police have recent contact, and a star drops after a stretch
 * with no contact. Per player, and optional: a player can switch it off.
 */

/** Heat at which each star starts (1 to 5 stars). */
export const HEAT_THRESHOLDS = [1, 3, 6, 10, 15] as const;
export const MAX_STARS = HEAT_THRESHOLDS.length;
export const MAX_HEAT = 15;

/** What each crime adds. */
export const HEAT_POINTS = {
  /** Taking a car someone else was driving. */
  theft: 1,
  /** Shooting in the street, phoned in by a witness. */
  shooting: 1,
  /** Killing a person (pedestrian or player). */
  defeat: 2,
  /** Blowing up a vehicle. */
  wreck: 2,
  /** Killing a police officer. */
  officer: 3,
  /** Robbing the bank. */
  bank: 6,
  /** Holding up a shop's till. */
  robbery: 2,
  /** Cracking an estate's safe (the silent alarm reports it). */
  burglary: 3,
  /** Blowing or ramming a hole in a building (owner's rule: about like wrecking a car). */
  demolition: 2,
  /** Bringing a building's floors down (owner's rule: about like a bank job). */
  collapse: 6,
  /** Attacking the cash truck (the first shot, ram or blast on it): two stars at once. */
  truckHit: 3,
  /** Blowing the cash truck's doors: on top of the attack, four stars (roadblocks). */
  truckBreach: 7,
  /** A warship's shell landing ashore (warship-guns.ts): four stars at once, whatever the heat was. */
  navalStrike: 10,
} as const;
export type Crime = keyof typeof HEAT_POINTS;

/** Contact this recent (ticks) means the police are in pursuit; older is a search. */
export const PURSUIT_TICKS = 45;
/** No contact for this long (ticks) drops a star. */
export const ESCAPE_TICKS = 300;
/** Officers dispatched at once per star level, and in the whole city. */
export const officersFor = (stars: number): number => (stars >= 5 ? 5 : stars >= 4 ? 3 : stars >= 2 ? 2 : stars >= 1 ? 1 : 0);
export const MAX_OFFICERS = 8;
/** Ticks between dispatches for one suspect. */
export const DISPATCH_TICKS = 60;
/** An officer looks for their suspect this often (ticks), this far (metres). */
export const SENSE_TICKS = 9;
export const SIGHT_RANGE = 28;
/** Officers open fire within this range, first after this delay, then on a cooldown that shortens with stars. */
export const OFFICER_FIRE_RANGE = 18;
export const OFFICER_FIRST_SHOT_TICKS = 65;
export const officerShotCooldown = (stars: number): number => Math.max(35, 90 - 10 * stars);
export const officerShotDamage = (stars: number): number => 2 + stars;
export const OFFICER_HEALTH = 100;
/** At five stars the response is armoured (body armour and a heavier load-out): this much more health. */
export const ARMOURED_HEALTH_FACTOR = 1.5;
/** A downed officer is cleared after this long. */
export const OFFICER_BODY_TICKS = 20 * 30;
/** Officer ids, clear of players, traffic and pedestrians. */
export const OFFICER_ID_BASE = 0xf000;
export const OFFICER_WALK_SPEED = 1.5;
export const OFFICER_RUN_SPEED = 5;

export const starsFor = (heat: number): number => HEAT_THRESHOLDS.reduce((n, start) => n + (heat >= start ? 1 : 0), 0);

/** What a player sees on their HUD. */
export type HeatPhase = 'off' | 'clear' | 'pursuit' | 'search';
export interface WantedView {
  stars: number;
  phase: HeatPhase;
  /** Seconds until a star drops if the police don't find you again. */
  escape: number;
}

export const WANTED_OFF: WantedView = { stars: 0, phase: 'off', escape: 0 };

export function wantedView(enabled: boolean, heat: number, ticksSinceContact: number): WantedView {
  if (!enabled) return WANTED_OFF;
  const stars = starsFor(heat);
  if (!stars) return { stars: 0, phase: 'clear', escape: 0 };
  return { stars, phase: ticksSinceContact < PURSUIT_TICKS ? 'pursuit' : 'search', escape: Math.max(0, Math.ceil((ESCAPE_TICKS - ticksSinceContact) / 30)) };
}

/** Heat after a crime: points add up to the five-star cap. */
export const addHeat = (heat: number, crime: Crime): number => Math.min(MAX_HEAT, heat + HEAT_POINTS[crime]);

/** Heat after an escape: down to the start of the star below. */
export const coolHeat = (heat: number): number => {
  const stars = starsFor(heat);
  return stars > 1 ? HEAT_THRESHOLDS[stars - 2]! : 0;
};
