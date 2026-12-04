/**
 * A gate: a disc in the air or on the ground that a player or vehicle has to pass through in one direction. Rings in
 * ring courses (skydiving) and checkpoints (races) are the same shape. Pure and deterministic, no state.
 *
 * `(nx, ny, nz)` is the unit direction of travel through the gate. The test is swept: it looks at the segment from
 * last tick's position to this tick's, so a flyer at 60 m/s (2 m a tick) can't skip a ring between ticks.
 */
export interface Gate {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  radius: number;
}

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

/** `pass`: through the disc the right way. `miss`: crossed the gate's plane the right way, outside the disc. `back`: crossed it the wrong way. `none`: the segment doesn't cross the plane. */
export type GateCrossing = 'none' | 'pass' | 'miss' | 'back';

export interface GateResult {
  crossing: GateCrossing;
  /** How far from the gate's centre the segment met its plane (m); Infinity when it didn't cross. */
  dist: number;
}

/** A gate at (x, y, z) facing from there towards (tx, ty, tz). */
export function gateToward(x: number, y: number, z: number, tx: number, ty: number, tz: number, radius: number): Gate {
  const dx = tx - x;
  const dy = ty - y;
  const dz = tz - z;
  const len = Math.hypot(dx, dy, dz) || 1;
  return { x, y, z, nx: dx / len, ny: dy / len, nz: dz / len, radius };
}

/** A gate facing straight along a unit direction. */
export const gateFacing = (x: number, y: number, z: number, nx: number, ny: number, nz: number, radius: number): Gate => ({ x, y, z, nx, ny, nz, radius });

/** Signed distance of a point in front of (positive) or behind (negative) the gate's plane. */
export const gateSide = (g: Gate, p: Point3): number => (p.x - g.x) * g.nx + (p.y - g.y) * g.ny + (p.z - g.z) * g.nz;

/** Where `prev` to `next` meets the gate: see GateResult. */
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

/** True when the segment goes through the gate's disc the right way. */
export const crossedGate = (prev: Point3, next: Point3, g: Gate): boolean => crossGate(prev, next, g).crossing === 'pass';

/** The inner third of a gate: a clean hit. */
export const GATE_CORE = 1 / 3;
export const isCoreHit = (dist: number, g: Gate): boolean => dist <= g.radius * GATE_CORE;
