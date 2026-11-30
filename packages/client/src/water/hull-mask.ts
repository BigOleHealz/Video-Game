/**
 * Keeps the bay out of boats. The water surface is one big sheet, so wherever a hull's deck or
 * cockpit sits below the swell's crest (the Paloma's aft deck is close to the waterline), the
 * water would draw over it and show through. The water shader drops its fragments inside the
 * footprint of the nearest hulls: a rectangle that narrows to the stem over the forward part.
 * This is the CPU twin of that test, for choosing the hulls and for tests.
 */
export interface HullFootprint {
  x: number;
  z: number;
  yaw: number;
  halfLength: number;
  halfWidth: number;
}

/** Hulls the water shader masks at once: the nearest to the camera. */
export const MAX_HULLS = 8;
/** The mask sits this fraction inside the hull's box, so no dry ring shows round the outside. */
export const HULL_INSET = 0.94;
/** The forward part of the hull (fraction of its half-length) over which the beam narrows to the stem. */
export const HULL_BOW = 0.55;

/** Whether the water at (x, z) is inside the hull, and so not drawn. Forward is -Z at yaw 0. */
export function hullCovers(h: HullFootprint, x: number, z: number): boolean {
  const dx = x - h.x;
  const dz = z - h.z;
  const s = Math.sin(h.yaw);
  const c = Math.cos(h.yaw);
  const ahead = -(dx * s + dz * c);
  const right = dx * c - dz * s;
  const hl = h.halfLength * HULL_INSET;
  const beam = h.halfWidth * HULL_INSET * Math.min(1, (hl - ahead) / (HULL_BOW * hl));
  return Math.abs(ahead) < hl && Math.abs(right) < beam;
}

/** The hulls to mask this frame: the nearest `max` to the viewer. */
export function nearestHulls<T extends HullFootprint>(hulls: readonly T[], viewer: { x: number; z: number }, max = MAX_HULLS): T[] {
  if (hulls.length <= max) return [...hulls];
  const d = (h: T) => (h.x - viewer.x) ** 2 + (h.z - viewer.z) ** 2;
  return [...hulls].sort((a, b) => d(a) - d(b)).slice(0, max);
}
