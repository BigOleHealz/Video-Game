import { offWheels } from '@game/shared';
import type { CarPose } from './car-fleet';

/** The ground's tilt under a car (nose-up pitch, right-side-up roll). */
export type TiltGround = (x: number, z: number, yaw: number) => { pitch: number; roll: number };

/**
 * On its wheels the body follows the road's tilt through the suspension: a stiff, critically damped spring (rad/s),
 * quick enough that a ramp's grade reads at once, soft enough that a landing settles instead of snapping flat.
 */
const GROUND_RATE = 16;
/**
 * In the air nothing turns the car but its own momentum: it leaves at the ramp's angle and rotates slowly (rad/s,
 * critically damped) toward the way it is travelling, nose up off the leaf, nose down as it falls. Slow enough that
 * the angle it took off with carries through most of a short jump.
 */
const AIR_RATE = 3;
/** Longer frames than this (s) are taken as this: a hitch shouldn't fling the body round. */
const MAX_DT = 0.1;

interface Attitude {
  pitch: number;
  roll: number;
  pitchRate: number;
  rollRate: number;
}

/** One step of a critically damped spring at `rate` toward `target`, exact for a constant target. */
function spring(value: number, velocity: number, target: number, rate: number, dt: number): [number, number] {
  const x = value - target;
  const e = Math.exp(-rate * dt);
  const c = velocity + rate * x;
  return [target + (x + c * dt) * e, (velocity - rate * c * dt) * e];
}

/**
 * Each drawn car's body tilt from the road and from the air. Drawn straight from the road under it, a car flying off
 * a raised drawbridge leaf took every surface it passed over: nose up off the leaf, level over the gap, nose down
 * over the far leaf while still climbing, then level again over the crest. Here it carries the angle it left with and
 * turns gently in flight, then settles onto the road when it lands. Client-only: the simulation's box never tilts.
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
    // Thrown off its wheels, the body's own pitch and roll are the whole of its attitude.
    if (offWheels({ pitch: car.pitch ?? 0, roll: car.roll ?? 0 })) {
      this.states.set(car.id, { pitch: 0, roll: 0, pitchRate: 0, rollRate: 0 });
      return { pitch: 0, roll: 0 };
    }
    const road = this.ground(car.x, car.z, car.yaw);
    let s = this.states.get(car.id);
    if (!s) {
      s = { pitch: road.pitch, roll: road.roll, pitchRate: 0, rollRate: 0 };
      this.states.set(car.id, s);
      return { pitch: s.pitch, roll: s.roll };
    }
    // In the air (the simulation says so: its vertical speed is set only then), the nose follows the flight path,
    // slowly; backwards, the tail does.
    if (car.vy !== undefined) {
      const speed = car.speed ?? 0;
      const path = Math.atan2(car.vy, Math.max(Math.abs(speed), 1)) * (speed < 0 ? -1 : 1);
      [s.pitch, s.pitchRate] = spring(s.pitch, s.pitchRate, path, AIR_RATE, dt);
      [s.roll, s.rollRate] = spring(s.roll, s.rollRate, 0, AIR_RATE, dt);
    } else {
      [s.pitch, s.pitchRate] = spring(s.pitch, s.pitchRate, road.pitch, GROUND_RATE, dt);
      [s.roll, s.rollRate] = spring(s.roll, s.rollRate, road.roll, GROUND_RATE, dt);
    }
    return { pitch: s.pitch, roll: s.roll };
  }
}
