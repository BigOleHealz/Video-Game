/**
 * Where the third-person camera sits: `distance` behind the aim point along the view, so the
 * crosshair (the screen centre) lies on the server's aim ray. Looking steeply up would put it
 * under the ground (or, looking down indoors, through the ceiling); instead it pulls in along the
 * same line until it clears, as a real orbit camera does, so the aim stays true at any pitch.
 */
export function orbitPosition(
  target: { x: number; y: number; z: number },
  yaw: number,
  pitch: number,
  distance: number,
  floor: number,
  ceiling = Infinity,
  /** Extra height that isn't on the aim line (the helm camera looks down over the stern). */
  lift = 0,
): { x: number; y: number; z: number } {
  const s = Math.sin(pitch);
  let d = distance;
  const y = target.y + lift;
  if (s > 0 && y - s * d < floor) d = Math.max(MIN_DISTANCE, (y - floor) / s);
  else if (s < 0 && y - s * d > ceiling) d = Math.max(MIN_DISTANCE, (y - ceiling) / s);
  const c = Math.cos(pitch) * d;
  return { x: target.x + Math.sin(yaw) * c, y: Math.max(floor, Math.min(ceiling, y - s * d)), z: target.z + Math.cos(yaw) * c };
}

/** Never closer to the aim point than this (m): any nearer and the camera sits inside the head. */
export const MIN_DISTANCE = 0.35;

type V3 = { x: number; y: number; z: number };

/**
 * How far along `offset` (0..1) a camera can go from `from` and stay inside the box `min`..`max`, all in one frame
 * (a door gunner's camera in the cabin's own frame, so it never rises through the roof or out through the far wall).
 * Pulling in along the same line keeps the view on the aim, as orbitPosition does. A start outside the box on some
 * axis doesn't limit that axis.
 */
export function insideBoxFraction(from: V3, offset: V3, min: V3, max: V3): number {
  let t = 1;
  for (const k of ['x', 'y', 'z'] as const) {
    const o = offset[k];
    if (o > 0 && from[k] <= max[k] && from[k] + o > max[k]) t = Math.min(t, (max[k] - from[k]) / o);
    else if (o < 0 && from[k] >= min[k] && from[k] + o < min[k]) t = Math.min(t, (min[k] - from[k]) / o);
  }
  return Math.max(0, t);
}

/** At the destroyer's helm the orbit's point rides this far over the bridge (m), so the camera looks down the length of her. */
export const SHIP_ORBIT_LIFT = 16;

/** At the destroyer's 5-inch, the orbit's point rides this far over the gun mount's deck (m). */
export const NAVAL_EYE = 5;
