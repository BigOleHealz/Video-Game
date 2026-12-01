import { CHEETAH, isTank, TANK } from '@game/shared';
import { CRUSH_SHAPE, crushedHeight } from './car-fleet';
import { sampleCrush } from './crush-view';

/** How high (m) a track stands on the strip of car it has mashed down to the floor pan. */
export const CRUSHED_TOP = CRUSH_SHAPE.FLOOR_TOP;
/** What a track first climbs onto where the car hasn't given way yet (m): the sills and wings, before they fold. */
export const INTACT_TOP = 0.85;
/** How fast (1/s) the hull settles onto the new height and tilt: a heavy hull, but no visible pop. */
const SETTLE = 9;
/** Points along each track (from the front idler to the rear sprocket) that can rest on a car. */
const SAMPLES = 9;

export interface CrushRect {
  x: number;
  z: number;
  c: number;
  s: number;
  hw: number;
  hl: number;
  /** The car's drawn crush amounts (CrushView); missing, it's treated as mashed all over. */
  cells?: ArrayLike<number>;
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

/** How high a track stands on the car at a point: on the mashed strip, or higher where the car is still folding under it. */
function supportAt(r: CrushRect, lx: number, lz: number): number {
  if (!r.cells) return CRUSHED_TOP;
  const a = sampleCrush(r.cells, lx / r.hw, lz / r.hl);
  return crushedHeight(a, INTACT_TOP, INTACT_TOP, 1).ceiling;
}

/**
 * Where a tank's tracks rest on the cars it is rolling over: the lift (m) of its centre and the pitch and roll (rad;
 * pitch positive nose down, roll positive leaning right) of the hull resting on each track's highest points front and
 * back. Each corner (front left, front right, rear left, rear right) carries its own height, so one track on a car tips
 * the hull onto the other, and a track climbing onto a car that hasn't caved in yet lifts that corner higher until it
 * drops onto the mashed strip. Zero away from any crushed car. Pure, for the tests.
 */
export function rideOver(tank: { x: number; z: number; yaw: number }, cars: readonly CrushRect[]): { lift: number; pitch: number; roll: number } {
  const c = Math.cos(tank.yaw);
  const s = Math.sin(tank.yaw);
  // Front left, front right, rear left, rear right.
  const corner = [0, 0, 0, 0];
  for (const side of [-1, 1]) {
    const lx = side * TANK.halfWidth * 0.83;
    for (let k = 0; k < SAMPLES; k++) {
      // Local z runs from the front (-halfLength, forward is -Z) to the back.
      const lz = -TANK.halfLength * 0.92 + (k / (SAMPLES - 1)) * TANK.halfLength * 1.84;
      const px = tank.x + lx * c + lz * s;
      const pz = tank.z - lx * s + lz * c;
      let h = 0;
      for (const r of cars) {
        const dx = px - r.x;
        const dz = pz - r.z;
        const cx = dx * r.c - dz * r.s;
        const cz = dx * r.s + dz * r.c;
        if (Math.abs(cx) <= r.hw && Math.abs(cz) <= r.hl) h = Math.max(h, supportAt(r, cx, cz));
      }
      if (!h) continue;
      const i = side < 0 ? 0 : 1;
      // The middle road wheels carry both ends.
      if (lz <= 1e-6) corner[i] = Math.max(corner[i]!, h);
      if (lz >= -1e-6) corner[i + 2] = Math.max(corner[i + 2]!, h);
    }
  }
  const [fl, fr, rl, rr] = corner as [number, number, number, number];
  return {
    lift: (fl + fr + rl + rr) / 4,
    pitch: -Math.atan2((fl + fr - rl - rr) / 2, TANK.halfLength * 1.84),
    roll: Math.atan2((fl + rl - fr - rr) / 2, TANK.halfWidth * 1.66),
  };
}

/** Raises and tilts the drawn tanks over the cars they've crushed, eased so the hull climbs on and drops off smoothly. */
export class TankRide {
  private eased = new Map<number, { lift: number; pitch: number; roll: number }>();

  apply(tanks: RidePose[], cars: readonly { x: number; z: number; yaw: number; crushed?: boolean; crushCells?: ArrayLike<number> }[], dt: number): void {
    const flat: CrushRect[] = [];
    for (const car of cars) {
      if (!car.crushed) continue;
      flat.push({ x: car.x, z: car.z, c: Math.cos(car.yaw), s: Math.sin(car.yaw), hw: CHEETAH.halfWidth, hl: CHEETAH.halfLength, ...(car.crushCells ? { cells: car.crushCells } : {}) });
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
