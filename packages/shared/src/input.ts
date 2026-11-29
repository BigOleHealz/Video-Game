/** One fixed-rate input sample from a client. */
export interface InputCommand {
  /** Increments by one per sample; wraps at 2^32. */
  seq: number;
  /** Strafe, -1..1 (right is +). Quantised to 1/127 on the wire. */
  moveX: number;
  /** Forward/back, -1..1 (back is +). Quantised to 1/127 on the wire. */
  moveZ: number;
  /** Camera yaw, radians. Quantised to 2π/65536 on the wire. */
  yaw: number;
  buttons: number;
}

export function idleInput(seq: number, yaw = 0): InputCommand {
  return { seq, moveX: 0, moveZ: 0, yaw, buttons: 0 };
}
