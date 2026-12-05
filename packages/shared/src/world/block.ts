import type { Viaduct } from '../viaduct';
/**
 * Layout types shared by the simulation and the views. Metres, +Y up, x east, z south
 * (north is -Z). Ground is flat at y = 0; sidewalk curbs are visual only until terrain arrives.
 */
export type FootprintKind = 'tower' | 'hero' | 'bank' | 'club' | 'casino' | 'garage' | 'storefront' | 'cafe' | 'apartments' | 'house' | 'market' | 'fuel' | 'beachclub' | 'base';

export interface Footprint {
  id: string;
  /** Centre. */
  x: number;
  z: number;
  /** Size along X and Z. */
  w: number;
  d: number;
  /** Roof height. */
  h: number;
  /** What the building is, for the kit's facade style and for gameplay (bank, garage). */
  kind: FootprintKind;
  /** Signage name for landmarks. */
  name?: string;
  /** Pre-fractured into chunks that vehicles (and later weapons) can break. */
  destructible?: boolean;
  /** The face that is the building's front, where it has no road to say so: its door, canopy and signs go there. */
  front?: 'n' | 'e' | 's' | 'w';
  /** Walk-in: drawn and collided by its own module (Lantern Point's mansions, estates/houses.ts), not as a solid kit block. */
  open?: boolean;
  /** Drawn by a mesh of its own (not the kit): the kit's city and its far shell leave it out. Collision and the map still use the footprint. */
  bespoke?: boolean;
  /** Its glass can't be shot or blown out (no breakable panes): the casino's gold curtain wall, until buildings get their own destruction. */
  unbreakableGlass?: boolean;
}

export interface Road {
  /** 'ns' runs along Z, 'ew' along X. */
  axis: 'ns' | 'ew';
  /** Centre line offset (x for ns, z for ew). */
  at: number;
  width: number;
  /** Where it runs along its axis (z for ns, x for ew). */
  from: number;
  to: number;
  /**
   * A dead end that finishes in a turning circle (a cul-de-sac) at this end, not at a crossing. The circle's
   * centre stands CUL_DE_SAC_RADIUS back from the end, on the centre line.
   */
  culDeSac?: 'from' | 'to';
  /** Where its lamp spacing counts from (a road cut back from the shore keeps its lamps where they stood). */
  lampAnchor?: number;
  /** Traffic's lane centre from the centre line (m), when it isn't the town streets' 2.5: a wide road's outer lane. */
  laneOffset?: number;
  /** Traffic's cruising speed on it (m/s), when it isn't the town's. */
  speed?: number;
  /** Free-flowing nodes along it (a highway's ramp diverges and merges): traffic carries on or takes a ramp, no signals. */
  nodes?: readonly number[];
  /**
   * Carries the highway's own traffic, not the city's (lanes.ts `highway`): the airport island's roads, reached only by
   * the interchange's ramps, so city cars never wander out there.
   */
  highway?: boolean;
}

/**
 * A one-lane ramp on a viaduct (the airport interchange): traffic drives its centreline from `laneFrom` to `laneTo`
 * along it (m), and its ends join the nearest lanes heading the same way (a highway's lane past a node, an island road's
 * end at the landing).
 */
export interface Ramp {
  viaduct: Viaduct;
  laneFrom: number;
  laneTo: number;
  /** Top speed on it (m/s); the curves set lower ones (lanes.ts). */
  speed: number;
}

/** Radius of a cul-de-sac's turning circle, to its kerb. */
export const CUL_DE_SAC_RADIUS = 8;

/** Axis-aligned playable area. An invisible wall stands at each edge. */
export interface Bounds {
  west: number;
  east: number;
  north: number;
  south: number;
}

/** A piece of ground: an island, a beach, or a bridge deck. Where two touch, people and cars cross; elsewhere the edge is the shore. */
export interface Land extends Bounds {
  name: string;
  /** 'isle': a natural island with an irregular coast (`outline`) and a beach all round; its bounds are the outline's box. */
  kind: 'land' | 'sand' | 'bridge' | 'isle';
  /** An isle's shoreline: a closed polygon, counter-clockwise in x/z. Inside it the ground is at street level. */
  outline?: readonly (readonly [number, number])[];
  /** A timber deck on piles (the marina's piers): walkable land, but the water runs under it, so no surf foams along it. */
  piled?: boolean;
}

export interface Pose {
  x: number;
  z: number;
  yaw: number;
}

/** A boat's mooring: where it lies and which hull (VehicleModel; missing means the Paloma cruiser). */
export interface Mooring extends Pose {
  model?: number;
  /** An F-35B lined up for a runway take-off: it starts with the nozzle aft (wing-borne), not set for hover. */
  runway?: boolean;
}

export interface BlockLayout {
  /** The box round every land, for anything that needs the world's extent. */
  bounds: Bounds;
  /** The ground itself. Everything else (roads, buildings, people) stands on one of these. */
  lands: Land[];
  roads: Road[];
  sidewalk: number;
  buildings: Footprint[];
  spawn: Pose;
  /** Parked land vehicles; `model` (VehicleModel) for a Humvee or a tank, else a car. */
  vehicles: (Pose & { model?: number })[];
  /** Boats moored in the bay (water.ts). */
  boats?: Mooring[];
  /** Aircraft parked at the military base (aircraft.ts; `model` is the VehicleModel, from 7). */
  aircraft?: Mooring[];
  /** Street lamps on the curbs; yaw points the arm over the road. Visual only until props get collision. */
  lamps: Pose[];
  /** Roads on structure (viaduct.ts): the Isla Larga highway, its ramps and the airport spur. */
  viaducts?: Viaduct[];
  /**
   * Roads carried on viaducts (the Isla Larga highway), as straight roads for traffic lanes and the map only: they meet
   * the streets at crossings like any road, but have no sidewalks, kerbs, lamps or street furniture of their own.
   */
  highways?: Road[];
  /** The interchange's ramps, for traffic (their viaducts are in `viaducts` too). */
  ramps?: Ramp[];
}

const LAMP_SPACING = 20;

/** Lamps along both curbs of every road, kept clear of intersections and buildings. */
export function curbLamps(roads: Road[], buildings: Footprint[]): Pose[] {
  const lamps: Pose[] = [];
  for (const road of roads) {
    const crossings = roads.filter((r) => r.axis !== road.axis).map((r) => [r.at - r.width / 2 - 2, r.at + r.width / 2 + 2] as const);
    for (const side of [-1, 1]) {
      const offset = road.at + side * (road.width / 2 + 0.6);
      // Not inside a cul-de-sac's turning circle.
      let first = road.from + (road.culDeSac === 'from' ? 2 * CUL_DE_SAC_RADIUS + 1 : 10);
      if (road.lampAnchor !== undefined) first = road.lampAnchor + Math.ceil((first - road.lampAnchor) / LAMP_SPACING - 1e-9) * LAMP_SPACING;
      const last = road.to - (road.culDeSac === 'to' ? 2 * CUL_DE_SAC_RADIUS + 1 : 6);
      for (let t = first; t <= last; t += LAMP_SPACING) {
        if (crossings.some(([a, b]) => t > a && t < b)) continue;
        const x = road.axis === 'ns' ? offset : t;
        const z = road.axis === 'ns' ? t : offset;
        if (buildings.some((b) => Math.abs(x - b.x) < b.w / 2 + 0.5 && Math.abs(z - b.z) < b.d / 2 + 0.5)) continue;
        // Yaw turns the arm (local -Z) towards the road centre.
        if (road.axis === 'ns') lamps.push({ x, z, yaw: side > 0 ? Math.PI / 2 : -Math.PI / 2 });
        else lamps.push({ x, z, yaw: side > 0 ? 0 : Math.PI });
      }
    }
  }
  return lamps;
}

/** True when (x, z) is on some land, at least `margin` in from its shore. Land that touches other land has no shore there. */
export function onLand(layout: Pick<BlockLayout, 'lands'>, x: number, z: number, margin = 0): boolean {
  return layout.lands.some((l) => {
    if (x < l.west || x > l.east || z < l.north || z > l.south) return false;
    if (margin <= 0) return true;
    // Near an edge, it counts only if the ground carries on past it (a neighbouring land).
    const ok = (px: number, pz: number) => layout.lands.some((m) => px >= m.west && px <= m.east && pz >= m.north && pz <= m.south);
    return ok(x - margin, z) && ok(x + margin, z) && ok(x, z - margin) && ok(x, z + margin);
  });
}

/** A straight piece of shoreline: where land meets water. `axis` 'x' runs along X at z = `at`. */
export interface ShoreEdge {
  axis: 'x' | 'z';
  at: number;
  from: number;
  to: number;
  /** Which way the water is: +1 or -1 along the other axis. */
  out: 1 | -1;
}

/** Every land's edges, minus the stretches another land continues across (a causeway's ends, a beach's join). */
/**
 * Where a road leaves the land onto a structure and the seawall stops for it: the Isla Larga highway's mouth on the
 * mainland's east shore (its two carriageways, z -21.1..3.1; isla-highway.ts checks it matches).
 */
export const SEAWALL_OPENINGS: readonly { axis: 'x' | 'z'; at: number; from: number; to: number }[] = [{ axis: 'z', at: 43, from: -21.1, to: 3.1 }];

export function shoreEdges(lands: readonly Land[]): ShoreEdge[] {
  const edges: ShoreEdge[] = [];
  const subtract = (spans: [number, number][], a: number, b: number): [number, number][] =>
    spans.flatMap(([s, e]): [number, number][] => (b <= s || a >= e ? [[s, e]] : [...(a > s ? [[s, a] as [number, number]] : []), ...(b < e ? [[b, e] as [number, number]] : [])]));
  for (const l of lands) {
    // An isle's coast is its outline, all beach: no straight seawalled edges.
    if (l.outline) continue;
    const sides: { axis: 'x' | 'z'; at: number; from: number; to: number; out: 1 | -1 }[] = [
      { axis: 'x', at: l.north, from: l.west, to: l.east, out: -1 },
      { axis: 'x', at: l.south, from: l.west, to: l.east, out: 1 },
      { axis: 'z', at: l.west, from: l.north, to: l.south, out: -1 },
      { axis: 'z', at: l.east, from: l.north, to: l.south, out: 1 },
    ];
    for (const side of sides) {
      let spans: [number, number][] = [[side.from, side.to]];
      for (const o of lands) {
        if (o === l || o.outline) continue;
        // The neighbour covers this edge where it spans the strip just outside it.
        const probe = side.at + side.out * 0.01;
        if (side.axis === 'x' && probe > o.north && probe < o.south) spans = subtract(spans, o.west, o.east);
        if (side.axis === 'z' && probe > o.west && probe < o.east) spans = subtract(spans, o.north, o.south);
      }
      for (const o of SEAWALL_OPENINGS) if (o.axis === side.axis && Math.abs(o.at - side.at) < 1e-6) spans = subtract(spans, o.from, o.to);
      for (const [from, to] of spans) if (to - from > 0.01) edges.push({ ...side, from, to });
    }
  }
  return edges;
}

/** True when a shore edge runs along this land's boundary. */
export function edgeOf(e: ShoreEdge, l: Land): boolean {
  const onSide = e.axis === 'x' ? e.at === l.north || e.at === l.south : e.at === l.west || e.at === l.east;
  const [lo, hi] = e.axis === 'x' ? [l.west, l.east] : [l.north, l.south];
  return onSide && e.from >= lo - 1e-6 && e.to <= hi + 1e-6;
}

/** The box round a set of lands. */
export function landBounds(lands: readonly Land[]): Bounds {
  return {
    west: Math.min(...lands.map((l) => l.west)),
    east: Math.max(...lands.map((l) => l.east)),
    north: Math.min(...lands.map((l) => l.north)),
    south: Math.max(...lands.map((l) => l.south)),
  };
}

/** Signed distance from (x, z) to a closed polygon's boundary: negative inside, positive outside. */
export function polygonDistance(poly: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!;
    const [xj, zj] = poly[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    const [ex, ez] = [xi - xj, zi - zj];
    const len2 = ex * ex + ez * ez;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - xj) * ex + (z - zj) * ez) / len2)) : 0;
    const d = Math.hypot(x - (xj + ex * t), z - (zj + ez * t));
    if (d < best) best = d;
  }
  return inside ? -best : best;
}

/**
 * Whether (x, z) is on one of the far natural islands (a land with an outline: Isla Larga, 4.5 km out). Traffic and
 * people are counted and spawned for the city; out there they appear only round a player who goes (docs/PLAN.md).
 */
export function onFarIsland(layout: Pick<BlockLayout, 'lands'>, x: number, z: number): boolean {
  return layout.lands.some((l) => l.outline && insideLand(l, x, z));
}

/** Whether (x, z) is on a land: inside its outline for an isle, its rectangle otherwise. */
export function insideLand(l: Land, x: number, z: number): boolean {
  if (x < l.west || x > l.east || z < l.north || z > l.south) return false;
  return l.outline ? polygonDistance(l.outline, x, z) <= 0 : true;
}
