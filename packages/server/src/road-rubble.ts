import { CHEETAH, turnPose, type Lane, type Mound } from '@game/shared';

/**
 * Where collapse rubble lies across the roads (docs/DESTRUCTION.md, "Traffic round rubble"): a collapsed building's
 * mound or a toppled tower's debris field that reaches a lane. Worked out again only when a mound appears, changes or
 * goes (physics.moundsVersion), so the tick pays nothing while the streets are clear.
 *
 * Each block is kept in its lane's frame: `s0..s1` along the lane and `l0..l1` across it (left of the direction of
 * travel positive, as the drivers' `offset`). A car `offset` metres left of the lane centre clears a block when its
 * body is wholly to one side of `l0..l1`; a block a car can't get round inside the road (`impassable`) closes the lane.
 */

/** Rubble lower than this (m, its base above the road) lies on a road; higher up it is on a tower's floor. */
const ROAD_LEVEL = 1.5;
/** Room kept between a car's side and the rubble when edging round it (m). */
export const RUBBLE_CLEARANCE = 0.5;
/** Furthest a car moves left of its lane centre to get round rubble: into the oncoming lane, like passing a parked car. */
export const RUBBLE_LEFT = 3.3;
/** Furthest it moves right: toward the kerb. */
export const RUBBLE_RIGHT = 1.2;

export interface RubbleBlock {
  s0: number;
  s1: number;
  l0: number;
  l1: number;
  /** The offset that takes a car clear of it (the smaller move), or NaN when nothing within the road does. */
  dodge: number;
}

/** Half a car's width plus the clearance: how far a car's centre stays from the rubble's side. */
const HALF = CHEETAH.halfWidth + RUBBLE_CLEARANCE;

/** The offset (left positive) that takes a car clear of a block spanning `l0..l1` across the lane, or NaN. */
export function dodgeFor(l0: number, l1: number): number {
  // Already clear where it is.
  if (l0 >= HALF || l1 <= -HALF) return 0;
  const left = l1 + HALF;
  const right = l0 - HALF;
  const canLeft = left <= RUBBLE_LEFT;
  const canRight = right >= -RUBBLE_RIGHT;
  if (canLeft && canRight) return Math.abs(left) <= Math.abs(right) ? left : right;
  if (canLeft) return left;
  if (canRight) return right;
  return NaN;
}

export class RoadRubble {
  /** Blocks on each lane, in order along it. Empty arrays for clear lanes (shared, never written). */
  readonly blocks: RubbleBlock[][];
  /** Each lane's turns that run into rubble in the junction. */
  readonly turnBlocked: boolean[][];
  /** Lanes a driver can still keep going from forever with the rubble where it is (routableLanes, with the closures). */
  live: boolean[];
  /** Any rubble on any road at all: when false, nothing else here needs looking at. */
  any = false;
  /** Bumped when the blocks change, so routes planned against the old ones are planned again. */
  version = 0;
  /** The rubble on the roads, as boxes at its foot (x, z centre and half extents), for cars off the lanes (pursuit). */
  readonly boxes: { x: number; z: number; ex: number; ez: number }[] = [];
  private seen = -1;
  private readonly none: RubbleBlock[] = [];

  constructor(
    private readonly lanes: readonly Lane[],
    private readonly routable: readonly boolean[],
  ) {
    this.blocks = lanes.map(() => this.none);
    this.turnBlocked = lanes.map((l) => l.turns.map(() => false));
    this.live = routable.slice();
  }

  /**
   * Re-reads the mounds when they changed (`moundsVersion`). Returns true when the blocks changed. Called once a tick:
   * a compare and nothing else while the mounds stand still.
   */
  update(moundsVersion: number, mounds: () => Iterable<{ mound: Mound }>): boolean {
    if (moundsVersion === this.seen) return false;
    this.seen = moundsVersion;
    const boxes: Mound[] = [];
    for (const { mound } of mounds()) if (mound.y < ROAD_LEVEL) boxes.push(mound);
    const wasAny = this.any;
    this.set(boxes);
    if (!wasAny && !this.any) return false;
    this.version++;
    return true;
  }

  /** Lays out the blocks for these mounds (also the tests' way in). */
  set(boxes: readonly Mound[]): void {
    this.any = false;
    this.boxes.length = 0;
    for (const m of boxes) this.boxes.push({ x: m.x, z: m.z, ex: m.hx + m.spread, ez: m.hz + m.spread });
    for (let i = 0; i < this.lanes.length; i++) {
      this.blocks[i] = this.none;
      this.turnBlocked[i]!.fill(false);
    }
    for (const m of boxes) {
      const ex = m.hx + m.spread;
      const ez = m.hz + m.spread;
      for (const lane of this.lanes) {
        if (lane.highway) continue;
        // The box's corners in the lane's frame: along it, and left of it ((dz, -dx) is left, as the drivers' offset).
        let s0 = Infinity;
        let s1 = -Infinity;
        let l0 = Infinity;
        let l1 = -Infinity;
        for (let c = 0; c < 4; c++) {
          const x = m.x + (c & 1 ? ex : -ex) - lane.ax;
          const z = m.z + (c & 2 ? ez : -ez) - lane.az;
          const s = x * lane.dx + z * lane.dz;
          const l = x * lane.dz - z * lane.dx;
          if (s < s0) s0 = s;
          if (s > s1) s1 = s;
          if (l < l0) l0 = l;
          if (l > l1) l1 = l;
        }
        // Off this lane's run, or too far to either side to matter even edging over.
        if (s1 < -CHEETAH.halfLength || s0 > lane.length + CHEETAH.halfLength) continue;
        if (l0 > RUBBLE_LEFT + HALF || l1 < -RUBBLE_RIGHT - HALF) continue;
        const dodge = dodgeFor(l0, l1);
        if (dodge === 0) continue;
        if (this.blocks[lane.id] === this.none) this.blocks[lane.id] = [];
        this.blocks[lane.id]!.push({ s0, s1, l0, l1, dodge });
        this.any = true;
      }
      // Turns through a junction the rubble reaches: sampled along the curve, a car's half width either side.
      for (const lane of this.lanes) {
        lane.turns.forEach((t, i) => {
          for (let s = 0; s <= t.length; s += 1.5) {
            const p = turnPose(t, s);
            if (Math.abs(p.x - m.x) < ex + HALF && Math.abs(p.z - m.z) < ez + HALF) {
              this.turnBlocked[lane.id]![i] = true;
              this.any = true;
              return;
            }
          }
        });
      }
    }
    for (const b of this.blocks) if (b !== this.none) b.sort((a, c) => a.s0 - c.s0);
    this.live = this.routable.slice();
    if (!this.any) return;
    // A lane rubble closes is no way through; then, like routableLanes, prune lanes left with no way on.
    for (let i = 0; i < this.lanes.length; i++) if (this.closed(i)) this.live[i] = false;
    for (let changed = true; changed; ) {
      changed = false;
      for (const l of this.lanes) {
        if (!this.live[l.id]) continue;
        let out = false;
        for (let i = 0; i < l.turns.length; i++) if (!this.turnBlocked[l.id]![i] && this.live[l.turns[i]!.to]) out = true;
        if (!out) {
          this.live[l.id] = false;
          changed = true;
        }
      }
    }
  }

  /** Rubble no car can get round lies across this lane. */
  closed(lane: number): boolean {
    for (const b of this.blocks[lane]!) if (Number.isNaN(b.dodge)) return true;
    return false;
  }

  /** The first block on `lane` whose far end is past `s` (a car's centre), or undefined. */
  next(lane: number, s: number): RubbleBlock | undefined {
    for (const b of this.blocks[lane]!) if (b.s1 > s - CHEETAH.halfLength) return b;
    return undefined;
  }

  /**
   * Gap (m) from a point along a heading (forward is (-sin, -cos)) to the nearest rubble in a corridor `half` wide
   * either side, within `range`, or Infinity.
   */
  gapAhead(x: number, z: number, yaw: number, half: number, range: number): number {
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    let best = Infinity;
    for (const b of this.boxes) {
      // Quick reject: further than the range plus the box's size on either axis.
      if (Math.abs(b.x - x) > range + b.ex || Math.abs(b.z - z) > range + b.ez) continue;
      let a0 = Infinity;
      let l0 = Infinity;
      let l1 = -Infinity;
      for (let c = 0; c < 4; c++) {
        const dx = b.x + (c & 1 ? b.ex : -b.ex) - x;
        const dz = b.z + (c & 2 ? b.ez : -b.ez) - z;
        const a = dx * fx + dz * fz;
        const l = dx * -fz + dz * fx;
        if (a < a0) a0 = a;
        if (l < l0) l0 = l;
        if (l > l1) l1 = l;
      }
      if (l0 > half || l1 < -half || a0 > range) continue;
      best = Math.min(best, Math.max(0, a0));
    }
    return best;
  }

  /** A turn a car shouldn't take: into rubble in the junction, or onto a lane rubble has cut off. */
  avoid(lane: number, turn: number): boolean {
    if (!this.any) return false;
    const t = this.lanes[lane]!.turns[turn];
    return !t || this.turnBlocked[lane]![turn]! || !this.live[t.to]!;
  }
}
