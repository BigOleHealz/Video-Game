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
