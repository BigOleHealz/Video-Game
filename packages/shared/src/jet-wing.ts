import type { InputCommand } from './input';
import { Buttons, MoveMode, type PlayerState } from './movement';
import { quantVel } from './net/codec';
import { isJetWing, WING, WING_MIN_TICKS, type WingParams } from './wingsuit';

/**
 * The jet wing: a rigid 2 m carbon wing worn on the back with four micro turbines under it, flown by shifting the
 * body (the wingsuit's controls). True to life it can't take off from the ground: it is lit in a free fall, after
 * a jump from an aircraft or a height, and lands under the parachute.
 *
 * Tuned slower than the real thing at the owner's ask (2026-12-03, a third of 180-300 km/h) to suit a small map:
 * about 80 km/h at cruise and 110 km/h flat out in level flight. Fuel lasts long enough to lap the map a few times.
 *
 * X (Buttons.Flare, which only aircraft use otherwise; the touch JET button) in a free fall with room below, or out of a
 * wingsuit glide, lights it: it becomes a wing (`side` WING) carrying fuel (`wingFuel`, which marks it), and it flies on the wingsuit's step (wingsuit.ts flyWing) with the
 * JET_WING_PARAMS coefficients and the turbines' thrust. It is flown like the F-35B (aircraft.ts): W/S open and close the
 * throttle, which stays where it was left; A/D roll (the bank); the mouse's vertical movement is the sprung stick
 * (`InputCommand.stick`: up pulls the nose up, centred holds the path) and C pushes it forward; the mouse's horizontal
 * movement only looks round. Space opens the parachute as from the wingsuit. A load of fuel lasts one flight: landing,
 * swimming or the canopy ends it.
 *
 * Fuel is counted in ticks of cruise, a whole number, so the wearer's prediction burns exactly what the server does.
 */

/**
 * A rigid carbon wing on a pilot, about 2 m² with the body. Lift and drag are scaled for the slow flight the owner
 * asked for (a real jet wing flies at 200 km/h and stalls well above our speeds): about 22 m/s at neutral stick,
 * a lift-to-drag near 7 (it glides at about 3 m/s down with the turbines idle), and a sharper stall than a suit.
 */
export const JET_WING_PARAMS: WingParams = {
  k: 0.03,
  liftSlope: 4.0,
  cl0: 0.15,
  cd0: 0.06,
  induced: 0.08,
  stallAlpha: 0.3,
  stallBlend: 0.1,
  plateCn: 1.2,
  plateCd: 0.05,
  trimAlpha: 0.13,
  pullRange: 0.25,
  diveRange: 0.16,
  maxBank: 1.1,
  yawRate: 0.5,
  pitchRate: 1.5,
  bankRate: 2.2,
  openTicks: 10,
  foldedDrag: 0.6,
  attitudeHold: 1,
};

/** Ticks of cruise in a full load (90 s). Boost burns two a tick, so 45 s flat out. */
export const WING_FUEL_FULL = 90 * 30;
/**
 * The throttle is a whole number of spool steps, 0 (idle) to SPOOL_STEPS (full), so it rides the wire exactly. The
 * turbines move one step a tick toward what's asked: about a second from idle to full, as small turbines spool.
 */
export const SPOOL_STEPS = 30;
/** Steps at cruise (where the turbines are lit) and flat out (W held); S closes them to idle. */
export const CRUISE_THROTTLE = 19;
export const BOOST_THROTTLE = SPOOL_STEPS;
/** Thrust (m/s^2 along the flight path) at full throttle: a climb of about 2 m/s with a little pull, or about 112 km/h level pushed over. Cruise holds about 80 km/h level. */
export const JET_THRUST = 2.2;

/** W or S held past this (of a full push) moves the throttle. */
const THROTTLE_DEADZONE = 0.1;

/**
 * What the pilot asks of the turbines this tick, as the F-35B's throttle: W (forward) opens it to full and S closes it
 * to idle, and with neither held it stays where it was (`current`).
 */
export function throttleWanted(input: Pick<InputCommand, 'moveZ'>, current: number): number {
  if (input.moveZ < -THROTTLE_DEADZONE) return BOOST_THROTTLE;
  if (input.moveZ > THROTTLE_DEADZONE) return 0;
  return current;
}

/**
 * The wing's stick axes from the jet's controls: A/D bank as they do on the F-35B, and the flyer's pitch follows the
 * mouse's sprung stick (up pulls) with C (Dive) pushing it forward, as Space and C add to the F-35B's stick. In the
 * wingsuit's terms `moveZ` is the pull, S being back.
 */
export function jetWingAxes(input: Pick<InputCommand, 'moveX' | 'stick' | 'buttons'>): { moveX: number; moveZ: number } {
  const push = (input.buttons & Buttons.Dive) !== 0 ? 1 : 0;
  return { moveX: input.moveX, moveZ: Math.max(-1, Math.min(1, (input.stick ?? 0) - push)) };
}

/** Whether this input lights the jet wing now: X in a free fall a moment old, or in a wingsuit glide. The room below is the caller's (it needs the physics). */
export function wantsJetWing(p: Pick<PlayerState, 'mode' | 'side' | 'move' | 'wingFuel'>, input: Pick<InputCommand, 'buttons'>): boolean {
  if (p.mode !== MoveMode.Fall || (input.buttons & Buttons.Flare) === 0) return false;
  if (p.side === WING) return p.wingFuel === undefined;
  return !p.side && (p.move ?? 0) >= WING_MIN_TICKS;
}

/** Lights the jet wing: out of a free fall the fall's speed becomes `vy`; out of a wingsuit the glide carries on. A full load, the turbines at cruise. */
export function lightJetWing(p: PlayerState): void {
  if (p.side !== WING) {
    p.vy = quantVel(-(p.move ?? 0) * 9.81 / 30) / 100;
    p.wingPitch = 0;
    p.wingBank = 0;
  }
  p.side = WING;
  p.move = 0;
  p.wingThrottle = CRUISE_THROTTLE;
  p.wingFuel = WING_FUEL_FULL;
}

/** One tick of the turbines before the glide: spool toward what's asked, burn the fuel. Returns the thrust (m/s^2) for flyWing. */
export function stepJets(p: PlayerState, input: Pick<InputCommand, 'moveZ'>): number {
  if (!isJetWing(p)) return 0;
  const fuel = p.wingFuel ?? 0;
  const throttle = spool(p.wingThrottle ?? 0, throttleWanted(input, p.wingThrottle ?? 0), fuel);
  p.wingThrottle = throttle;
  p.wingFuel = burn(fuel, throttle);
  return jetThrust(throttle);
}


/** The throttle after one tick of spooling toward `wanted`; empty tanks spool down to nothing. */
export function spool(throttle: number, wanted: number, fuel: number): number {
  const target = fuel > 0 ? wanted : 0;
  if (throttle < target) return throttle + 1;
  return throttle > target ? throttle - 1 : throttle;
}

/** Fuel left after one tick at this throttle: idle costs nothing, cruise one tick, boost two. */
export function burn(fuel: number, throttle: number): number {
  if (throttle <= 0) return fuel;
  return Math.max(0, fuel - (throttle > CRUISE_THROTTLE ? 2 : 1));
}

/** The throttle as a share of full, 0..1, for thrust, sound and the exhaust. */
export const throttleShare = (throttle: number): number => Math.min(1, Math.max(0, throttle / SPOOL_STEPS));

/** Thrust along the flight path (m/s^2) at a throttle. */
export const jetThrust = (throttle: number): number => JET_THRUST * throttleShare(throttle);

/** Fuel as a share of a full load, for the gauge. */
export const fuelShare = (fuel: number): number => Math.min(1, Math.max(0, fuel / WING_FUEL_FULL));
