import { onLand, type BlockLayout } from './block';

export interface WalkEdge {
  to: number;
  /**
   * A crosswalk over a road: people wait until this signal group (the traffic they cross) is red.
   * Undefined along a sidewalk.
   */
  cross?: 0 | 1;
  /** The junction the crosswalk is at, for its own signal cycle (signalAt); unset in the city. */
  junction?: number;
}

export interface WalkNode {
  id: number;
  x: number;
  z: number;
  edges: WalkEdge[];
}

const inBuilding = (layout: BlockLayout, x: number, z: number, margin: number): boolean =>
  layout.buildings.some((b) => Math.abs(x - b.x) < b.w / 2 + margin && Math.abs(z - b.z) < b.d / 2 + margin);

/**
 * The pedestrian graph: a node at each corner of every intersection (on the sidewalk centre line),
 * sidewalk edges between corners along each block face, crosswalk edges across each road, and dead
 * ends where sidewalks run off the map. Built from the roads, so any layout gets pedestrians.
 */
export function buildSidewalks(layout: BlockLayout): WalkNode[] {
  const nodes: WalkNode[] = [];
  const at = new Map<string, number>();
  const add = (x: number, z: number): number => {
    const key = `${x.toFixed(2)},${z.toFixed(2)}`;
    const existing = at.get(key);
    if (existing !== undefined) return existing;
    if (!onLand(layout, x, z, 0.5) || inBuilding(layout, x, z, 0.4)) return -1;
    nodes.push({ id: nodes.length, x, z, edges: [] });
    at.set(key, nodes.length - 1);
    return nodes.length - 1;
  };
  const link = (a: number, b: number, cross?: 0 | 1): void => {
    if (a < 0 || b < 0 || a === b) return;
    const na = nodes[a]!;
    const nb = nodes[b]!;
    if (na.edges.some((e) => e.to === b)) return;
    na.edges.push(cross === undefined ? { to: b } : { to: b, cross });
    nb.edges.push(cross === undefined ? { to: a } : { to: a, cross });
  };
  const ns = layout.roads.filter((r) => r.axis === 'ns');
  const ew = layout.roads.filter((r) => r.axis === 'ew');
  const off = (w: number) => w / 2 + layout.sidewalk / 2;
  // Corners, and crosswalks between them.
  for (const a of ns) {
    for (const b of ew) {
      if (b.at < a.from || b.at > a.to || a.at < b.from || a.at > b.to) continue;
      const corner = (sx: number, sz: number) => add(a.at + sx * off(a.width), b.at + sz * off(b.width));
      for (const s of [-1, 1]) {
        // Across the east-west road (z flips): wait for east-west traffic to stop.
        link(corner(s, -1), corner(s, 1), 1);
        // Across the north-south road (x flips): wait for north-south traffic.
        link(corner(-1, s), corner(1, s), 0);
      }
    }
  }
  // Sidewalks along each road side: corners in order, plus a dead end at each map edge.
  for (const road of layout.roads) {
    const crossing = (road.axis === 'ns' ? ew : ns).filter((o) => o.at > road.from && o.at < road.to && road.at > o.from && road.at < o.to).sort((p, q) => p.at - q.at);
    for (const side of [-1, 1]) {
      const c = road.at + side * off(road.width);
      const point = (along: number) => (road.axis === 'ns' ? add(c, along) : add(along, c));
      const stops = [road.from + 1, ...crossing.flatMap((o) => [o.at - off(o.width), o.at + off(o.width)]), road.to - 1];
      for (let i = 0; i < stops.length - 1; i += 2) link(point(stops[i]!), point(stops[i + 1]!));
    }
  }
  return nodes.filter((n) => n.edges.length > 0).length === nodes.length ? nodes : compact(nodes);
}

/** Drops nodes that ended up with no edges (a corner inside a building's margin), renumbering the rest. */
function compact(nodes: WalkNode[]): WalkNode[] {
  const keep = nodes.filter((n) => n.edges.length > 0);
  const map = new Map(keep.map((n, i) => [n.id, i]));
  return keep.map((n, i) => ({ id: i, x: n.x, z: n.z, edges: n.edges.filter((e) => map.has(e.to)).map((e) => ({ ...e, to: map.get(e.to)! })) }));
}

/** Pedestrian ids start here, clear of player ids (shot events name either). */
export const PED_ID_BASE = 1000;
export const PED_HEALTH = 40;
export const PED_WALK_SPEED = 1.35;
export const PED_RUN_SPEED = 4.6;
