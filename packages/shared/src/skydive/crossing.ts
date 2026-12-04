import type { Gate, Point3 } from '../gate';

/**
 * What a ring course needs beyond `crossedGate` (shared/gate.ts): whether a move went through a ring, missed it or went
 * the wrong way, and how far from the centre, so a miss costs time instead of being ignored and a clean hit can be told
 * from a close one.
 */

/** `pass`: through the disc the right way. `miss`: crossed the gate's plane the right way, outside the disc. `back`: crossed it the wrong way. `none`: the segment doesn't cross the plane. */
export type GateCrossing = 'none' | 'pass' | 'miss' | 'back';

export interface GateResult {
  crossing: GateCrossing;
  /** How far from the gate's centre the segment met its plane (m); Infinity when it didn't cross. */
  dist: number;
}

/** A gate facing straight along a unit direction. */
export const gateFacing = (x: number, y: number, z: number, nx: number, ny: number, nz: number, radius: number): Gate => ({ x, y, z, nx, ny, nz, radius });

/** Signed distance of a point in front of (positive) or behind (negative) the gate's plane. */
export const gateSide = (g: Gate, p: Point3): number => (p.x - g.x) * g.nx + (p.y - g.y) * g.ny + (p.z - g.z) * g.nz;

/** Where `prev` to `next` meets the gate: see GateResult. Agrees with `crossedGate` on what a pass is. */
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
