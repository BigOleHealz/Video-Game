/**
 * The bay's long, gentle swell: a few sine trains that lift the water surface (on tiers with a
 * tessellated surface) and tilt its normals on every tier. The bay is sheltered, so heights stay
 * around a hand's width. Short chop comes from the baked spectrum (spectrum.ts) instead.
 *
 * The GPU builds its displacement from these same numbers, and heightAt() evaluates it on the CPU,
 * so floating things and swimming can match the drawn surface when they arrive (they would move
 * this into shared then, since the simulation must not depend on the client).
 */

export interface Swell {
  /** Metres from crest to crest. */
  length: number;
  /** Metres from rest to crest. */
  amplitude: number;
  /** Direction of travel, radians (0 = +x). */
  angle: number;
  /** Phase offset, radians. */
  phase: number;
}

const GRAVITY = 9.81;

export const SWELLS: readonly Swell[] = [
  { length: 23, amplitude: 0.07, angle: 2.2, phase: 0 },
  { length: 14.5, amplitude: 0.045, angle: 2.75, phase: 1.7 },
  { length: 9.2, amplitude: 0.03, angle: 1.65, phase: 4.1 },
  { length: 6.1, amplitude: 0.018, angle: 2.4, phase: 2.6 },
];

/** Wave number and deep-water angular frequency of a swell. */
export function swellTerms(s: Swell): { k: number; omega: number; dx: number; dz: number } {
  const k = (2 * Math.PI) / s.length;
  return { k, omega: Math.sqrt(GRAVITY * k), dx: Math.cos(s.angle), dz: Math.sin(s.angle) };
}

/** Height of the surface above rest at (x, z) and time t (seconds). */
export function heightAt(x: number, z: number, t: number, swells: readonly Swell[] = SWELLS): number {
  let h = 0;
  for (const s of swells) {
    const { k, omega, dx, dz } = swellTerms(s);
    h += s.amplitude * Math.sin(k * (x * dx + z * dz) - omega * t + s.phase);
  }
  return h;
}

/** The highest the surface can rise (all crests together). */
export function maxSwellHeight(swells: readonly Swell[] = SWELLS): number {
  return swells.reduce((sum, s) => sum + s.amplitude, 0);
}
