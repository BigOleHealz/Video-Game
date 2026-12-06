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

/** Water deeper than this (m) under the hull still counts as wetting it: a sliver shallower than this is let go. */
export const WET_DEPTH = 0.03;

/**
 * The footprint cut down to where the hull really meets the water as it rides now. The waterline rectangle is drawn for
 * the hull sitting level at its draft; lifted (a jet ski's hop) or trimmed bow-up (on the plane), part of that rectangle
 * has nothing under the hull, and a cut-out of missing water there reads as a box drawn under the boat. Along the keel the
 * depth at `ahead` metres forward of the boat's origin is `draft - lift - ahead·sin(bowUp)`: the footprint keeps the part
 * where that is over WET_DEPTH, and its beam narrows with the depth at its middle (a vee hull). Null when no water touches
 * it at all. `h` is the level footprint (centred `centre` metres astern of the boat's origin, as HULL_WATERLINE has it).
 */
export function riddenFootprint(h: HullFootprint, centre: number, draft: number, lift: number, bowUp: number): HullFootprint | null {
  if (lift <= 0 && Math.abs(bowUp) < 1e-4) return h;
  const deep = draft - Math.max(0, lift) - WET_DEPTH;
  if (deep <= 0) return null;
  // The footprint runs from `-centre - halfLength` to `-centre + halfLength` ahead of the origin (+centre is astern).
  let lo = -centre - h.halfLength;
  let hi = -centre + h.halfLength;
  const s = Math.sin(bowUp);
  if (s > 1e-4) hi = Math.min(hi, deep / s);
  else if (s < -1e-4) lo = Math.max(lo, deep / s);
  if (hi - lo < 0.1) return null;
  const mid = (lo + hi) / 2;
  const depthMid = draft - Math.max(0, lift) - mid * s;
  const beam = h.halfWidth * Math.max(0, Math.min(1, depthMid / draft));
  if (beam < 0.05) return null;
  // Forward is (-sin yaw, -cos yaw); the footprint's own centre moves by (mid + centre) ahead.
  const shift = mid + centre;
  return { x: h.x - Math.sin(h.yaw) * shift, z: h.z - Math.cos(h.yaw) * shift, yaw: h.yaw, halfLength: (hi - lo) / 2, halfWidth: beam };
}
