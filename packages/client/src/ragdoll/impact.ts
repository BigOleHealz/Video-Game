import { BLAST_RADIUS, CHEETAH, RUNOVER_SPEED } from '@game/shared';

/** What threw someone down, worked out on the client from the events and cars around them. */
export type Impact =
  | { kind: 'blast'; x: number; y: number; z: number; strength: number }
  | { kind: 'car'; vx: number; vz: number; car?: number | undefined }
  | { kind: 'shot'; dx: number; dy: number; dz: number; head: boolean; x: number; y: number; z: number }
  | { kind: 'none' };

export interface ShotRecord { tick: number; target: number; from: readonly [number, number, number]; to: readonly [number, number, number]; head: boolean }
export interface BlastRecord { tick: number; x: number; y: number; z: number }
export interface CarPoseLite { x: number; z: number; yaw: number; speed: number }

/** Events this many ticks either side of the moment someone fell are taken as its cause (the drawn world is ~3 ticks behind). */
export const CAUSE_WINDOW = 15;

/** Distance from a point to a car's footprint (0 inside). */
export function carDistance(c: CarPoseLite, x: number, z: number): number {
  const fx = -Math.sin(c.yaw);
  const fz = -Math.cos(c.yaw);
  const dx = x - c.x;
  const dz = z - c.z;
  const along = Math.abs(dx * fx + dz * fz) - CHEETAH.halfLength;
  const side = Math.abs(dx * -fz + dz * fx) - CHEETAH.halfWidth;
  return Math.hypot(Math.max(0, along), Math.max(0, side));
}

/**
 * Picks the cause for someone who just died or was knocked down at `tick`: a blast near them,
 * then a fast car on them, then a shot that hit them. The server only says that they fell; how
 * the body moves is cosmetic, so a best guess from what this client saw is enough.
 */
export function chooseImpact(
  person: { id: number; x: number; z: number },
  tick: number,
  shots: readonly ShotRecord[],
  blasts: readonly BlastRecord[],
  cars: readonly CarPoseLite[],
): Impact {
  let best: Impact = { kind: 'none' };
  let bestStrength = 0;
  for (const b of blasts) {
    if (Math.abs(b.tick - tick) > CAUSE_WINDOW) continue;
    const d = Math.hypot(person.x - b.x, person.z - b.z);
    const strength = 1 - d / BLAST_RADIUS;
    if (strength > bestStrength) {
      bestStrength = strength;
      best = { kind: 'blast', x: b.x, y: b.y, z: b.z, strength };
    }
  }
  if (best.kind === 'blast') return best;
  let nearest = Infinity;
  for (const c of cars) {
    if (Math.abs(c.speed) < RUNOVER_SPEED * 0.75) continue;
    // Cars are drawn interpolated, a little behind; allow for how far a fast one travels in that time.
    const d = carDistance(c, person.x, person.z);
    if (d < 1 + Math.abs(c.speed) * 0.12 && d < nearest) {
      nearest = d;
      best = { kind: 'car', vx: -Math.sin(c.yaw) * c.speed, vz: -Math.cos(c.yaw) * c.speed, car: (c as { id?: number }).id };
    }
  }
  if (best.kind === 'car') return best;
  let latest = -Infinity;
  for (const s of shots) {
    if (s.target !== person.id || Math.abs(s.tick - tick) > CAUSE_WINDOW || s.tick <= latest) continue;
    const dx = s.to[0] - s.from[0];
    const dy = s.to[1] - s.from[1];
    const dz = s.to[2] - s.from[2];
    const n = Math.hypot(dx, dy, dz) || 1;
    latest = s.tick;
    best = { kind: 'shot', dx: dx / n, dy: dy / n, dz: dz / n, head: s.head, x: s.to[0], y: s.to[1], z: s.to[2] };
  }
  return best;
}
