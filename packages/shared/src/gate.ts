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

/** A gate facing straight along a unit direction. */
export const gateFacing = (x: number, y: number, z: number, nx: number, ny: number, nz: number, radius: number): Gate => ({ x, y, z, nx, ny, nz, radius });

/** Signed distance of a point in front of (positive) or behind (negative) the gate's plane. */
export const gateSide = (g: Gate, p: Point3): number => (p.x - g.x) * g.nx + (p.y - g.y) * g.ny + (p.z - g.z) * g.nz;

/** `pass`: through the disc the right way. `miss`: crossed the gate's plane the right way, outside the disc. `back`: crossed it the wrong way. `none`: the segment doesn't cross the plane. */
export type GateCrossing = 'none' | 'pass' | 'miss' | 'back';

export interface GateResult {
  crossing: GateCrossing;
  /** How far from the gate's centre the segment met its plane (m); Infinity when it didn't cross. */
  dist: number;
}

/** Where `prev` to `next` meets the gate: see GateResult. Agrees with `crossedGate` on what counts as a pass. */
export function crossGate(prev: Point3, next: Point3, g: Gate): GateResult {
  const s0 = gateSide(g, prev);
  const s1 = gateSide(g, next);
  if (s0 < 0 && s1 >= 0) {
    const t = s0 / (s0 - s1);
    const dist = Math.hypot(prev.x + (next.x - prev.x) * t - g.x, prev.y + (next.y - prev.y) * t - g.y, prev.z + (next.z - prev.z) * t - g.z);
    return { crossing: dist <= g.radius ? 'pass' : 'miss', dist };
  }
  if (s0 >= 0 && s1 < 0) return { crossing: 'back', dist: Infinity };
  return { crossing: 'none', dist: Infinity };
}

/** The inner third of a gate: a clean hit. */
export const GATE_CORE = 1 / 3;
export const isCoreHit = (dist: number, g: Gate): boolean => dist <= g.radius * GATE_CORE;
