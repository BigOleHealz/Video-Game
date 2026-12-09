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
 * `speed` (m/s), `spin` (yaw rate, rad/s) and `spinFall`, how fast that turn is easing (rad/s², smoothed: off the throttle
 * the rudders lose the wash and the turn dies away).
 * - Speed rising: the fan is pushing (it pulls at full thrust whatever the throttle short of the speed it asks for).
 * - Slowing: off the throttle, coasting on the water's drag (or the small reverse, which sounds much the same), unless
 *   she's slowing in a hard turn that isn't easing (her flat hull scrubs speed off flat out too).
 * - Holding a pace: she needs the throttle that keeps it there, her share of top speed.
 * - Turning: her air rudders sit in the fan's wash, so off the throttle she barely turns (a tenth of the bite). How fast
 *   she turns against how fast she'd turn flat out at full helm reads the fan's load: a pivot on the spot, or a hard
 *   turn whose scrub holds her speed down, at full throttle reads full.
 */
export function airboatLoadFromMotion(accel: number, speed: number, spin: number, spinFall = 0, spec: BoatSpec = AIRBOAT): number {
  const v = Math.abs(speed);
  const pace = clamp01(v / spec.ahead);
  const gain = Math.sign(speed || 1) * accel;
  // Her spin flat out at full helm (boat.ts stepBoat's targetSpin with the throttle open), a little under it read as full.
  const flatOut = spec.rudder * (v / (spec.flow + v) + (spec.fan ?? 0) * (1 - pace));
  const turning = flatOut > 0 ? clamp01(Math.abs(spin) / (0.75 * flatOut)) : 0;
  if (gain < -1.2) return spinFall > 0.3 ? 0 : turning;
  const driven = gain > 0.4 ? Math.max(pace, clamp01(0.35 + gain / 4)) : pace;
  return Math.max(driven, turning);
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
  /** How fast her turn is easing (rad/s², smoothed). */
  spinFall = 0;
  private lastSpeed: number | null = null;
  private lastSpin = 0;

  constructor(private readonly spec: BoatSpec = AIRBOAT) {}

  /** `throttle` is the driver's input (-1..1) when we have it (our own boat); left out, it's read off her motion. */
  step(speed: number, spin: number, manned: boolean, throttle: number | undefined, dt: number): number {
    if (!(dt > 0)) return this.load;
    if (this.lastSpeed !== null && dt < 0.5) {
      const k = Math.min(1, dt * 6);
      this.accel += ((speed - this.lastSpeed) / dt - this.accel) * k;
      this.spinFall += ((Math.abs(this.lastSpin) - Math.abs(spin)) / dt - this.spinFall) * k;
    }
    this.lastSpeed = speed;
    this.lastSpin = spin;
    const target = !manned ? 0 : throttle !== undefined ? clamp01(Math.abs(throttle)) : airboatLoadFromMotion(this.accel, speed, spin, this.spinFall, this.spec);
    this.load += (target - this.load) * (1 - Math.exp(-dt * (target > this.load ? SPOOL_UP : SPOOL_DOWN)));
    return this.load;
  }
}
