import type { PhysicsWorld, SweepHit } from './physics';

/**
 * Called when the car hits a destructible chunk. Returns true when the obstacle broke, so the
 * car carries on through it (minus some speed) instead of stopping.
 */
export type ImpactHandler = (v: VehicleState, hit: SweepHit & { chunk: number }, incoming: number) => boolean;

/** Share of its speed a car keeps when it smashes through a wall panel. */
export const BREAK_THROUGH_KEEP = 0.8;

/**
 * Car handling, ported from the old game's rover.js and road-steering.js
 * (the Cheetah's tuning). The car is a kinematic body: speed along the chassis,
 * a lateral slip that tyre grip bleeds off, steering from the axle spacing,
 * and a two-pass sweep that slides along walls with a scrub on impact.
 */
export interface VehicleState {
  id: number;
  x: number;
  y: number;
  z: number;
  /** 0 faces -Z; positive turns toward -X. */
  yaw: number;
  /** Forward speed along the chassis, m/s. Negative is reverse. */
  speed: number;
  /** Sideways slip, m/s (positive is to the car's right). */
  lateral: number;
  /** Front wheel steer, -1..1 (positive is right). */
  steer: number;
  /** Player id at the wheel, 0 when empty. */
  driver: number;
  /** Seconds left before a change of direction engages (brakes must stop the wheels first). */
  shift: number;
}

/** Cheetah: a Ferrari 296 GTB-sized footprint, from the old supercarLayout. */
export const CHEETAH = {
  halfWidth: 0.979,
  halfLength: 2.283,
  halfHeight: 0.6,
  /** Front and rear axle offsets along the chassis (forward is negative). */
  axles: [-1.208, 1.312] as const,
  mass: 1450,
  driveForce: 24000,
  brakeForce: 43500,
  maxSpeed: 30,
  reverseSpeed: 5.8,
  fullLock: 0.64,
  /** Seat exit offset to the driver's (left) side. */
  exitSide: 1.6,
  /** How close a player must be to get in. */
  boardRange: 2.6,
} as const;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export function createVehicle(id: number, x: number, z: number, yaw: number): VehicleState {
  return { id, x, y: 0, z, yaw, speed: 0, lateral: 0, steer: 0, driver: 0, shift: 0 };
}

export function coastSpeed(speed: number, dt: number): number {
  const pace = Math.abs(speed);
  return Math.sign(speed) * Math.max(0, pace - (0.75 + pace * 0.065) * dt);
}

/** Steering slows with speed (less lock, slower response), like the old steerRoadWheels. */
export function steerWheels(v: VehicleState, input: number, dt: number): number {
  const speed = Math.abs(v.speed);
  const lock = 1 / (1 + (speed / 9.5) ** 1.65);
  const target = clamp(input, -1, 1) * lock;
  const response = (input ? 9.5 : 12) / (1 + Math.min(1.45, speed / 17));
  const steer = target + (v.steer - target) * Math.exp(-response * dt);
  v.steer = Math.abs(steer - target) < 0.0003 ? target : steer;
  const wheelbase = CHEETAH.axles[1] - CHEETAH.axles[0];
  return (v.speed * Math.tan(v.steer * CHEETAH.fullLock)) / wheelbase;
}

/**
 * One step of driving. `throttle` is -1..1 (W is +1), `steer` -1..1 (D is +1).
 * Mutates and returns `v`. With `physics`, the car sweeps against the world.
 */
export function stepVehicle(v: VehicleState, throttle: number, steer: number, dt: number, physics?: PhysicsWorld, impact?: ImpactHandler): VehicleState {
  const top = CHEETAH.maxSpeed;
  const drive = (CHEETAH.driveForce / CHEETAH.mass) * (1 - 0.52 * clamp(Math.abs(v.speed) / top, 0, 1));
  const brake = CHEETAH.brakeForce / CHEETAH.mass;
  const direction = Math.sign(throttle);
  const opposing = v.speed * direction < 0;
  const braking = opposing || v.shift > 0;
  const acceleration = throttle && v.speed * throttle >= 0 && !braking ? drive : brake;
  const target = braking ? 0 : throttle * (direction < 0 ? CHEETAH.reverseSpeed : top);
  if (throttle) v.speed += clamp(target - v.speed, -acceleration * dt, acceleration * dt);
  else v.speed = coastSpeed(v.speed, dt);
  // Reverse (or first gear from reverse) engages only once the wheels have stopped.
  if (v.shift > 0) v.shift = Math.max(0, v.shift - dt);
  else if (opposing && v.speed === 0) v.shift = 0.3;

  const pace = Math.abs(v.speed);
  const turn = steerWheels(v, steer, dt) * dt;
  v.yaw = Math.atan2(Math.sin(v.yaw - turn), Math.cos(v.yaw - turn));

  // Carry the old velocity into the rotated chassis; grip bleeds off the sideways part.
  const drift = clamp((pace - 3) / 7, 0, 1);
  const side = v.lateral * Math.cos(turn) - v.speed * Math.sin(turn) * drift;
  const grip = 5.2 + 9 * (1 - drift);
  const limit = pace * 0.2;
  v.lateral = clamp(side * Math.exp(-grip * dt), -limit, limit);

  const fx = -Math.sin(v.yaw);
  const fz = -Math.cos(v.yaw);
  const rx = Math.cos(v.yaw);
  const rz = -Math.sin(v.yaw);
  let vx = fx * v.speed + rx * v.lateral;
  let vz = fz * v.speed + rz * v.lateral;
  let remaining = dt;
  let contacted = false;
  let breaks = 0;
  for (let pass = 0; pass < 2 + breaks && remaining > 1e-7; pass++) {
    const dx = vx * remaining;
    const dz = vz * remaining;
    const hit = physics?.sweepBox(v.id, v.x, v.z, v.yaw, dx, dz) ?? null;
    const fraction = hit ? hit.fraction : 1;
    v.x += dx * fraction;
    v.z += dz * fraction;
    if (!hit) break;
    contacted = true;
    remaining *= 1 - fraction;
    if (hit.chunk !== undefined && impact && breaks < 3) {
      const incoming = Math.max(0, -(vx * hit.nx + vz * hit.nz));
      if (impact(v, hit as SweepHit & { chunk: number }, incoming)) {
        breaks++;
        vx *= BREAK_THROUGH_KEEP;
        vz *= BREAK_THROUGH_KEEP;
        continue;
      }
    }
    // Keep the tangential part, scrub speed by impact strength, bounce a little off hard hits.
    const incoming = Math.max(0, -(vx * hit.nx + vz * hit.nz));
    const rebound = incoming > 3.5 ? Math.min(1.35, (incoming - 3.5) * 0.12) : 0;
    const scrub = Math.max(0.77, 1 - incoming * 0.017);
    vx = (vx + incoming * hit.nx) * scrub + rebound * hit.nx;
    vz = (vz + incoming * hit.nz) * scrub + rebound * hit.nz;
    if (Math.hypot(vx, vz) < 0.12) {
      vx = vz = 0;
      break;
    }
  }
  if (contacted) {
    v.speed = vx * fx + vz * fz;
    v.lateral = vx * rx + vz * rz;
  }
  physics?.placeBox(v.id, v.x, v.z, v.yaw);
  return v;
}

/** Where the driver stands after getting out: beside the driver's (left) door. */
export function exitPoint(v: VehicleState): { x: number; z: number } {
  const rx = Math.cos(v.yaw);
  const rz = -Math.sin(v.yaw);
  return { x: v.x - rx * (CHEETAH.halfWidth + CHEETAH.exitSide * 0.5), z: v.z - rz * (CHEETAH.halfWidth + CHEETAH.exitSide * 0.5) };
}
