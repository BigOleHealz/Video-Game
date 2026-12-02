import { propGround, WATER_LEVEL, simulateKnock, TICK_HZ, tumbleLength, tumblePose, type Knock, type Land, type PropPose, type PropStateMessage, type Simulation } from '@game/shared';

/** A knock this client predicted stands this long (ticks, 1 s) before the server must have confirmed it. */
const PREDICTED_GRACE = TICK_HZ;

/**
 * Knockable props on the client: takes the server's knocked list into the prediction's world (so our car meets the
 * same props the server's did), and draws each knocked prop's tumble, a pure function of its knock, from the
 * moment it's hit to where it comes to rest. Our own car's knocks start tumbling at once (predicted).
 */
export class PropsView {
  /** Tumbles under way or at rest, by prop id. */
  private readonly tumbles = new Map<number, { knock: Knock; frames: Float32Array; length: number; settled: boolean; wet: boolean }>();
  private latest: PropStateMessage | null = null;
  private recheck = 0;
  private readonly pose: PropPose = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
  /** A prop's tumble carried it into the bay: which prop, and where (the foot as it went under). */
  onSplash: ((id: number, x: number, z: number) => void) | null = null;
  private readonly ground: (x: number, z: number) => number;

  constructor(private readonly sim: Simulation, lands: readonly Land[], private readonly place: (id: number, pose: PropPose | null) => void) {
    this.ground = (x, z) => propGround(lands, x, z);
    // Our car knocked one over: tumble it now; the server's state confirms it.
    sim.onKnock = (id, knock) => this.start(id, knock);
  }

  /** The server's knocked list arrived. `now` is our estimate of the server's tick. */
  update(message: PropStateMessage, now: number): void {
    this.latest = message;
    this.apply(now);
  }

  private apply(now: number): void {
    if (!this.latest) return;
    const { down, up } = this.sim.applyProps(this.latest.knocked, now, PREDICTED_GRACE);
    for (const id of down) this.start(id, this.sim.props.knocked.get(id)!);
    for (const id of up) {
      this.tumbles.delete(id);
      this.place(id, null);
    }
  }

  /** Knocks prop `id` over now, at (vx, vz) m/s, for tests and screenshots (the server's word would drop it again after a second). */
  knock(id: number, vx: number, vz: number, now: number): void {
    this.start(id, { at: now, vx, vz });
  }

  private start(id: number, knock: Knock): void {
    const prop = this.sim.props.props[id];
    if (!prop || this.tumbles.has(id)) return;
    const frames = simulateKnock(prop, knock, this.ground);
    this.tumbles.set(id, { knock, frames, length: tumbleLength(frames), settled: false, wet: false });
  }

  /** Poses every tumbling prop at server tick `now`. Settled ones aren't touched again. */
  frame(now: number): void {
    // Once a second: a predicted knock the server never confirmed stands back up.
    if (++this.recheck >= 60) {
      this.recheck = 0;
      this.apply(now);
    }
    for (const [id, t] of this.tumbles) {
      if (t.settled) continue;
      const seconds = (now - t.knock.at) / TICK_HZ;
      this.place(id, tumblePose(t.frames, seconds, this.pose));
      // Coming down into open water: one splash as it goes under.
      if (!t.wet && this.pose.y < WATER_LEVEL) {
        t.wet = true;
        this.onSplash?.(id, this.pose.x, this.pose.z);
      }
      if (seconds >= t.length) t.settled = true;
    }
  }

  /** How many props are down, and how many still moving (tests and ?stats). */
  get counts(): { down: number; moving: number } {
    let moving = 0;
    for (const t of this.tumbles.values()) if (!t.settled) moving++;
    return { down: this.tumbles.size, moving };
  }

  dispose(): void {
    if (this.sim.onKnock) delete this.sim.onKnock;
    this.tumbles.clear();
  }
}
