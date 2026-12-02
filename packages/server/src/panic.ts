import { onLand, panicTurn, TICK_DT, type Simulation } from '@game/shared';

/** How far ahead (m) someone running on fire looks for a wall, beyond this tick's step. */
const LOOK_AHEAD = 0.6;
/** Chest height (m) of that look, over walls and kerbs but not over a car. */
const CHEST = 1.1;
/** Kept this far (m) from the sea's edge: on fire, but nobody here runs into the bay. */
const SHORE = 0.6;

/** A body that runs about on fire: where it stands, the way it faces (forward is -Z turned by yaw), and its feet height. */
export interface Panicker {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/**
 * One tick of someone on fire running about blindly: a wandering zig-zag (panicTurn, different for each `seed`), and
 * when a wall, a car or the water's edge is in the way they veer hard off it instead of stepping. No graph and nothing
 * kept beyond the body itself. `free` skips the shore test (someone on a bridge deck, which isn't land).
 */
export function panicStep(sim: Simulation, b: Panicker, seed: number, tick: number, speed: number, free = false): void {
  b.yaw += panicTurn(seed, tick) * TICK_DT;
  const dx = -Math.sin(b.yaw);
  const dz = -Math.cos(b.yaw);
  const step = speed * TICK_DT;
  const nx = b.x + dx * step;
  const nz = b.z + dz * step;
  const lands = sim.layout.lands;
  const wet = !free && lands.length > 0 && !onLand(sim.layout, nx, nz, SHORE) && onLand(sim.layout, b.x, b.z, SHORE);
  if (wet || sim.physics.raycast(b.x, b.y + CHEST, b.z, dx, 0, dz, step + LOOK_AHEAD)) {
    // Blocked: swerve off it (one way or the other by who they are), and step next tick if that way is clear.
    b.yaw += (seed & 1 ? 1 : -1) * Math.PI * (0.45 + ((seed + tick) % 5) * 0.08);
    return;
  }
  b.x = nx;
  b.z = nz;
}
