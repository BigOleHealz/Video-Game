/**
 * Things hitting the bay: how big a splash is for what hit it, where a shot crosses the surface, and a budget so a
 * shotgun or a pile of debris can't flood the effect pools. Pure (no Three.js), so the sizing is unit-testable.
 */

/** Anything lighter than this (kg) is a bullet: a small spout and a plop, not a column. */
export const BULLET_MASS = 0.1;

/**
 * The scale of the splash for something of `mass` (kg) landing at `speed` (m/s). 1 is about a car-sized column
 * (Effects.waterColumn); a thrown limb is ~0.2, a person ~0.7, and nothing goes past 1.6.
 */
export function splashSize(mass: number, speed: number): number {
  const s = 0.18 * Math.cbrt(Math.max(0, mass)) * Math.min(1.6, Math.max(0.5, Math.abs(speed) / 6));
  return Math.min(1.6, Math.max(0.12, s));
}

/**
 * Where the line from `from` to `to` meets the water's surface at `level`, going down through it: [x, z] (and how far
 * along it, 0..1), or null if it starts under water or never gets there.
 */
export function surfaceCrossing(from: readonly number[], to: readonly number[], level: number): { x: number; z: number; f: number } | null {
  const y0 = from[1]!;
  const y1 = to[1]!;
  if (y0 <= level || y1 >= level) return null;
  const f = (y0 - level) / (y0 - y1);
  return { x: from[0]! + (to[0]! - from[0]!) * f, z: from[2]! + (to[2]! - from[2]!) * f, f };
}

/** A leaky bucket: `take(cost)` says whether a splash of that cost may be drawn now; it refills at `rate` per second up to `burst`. */
export class SplashBudget {
  private tokens: number;
  constructor(private rate: number, private burst: number) {
    this.tokens = burst;
  }
  refill(dt: number): void {
    this.tokens = Math.min(this.burst, this.tokens + this.rate * dt);
  }
  take(cost: number): boolean {
    if (this.tokens < cost) return false;
    this.tokens -= cost;
    return true;
  }
}

/** About how heavy a knocked prop is (kg), for the size of the splash it makes going into the bay. */
export function propMass(kind: number): number {
  // PropKind: Lounger 0, Umbrella 1, LampPost 2, Hoop 3, VolleyNet 4, Stool 5, ClubTable 6, Sofa 7, Daybed 8, Bin 9, Hydrant 10, Bench 11, Meter 12, CafeTable 13, CafeChair 14, Signal 15, Palm 16, ...
  const heavy: Record<number, number> = { 2: 120, 3: 150, 6: 25, 7: 60, 8: 50, 9: 25, 10: 90, 11: 50, 12: 40, 15: 100, 16: 200, 17: 80, 18: 80, 19: 70, 20: 30, 21: 60 };
  return heavy[kind] ?? 6;
}
