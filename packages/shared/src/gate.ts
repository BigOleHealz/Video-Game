/**
 * Gates: a ring in space that something has to fly, drive or swim through, in one direction. Used by checkpoint
 * races and by anything else that wants a course of rings (skydiving). Pure and deterministic.
 *
 * The test is swept: it looks at the segment a body moved along since the last tick, so a fast jet can't skip a
 * thin ring between two ticks.
 */

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/** A ring: its centre, the unit normal it must be crossed along (the way "through" points), and its radius (m). */
export interface Gate {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  radius: number;
}

/**
 * Whether the move from `prev` to `next` goes through the gate: the segment crosses the gate's plane from behind to
 * the front (along the normal), inside the radius. It must start strictly behind the plane; ending exactly on it counts
 * as through (and so a body resting on the plane is counted once, not again when it moves off).
 */
export function crossedGate(prev: Point3, next: Point3, gate: Gate): boolean {
  const d0 = (prev.x - gate.x) * gate.nx + (prev.y - gate.y) * gate.ny + (prev.z - gate.z) * gate.nz;
  const d1 = (next.x - gate.x) * gate.nx + (next.y - gate.y) * gate.ny + (next.z - gate.z) * gate.nz;
  if (!(d0 < 0 && d1 >= 0)) return false;
  const t = d0 / (d0 - d1);
  const px = prev.x + (next.x - prev.x) * t - gate.x;
  const py = prev.y + (next.y - prev.y) * t - gate.y;
  const pz = prev.z + (next.z - prev.z) * t - gate.z;
  return px * px + py * py + pz * pz <= gate.radius * gate.radius;
}

/**
 * A gate at `at`, crossed heading toward `toward` (the normal is the flat direction between them, or the direction
 * between them in full when `level` is false: a ring in the sky can tilt along a climb).
 */
export function gateToward(at: Point3, toward: Point3, radius: number, level = true): Gate {
  const dx = toward.x - at.x;
  const dy = level ? 0 : toward.y - at.y;
  const dz = toward.z - at.z;
  const len = Math.hypot(dx, dy, dz);
  if (len === 0) throw new Error('gate faces nowhere: the two points are the same');
  return { x: at.x, y: at.y, z: at.z, nx: dx / len, ny: dy / len, nz: dz / len, radius };
}

/** How far a point is from a gate's centre (m). */
export const gateDistance = (p: Point3, gate: Gate): number => Math.hypot(p.x - gate.x, p.y - gate.y, p.z - gate.z);
