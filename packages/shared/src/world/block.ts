import type { MiamiGroundField } from './miami/ground';
import type { Viaduct } from '../viaduct';
import { coastGrid, coastInside } from './coast-grid';
/**
 * Layout types shared by the simulation and the views. Metres, +Y up, x east, z south
 * (north is -Z). Ground is flat at y = 0; sidewalk curbs are visual only until terrain arrives.
 */
export type FootprintKind = 'tower' | 'hero' | 'bank' | 'club' | 'casino' | 'garage' | 'storefront' | 'cafe' | 'apartments' | 'house' | 'market' | 'fuel' | 'beachclub' | 'base' | 'airport';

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
  /**
   * A destructible building in a lazy district (destruction.ts): its chunk table is built only once a player comes near
   * the district or something hits it, and freed when the district empties. Its chunk ids and building index are the
   * district's own (DISTRICT_ID_SHIFT), so the core city's never move.
   */
  district?: string;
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
  /** Passes under the highways on structure (Cayo Pilar's streets under the deck): no crossing with them for traffic. */
  underpass?: boolean;
  /**
   * Fronts only the buildings it runs past (kit-plan.ts `sides`). Older roads count as a street for any face within
   * 16 m of their line, however far along it they end; a new island's streets set this so they don't turn the walls of
   * buildings on other islands on the same line into street fronts.
   */
  frontsAlong?: boolean;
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
  /**
   * Its start is straight on from a street's signalled junction (the Mudshark Tunnel off street 61): traffic waits there
   * for the light as for any way on. Otherwise the lane joining it becomes free-flowing (a highway's diverge).
   */
  signalled?: boolean;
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
  /**
   * Out on a far island though it's a plain rectangle (the Strip's lands on Isla Larga, 4.7 km out): city traffic and
   * pedestrians stay off it, and the far islands' own cars and walkers come there with a player (onFarIsland).
   */
  far?: boolean;
  /** A timber deck on piles (the marina's piers): walkable land, but the water runs under it, so no surf foams along it. */
  piled?: boolean;
  /**
   * An isle's ground inside its coast (world y, 0 at the coast): the tropical keys' low hills (cays.ts). Without one, the
   * ground inside an outline is at street level.
   */
  relief?: (x: number, z: number) => number;
  /**
   * Where made ground stands on an isle (the Strip's blocks on North Point's: cays.ts CayDef.made), well inside its coast:
   * there its relief is the whole answer, with no need to measure the coast.
   */
  madeAt?: (x: number, z: number) => boolean;
  /**
   * The relief given how far inland (x, z) is (m from the coast, at least the first 32 exact): for a caller that has
   * already measured the coast (water.ts isleGroundY), so it isn't measured twice.
   */
  reliefIn?: (x: number, z: number, inland: number) => number;
  /** Water let into an isle's ground: Fort Boomer's moat (basinGround). */
  basin?: Basin;
  /** Seen through the water with a shelf of its own, not merged with a land it touches (the Mudshark portal island). */
  ownShelf?: boolean;
  /**
   * Built on demand (docs/MIAMI-ISLAND.md): its colliders wait for the room's zone to wake (Physics.buildZone) and go
   * when it sleeps, and the client draws it from the zone's own lazy view, not the city's merged ground.
   */
  zone?: 'miami';
  /**
   * A zone land's seawall edges a crossing's road crosses (world/miami/crossings.ts, baked: COAST_LANDINGS), by edge
   * index of `outline`: 0 no seawall (the road comes down onto the land), 2 the parapet without its rail (a deck passes
   * over it). Given with the ring (provideMiamiCoast); water.ts coastWalls reads it.
   */
  seawallGaps?: ReadonlyMap<number, 0 | 2>;
  /**
   * A zone land's ground heights (world/miami/ground.ts: Miami's terrain, read through miamiGroundY). Unset: the shipped
   * field (none yet, so street level). Tests give Miami's lands one to raise or tilt the ground.
   */
  groundField?: MiamiGroundField | null;
}

/**
 * A moat: a ring between two regular polygons round the same centre, its banks sloping down from street level to a flat
 * floor, held at `surface` by its own water (pools.ts). Pure data, so the ground, the colliders and the drawing all
 * read the same shape.
 */
export interface Basin {
  x: number;
  z: number;
  sides: number;
  /** The first side's outward normal, as a heading from north (-z) toward east (+x), rad. */
  turn: number;
  /** The ring's inner and outer edges: their distance from the centre to the middle of a side (apothem), m. */
  inner: number;
  outer: number;
  /** The water's level, the floor's, and how steeply the banks fall from either edge (drop per metre). */
  surface: number;
  floor: number;
  bank: number;
  /** Strips left at street level across the ring (causeways to a gate). */
  dry?: readonly Bounds[];
  /**
   * The ring's inner edge where it isn't the regular polygon at `inner` (a star fort's bastions): a closed polygon in
   * world x/z, which must lie inside the outer edge. `inner` is then the least apothem it reaches.
   */
  scarp?: readonly (readonly [number, number])[];
}

/** How far (x, z) lies out from a basin's centre, measured square to its sides (an apothem for a point on an edge). */
export function basinReach(b: Basin, x: number, z: number): number {
  const dx = x - b.x;
  const dz = z - b.z;
  let s = -Infinity;
  for (let k = 0; k < b.sides; k++) {
    const a = b.turn + (k * 2 * Math.PI) / b.sides;
    s = Math.max(s, dx * Math.sin(a) - dz * Math.cos(a));
  }
  return s;
}

/** The ground's height in a basin at (x, z), or undefined outside its ring (or on a causeway across it). */
export function basinGround(b: Basin, x: number, z: number): number | undefined {
  // Cheap reject first: past the ring's corners (outer / cos(pi / sides)) nothing is in it. Callers ask everywhere.
  const dx = x - b.x;
  const dz = z - b.z;
  const corner = b.outer / Math.cos(Math.PI / b.sides);
  if (dx * dx + dz * dz >= corner * corner) return undefined;
  const s = basinReach(b, x, z);
  if (s <= b.inner || s >= b.outer) return undefined;
  // Out from the inner edge: square to the polygon's sides, or the distance to a scarp's outline.
  const fromInner = b.scarp ? polygonDistance(b.scarp, x, z) : s - b.inner;
  if (fromInner <= 0) return undefined;
  if (b.dry?.some((r) => x >= r.west && x <= r.east && z >= r.north && z <= r.south)) return undefined;
  return Math.max(b.floor, -Math.min(fromInner, b.outer - s) * b.bank);
}

/** A basin's inner edge as a polygon: its scarp, or the regular polygon at `inner`. */
export const basinInner = (b: Basin): readonly (readonly [number, number])[] => b.scarp ?? basinPolygon(b, b.inner);

/**
 * A closed polygon moved out by `d` (in by a negative d) square to each of its sides, its corners mitred: each
 * corner where its two sides' moved lines cross. Either winding.
 */
export function offsetPolygon(poly: readonly (readonly [number, number])[], d: number): [number, number][] {
  const n = poly.length;
  // A side's outward normal: (dz, -dx) on a polygon of positive signed area, flipped on the other winding.
  const sign = signedAreaOf(poly) > 0 ? 1 : -1;
  const normal = (i: number): [number, number] => {
    const p = poly[i]!;
    const q = poly[(i + 1) % n]!;
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return [(sign * (q[1] - p[1])) / len, (-sign * (q[0] - p[0])) / len];
  };
  return poly.map((p, i) => {
    const a = normal((i + n - 1) % n);
    const b = normal(i);
    const k = d / (1 + a[0] * b[0] + a[1] * b[1]);
    return [p[0] + (a[0] + b[0]) * k, p[1] + (a[1] + b[1]) * k];
  });
}

/** The box round a basin's ring. */
export function basinBox(b: Basin): Bounds {
  const xs = basinPolygon(b, b.outer).map((p) => p[0]);
  const zs = basinPolygon(b, b.outer).map((p) => p[1]);
  return { west: Math.min(...xs), east: Math.max(...xs), north: Math.min(...zs), south: Math.max(...zs) };
}

/** A regular polygon's corners, `apothem` from its centre, in the basin's frame (counter-clockwise in x/z). */
export function basinPolygon(b: Pick<Basin, 'x' | 'z' | 'sides' | 'turn'>, apothem: number): [number, number][] {
  const r = apothem / Math.cos(Math.PI / b.sides);
  const out: [number, number][] = [];
  for (let k = 0; k < b.sides; k++) {
    // Corners sit half a side's turn either side of each side's normal.
    const a = b.turn - Math.PI / b.sides + (k * 2 * Math.PI) / b.sides;
    out.push([b.x + r * Math.sin(a), b.z - r * Math.cos(a)]);
  }
  return signedAreaOf(out) < 0 ? out.reverse() : out;
}

const signedAreaOf = (poly: readonly (readonly [number, number])[]): number => {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, z0] = poly[i]!;
    const [x1, z1] = poly[(i + 1) % poly.length]!;
    a += x0 * z1 - x1 * z0;
  }
  return a;
};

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
  // A zone's outlined land (real Miami's, whose boxes take in kilometres of bay) counts inside its coast, not its box.
  const within = (m: Land, px: number, pz: number) => px >= m.west && px <= m.east && pz >= m.north && pz <= m.south && (!m.zone || !m.outline || insideLand(m, px, pz));
  return layout.lands.some((l) => {
    if (!within(l, x, z)) return false;
    if (margin <= 0) return true;
    // Near an edge, it counts only if the ground carries on past it (a neighbouring land).
    const ok = (px: number, pz: number) => layout.lands.some((m) => within(m, px, pz));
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
        if (o === l) continue;
        // The neighbour covers this edge where it spans the strip just outside it.
        const probe = side.at + side.out * 0.01;
        // An isle covers it where the strip runs inside its coast (a jetty coming ashore on a key: cays.ts).
        if (o.outline) {
          const clear = side.axis === 'x' ? probe < o.north || probe > o.south || side.to < o.west || side.from > o.east : probe < o.west || probe > o.east || side.to < o.north || side.from > o.south;
          if (clear) continue;
          for (const [a, b] of outlineSpans(o.outline, side.axis, probe)) spans = subtract(spans, a, b);
          continue;
        }
        if (side.axis === 'x' && probe > o.north && probe < o.south) spans = subtract(spans, o.west, o.east);
        if (side.axis === 'z' && probe > o.west && probe < o.east) spans = subtract(spans, o.north, o.south);
      }
      for (const o of SEAWALL_OPENINGS) if (o.axis === side.axis && Math.abs(o.at - side.at) < 1e-6) spans = subtract(spans, o.from, o.to);
      for (const [from, to] of spans) if (to - from > 0.01) edges.push({ ...side, from, to });
    }
  }
  return edges;
}

/**
 * Where a straight line crosses inside a closed polygon: the spans (along the line) between its crossings of the coast.
 * `axis` 'x' is the line z = at (spans in x), 'z' the line x = at (spans in z).
 */
export function outlineSpans(poly: readonly (readonly [number, number])[], axis: 'x' | 'z', at: number): [number, number][] {
  const cuts: number[] = [];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[j]!;
    const [bx, bz] = poly[i]!;
    // Along the line, the coordinate where this edge crosses it (half-open, so a vertex on the line counts once).
    const [ua, va, ub, vb] = axis === 'x' ? [ax, az, bx, bz] : [az, ax, bz, bx];
    if (va > at !== vb > at) cuts.push(ua + ((at - va) * (ub - ua)) / (vb - va));
  }
  cuts.sort((p, q) => p - q);
  const spans: [number, number][] = [];
  for (let k = 0; k + 1 < cuts.length; k += 2) spans.push([cuts[k]!, cuts[k + 1]!]);
  return spans;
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
  if (poly.length >= COAST_INDEX_MIN) {
    let ix = COAST_INDEXES.get(poly);
    if (!ix) COAST_INDEXES.set(poly, (ix = coastIndex(poly)));
    if (x >= ix.x0 && z >= ix.z0 && x < ix.x0 + ix.nx * COAST_CELL && z < ix.z0 + ix.nz * COAST_CELL) return indexedDistance(poly, ix, x, z);
  }
  const near = new Nearest();
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    if (crosses(poly, i, j, x, z)) inside = !inside;
    near.offer(poly, i, j, x, z);
  }
  return inside ? -near.best : near.best;
}

/**
 * {@link polygonDistance} for callers that only care how far the point is up to `cap`: exactly polygonDistance while its
 * size is under `cap`, and ±cap (with polygonDistance's sign) past it. On a long coast the search stops once every edge
 * left is at least `cap` away, so deep inland it looks at a couple of rings of cells instead of walking to the shore.
 */
export function polygonDistanceWithin(poly: readonly (readonly [number, number])[], x: number, z: number, cap: number): number {
  if (poly.length >= COAST_INDEX_MIN) {
    let ix = COAST_INDEXES.get(poly);
    if (!ix) COAST_INDEXES.set(poly, (ix = coastIndex(poly)));
    if (x >= ix.x0 && z >= ix.z0 && x < ix.x0 + ix.nx * COAST_CELL && z < ix.z0 + ix.nz * COAST_CELL) {
      // Where the point's cell's centre is further than `cap` plus the cell's half diagonal from the coast, so is the
      // point (distance is 1-Lipschitz), on the same side: the answer is ±cap without a search. Deep inside a big island
      // (a heightfield's interior) that is most points.
      const [a, b] = [Math.floor((x - ix.x0) / COAST_CELL), Math.floor((z - ix.z0) / COAST_CELL)];
      const cell = a * ix.nz + b;
      let dc = ix.centre[cell]!;
      if (Number.isNaN(dc)) dc = ix.centre[cell] = indexedDistance(poly, ix, ix.x0 + (a + 0.5) * COAST_CELL, ix.z0 + (b + 0.5) * COAST_CELL);
      if (Math.abs(dc) - COAST_CELL * Math.SQRT1_2 >= cap) return dc < 0 ? -cap : cap;
      const d = indexedDistance(poly, ix, x, z, cap);
      return Math.max(-cap, Math.min(cap, d));
    }
  }
  const d = polygonDistance(poly, x, z);
  return Math.max(-cap, Math.min(cap, d));
}

/**
 * Whether (x, z) is inside a closed polygon: the sign of {@link polygonDistance} (inside means distance < 0, or exactly
 * 0 on the boundary, which this calls outside), without finding the nearest edge. Long coasts test only the edges in
 * the point's band of z.
 */
export function polygonInside(poly: readonly (readonly [number, number])[], x: number, z: number): boolean {
  let inside = false;
  if (poly.length >= COAST_INDEX_MIN) {
    let ix = COAST_INDEXES.get(poly);
    if (!ix) COAST_INDEXES.set(poly, (ix = coastIndex(poly)));
    if (x >= ix.x0 && z >= ix.z0 && x < ix.x0 + ix.nx * COAST_CELL && z < ix.z0 + ix.nz * COAST_CELL) {
      for (const i of ix.bands[Math.floor((z - ix.z0) / COAST_CELL)]!) if (crossesAt(ix, i, x, z)) inside = !inside;
      return inside;
    }
  }
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if (crosses(poly, i, j, x, z)) inside = !inside;
  return inside;
}

/** Whether edge (j, i) crosses the ray from (x, z) toward +x (the even-odd inside test). */
function crosses(poly: readonly (readonly [number, number])[], i: number, j: number, x: number, z: number): boolean {
  const [xi, zi] = poly[i]!;
  const [xj, zj] = poly[j]!;
  return zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi;
}

/** Squared distance from (x, z) to edge (j, i): the same sums as {@link segmentTo}, without its (slow) Math.hypot. */
function segmentTo2(poly: readonly (readonly [number, number])[], i: number, j: number, x: number, z: number): number {
  const [xi, zi] = poly[i]!;
  const [xj, zj] = poly[j]!;
  const [ex, ez] = [xi - xj, zi - zj];
  const len2 = ex * ex + ez * ez;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - xj) * ex + (z - zj) * ez) / len2)) : 0;
  const [dx, dz] = [x - (xj + ex * t), z - (zj + ez * t)];
  return dx * dx + dz * dz;
}

/**
 * The least {@link segmentTo} over the edges offered, exactly, but with Math.hypot (about 7x a square root in V8) worked
 * out only for edges that can be the nearest. An edge's squared sum is within a few ULPs of its true squared distance,
 * so the edge with the least hypot always has a squared sum within NEAR_TIE of the least squared sum seen so far (which
 * is never under the overall least): only those edges get the hypot, and the answer is the plain loop's to the bit.
 */
class Nearest {
  best = Infinity;
  private best2 = Infinity;
  offer(poly: readonly (readonly [number, number])[], i: number, j: number, x: number, z: number): void {
    const d2 = segmentTo2(poly, i, j, x, z);
    if (d2 > this.best2 * NEAR_TIE + Number.MIN_VALUE * 4) return;
    const d = segmentTo(poly, i, j, x, z);
    if (d < this.best) this.best = d;
    if (d2 < this.best2) this.best2 = d2;
  }
}
const NEAR_TIE = 1 + 1e-12;

/** {@link crosses} for an indexed coast's edge i: the same comparison on the same numbers. */
function crossesAt(ix: CoastIndex, i: number, x: number, z: number): boolean {
  const [xi, zi, xj, zj] = [ix.ax[i]!, ix.az[i]!, ix.bx[i]!, ix.bz[i]!];
  return zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi;
}

/** {@link Nearest} over an indexed coast's edges: the same sums ({@link segmentTo2}, {@link segmentTo}) from its flat arrays. */
class NearestAt {
  best = Infinity;
  private best2 = Infinity;
  constructor(private readonly ix: CoastIndex) {}
  offer(i: number, x: number, z: number): void {
    const ix = this.ix;
    const [xj, zj, ex, ez, len2] = [ix.bx[i]!, ix.bz[i]!, ix.ex[i]!, ix.ez[i]!, ix.len2[i]!];
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - xj) * ex + (z - zj) * ez) / len2)) : 0;
    const [dx, dz] = [x - (xj + ex * t), z - (zj + ez * t)];
    const d2 = dx * dx + dz * dz;
    if (d2 > this.best2 * NEAR_TIE + Number.MIN_VALUE * 4) return;
    const d = Math.hypot(dx, dz);
    if (d < this.best) this.best = d;
    if (d2 < this.best2) this.best2 = d2;
  }
}

/** Distance from (x, z) to edge (j, i). */
function segmentTo(poly: readonly (readonly [number, number])[], i: number, j: number, x: number, z: number): number {
  const [xi, zi] = poly[i]!;
  const [xj, zj] = poly[j]!;
  const [ex, ez] = [xi - xj, zi - zj];
  const len2 = ex * ex + ez * ez;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - xj) * ex + (z - zj) * ez) / len2)) : 0;
  return Math.hypot(x - (xj + ex * t), z - (zj + ez * t));
}

/**
 * Long coasts (the far islands', the keys') get an index: their edges binned into square cells, and into bands of z for
 * the inside test, so a distance looks at the few edges nearby instead of every one. The answer is exactly the plain
 * loop's (the same sums over the same edges), only sooner: building an island's heightfield asks it tens of thousands
 * of times.
 */
interface CoastIndex {
  x0: number;
  z0: number;
  nx: number;
  nz: number;
  /** Edge numbers (i, its other end i - 1) per cell, row-major by x. */
  cells: number[][];
  /** Edge numbers whose z range meets each band (COAST_CELL tall, from z0). */
  bands: number[][];
  /**
   * Per cell, filled the first time a point in it is far from the coast: the edges that can be nearest to some point of
   * the cell (see {@link nearestCandidates}). Deep inside a big island the rings would otherwise end in a loop over
   * every edge for every point, and heightfields ask for thousands of points per cell.
   */
  far: (Uint32Array | undefined)[];
  /** Per cell, filled the first time it's asked: the signed coast distance of the cell's centre (NaN until then). */
  centre: Float64Array;
  /**
   * Each edge i (from vertex i - 1 to vertex i) unpacked into flat arrays: its ends (a = vertex i, b = vertex i - 1) and
   * a - b with its squared length, the very sums segmentTo makes, worked out once. The searches below read these instead
   * of the outline's pairs (start-up builds every isle's heightfield through them: about a second at full speed).
   */
  ax: Float64Array;
  az: Float64Array;
  bx: Float64Array;
  bz: Float64Array;
  ex: Float64Array;
  ez: Float64Array;
  len2: Float64Array;
}
const COAST_INDEX_MIN = 64;
const COAST_CELL = 16;
/** Past the coast's box by this much the index still answers (beaches and shelves ask from out on the water). */
const COAST_PAD = 96;
const COAST_INDEXES = new WeakMap<readonly (readonly [number, number])[], CoastIndex>();

function coastIndex(poly: readonly (readonly [number, number])[]): CoastIndex {
  let [minX, minZ, maxX, maxZ] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [px, pz] of poly) {
    minX = Math.min(minX, px);
    maxX = Math.max(maxX, px);
    minZ = Math.min(minZ, pz);
    maxZ = Math.max(maxZ, pz);
  }
  const [x0, z0] = [minX - COAST_PAD, minZ - COAST_PAD];
  const nx = Math.ceil((maxX + COAST_PAD - x0) / COAST_CELL) + 1;
  const nz = Math.ceil((maxZ + COAST_PAD - z0) / COAST_CELL) + 1;
  const cells: number[][] = Array.from({ length: nx * nz }, () => []);
  const bands: number[][] = Array.from({ length: nz }, () => []);
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!;
    const [xj, zj] = poly[j]!;
    const [ca, cb] = [Math.floor((Math.min(xi, xj) - x0) / COAST_CELL), Math.floor((Math.max(xi, xj) - x0) / COAST_CELL)];
    const [ra, rb] = [Math.floor((Math.min(zi, zj) - z0) / COAST_CELL), Math.floor((Math.max(zi, zj) - z0) / COAST_CELL)];
    for (let cx = ca; cx <= cb; cx++) for (let cz = ra; cz <= rb; cz++) cells[cx * nz + cz]!.push(i);
    for (let cz = ra; cz <= rb; cz++) bands[cz]!.push(i);
  }
  const n = poly.length;
  const [ax, az, bx, bz, ex, ez, len2] = [new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n), new Float64Array(n)];
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [xi, zi] = poly[i]!;
    const [xj, zj] = poly[j]!;
    ax[i] = xi;
    az[i] = zi;
    bx[i] = xj;
    bz[i] = zj;
    ex[i] = xi - xj;
    ez[i] = zi - zj;
    len2[i] = ex[i]! * ex[i]! + ez[i]! * ez[i]!;
  }
  return { x0, z0, nx, nz, cells, bands, far: new Array<Uint32Array | undefined>(nx * nz), centre: new Float64Array(nx * nz).fill(Number.NaN), ax, az, bx, bz, ex, ez, len2 };
}

/**
 * The edges that can be the nearest one to any point of cell (a, b). For an edge e and every point p in the cell,
 * |d(c, e) - d(p, e)| <= h, where c is the cell's centre and h its half diagonal (distance to a segment is 1-Lipschitz).
 * So no point of the cell is further than U = min(d(c, e)) + h from its nearest edge, and an edge with d(c, e) - h > U
 * is never the nearest: keeping the rest keeps every point's nearest edge, so the minimum is exactly the plain loop's.
 */
function nearestCandidates(poly: readonly (readonly [number, number])[], ix: CoastIndex, a: number, b: number): Uint32Array {
  const cell = a * ix.nz + b;
  const cached = ix.far[cell];
  if (cached) return cached;
  const n = poly.length;
  const [cx, cz] = [ix.x0 + (a + 0.5) * COAST_CELL, ix.z0 + (b + 0.5) * COAST_CELL];
  const h = COAST_CELL * Math.SQRT1_2;
  const d = new Float64Array(n);
  let nearest = Infinity;
  for (let i = 0; i < n; i++) {
    d[i] = segmentTo(poly, i, i === 0 ? n - 1 : i - 1, cx, cz);
    if (d[i]! < nearest) nearest = d[i]!;
  }
  // A hair of slack for rounding: keeping an extra edge never changes a minimum.
  const limit = nearest + 2 * h + 1e-6;
  const keep: number[] = [];
  for (let i = 0; i < n; i++) if (d[i]! <= limit) keep.push(i);
  return (ix.far[cell] = Uint32Array.from(keep));
}

/** `cap`: stop once every edge not yet looked at is at least this far (the answer is then only good up to `cap`). */
function indexedDistance(poly: readonly (readonly [number, number])[], ix: CoastIndex, x: number, z: number, cap = Infinity): number {
  const n = poly.length;
  let inside = false;
  for (const i of ix.bands[Math.floor((z - ix.z0) / COAST_CELL)]!) if (crossesAt(ix, i, x, z)) inside = !inside;
  const [ci, cj] = [Math.floor((x - ix.x0) / COAST_CELL), Math.floor((z - ix.z0) / COAST_CELL)];
  const near = new NearestAt(ix);
  const reach = Math.max(ix.nx, ix.nz);
  // Deep inside a big island the rings grow past the coast's own length: past that, the cell's own short list of edges
  // that can be nearest (worked out once per cell) is quicker.
  let budget = n;
  for (let r = 0; r <= reach; r++) {
    budget -= r === 0 ? 1 : 8 * r;
    if (budget < 0) {
      for (const i of nearestCandidates(poly, ix, ci, cj)) near.offer(i, x, z);
      break;
    }
    // The ring of cells r out from the point's own (each edge may be met more than once: harmless for a minimum).
    for (let a = ci - r; a <= ci + r; a++) {
      if (a < 0 || a >= ix.nx) continue;
      const edge = a === ci - r || a === ci + r;
      for (let b = cj - r; b <= cj + r; b += edge ? 1 : 2 * r) {
        if (b < 0 || b >= ix.nz) continue;
        for (const i of ix.cells[a * ix.nz + b]!) near.offer(i, x, z);
        if (r === 0) break;
      }
    }
    // Every cell further out is at least r cells' width away.
    if (near.best <= r * COAST_CELL || cap <= r * COAST_CELL) break;
  }
  return inside ? -near.best : near.best;
}

/**
 * Whether (x, z) is on one of the far natural islands (a land with an outline: Isla Larga, 4.5 km out). Traffic and
 * people are counted and spawned for the city; out there they appear only round a player who goes (docs/PLAN.md).
 */
export function onFarIsland(layout: Pick<BlockLayout, 'lands'>, x: number, z: number): boolean {
  return layout.lands.some((l) => (l.outline || l.far) && insideLand(l, x, z));
}

/**
 * Whether (x, z) stands on the city's own ground (a land that is neither a far island nor a bridge): a player there
 * is in town, and doesn't bring a far island's own cars and walkers (Cayo Pilar is in sight of the mainland's spawn).
 */
export function onTownLand(layout: Pick<BlockLayout, 'lands'>, x: number, z: number): boolean {
  return layout.lands.some((l) => !l.outline && !l.far && l.kind !== 'bridge' && x >= l.west && x <= l.east && z >= l.north && z <= l.south);
}

/** Whether (x, z) is on a land: inside its outline for an isle, its rectangle otherwise. */
export function insideLand(l: Land, x: number, z: number): boolean {
  if (x < l.west || x > l.east || z < l.north || z > l.south) return false;
  // A zone's long coast (real Miami's lands: kilometres across) answers from its coarse grid, O(1) away from the shore.
  if (l.zone && l.outline) return coastInside(coastGrid(l.outline), x, z);
  // The inside test first: most asks land well inside, where finding the nearest edge would only confirm it.
  return l.outline ? polygonInside(l.outline, x, z) || polygonDistance(l.outline, x, z) <= 0 : true;
}
