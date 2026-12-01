const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** How quickly the camera settles behind a car you just got into (1/s). */
const ALIGN_RATE = 2.5;

/**
 * The camera's heading while driving. It turns with the car, so an unchanged view stays where
 * you left it relative to the car: looking back stays looking back, however long you hold it,
 * and it never springs round behind on its own. Only on getting in does it swing behind the car
 * once, and any look input cancels that swing.
 */
export class ChaseYaw {
  private lastCar: number | null = null;
  private aligning = false;

  /** The camera yaw for this frame. `carYaw` is null on foot; `looked` is true when the player moved the view since the last frame. */
  update(cameraYaw: number, carYaw: number | null, looked: boolean, dt: number): number {
    if (carYaw === null) {
      this.lastCar = null;
      this.aligning = false;
      return cameraYaw;
    }
    let yaw = cameraYaw;
    if (this.lastCar === null) this.aligning = true;
    else yaw += wrap(carYaw - this.lastCar);
    this.lastCar = carYaw;
    if (looked) this.aligning = false;
    if (this.aligning) {
      const behind = wrap(carYaw - yaw);
      yaw += behind * (1 - Math.exp(-ALIGN_RATE * dt));
      if (Math.abs(behind) < 0.01) this.aligning = false;
    }
    return yaw;
  }
}

/** How fast (1/s) the jet's chase camera catches up with where its nose points. */
const JET_FOLLOW = 5;
/** The chase camera looks this far (rad) under the jet's nose, so the jet sits a little over the crosshair. */
const JET_LOOK_DOWN = 0.08;
/** No steeper than this (rad) up or down: input.ts PITCH_LIMIT, short of where yaw stops meaning anything. */
const JET_PITCH_LIMIT = 1.4;

/**
 * The jet's chase camera on its wings: the heading the view turns with (ChaseYaw keeps the player's look offset on
 * top) and the view's pitch. It eases after the direction the nose points, as one direction rather than a yaw and a
 * pitch, so over the top of a loop (where the jet's yaw flips by π in one step) the view comes over with it instead of
 * swinging round to the side.
 */
export class JetCamera {
  private dir: { x: number; y: number; z: number } | null = null;
  private heading = 0;

  update(jet: { yaw: number; pitch: number }, dt: number): { heading: number; pitch: number } {
    // The nose (pitch nose down positive), as aircraft.ts noseVector.
    const cp = Math.cos(jet.pitch);
    const nose = { x: -Math.sin(jet.yaw) * cp, y: -Math.sin(jet.pitch), z: -Math.cos(jet.yaw) * cp };
    if (!this.dir) {
      this.dir = nose;
    } else {
      const k = 1 - Math.exp(-JET_FOLLOW * dt);
      const d = this.dir;
      const x = d.x + (nose.x - d.x) * k;
      const y = d.y + (nose.y - d.y) * k;
      const z = d.z + (nose.z - d.z) * k;
      const l = Math.hypot(x, y, z) || 1;
      this.dir = { x: x / l, y: y / l, z: z / l };
    }
    const d = this.dir;
    // Straight up or down the heading means nothing: keep the last one.
    if (Math.hypot(d.x, d.z) > 1e-3) this.heading = Math.atan2(-d.x, -d.z);
    const pitch = Math.max(-JET_PITCH_LIMIT, Math.min(JET_PITCH_LIMIT, Math.asin(Math.max(-1, Math.min(1, d.y))) - JET_LOOK_DOWN));
    return { heading: this.heading, pitch };
  }

  reset(): void {
    this.dir = null;
  }
}
