import { offWheels } from '@game/shared';
import type { CarPose } from './car-fleet';

/** The ground's tilt under a car (nose-up pitch, right-side-up roll). */
export type TiltGround = (x: number, z: number, yaw: number, y?: number) => { pitch: number; roll: number };

/**
 * On its wheels the body follows the road's tilt through the suspension: a stiff, critically damped spring (rad/s),
 * quick enough that a ramp's grade reads at once, soft enough that a landing settles instead of snapping flat.
 */
const GROUND_RATE = 16;
/** Longer frames than this (s) are taken as this: a hitch shouldn't fling the body round. */
const MAX_DT = 0.1;

interface Attitude {
  pitch: number;
  roll: number;
  pitchRate: number;
  rollRate: number;
  /** Whether the body was free (in the air, or thrown off its wheels) last frame. */
  free: boolean;
  /** The body's own pitch and roll last frame (the simulation's: nose down and right side down positive). */
  bodyPitch: number;
  bodyRoll: number;
}

/** One step of a critically damped spring at `rate` toward `target`, exact for a constant target. */
function spring(value: number, velocity: number, target: number, rate: number, dt: number): [number, number] {
  const x = value - target;
  const e = Math.exp(-rate * dt);
  const c = velocity + rate * x;
  return [target + (x + c * dt) * e, (velocity - rate * c * dt) * e];
}

/**
 * Each drawn car's body tilt from the road. On its wheels the simulation's pitch and roll are the suspension's, over
 * the road's own slope, which this eases the body onto. In the air (off a raised drawbridge leaf) and when thrown,
 * the simulation flies the car as a rigid body with its own attitude, so the road under it plays no part: drawn from
 * the road, a car over the gap would take every surface it passed over.
 */
export class AirTilt {
  private states = new Map<number, Attitude>();
  private seen = new Set<number>();

  constructor(private ground: TiltGround) {}

  /** Sets each car's `tilt` for this frame (cars that already carry one are left alone). */
  update(cars: CarPose[], dt: number): void {
    const step = Math.min(Math.max(dt, 0), MAX_DT);
    this.seen.clear();
    for (const car of cars) {
      if (car.tilt) continue;
      this.seen.add(car.id);
      car.tilt = this.step(car, step);
    }
    for (const id of this.states.keys()) if (!this.seen.has(id)) this.states.delete(id);
  }

  private step(car: CarPose, dt: number): { pitch: number; roll: number } {
    const road = this.ground(car.x, car.z, car.yaw, car.y);
    const bodyPitch = car.pitch ?? 0;
    const bodyRoll = car.roll ?? 0;
    // In the air, or thrown off its wheels, the body's own pitch and roll (the simulation's rigid body) are the whole of
    // its attitude; on its wheels they're the suspension's, over the road's tilt.
    const free = car.vy !== undefined || offWheels({ pitch: bodyPitch, roll: bodyRoll });
    let s = this.states.get(car.id);
    if (!s) {
      s = { pitch: free ? 0 : road.pitch, roll: free ? 0 : road.roll, pitchRate: 0, rollRate: 0, free, bodyPitch, bodyRoll };
      this.states.set(car.id, s);
      return { pitch: s.pitch, roll: s.roll };
    }
    if (s.free !== free) {
      // Taking off or landing the simulation's pitch changes meaning, not the body's attitude: carry what was drawn
      // over as this frame's tilt, and ease from there (to nothing in the air, to the road's tilt on it). Off a raised
      // leaf the body leaves a little flatter than the leaf; this turns it there over a few frames, not in one.
      s.pitch = s.pitch - s.bodyPitch + bodyPitch;
      s.roll = s.roll - s.bodyRoll + bodyRoll;
      s.free = free;
    }
    s.bodyPitch = bodyPitch;
    s.bodyRoll = bodyRoll;
    [s.pitch, s.pitchRate] = spring(s.pitch, s.pitchRate, free ? 0 : road.pitch, GROUND_RATE, dt);
    [s.roll, s.rollRate] = spring(s.roll, s.rollRate, free ? 0 : road.roll, GROUND_RATE, dt);
    return { pitch: s.pitch, roll: s.roll };
  }
}
