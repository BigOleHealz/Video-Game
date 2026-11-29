import type { InputCommand } from './input';
import { stepPlayer, type PlayerState } from './movement';
import { TICK_DT } from './constants';

/**
 * Client-side prediction for the local player. Inputs are applied immediately
 * and kept until the server acknowledges them. On each snapshot the predicted
 * state is rebuilt from the authoritative one plus the unacknowledged inputs,
 * and the visible error is blended away over a short time instead of snapping.
 */
export class Predictor {
  private pending: InputCommand[] = [];
  private predicted: PlayerState;
  /** Visual offset from the predicted position; decays to zero. */
  private errorX = 0;
  private errorZ = 0;

  constructor(initial: PlayerState, private readonly correctionHalfLife = 0.05) {
    this.predicted = { ...initial };
  }

  get state(): PlayerState {
    return this.predicted;
  }

  get pendingCount(): number {
    return this.pending.length;
  }

  /** Where to draw the player: prediction plus the decaying correction. */
  get visual(): { x: number; z: number } {
    return { x: this.predicted.x + this.errorX, z: this.predicted.z + this.errorZ };
  }

  apply(input: InputCommand): void {
    this.pending.push(input);
    this.predicted = stepPlayer(this.predicted, input, TICK_DT);
  }

  reconcile(authoritative: PlayerState, ack: number): void {
    // seq wraps at 2^32; compare with a signed difference.
    this.pending = this.pending.filter((cmd) => ((cmd.seq - ack) | 0) > 0);
    let state: PlayerState = { ...authoritative };
    for (const cmd of this.pending) state = stepPlayer(state, cmd, TICK_DT);
    const before = this.visual;
    this.predicted = state;
    this.errorX = before.x - state.x;
    this.errorZ = before.z - state.z;
    // A big error means a teleport (respawn, admin move): snap instead of sliding across the map.
    if (Math.hypot(this.errorX, this.errorZ) > 4) this.errorX = this.errorZ = 0;
  }

  /** Call once per rendered frame. */
  decay(frameDt: number): void {
    const keep = Math.pow(0.5, frameDt / this.correctionHalfLife);
    this.errorX *= keep;
    this.errorZ *= keep;
  }
}
