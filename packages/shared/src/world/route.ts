import type { Road } from './block';

/**
 * Routes along the road network for the map's waypoint line. The roads are axis-aligned strips, so the graph is the
 * crossings of every ns road with every ew road plus each road's two ends; a start or end point joins the road
 * nearest to it. Pure and deterministic.
 */
export interface Pt {
  x: number;
  z: number;
}

export interface Route {
  /** The path from start to end. */
  points: Pt[];
  /** For each segment points[i]..points[i+1], true when it leaves the roads (a short walk to or from one). */
  off: boolean[];
  /** Metres along the whole path. */
  length: number;
}

interface Node extends Pt {
  /** Edges: neighbour index and length. */
  to: { n: number; len: number }[];
}

export interface RoadGraph {
  roads: readonly Road[];
  nodes: Node[];
  /** Per road: its node indices ordered along it. */
  onRoad: number[][];
}

const TOUCH = 1e-6;

/**
 * A way between two roads that isn't an axis-aligned strip: a ramp. Its first and last points lie on (or within
 * LINK_REACH of) a road, and the route follows its points between.
 */
export interface RoadLink {
  points: readonly Pt[];
}

/** How far a link's end may be from the road it joins (m): a ramp ends on its carriageway, off the road's centre line. */
const LINK_REACH = 20;

export function buildRoadGraph(roads: readonly Road[], links: readonly RoadLink[] = []): RoadGraph {
  const nodes: Node[] = [];
  const onRoad: number[][] = roads.map(() => []);
  const at = (x: number, z: number): number => {
    let i = nodes.findIndex((n) => Math.abs(n.x - x) < TOUCH && Math.abs(n.z - z) < TOUCH);
    if (i < 0) {
      i = nodes.length;
      nodes.push({ x, z, to: [] });
    }
    return i;
  };
  roads.forEach((r, ri) => {
    const list = onRoad[ri]!;
    const add = (x: number, z: number): void => { const i = at(x, z); if (!list.includes(i)) list.push(i); };
    if (r.axis === 'ns') { add(r.at, r.from); add(r.at, r.to); } else { add(r.from, r.at); add(r.to, r.at); }
    roads.forEach((o, oi) => {
      if (oi === ri || o.axis === r.axis) return;
      const ns = r.axis === 'ns' ? r : o;
      const ew = r.axis === 'ns' ? o : r;
      if (ns.at < ew.from - TOUCH || ns.at > ew.to + TOUCH || ew.at < ns.from - TOUCH || ew.at > ns.to + TOUCH) return;
      add(ns.at, ew.at);
    });
    // Where a link joins this road.
    for (const l of links) {
      for (const end of [l.points[0], l.points[l.points.length - 1]]) {
        if (!end) continue;
        const s = snapToRoad(r, end);
        if (s.dist <= LINK_REACH && nearestOf(roads, end) === ri) add(s.pt.x, s.pt.z);
      }
    }
    const key = (i: number): number => (r.axis === 'ns' ? nodes[i]!.z : nodes[i]!.x);
    list.sort((a, b) => key(a) - key(b));
  });
  const link = (a: number, b: number): void => {
    const len = Math.hypot(nodes[a]!.x - nodes[b]!.x, nodes[a]!.z - nodes[b]!.z);
    if (!nodes[a]!.to.some((e) => e.n === b)) nodes[a]!.to.push({ n: b, len });
    if (!nodes[b]!.to.some((e) => e.n === a)) nodes[b]!.to.push({ n: a, len });
  };
  for (const list of onRoad) for (let i = 1; i < list.length; i++) link(list[i - 1]!, list[i]!);
  // Each link: from the node where it leaves its road, through its own points, to the node where it joins the next.
  for (const l of links) {
    const ends = [l.points[0], l.points[l.points.length - 1]].map((p) => {
      const ri = p ? nearestOf(roads, p) : -1;
      if (!p || ri < 0) return -1;
      const s = snapToRoad(roads[ri]!, p);
      return s.dist <= LINK_REACH ? at(s.pt.x, s.pt.z) : -1;
    });
    if (ends[0]! < 0 || ends[1]! < 0) continue;
    let prev = ends[0]!;
    for (const p of l.points.slice(1, -1)) {
      const i = nodes.length;
      nodes.push({ x: p.x, z: p.z, to: [] });
      link(prev, i);
      prev = i;
    }
    link(prev, ends[1]!);
  }
  return { roads, nodes, onRoad };
}

/** The point of road `ri` nearest p (on its centre line, within its span), and how far off it p is. */
function snapToRoad(r: Road, p: Pt): { pt: Pt; dist: number; along: number } {
  const along = Math.max(r.from, Math.min(r.to, r.axis === 'ns' ? p.z : p.x));
  const pt = r.axis === 'ns' ? { x: r.at, z: along } : { x: along, z: r.at };
  return { pt, dist: Math.hypot(pt.x - p.x, pt.z - p.z), along };
}

/** The road whose centre line is nearest p. */
function nearestOf(roads: readonly Road[], p: Pt): number {
  let best = -1;
  let dist = Infinity;
  roads.forEach((r, i) => {
    const d = snapToRoad(r, p).dist;
    if (d < dist) [best, dist] = [i, d];
  });
  return best;
}

export function nearestRoad(g: RoadGraph, p: Pt): { road: number; pt: Pt; dist: number; along: number } | null {
  let best: { road: number; pt: Pt; dist: number; along: number } | null = null;
  g.roads.forEach((r, road) => {
    const s = snapToRoad(r, p);
    if (!best || s.dist < best.dist) best = { road, ...s };
  });
  return best;
}

/**
 * The route along roads from `from` to `to`, joined to the roads by a short straight leg at each end. Null when
 * either end is farther than `reach` from every road, or no road path joins them; callers draw a straight line then.
 */
export function routeAlongRoads(g: RoadGraph, from: Pt, to: Pt, reach = 60): Route | null {
  const a = nearestRoad(g, from);
  const b = nearestRoad(g, to);
  if (!a || !b || a.dist > reach || b.dist > reach) return null;

  // Temporary nodes for the two snapped points, spliced into their roads.
  const along = (road: number, i: number): number => { const n = g.nodes[i]!; return g.roads[road]!.axis === 'ns' ? n.z : n.x; };
  const extra: { pt: Pt; edges: { n: number; len: number }[] }[] = [];
  const attach = (s: { road: number; pt: Pt; along: number }): number => {
    const list = g.onRoad[s.road]!;
    const edges: { n: number; len: number }[] = [];
    let lo = -1;
    let hi = -1;
    for (const i of list) {
      const t = along(s.road, i);
      if (t <= s.along + TOUCH) lo = i;
      if (t >= s.along - TOUCH && hi < 0) hi = i;
    }
    for (const i of new Set([lo, hi])) if (i >= 0) edges.push({ n: i, len: Math.hypot(g.nodes[i]!.x - s.pt.x, g.nodes[i]!.z - s.pt.z) });
    extra.push({ pt: s.pt, edges });
    return g.nodes.length + extra.length - 1;
  };
  const start = attach(a);
  const end = attach(b);
  if (a.road === b.road) {
    const len = Math.hypot(a.pt.x - b.pt.x, a.pt.z - b.pt.z);
    extra[start - g.nodes.length]!.edges.push({ n: end, len });
    extra[end - g.nodes.length]!.edges.push({ n: start, len });
  }
  const total = g.nodes.length + extra.length;
  const pointOf = (i: number): Pt => (i < g.nodes.length ? g.nodes[i]! : extra[i - g.nodes.length]!.pt);
  // Edges out of a node: its own, plus those from a temporary node that name it.
  const out = (i: number): { n: number; len: number }[] => {
    if (i >= g.nodes.length) return extra[i - g.nodes.length]!.edges;
    const list = [...g.nodes[i]!.to];
    extra.forEach((e, k) => { for (const ed of e.edges) if (ed.n === i) list.push({ n: g.nodes.length + k, len: ed.len }); });
    return list;
  };

  const dist = new Array<number>(total).fill(Infinity);
  const prev = new Array<number>(total).fill(-1);
  const done = new Array<boolean>(total).fill(false);
  dist[start] = 0;
  for (;;) {
    let u = -1;
    for (let i = 0; i < total; i++) if (!done[i] && dist[i]! < Infinity && (u < 0 || dist[i]! < dist[u]!)) u = i;
    if (u < 0 || u === end) break;
    done[u] = true;
    for (const e of out(u)) {
      const d = dist[u]! + e.len;
      if (d < dist[e.n]!) { dist[e.n] = d; prev[e.n] = u; }
    }
  }
  if (dist[end]! === Infinity) return null;

  const path: Pt[] = [];
  for (let i = end; i >= 0; i = prev[i]!) path.unshift(pointOf(i));
  const points = [from, ...path, to];
  const off = points.slice(1).map((_, i) => i === 0 || i === points.length - 2);
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.z - points[i - 1]!.z);
  return { points, off, length };
}

/** A straight route, for water and short hops. */
export function straightRoute(from: Pt, to: Pt): Route {
  return { points: [from, to], off: [true], length: Math.hypot(to.x - from.x, to.z - from.z) };
}

/** The route the map draws: along roads where they reach both ends, else straight. */
export function routeTo(g: RoadGraph, from: Pt, to: Pt): Route {
  const direct = Math.hypot(to.x - from.x, to.z - from.z);
  if (direct < 30) return straightRoute(from, to);
  return routeAlongRoads(g, from, to) ?? straightRoute(from, to);
}
