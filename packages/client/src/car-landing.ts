/**
 * Catches a car coming down on its wheels, for the landing's thud, dust and sparks (fx.ts).
 *
 * It reads the simulation's own vertical speed (`vy`, set while the car flies or settles on its springs), never the
 * drawn height from frame to frame. Differencing the height broke over a drawbridge jump: the predicted car moves at
 * the 30 Hz tick while frames come at 60 Hz or more, and each reconcile nudges the height by a hair, so the measured
 * fall speed swung by metres a second from frame to frame. Every swing read as a hard landing, and the car threw
 * sparks, dust and a crash sound again and again in mid-air on its way down (the "explosions" over the bridge).
 *
 * In flight the only force is gravity, so `vy` only ever falls. The first time it climbs back by more than
 * LANDING_RISE, something has pushed the car up: that's the touchdown, and the impact is the fastest it fell.
 */

/** A climb in vertical speed (m/s) between two readings that only contact explains (gravity takes 0.65 m/s a tick). */
export const LANDING_RISE = 1.5;
/**
 * Quiet time after a landing (s). A reconcile around touchdown can say the car was still falling a tick longer than
 * predicted, which reads as a second landing a frame later; a real bounce takes longer than this to fall 5 m/s again.
 */
export const LANDING_QUIET = 0.4;

export class LandingWatch {
  /** Per car: the fastest fall (most negative vy) since it last landed or left the ground, and the last vy read. */
  private cars = new Map<number, { fastest: number; last: number; quiet: number }>();

  constructor(private readonly minImpact: number) {}

  /**
   * Called every frame with the car's simulated vertical speed (undefined on its tyres, which counts as 0). Returns
   * the impact speed (m/s, positive) on the frame it touches down after falling at least `minImpact`, otherwise null.
   * `dt` is the frame's time (s).
   */
  update(id: number, vy: number | undefined, dt: number): number | null {
    const now = vy ?? 0;
    const was = this.cars.get(id);
    if (!was) {
      this.cars.set(id, { fastest: Math.min(0, now), last: now, quiet: 0 });
      return null;
    }
    if (was.quiet > 0) {
      was.quiet -= dt;
      was.last = now;
      return null;
    }
    if (now === was.last) return null;
    was.last = now;
    if (now < was.fastest) {
      was.fastest = now;
      return null;
    }
    if (now - was.fastest < LANDING_RISE) return null;
    const impact = -was.fastest;
    // Disarmed until it falls again: the springs taking the rest of the landing over the next ticks aren't a second one.
    was.fastest = 0;
    if (impact < this.minImpact) return null;
    was.quiet = LANDING_QUIET;
    return impact;
  }

  forget(id: number): void {
    this.cars.delete(id);
  }
}
