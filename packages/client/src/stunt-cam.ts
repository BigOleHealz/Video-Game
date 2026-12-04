import { pastLip, rampFrame, RAMP_WIDTH, type StuntRamp } from '@game/shared';

/** The camera swings out and widens by this much at the top of a jump (share of its distance, and degrees of view). */
export const STUNT_PULL = 0.5;
export const STUNT_FOV = 7;
/** How quickly the pull builds on take-off and eases off after landing (1/s). */
const RISE = 5;
const FALL = 1.6;
/** On the first frame it is airborne a car is at most this far past the lip (m). */
const LEAVE_REACH = 4.5;

/**
 * Whether the local car is in the air off a stunt ramp: the frame it leaves the ground within reach of a lip starts it,
 * landing ends it. Client-only (the server judges the jump itself); it drives the camera, not the score.
 */
export class StuntFlight {
  active = false;

  /** `vy` is the car's vertical speed (undefined on the ground); pass `null` for the car when the player is not in one. */
  update(ramps: readonly StuntRamp[], car: { x: number; z: number; vy?: number } | null): boolean {
    if (!car || car.vy === undefined) {
      this.active = false;
      return false;
    }
    if (!this.active) {
      this.active = ramps.some((r) => {
        const past = pastLip(r, car.x, car.z);
        return Math.abs(rampFrame(r, car.x, car.z).t) <= RAMP_WIDTH / 2 + 1 && past >= -0.5 && past <= LEAVE_REACH;
      });
    }
    return this.active;
  }
}

/** The camera's stunt flourish: 0 normally, easing to 1 in flight and back to 0 after. */
export class StuntCam {
  k = 0;

  update(flying: boolean, dt: number): number {
    const rate = flying ? RISE : FALL;
    this.k += ((flying ? 1 : 0) - this.k) * (1 - Math.exp(-rate * dt));
    if (this.k < 1e-3) this.k = 0;
    return this.k;
  }

  /** The camera's distance for a base distance. */
  distance(base: number): number {
    return base * (1 + STUNT_PULL * this.k);
  }

  /** The field of view for a base one. */
  fov(base: number): number {
    return base + STUNT_FOV * this.k;
  }
}
