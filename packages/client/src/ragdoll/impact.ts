import { BLAST_RADIUS, CHEETAH, RUNOVER_SPEED } from '@game/shared';

/** What threw someone down, worked out on the client from the events and cars around them. */
export type Impact =
  | { kind: 'blast'; x: number; y: number; z: number; strength: number }
  | { kind: 'car'; vx: number; vz: number; car?: number | undefined }
  | {
      kind: 'shot'; dx: number; dy: number; dz: number; head: boolean; x: number; y: number; z: number;
      /** Rounds from that shooter that hit them on that tick (a shotgun's pellets), and how far away it was fired from (m). */
      pellets?: number; range?: number;
    }
  | { kind: 'none' };

export interface ShotRecord { tick: number; target: number; from: readonly [number, number, number]; to: readonly [number, number, number]; head: boolean }
export interface BlastRecord { tick: number; x: number; y: number; z: number }
export interface CarPoseLite { x: number; z: number; yaw: number; speed: number }

/** Events this many ticks either side of the moment someone fell are taken as its cause (the drawn world is ~3 ticks behind). */
export const CAUSE_WINDOW = 15;
/**
 * A shot is matched over a longer window: the round that killed someone always arrives before we draw them dying,
 * and on a slow frame (a phone, a hitch) the two can be a second or more apart. Nothing else here kills by itself
 * later, so the latest round into them is still the cause.
 */
export const SHOT_WINDOW = 75;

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
    if (s.target !== person.id || s.tick > tick + CAUSE_WINDOW || s.tick < tick - SHOT_WINDOW || s.tick <= latest) continue;
    const dx = s.to[0] - s.from[0];
    const dy = s.to[1] - s.from[1];
    const dz = s.to[2] - s.from[2];
    const n = Math.hypot(dx, dy, dz) || 1;
    latest = s.tick;
    best = { kind: 'shot', dx: dx / n, dy: dy / n, dz: dz / n, head: s.head, x: s.to[0], y: s.to[1], z: s.to[2], pellets: 1, range: Math.hypot(dx, dz) };
  }
  if (best.kind === 'shot') {
    // Every round of the same shot (a shotgun's pellets: one shooter, one tick) adds its push; any to the head counts.
    const last = best;
    const first = shots.find((s) => s.target === person.id && s.tick === latest)!;
    const same = shots.filter((s) => s.target === person.id && s.tick === latest && Math.hypot(s.from[0] - first.from[0], s.from[2] - first.from[2]) < 0.1);
    last.pellets = same.length;
    last.head = same.some((s) => s.head);
  }
  return best;
}

/** Pellets in one shot that make it a shotgun blast (rifles and pistols put one round in per tick). */
export const BLAST_PELLETS = 3;

/**
 * How hard a killing shot throws the body (m/s, added to its bodies' speed): `whole` along the shot on every body,
 * `up` lifting it, `local` more on the part hit, and `spin` (rad/s) turning it over backwards. A rifle or pistol
 * round tips them the way it went; a shotgun at close range throws them back a metre or two, less with distance;
 * a head shot snaps the head back.
 */
export function shotPush(pellets: number, range: number, head: boolean): { whole: number; up: number; local: number; spin: number } {
  if (pellets >= BLAST_PELLETS) {
    const near = Math.max(0.2, Math.min(1, (14 - range) / 10));
    const whole = Math.min(pellets, 9) * 0.25 * near;
    return { whole, up: 0.35 * whole + 0.5 * near, local: head ? 6 : 3, spin: 3 * near };
  }
  return { whole: 0.6, up: 0.15, local: head ? 6.5 : 3.5, spin: head ? 1.2 : 0.7 };
}
