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
  /** Camera pitch, radians (up is +), for aiming. Quantised to 1/10000 rad. Defaults to 0. */
  pitch?: number;
  /** The server tick this client was drawing other players at, for lag-compensated hits. Defaults to 0 (no rewind). */
  view?: number;
  buttons: number;
  /**
   * The jet's control stick, -1 (push, nose down) .. 1 (pull, nose up): the mouse's vertical movement while flying on
   * the wings (the camera's pitch then follows the jet instead). Quantised to 1/127. Defaults to 0.
   */
  stick?: number;
  /** Edge event: switch straight to this weapon (an index into WEAPONS) if you carry it. */
  select?: number;
}

export function idleInput(seq: number, yaw = 0): InputCommand {
  return { seq, moveX: 0, moveZ: 0, yaw, buttons: 0 };
}
