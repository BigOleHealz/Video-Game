/**
 * How hard an airboat's engine and fan are working (#1074): 0 at idle, 1 flat out. A real airboat's roar and prop wash
 * follow the throttle, not the speed: they rise as soon as the fan loads (a pivot on the spot at full throttle is full
 * roar) and drop as soon as it's cut (she coasts on near silent). The engine sound (audio/engines.ts), the fan's spin
 * (airboat-parts.ts) and its mist and marsh spray (fx.fanWash, fx.marshSpray) all run off this one load.
 *
 * Your own boat's load is your throttle; anyone else's is read off how their boat moves (no throttle is in the snapshot),
 * like a car's engine load (car-voices.ts `loadFromAccel`).
 */
import { AIRBOAT, type BoatSpec } from '@game/shared';

/** How quickly the load follows the throttle (1/s): spooled up in about 0.4 s, down in about 0.5 s. */
export const SPOOL_UP = 7;
export const SPOOL_DOWN = 6;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/**
 * The throttle read off an airboat's motion, for boats whose input we can't see: `accel` along her heading (m/s², smoothed),
 * `speed` (m/s) and `spin` (yaw rate, rad/s).
 * - Speed rising: the fan is pushing (it pulls at full thrust whatever the throttle short of the speed it asks for).
 * - Slowing: off the throttle, coasting on the water's drag (or the small reverse, which sounds much the same).
 * - Holding a pace: she needs the throttle that keeps it there, her share of top speed.
 * - Slow but turning: only the fan's wash on the air rudders turns her when she's barely moving, so the spin reads how
 *   hard the fan is blowing (a pivot on the spot at full throttle reads full).
 */
export function airboatLoadFromMotion(accel: number, speed: number, spin: number, spec: BoatSpec = AIRBOAT): number {
  const pace = clamp01(Math.abs(speed) / spec.ahead);
  const gain = Math.sign(speed || 1) * accel;
  const driven = gain > 0.4 ? Math.max(pace, clamp01(0.35 + gain / 4)) : gain < -1 ? 0 : pace;
  const wash = spec.fan ? spec.rudder * spec.fan * 0.6 : 0;
  const pivot = wash > 0 ? clamp01(Math.abs(spin) / wash) * clamp01(1 - pace / 0.3) : 0;
  return Math.max(driven, pivot);
}

/**
 * One airboat's engine load as heard and seen, eased toward its throttle (the spool). Unmanned, the engine is off (0);
 * manned with the throttle shut it idles (0, which the engine and fan each turn into their idle).
 */
export class AirboatSpool {
  /** 0 idle (or off) .. 1 flat out. */
  load = 0;
  /** Smoothed acceleration along the heading (m/s²), from the speed's change between steps. */
  accel = 0;
  private lastSpeed: number | null = null;

  constructor(private readonly spec: BoatSpec = AIRBOAT) {}

  /** `throttle` is the driver's input (-1..1) when we have it (our own boat); left out, it's read off her motion. */
  step(speed: number, spin: number, manned: boolean, throttle: number | undefined, dt: number): number {
    if (!(dt > 0)) return this.load;
    if (this.lastSpeed !== null && dt < 0.5) this.accel += ((speed - this.lastSpeed) / dt - this.accel) * Math.min(1, dt * 6);
    this.lastSpeed = speed;
    const target = !manned ? 0 : throttle !== undefined ? clamp01(Math.abs(throttle)) : airboatLoadFromMotion(this.accel, speed, spin, this.spec);
    this.load += (target - this.load) * (1 - Math.exp(-dt * (target > this.load ? SPOOL_UP : SPOOL_DOWN)));
    return this.load;
  }
}
