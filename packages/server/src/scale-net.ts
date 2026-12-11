/**
 * A synthetic road and sidewalk network the size of Miami's drivable graph (docs/miami/ARCHITECTURE.md: 13,075 nodes,
 * 5,540 junctions), for the route-search tests and perf/route-scale.ts (#1576). A grid of junctions `spacing` apart,
 * some blocks split by a mid-block node (a bend in a real street), two lanes per street piece, a turn from every lane
 * into every lane leaving its end except straight back. It only stands in until the real graph (#1450) lands.
 */
import { makeTurn, type Lane, type WalkNode } from '@game/shared';

export interface ScaleNet {
  lanes: Lane[];
  walk: WalkNode[];
  nodes: number;
  junctions: number;
  /** World bounds. */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** Lane centre from the street's centre line. */
const OFFSET = 2.5;
/** Each lane stops this short of its nodes, so the turns between have some length, as the city's do. */
const BACK = 4;

/**
 * Miami-size by default: 74 x 75 junctions (5,550) 100 m apart, with 7,525 of the 10,951 blocks split (13,075 nodes),
 * giving 36,952 lanes. Placed south of the map where the Miami area is (x0, z0).
 */
export function scaleNet(cols = 74, rows = 75, spacing = 100, split = 7525, x0 = -3600, z0 = 2000): ScaleNet {
  const nx: number[] = [];
  const nz: number[] = [];
  const add = (x: number, z: number): number => {
    nx.push(x);
    nz.push(z);
    return nx.length - 1;
  };
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) add(x0 + c * spacing, z0 + r * spacing);
  const junctions = nx.length;
  const pieces: [number, number][] = [];
  let block = 0;
  const street = (a: number, b: number): void => {
    // Spread the splits evenly over the blocks (Bresenham), with the mid node pushed 6 m aside: a bend.
    const splitHere = Math.floor(((block + 1) * split) / blocksTotal) > Math.floor((block * split) / blocksTotal);
    block++;
    if (!splitHere) {
      pieces.push([a, b]);
      return;
    }
    const mx = (nx[a]! + nx[b]!) / 2;
    const mz = (nz[a]! + nz[b]!) / 2;
    const vertical = nx[a] === nx[b];
    const m = add(mx + (vertical ? 6 : 0), mz + (vertical ? 0 : 6));
    pieces.push([a, m], [m, b]);
  };
  const blocksTotal = rows * (cols - 1) + cols * (rows - 1);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (c + 1 < cols) street(i, i + 1);
      if (r + 1 < rows) street(i, i + cols);
    }
  }
  const lanes: Lane[] = [];
  const leaving: number[][] = nx.map(() => []);
  const arriving: number[][] = nx.map(() => []);
  const lane = (a: number, b: number): void => {
    const len = Math.hypot(nx[b]! - nx[a]!, nz[b]! - nz[a]!);
    const dx = (nx[b]! - nx[a]!) / len;
    const dz = (nz[b]! - nz[a]!) / len;
    // Right-hand traffic: the lane sits to the driver's right, (-dz, dx) in this frame.
    const ox = -dz * OFFSET;
    const oz = dx * OFFSET;
    const id = lanes.length;
    lanes.push({
      id, ax: nx[a]! + dx * BACK + ox, az: nz[a]! + dz * BACK + oz, bx: nx[b]! - dx * BACK + ox, bz: nz[b]! - dz * BACK + oz,
      dx, dz, yaw: Math.atan2(-dx, -dz), length: len - 2 * BACK, group: Math.abs(dz) > Math.abs(dx) ? 0 : 1, turns: [], entry: false, junction: b,
    });
    leaving[a]!.push(id);
    arriving[b]!.push(id);
  };
  for (const [a, b] of pieces) {
    lane(a, b);
    lane(b, a);
  }
  for (let n = 0; n < nx.length; n++) {
    for (const i of arriving[n]!) {
      const from = lanes[i]!;
      for (const o of leaving[n]!) {
        const to = lanes[o]!;
        // Not straight back the way it came (a U-turn isn't a turn).
        if (from.dx * to.dx + from.dz * to.dz < -0.99) continue;
        from.turns.push(makeTurn(from, to));
      }
    }
  }
  const walk: WalkNode[] = nx.map((x, id) => ({ id, x, z: nz[id]!, edges: [] }));
  for (const [a, b] of pieces) {
    walk[a]!.edges.push({ to: b });
    walk[b]!.edges.push({ to: a });
  }
  return { lanes, walk, nodes: nx.length, junctions, x0, z0, x1: x0 + (cols - 1) * spacing, z1: z0 + (rows - 1) * spacing };
}
