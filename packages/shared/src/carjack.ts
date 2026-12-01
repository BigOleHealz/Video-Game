import { CHEETAH, type VehicleState } from './vehicle';

/**
 * The carjack's beats at the driver's door, shared so the server throws the driver out on the same tick every client
 * draws the throw. Everything is a pure function of the pull's progress `u` (0 arriving at the door, 1 in the seat),
 * which comes from the thief's `jackTicks` in the snapshot (or the local prediction), so it needs nothing on the wire
 * beyond what a carjack already sends.
 *
 * 0.00 - 0.07  a hand on the handle
 * 0.07 - 0.24  the door is yanked open; the driver flinches and throws their arms up
 * 0.20 - 0.30  leaning in, a fistful of collar
 * 0.30 - 0.50  the driver is hauled up out of the seat, legs swinging out over the sill
 * 0.50         thrown: the server lets go of them (a person on the street, knocked flat by the shove)
 * 0.55 - 0.86  the thief steps into the doorway, turns and drops into the seat
 * 0.85 - 1.00  the door is pulled shut
 */

/** Pulling a driver out of their seat takes this long (2.8 s) once at the door: the door, a grab, a haul, in, shut. */
export const JACK_TICKS = 84;

/** Progress at which the driver is out of the car and thrown: the server ejects them on this tick. */
export const JACK_EJECT = 0.5;

/** The `jackTicks` value (ticks left) on the tick the driver is thrown out. */
export const JACK_EJECT_TICKS = Math.round(JACK_TICKS * (1 - JACK_EJECT));

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
/** 0..1 through the span [a, b]. */
export const span = (u: number, a: number, b: number): number => clamp01((u - a) / (b - a));
const smooth = (t: number): number => t * t * (3 - 2 * t);

/**
 * How far open the driver's door is (0 shut, 1 fully open, a touch over 1 as it bounces on its check strap): yanked
 * open fast with a little overshoot, held, then pulled shut, accelerating into the frame.
 */
export function jackDoor(u: number): number {
  if (u < 0.07) return 0;
  if (u < 0.24) {
    const t = span(u, 0.07, 0.24);
    // Fast off the latch and slowing, then a bounce on its check strap past fully open and back.
    return 1 - (1 - t) ** 3 + 0.07 * Math.sin(Math.PI * span(t, 0.5, 1));
  }
  if (u < 0.85) return 1;
  const t = span(u, 0.85, 0.98);
  // Pulled shut: slow off the stop, fast into the frame.
  return 1 - t * t * t;
}

/** The door's widest swing, rad (about a real front door's first detent). */
export const DOOR_SWING = 1.15;

export interface JackBeats {
  /** Door open, 0..1 (see jackDoor). */
  door: number;
  /** The driver's flinch (arms up, leaning away), 0..1. */
  flinch: number;
  /** How far the driver has been hauled from the seat to standing outside, 0..1 (eased). */
  haul: number;
  /** The thief's door pull clip, 0..1 through the reach and the haul; null once they let go. */
  pull: number | null;
  /** The thief's way in: 0 standing in the doorway .. 1 sitting at the wheel (eased). */
  enter: number;
  /** The thief's step from where they hauled into the doorway, 0..1. */
  step: number;
}

/** Every beat at progress `u`. */
export function jackBeats(u: number): JackBeats {
  const c = clamp01(u);
  return {
    door: jackDoor(c),
    flinch: smooth(span(c, 0.08, 0.2)),
    haul: smooth(span(c, 0.3, JACK_EJECT)),
    pull: c <= 0.56 ? span(c, 0, JACK_EJECT) : null,
    step: smooth(span(c, 0.55, 0.63)),
    enter: smooth(span(c, 0.6, 0.86)),
  };
}

/**
 * Where the choreography puts people, in the car's frame (x right, z back, metres from the car's centre; the driver's
 * door on the left). The doors of every car style sit between z = -0.95 and +0.4, and each style's seat is near z = -0.1.
 */
export const JACK_SPOTS = {
  /** The thief at the handle, facing the car. */
  handle: { x: -CHEETAH.halfWidth - 0.42, z: -0.05 },
  /** Stepped back clear of the door's swing, hauling. */
  haul: { x: -CHEETAH.halfWidth - 0.6, z: 0.32 },
  /** The driver standing out of the car when they're thrown (feet), facing out from it. */
  out: { x: -CHEETAH.halfWidth - 0.38, z: -0.12 },
  /** The doorway, where the thief turns to sit. */
  doorway: { x: -CHEETAH.halfWidth - 0.28, z: -0.02 },
} as const;

/** How hard the driver is thrown, m/s, and which way (car frame, unit): out from the car and a little back. */
export const JACK_THROW = { speed: 3.9, x: -0.97, z: 0.24 } as const;

/**
 * The driver as they're thrown out of car `v`: where they stand (world), which way they face (out from the car) and the
 * shove (m/s, world), carrying some of the car's own motion.
 */
export function jackEject(v: Pick<VehicleState, 'x' | 'z' | 'yaw' | 'speed'>): { x: number; z: number; yaw: number; vx: number; vz: number } {
  const rx = Math.cos(v.yaw);
  const rz = -Math.sin(v.yaw);
  // The car's back (+z in its frame) in the world.
  const bx = Math.sin(v.yaw);
  const bz = Math.cos(v.yaw);
  const o = JACK_SPOTS.out;
  const carVx = -bx * v.speed;
  const carVz = -bz * v.speed;
  const t = JACK_THROW;
  return {
    x: v.x + rx * o.x + bx * o.z,
    z: v.z + rz * o.x + bz * o.z,
    // Facing out from the car's left side.
    yaw: v.yaw + Math.PI / 2,
    vx: (rx * t.x + bx * t.z) * t.speed + carVx * 0.5,
    vz: (rz * t.x + bz * t.z) * t.speed + carVz * 0.5,
  };
}

/** A JACK_SPOTS point of car `v` in the world. */
export function jackSpot(v: { x: number; z: number; yaw: number }, spot: { x: number; z: number }): { x: number; z: number } {
  const rx = Math.cos(v.yaw);
  const rz = -Math.sin(v.yaw);
  const bx = Math.sin(v.yaw);
  const bz = Math.cos(v.yaw);
  return { x: v.x + rx * spot.x + bx * spot.z, z: v.z + rz * spot.x + bz * spot.z };
}
