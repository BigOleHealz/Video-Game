/** One footfall per stride for every nearby walker, from how far they have moved. Pure, so it is tested without audio. */

export interface Walker {
  id: number;
  x: number;
  y: number;
  z: number;
  /** False for the dead and for people in a car: they make no steps. */
  active: boolean;
}

export interface Step {
  id: number;
  x: number;
  y: number;
  z: number;
  /** 0.4 for a walk up to 1.15 for a sprint. */
  gain: number;
  seed: number;
}

interface State {
  x: number;
  z: number;
  travel: number;
  steps: number;
  speed: number;
}

/** Metres per stride from walking pace up to a sprint. Matches the movement speeds in shared (1.6, 3.4, 7.14 m/s). */
export function strideFor(speed: number): number {
  return 0.62 + 0.62 * Math.min(1, Math.max(0, (speed - 1.2) / 5.94));
}

export function stepGain(speed: number): number {
  return 0.4 + 0.75 * Math.min(1, Math.max(0, (speed - 1.2) / 5.94));
}

export class StepTracker {
  private walkers = new Map<number, State>();

  constructor(
    private range = 26,
    private limit = 8,
  ) {}

  /** Moves everyone by `dt` seconds and returns the footfalls that landed. Walkers beyond `range` are forgotten. */
  update(walkers: readonly Walker[], listener: { x: number; y: number; z: number }, dt: number): Step[] {
    const out: Step[] = [];
    if (dt <= 0) return out;
    const near: { d: number; w: Walker }[] = [];
    for (const w of walkers) {
      const d = Math.hypot(w.x - listener.x, w.y - listener.y, w.z - listener.z);
      if (d > this.range || !w.active) {
        this.walkers.delete(w.id);
        continue;
      }
      near.push({ d, w });
    }
    near.sort((a, b) => a.d - b.d);
    const live = new Set<number>();
    for (const { w } of near.slice(0, this.limit)) {
      live.add(w.id);
      const s = this.walkers.get(w.id);
      if (!s) {
        this.walkers.set(w.id, { x: w.x, z: w.z, travel: 0, steps: 0, speed: 0 });
        continue;
      }
      const moved = Math.hypot(w.x - s.x, w.z - s.z);
      s.x = w.x;
      s.z = w.z;
      // A jump this long is a teleport or a respawn, not a stride.
      if (moved > 4) {
        s.travel = 0;
        continue;
      }
      s.speed += (moved / dt - s.speed) * Math.min(1, dt * 8);
      if (s.speed < 0.6) {
        s.travel = 0;
        continue;
      }
      s.travel += moved;
      const stride = strideFor(s.speed);
      if (s.travel >= stride) {
        s.travel %= stride;
        out.push({ id: w.id, x: w.x, y: w.y, z: w.z, gain: stepGain(s.speed), seed: ++s.steps * 31 + w.id * 7 });
      }
    }
    for (const id of [...this.walkers.keys()]) if (!live.has(id)) this.walkers.delete(id);
    return out;
  }

  get tracked(): number {
    return this.walkers.size;
  }

  reset(): void {
    this.walkers.clear();
  }
}
