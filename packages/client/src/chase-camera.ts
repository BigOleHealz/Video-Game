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
