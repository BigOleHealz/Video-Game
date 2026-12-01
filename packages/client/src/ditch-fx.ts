import { WATER_LEVEL } from '@game/shared';

/**
 * Aircraft (and the police helicopter) going into the bay, from the poses the client draws: the moment it hits the
 * water (and how hard, from how fast it was coming), while it wallows at the surface, and the moment it goes under.
 * Pure bookkeeping for the effects (fx.ts Effects.ditch): no Three.js here, so it is tested on its own.
 */

/** Its floor this close to the surface or under counts as in the water (m). */
const AT_SURFACE = 0.05;
/** Its floor this far under: it has gone under (m). */
const UNDER = 1.6;
/** It churns white water round itself for this long after hitting (s) while still at the surface. */
export const CHURN_TIME = 7;

export type DitchEvent =
  | { kind: 'hit'; speed: number; vx: number; vz: number; size: number }
  | { kind: 'churn'; age: number }
  | { kind: 'sinking'; rate: number }
  | { kind: 'under' };

interface Track {
  x: number;
  y: number;
  z: number;
  /** Its speed (m/s) and ground velocity, held from before it hit (the server slows it hard on the water). */
  speed: number;
  vx: number;
  vz: number;
  /** Time since it hit the water (s), or -1 while out of it. */
  age: number;
  /** Frames since it was last seen, for clearing. */
  idle: number;
}

/**
 * How big a splash an aircraft `half` m long (half its length) makes hitting the water at `speed` m/s: about 1 for a
 * helicopter settling in, over 2 for a jet going in fast. Scales Effects.splash.
 */
export function splashSize(speed: number, half: number): number {
  return Math.min(3.2, Math.max(0.6, 0.35 + half * 0.07 + speed * 0.028));
}

export class DitchTracker {
  private tracks = new Map<number, Track>();

  /**
   * One frame of aircraft `id`, its floor at (x, y, z), `half` m half-length, over the open water or not; `dt` 0 holds
   * it (a paused screenshot). The events this frame, for the effects.
   */
  step(id: number, x: number, y: number, z: number, half: number, water: boolean, dt: number): DitchEvent[] {
    const out: DitchEvent[] = [];
    const t = this.tracks.get(id);
    if (!t) {
      // First seen already in the water (joined mid-sink): no splash, just carry on from here.
      this.tracks.set(id, { x, y, z, speed: 0, vx: 0, vz: 0, age: water && y <= WATER_LEVEL + AT_SURFACE ? CHURN_TIME : -1, idle: 0 });
      return out;
    }
    t.idle = 0;
    if (dt <= 0) return out;
    const vx = (x - t.x) / dt;
    const vy = (y - t.y) / dt;
    const vz = (z - t.z) / dt;
    const inWater = water && y <= WATER_LEVEL + AT_SURFACE;
    if (t.age < 0) {
      if (inWater && t.y > WATER_LEVEL + AT_SURFACE) {
        // Just hit: as hard as it was coming in the frame before (or this one, if faster).
        const speed = Math.max(t.speed, Math.hypot(vx, vy, vz));
        const g = Math.hypot(t.vx, t.vz) >= Math.hypot(vx, vz) ? { x: t.vx, z: t.vz } : { x: vx, z: vz };
        out.push({ kind: 'hit', speed, vx: g.x, vz: g.z, size: splashSize(speed, half) });
        t.age = 0;
      } else if (inWater) t.age = CHURN_TIME;
    } else if (!water || y > WATER_LEVEL + AT_SURFACE + 0.5) {
      // Out of the water again (lifted off, or respawned somewhere dry).
      t.age = -1;
    } else {
      const was = t.age;
      t.age += dt;
      if (y > WATER_LEVEL - UNDER && t.age < CHURN_TIME) out.push({ kind: 'churn', age: t.age });
      if (vy < -0.02) out.push({ kind: 'sinking', rate: -vy });
      if (t.y > WATER_LEVEL - UNDER && y <= WATER_LEVEL - UNDER && was >= 0) out.push({ kind: 'under' });
    }
    // Hold the approach speed: the frame it hits, the speed it had coming in counts.
    if (t.age < 0) {
      t.speed = Math.hypot(vx, vy, vz);
      t.vx = vx;
      t.vz = vz;
    }
    t.x = x;
    t.y = y;
    t.z = z;
    return out;
  }

  /** Once a frame: forgets aircraft not seen for a while (gone, or out of range). */
  sweep(): void {
    for (const [id, t] of this.tracks) if (++t.idle > 120) this.tracks.delete(id);
  }

  get size(): number {
    return this.tracks.size;
  }
}
