import type { BlockLayout, Road } from './block';

/** One full signal cycle in seconds: green 12, amber 3, red 15, the two groups offset by half. */
export const SIGNAL_CYCLE = 30;
export const SIGNAL_GREEN = 12;
export const SIGNAL_AMBER = 3;

export type SignalLight = 'green' | 'amber' | 'red';

/**
 * The light shown to `group` (0: traffic on north-south roads, 1: east-west) at game time
 * `seconds`. Shared so the drawn signals and the traffic that obeys them agree.
 */
export function signalLight(group: 0 | 1, seconds: number): SignalLight {
  const t = (((seconds + group * (SIGNAL_CYCLE / 2)) % SIGNAL_CYCLE) + SIGNAL_CYCLE) % SIGNAL_CYCLE;
  return t < SIGNAL_GREEN ? 'green' : t < SIGNAL_GREEN + SIGNAL_AMBER ? 'amber' : 'red';
}

/** A quadratic curve through an intersection, sampled by arc length. */
export interface TurnPath {
  to: number;
  kind: 'straight' | 'left' | 'right';
  p0: [number, number];
  p1: [number, number];
  p2: [number, number];
  length: number;
  /** Tightest radius of curvature along the curve, m (Infinity for straight on): sets how fast a driver takes it. */
  radius: number;
  /** Cumulative arc length at each of TURN_SAMPLES + 1 evenly spaced curve parameters. */
  table: number[];
}

/** A straight run of one lane between intersections (or a map edge). */
export interface Lane {
  id: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  /** Unit direction of travel. */
  dx: number;
  dz: number;
  yaw: number;
  length: number;
  /** Which signal group governs the stop line at the end. */
  group: 0 | 1;
  /** Ends at an intersection's stop line (with turns), or runs off the map edge (no turns). */
  turns: TurnPath[];
  /** Starts at the map edge: where new traffic enters. */
  entry: boolean;
  /** Traffic's cruising speed here (m/s), when it isn't the town's: the highway's 65 mph. */
  speed?: number;
  /** On a highway (a road on viaducts): city traffic doesn't wander onto it (docs/PLAN.md). */
  highway?: boolean;
}

/** Lane centre from the road's centre line (right-hand traffic, two lanes). */
const LANE_OFFSET = 2.5;
/** Stop line and turn exit, measured from the crossing road's centre line: half its width plus the crosswalk. */
const STOP_BACK = 2.2;
const TURN_SAMPLES = 16;

/** Facing direction to yaw: 0 faces -Z, positive turns toward -X (as vehicles use). */
const yawOf = (dx: number, dz: number): number => Math.atan2(-dx, -dz);

function bezier(p0: [number, number], p1: [number, number], p2: [number, number], t: number): [number, number] {
  const u = 1 - t;
  return [u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]];
}

/** Position and heading at arc length `s` along a turn. */
export function turnPose(turn: TurnPath, s: number): { x: number; z: number; yaw: number } {
  const target = Math.max(0, Math.min(turn.length, s));
  let i = 0;
  while (i < TURN_SAMPLES - 1 && turn.table[i + 1]! < target) i++;
  const a = turn.table[i]!;
  const b = turn.table[i + 1]!;
  const t = (i + (b > a ? (target - a) / (b - a) : 0)) / TURN_SAMPLES;
  const [x, z] = bezier(turn.p0, turn.p1, turn.p2, t);
  // Tangent of the quadratic.
  const tx = 2 * (1 - t) * (turn.p1[0] - turn.p0[0]) + 2 * t * (turn.p2[0] - turn.p1[0]);
  const tz = 2 * (1 - t) * (turn.p1[1] - turn.p0[1]) + 2 * t * (turn.p2[1] - turn.p1[1]);
  return { x, z, yaw: yawOf(tx, tz) };
}

function makeTurn(from: Lane, to: Lane): TurnPath {
  const p0: [number, number] = [from.bx, from.bz];
  const p2: [number, number] = [to.ax, to.az];
  const cross = from.dx * to.dz - from.dz * to.dx;
  let kind: TurnPath['kind'] = 'straight';
  let p1: [number, number] = [(p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2];
  if (Math.abs(cross) > 0.5) {
    // Where the two lane lines meet: the corner the curve bends around.
    const t = ((p2[0] - p0[0]) * to.dz - (p2[1] - p0[1]) * to.dx) / cross;
    p1 = [p0[0] + from.dx * t, p0[1] + from.dz * t];
    // In this frame (+X east, +Z south) a positive cross product turns towards the driver's right.
    kind = cross > 0 ? 'right' : 'left';
  }
  const table = [0];
  let prev = p0;
  for (let i = 1; i <= TURN_SAMPLES; i++) {
    const p = bezier(p0, p1, p2, i / TURN_SAMPLES);
    table.push(table[i - 1]! + Math.hypot(p[0] - prev[0], p[1] - prev[1]));
    prev = p;
  }
  // A quadratic's curvature is |B' x B''| / |B'|^3, with B'' constant.
  let radius = Infinity;
  if (kind !== 'straight') {
    const ax = 2 * (p2[0] - 2 * p1[0] + p0[0]);
    const az = 2 * (p2[1] - 2 * p1[1] + p0[1]);
    for (let i = 0; i <= TURN_SAMPLES; i++) {
      const t = i / TURN_SAMPLES;
      const tx = 2 * (1 - t) * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]);
      const tz = 2 * (1 - t) * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]);
      const cross = Math.abs(tx * az - tz * ax);
      if (cross > 1e-9) radius = Math.min(radius, Math.hypot(tx, tz) ** 3 / cross);
    }
  }
  return { to: to.id, kind, p0, p1, p2, length: table[TURN_SAMPLES]!, radius, table };
}

/**
 * The lane graph for a layout's roads: two lanes per road, split at every intersection, with a
 * straight, left and right turn path from each stop line. Built from the roads alone, so any
 * layout gets traffic.
 */
export function buildLanes(layout: BlockLayout): Lane[] {
  const lanes: Lane[] = [];
  // Lanes leaving each intersection, by "x,z" of the crossing.
  const leaving = new Map<string, Lane[]>();
  const arriving: { lane: Lane; key: string }[] = [];
  const highways = layout.highways ?? [];
  // A highway meets the streets at its crossings; a street's own nodes come from the streets alone (a highway over it
  // isn't a crossing, and where one starts at a street's crossing the street already has that node).
  const crossingsOf = (road: Road): { at: number; width: number }[] =>
    (highways.includes(road) ? [...layout.roads, ...highways] : layout.roads)
      .filter((o) => o.axis !== road.axis && o.at > road.from && o.at < road.to && road.at > o.from && road.at < o.to)
      .map((o) => ({ at: o.at, width: o.width }))
      .sort((a, b) => a.at - b.at);
  for (const road of [...layout.roads, ...highways]) {
    const crossings = crossingsOf(road);
    for (const sign of [1, -1] as const) {
      // Travel along +axis (sign 1) or -axis. Nodes in travel order: edge, crossings..., edge.
      const nodes = [{ at: road.from, width: 0, edge: true }, ...crossings.map((c) => ({ ...c, edge: false })), { at: road.to, width: 0, edge: true }];
      if (sign < 0) nodes.reverse();
      const along = road.axis === 'ns' ? [0, sign] : [sign, 0];
      const right = [-along[1]!, along[0]!];
      // Right-hand traffic: the lane sits to the driver's right of the centre line. In this frame
      // the driver's right is (-dz, dx) for heading (dx, dz).
      const laneOffset = road.laneOffset ?? LANE_OFFSET;
      const offset = [right[0]! * laneOffset, right[1]! * laneOffset];
      for (let i = 0; i < nodes.length - 1; i++) {
        const a = nodes[i]!;
        const b = nodes[i + 1]!;
        const startAt = a.edge ? a.at : a.at + sign * (a.width / 2 + STOP_BACK);
        const endAt = b.edge ? b.at : b.at - sign * (b.width / 2 + STOP_BACK);
        if ((endAt - startAt) * sign <= 1) continue;
        const point = (at: number): [number, number] => (road.axis === 'ns' ? [road.at + offset[0]!, at + offset[1]!] : [at + offset[0]!, road.at + offset[1]!]);
        const [ax, az] = point(startAt);
        const [bx, bz] = point(endAt);
        const lane: Lane = {
          id: lanes.length,
          ax, az, bx, bz,
          dx: along[0]!, dz: along[1]!,
          yaw: yawOf(along[0]!, along[1]!),
          length: Math.abs(endAt - startAt),
          group: road.axis === 'ns' ? 0 : 1,
          turns: [],
          entry: a.edge,
          ...(road.speed !== undefined ? { speed: road.speed } : {}),
          ...(highways.includes(road) ? { highway: true } : {}),
        };
        lanes.push(lane);
        const key = (c: number): string => (road.axis === 'ns' ? `${road.at},${c}` : `${c},${road.at}`);
        if (!a.edge) {
          const list = leaving.get(key(a.at)) ?? [];
          list.push(lane);
          leaving.set(key(a.at), list);
        }
        if (!b.edge) arriving.push({ lane, key: key(b.at) });
      }
    }
  }
  for (const { lane, key } of arriving) {
    for (const out of leaving.get(key) ?? []) {
      // No U-turns.
      if (out.dx === -lane.dx && out.dz === -lane.dz) continue;
      lane.turns.push(makeTurn(lane, out));
    }
  }
  return lanes;
}

/**
 * Which lanes a driver can keep driving from forever: those with a turn into another such lane.
 * The rest dead-end (a road running off the map into the bay), so traffic never turns into them.
 * Pruned to a fixed point, so a lane whose every way on is a dead end is a dead end too.
 */
export function routableLanes(lanes: readonly Lane[]): boolean[] {
  const ok = lanes.map((l) => l.turns.length > 0);
  for (let changed = true; changed; ) {
    changed = false;
    for (const l of lanes) {
      if (ok[l.id] && !l.turns.some((t) => ok[t.to])) {
        ok[l.id] = false;
        changed = true;
      }
    }
  }
  return ok;
}
