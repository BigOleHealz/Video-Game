import { CHEETAH, isTank, TANK } from '@game/shared';
import { CRUSHED_SCALE } from './car-fleet';

/** How high (m) a crushed car's flattened shell stands off the road: what a tank's tracks climb onto. */
export const CRUSHED_TOP = 0.45;
/** How fast (1/s) the hull settles onto the new height and tilt: a heavy hull, but no visible pop. */
const SETTLE = 9;
/** Points along each track (from the front idler to the rear sprocket) that can rest on a car. */
const SAMPLES = 7;

interface Rect {
  x: number;
  z: number;
  c: number;
  s: number;
  hw: number;
  hl: number;
}

export interface RidePose {
  id: number;
  model?: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
}

/**
 * Where a tank's tracks rest on the flattened cars it is rolling over: the lift (m) of its centre and the pitch and
 * roll (rad; pitch positive nose down, roll positive leaning right) of the hull resting on its highest points front
 * and back, left and right. Zero away from any crushed car. Pure, for the tests.
 */
export function rideOver(tank: { x: number; z: number; yaw: number }, cars: readonly Rect[]): { lift: number; pitch: number; roll: number } {
  const c = Math.cos(tank.yaw);
  const s = Math.sin(tank.yaw);
  let front = 0;
  let rear = 0;
  let left = 0;
  let right = 0;
  for (const side of [-1, 1]) {
    const lx = side * TANK.halfWidth * 0.78;
    for (let k = 0; k < SAMPLES; k++) {
      // Local z runs from the front (-halfLength, forward is -Z) to the back.
      const lz = -TANK.halfLength * 0.92 + (k / (SAMPLES - 1)) * TANK.halfLength * 1.84;
      const px = tank.x + lx * c + lz * s;
      const pz = tank.z - lx * s + lz * c;
      let h = 0;
      for (const r of cars) {
        const dx = px - r.x;
        const dz = pz - r.z;
        if (Math.abs(dx * r.c - dz * r.s) <= r.hw && Math.abs(dx * r.s + dz * r.c) <= r.hl) h = CRUSHED_TOP;
      }
      if (!h) continue;
      // The middle road wheels carry both ends.
      if (lz <= 1e-6) front = Math.max(front, h);
      if (lz >= -1e-6) rear = Math.max(rear, h);
      if (side < 0) left = Math.max(left, h);
      else right = Math.max(right, h);
    }
  }
  const lift = (front + rear) / 2;
  return {
    lift,
    pitch: -Math.atan2(front - rear, TANK.halfLength * 1.84),
    roll: Math.atan2(left - right, TANK.halfWidth * 1.56),
  };
}

/** Raises and tilts the drawn tanks over the cars they've crushed, eased so the hull climbs on and drops off smoothly. */
export class TankRide {
  private eased = new Map<number, { lift: number; pitch: number; roll: number }>();

  apply(tanks: RidePose[], cars: readonly { x: number; z: number; yaw: number; crushed?: boolean }[], dt: number): void {
    const flat: Rect[] = [];
    for (const car of cars) {
      if (!car.crushed) continue;
      flat.push({ x: car.x, z: car.z, c: Math.cos(car.yaw), s: Math.sin(car.yaw), hw: CHEETAH.halfWidth * CRUSHED_SCALE.width, hl: CHEETAH.halfLength * CRUSHED_SCALE.length });
    }
    const seen = new Set<number>();
    const k = 1 - Math.exp(-SETTLE * dt);
    for (const t of tanks) {
      if (!isTank(t)) continue;
      seen.add(t.id);
      const near = flat.filter((r) => Math.abs(r.x - t.x) < 8 && Math.abs(r.z - t.z) < 8);
      const target = near.length ? rideOver(t, near) : { lift: 0, pitch: 0, roll: 0 };
      let e = this.eased.get(t.id);
      if (!e) {
        if (!near.length) continue;
        this.eased.set(t.id, (e = { lift: 0, pitch: 0, roll: 0 }));
      }
      e.lift += (target.lift - e.lift) * k;
      e.pitch += (target.pitch - e.pitch) * k;
      e.roll += (target.roll - e.roll) * k;
      t.y += e.lift;
      t.pitch += e.pitch;
      t.roll += e.roll;
      if (!near.length && Math.abs(e.lift) < 1e-3 && Math.abs(e.pitch) < 1e-4 && Math.abs(e.roll) < 1e-4) this.eased.delete(t.id);
    }
    for (const id of this.eased.keys()) if (!seen.has(id)) this.eased.delete(id);
  }
}
