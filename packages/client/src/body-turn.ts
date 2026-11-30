/**
 * Seconds a drawn body takes to close about 63% of the gap to the heading the simulation gives it. The simulation
 * turns a body in a single tick (to the aim when the trigger goes down, back to the direction of travel after the
 * ready hold), which drew as the whole upper body and head snapping round; easing the drawn heading turns it in
 * about a fifth of a second instead. Short, so the gun is on the aim before the second shot.
 */
export const BODY_TURN_TAU = 0.06;

/** The shortest signed turn from `from` to `to`, in [-PI, PI). */
export function angleTo(from: number, to: number): number {
  const d = (((to - from) % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2);
  return d - Math.PI;
}

/** The drawn heading after `dt` seconds of easing from `current` toward `target`, the short way round (no spin past 180 degrees). */
export function turnToward(current: number, target: number, dt: number): number {
  if (!Number.isFinite(current)) return target;
  const d = angleTo(current, target);
  const next = current + d * (1 - Math.exp(-Math.max(0, dt) / BODY_TURN_TAU));
  // Keep the number in one turn so it never grows without bound.
  return next - Math.PI * 2 * Math.round(next / (Math.PI * 2));
}

/** Drawn headings per avatar, eased toward the simulation's. Snaps when a body isn't on foot (seated, swapped in). */
export class BodyTurn {
  private yaws = new Map<number, number>();

  /** The heading to draw `id` at this frame. `snap` puts it straight on the target (in a vehicle, just spawned). */
  yaw(id: number, target: number, dt: number, snap = false): number {
    const prev = this.yaws.get(id);
    const yaw = snap || prev === undefined ? target : turnToward(prev, target, dt);
    this.yaws.set(id, yaw);
    return yaw;
  }

  forget(id: number): void {
    this.yaws.delete(id);
  }

  clear(): void {
    this.yaws.clear();
  }
}
