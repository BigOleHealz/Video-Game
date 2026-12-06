import { KNOCKBACK_DECEL, TICK_DT, type Simulation } from '@game/shared';

/** Something knocked down that slides on the ground: position and knockback velocity. */
export interface Slider {
  x: number;
  z: number;
  kvx: number;
  kvz: number;
  /** Ticks still in the air (thrown through a windscreen): no friction until they come down. */
  fly?: number | undefined;
}

/** A body in the air misses every car. */
const overCars = (): boolean => true;

/** Height of the wall probe: above kerbs, below roofs. */
const PROBE = 0.5;
/** Keep this far from a wall the body slid into. */
const SKIN = 0.35;

/**
 * One tick of sliding: move by the knockback velocity (stopping at walls with one raycast), then slow
 * by KNOCKBACK_DECEL. Cheap: nothing is allocated and nothing runs once the body has stopped.
 */
export function slide(sim: Simulation, b: Slider): void {
  const flying = !!b.fly;
  if (b.fly) b.fly--;
  const speed = Math.hypot(b.kvx, b.kvz);
  if (speed === 0) return;
  const next = flying ? speed : Math.max(0, speed - KNOCKBACK_DECEL * TICK_DT);
  const k = next / speed;
  b.kvx *= k;
  b.kvz *= k;
  let dx = b.kvx * TICK_DT;
  let dz = b.kvz * TICK_DT;
  const len = Math.hypot(dx, dz);
  if (len > 0) {
    // In the air, the body passes over the cars (the clients' ragdolls fly over them).
    const hit = sim.physics.raycast(b.x, PROBE, b.z, dx / len, 0, dz / len, len + SKIN, flying ? overCars : undefined);
    if (hit) {
      const allowed = Math.max(0, hit.t - SKIN);
      dx *= allowed / len;
      dz *= allowed / len;
      b.kvx = b.kvz = 0;
      // Thrown into a wall: the flight ends there, and they drop at its foot.
      if (b.fly) b.fly = 0;
    }
  }
  b.x += dx;
  b.z += dz;
}
