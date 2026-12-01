import { SpearHit, type SpearShot } from '@game/shared';
import { SPEAR_SPEED } from './speargun';

/**
 * Blood in the water from speargun hits. Client-only: every client draws it from the same shots the server sends, so
 * everyone sees the cloud where the spear struck. A fish leaves a small plume; a shark, dolphin or manatee a bigger
 * one, and then a thin trail behind it as it swims off wounded. The cloud blooms when the shaft arrives (it flies at
 * SPEAR_SPEED), not when the shot is fired. Nothing at all with gore off.
 */

/** Seconds a wounded animal trails blood. */
export const TRAIL_SECONDS = 8;
/** Seconds between the puffs of a trail. */
export const TRAIL_EVERY = 0.3;
/** How close (m) to where the spear stopped an animal must be to be the one it hit. */
const HIT_REACH = 4;
/** A bullet stopping this close (m) to a drawn animal's centre went into it (the trace stops at the body's surface, up to half a length out). */
const BULLET_REACH = 2.4;

/** The bay's slow current under water (m/s), which carries a cloud along as it spreads. */
export const BAY_CURRENT = { x: 0.18, z: 0.08 } as const;

export interface Animal {
  id: number;
  x: number;
  y: number;
  z: number;
}

/** `amount` 1 is a full cloud; the drift is the bay's slow current, carried by every puff. */
export type BloodPuff = (x: number, y: number, z: number, amount: number) => void;

export class WaterBlood {
  private readonly pending: { at: number; x: number; y: number; z: number; hit: SpearHit }[] = [];
  private readonly trails = new Map<number, { left: number; next: number }>();
  private clock = 0;

  /** `scale` is the gore setting's spray scale (null for gore off). */
  constructor(private readonly puff: BloodPuff, private readonly scale: number | null) {}

  /** A shot from the server: blood where it stopped, once the shaft gets there. */
  shot(shot: SpearShot): void {
    if (this.scale === null || shot.hit === SpearHit.Miss) return;
    const length = Math.hypot(shot.to[0] - shot.from[0], shot.to[1] - shot.from[1], shot.to[2] - shot.from[2]);
    this.pending.push({ at: this.clock + length / SPEAR_SPEED, x: shot.to[0], y: shot.to[1], z: shot.to[2], hit: shot.hit });
  }

  /**
   * A bullet that stopped at (x, y, z), which the server traced into no one: if it's in a drawn animal, a cloud where
   * it went in and a trail behind it. Returns whether it hit one.
   */
  bullet(x: number, y: number, z: number, animals: readonly Animal[]): boolean {
    const hit = nearest(animals, x, y, z, BULLET_REACH);
    if (!hit) return false;
    if (this.scale === null) return true;
    this.puff(x, Math.min(y, hit.y + 0.6), z, 0.8 * this.scale);
    this.trails.set(hit.id, { left: TRAIL_SECONDS, next: TRAIL_EVERY });
    return true;
  }

  /** Each frame, with the sea life as drawn. */
  update(dt: number, animals: readonly Animal[]): void {
    if (this.scale === null) return;
    this.clock += dt;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i]!;
      if (p.at > this.clock) continue;
      this.pending.splice(i, 1);
      if (p.hit === SpearHit.Fish) {
        this.puff(p.x, p.y, p.z, 0.6 * this.scale);
        continue;
      }
      this.puff(p.x, p.y, p.z, 1.2 * this.scale);
      const hit = nearest(animals, p.x, p.y, p.z);
      if (hit) this.trails.set(hit.id, { left: TRAIL_SECONDS, next: TRAIL_EVERY });
    }
    for (const [id, trail] of this.trails) {
      const a = animals.find((b) => b.id === id);
      trail.left -= dt;
      trail.next -= dt;
      if (!a || trail.left <= 0) {
        this.trails.delete(id);
        continue;
      }
      if (trail.next > 0) continue;
      trail.next += TRAIL_EVERY;
      // Thinning as the wound closes.
      this.puff(a.x, a.y, a.z, 0.25 * this.scale * (0.4 + 0.6 * (trail.left / TRAIL_SECONDS)));
    }
  }

  get trailing(): number {
    return this.trails.size;
  }
}

function nearest(animals: readonly Animal[], x: number, y: number, z: number, reach = HIT_REACH): Animal | null {
  let best: Animal | null = null;
  let bestD = reach;
  for (const a of animals) {
    const d = Math.hypot(a.x - x, a.y - y, a.z - z);
    if (d < bestD) {
      bestD = d;
      best = a;
    }
  }
  return best;
}
