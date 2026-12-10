import { buildViaduct, planPath, verticalProfile, ViaductIndex, viaductRuns, type Viaduct, type ViaductPoint } from '../viaduct';
import { runQuat } from '../viaduct-physics';
import type { Land, Ramp } from './block';
import { AIRPORT_APRON_Z, AIRPORT_ISLAND, AIRPORT_UNDERPASS_EAST, AIRPORT_UNDERPASS_LOOP_X } from './isla-larga';

const AIRPORT_NORTH_SHORE = AIRPORT_ISLAND.north;

/**
 * The Mudshark Tunnel (docs/FORK-ROADMAP.md, B6): a twin-bore road tunnel from the mainland's south street under the
 * bay to the airport island's south shore. Plan (x east, z south, metres):
 *
 *  - It leaves the mainland where street 61 meets avenue 32 and runs east onto a portal island, made land joined to the
 *    mainland's east shore, down a 7 % open cut (a U-shaped trough with walls to a parapet over the ground).
 *  - Where the road is 6 m down it goes under its roof (the portal) and curves south under the rest of the portal
 *    island, out under the water.
 *  - It lies on the seabed along x 182 (its road 15 m under the water, its roof a metre proud of the plateau's floor),
 *    passes under the airport island's west edge and runway end, curves east, and comes up its second open cut on the
 *    island's south shore, where it carries on as the kerb road east to the perimeter road.
 *
 * Each bore is one lane one way between barriers, like a highway ramp, and a viaduct
 * (viaduct.ts) whose road dips under the ground and the sea: the same road for wheels, people and traffic. What makes it a
 * tunnel is here: the walls, roof and trough (tunnelStatics), the ground cut open over the troughs (TUNNEL_CUTS), and
 * the dry volume inside (tunnelDryAt), where the sea and swimming leave everyone alone.
 */

/** One bore's road between its walls (m), its centreline either side of the tunnel's, and its girder's depth. */
export const TUNNEL_BORE_WIDTH = 7.5;
export const TUNNEL_BORE_OFFSET = 4.6;
const BORE_DEPTH = 1;
/** Clear height over the road, the roof slab over that, and so how far under the ground the road is at a portal. */
export const TUNNEL_HEADROOM = 5;
export const TUNNEL_ROOF = 1;
export const TUNNEL_COVER = TUNNEL_HEADROOM + TUNNEL_ROOF;
/** The walls' thickness (the trough's and the tube's), and the trough's parapet over the ground. */
export const TUNNEL_WALL = 0.6;
export const TUNNEL_PARAPET = 1.1;
/** The ramps' grade, and the road's level under the bay. */
export const TUNNEL_GRADE = 0.07;
export const TUNNEL_LOW = -15;
/** The vertical curves at each change of grade (m): under 0.2 g at 20 m/s where the room is short. */
const VERTICAL_CURVE = 400;
/** Top speed in it (m/s, 45 mph), and its name on the signs. */
export const TUNNEL_SPEED = 20;
export const TUNNEL_NAME = 'Mudshark Tunnel';

/** Where it starts on the mainland (the east kerb of avenue 32, on street 61's line) and where it stays level till. */
const START = { x: 37, z: 61 } as const;
const LEVEL_RUN = 14;
/** Its line along the seabed (x), the curves' radius, and the south shore's road line (z) and the road's west end (x). */
/** The two curves' radius (m) along the centreline: 35 mph, and the inside bore's grade a little steeper on them. */
export const TUNNEL_CURVE = 45;
const CURVE = TUNNEL_CURVE;
export const TUNNEL_SHORE_Z = AIRPORT_ISLAND.north + 195;
/** The curves: where the first starts (x, on street 61's line), and where the second starts (z, on the run). */
const FIRST_CURVE_X = START.x + LEVEL_RUN + TUNNEL_COVER / TUNNEL_GRADE;
export const TUNNEL_RUN_X = FIRST_CURVE_X + CURVE;
const SECOND_CURVE_Z = TUNNEL_SHORE_Z - CURVE;

/** The tunnel's centreline, between its bores, from the mainland. */
const CENTRE = planPath(START.x, START.z, 0, [
  { to: [FIRST_CURVE_X, START.z] },
  { radius: CURVE, turn: Math.PI / 2 },
  { to: [TUNNEL_RUN_X, SECOND_CURVE_Z] },
  { radius: CURVE, turn: -Math.PI / 2 },
  { line: 100 },
]).map((p) => ({ x: p.x, z: p.z, heading: p.heading }));

const ALONG: number[] = (() => {
  const s = [0];
  for (let i = 1; i < CENTRE.length; i++) s.push(s[i - 1]! + Math.hypot(CENTRE[i]!.x - CENTRE[i - 1]!.x, CENTRE[i]!.z - CENTRE[i - 1]!.z));
  return s;
})();
export const TUNNEL_LENGTH = ALONG.at(-1)!;
/** Where the second curve ends (it's at the shore road's line from here): the airport cut's portal. */
const SHORE_S = ALONG[CENTRE.findIndex((p) => Math.abs(p.z - TUNNEL_SHORE_Z) < 1e-3 && Math.abs(p.heading) < 1e-6)]!;

/**
 * The road's height along the centreline: level off the mainland, down at 7 % to 15 m under the water, level along the
 * seabed, and up at 7 % from the airport portal (6 m down where the second curve ends) to the shore road.
 */
const ROAD_H = 0.02;
const PROFILE = verticalProfile(
  [
    [0, ROAD_H],
    [LEVEL_RUN, ROAD_H],
    [LEVEL_RUN + (ROAD_H - TUNNEL_LOW) / TUNNEL_GRADE, TUNNEL_LOW],
    [SHORE_S - (-TUNNEL_COVER - TUNNEL_LOW) / TUNNEL_GRADE, TUNNEL_LOW],
    [SHORE_S + (ROAD_H + TUNNEL_COVER) / TUNNEL_GRADE, ROAD_H],
    [TUNNEL_LENGTH, ROAD_H],
  ],
  VERTICAL_CURVE,
);
export const tunnelRoadHeight = (s: number): number => PROFILE(s);
/** Where the road comes up out of the airport cut onto the shore road (x): the kerb road starts here. */
export const TUNNEL_SHORE_END = CENTRE.at(-1)!.x;

/** The shore road's half width at the airport end (airport-roads.ts's kerb road is 10 m wide). */
const SHORE_ROAD_HALF = 5;
/** How far past the airport cut's end each bore's outer half, wider than the kerb road, tapers into it (m). */
export const TUNNEL_TAPER = 30;
/** A bore's outer edge off the tunnel's centreline. */
const BORE_OUTER = TUNNEL_BORE_OFFSET + TUNNEL_BORE_WIDTH / 2;
/**
 * The merge tapers at the airport end: the two bores together are wider than the kerb road they come up onto, so past
 * the cut's end each one's outer half narrows into the road over TUNNEL_TAPER, paved (tunnel-view.ts) and kept clear of
 * the kerb's lamps and palms, so a car that comes out of the tunnel in the middle of its bore drives on into the road's
 * lane instead of into a lamp post. Each is a triangle on the plan, [x, z] corners.
 */
export const TUNNEL_TAPERS: readonly (readonly [number, number])[][] = [1, -1].map((side) => [
  [TUNNEL_SHORE_END, TUNNEL_SHORE_Z + side * BORE_OUTER],
  [TUNNEL_SHORE_END, TUNNEL_SHORE_Z + side * SHORE_ROAD_HALF],
  [TUNNEL_SHORE_END + TUNNEL_TAPER, TUNNEL_SHORE_Z + side * SHORE_ROAD_HALF],
]);

/** Whether (x, z) is by a taper: along it, and from the road's edge to `pad` past the bore's outer edge. */
export function nearTunnelTaper(x: number, z: number, pad = 1): boolean {
  const across = Math.abs(z - TUNNEL_SHORE_Z);
  return x > TUNNEL_SHORE_END && x < TUNNEL_SHORE_END + TUNNEL_TAPER && across > SHORE_ROAD_HALF && across < BORE_OUTER + pad;
}

/** A bore: `side` 1 is right of the centreline going from the mainland, -1 left; points run in its direction of travel. */
function bore(id: string, side: 1 | -1): Viaduct {
  const points = CENTRE.map((p, i) => ({ x: p.x - Math.sin(p.heading) * side * TUNNEL_BORE_OFFSET, z: p.z + Math.cos(p.heading) * side * TUNNEL_BORE_OFFSET, s: ALONG[i]! }));
  if (side < 0) points.reverse();
  const v = buildViaduct({ id, path: points, height: () => 0, width: TUNNEL_BORE_WIDTH, depth: BORE_DEPTH, closed: false });
  // Heights from the centreline's own distance, so both bores stand level across the tunnel.
  return { ...v, points: v.points.map((q, i): ViaductPoint => ({ x: q.x, z: q.z, h: PROFILE(points[i]!.s) })), tunnel: true };
}

/** The bore to the airport (right-hand traffic: the south and west side going out), and the bore back. */
export const TUNNEL_TO_AIRPORT = bore('tunnel-to-airport', 1);
export const TUNNEL_TO_MAINLAND = bore('tunnel-to-mainland', -1);

// ---------------------------------------------------------------------------------------------------------------
// The apron road's underpass

/**
 * The airport's apron road, in front of the airline hangars, goes underground so aircraft taxi from the hangars to the
 * runway over it (docs/FORK-ROADMAP.md). Built as the Mudshark Tunnel is (the same bores, walls, roof, cut and dry
 * volume), as one one-way bore that is a loop: from the at-grade apron road (AIRPORT_UNDERPASS_EAST) the westbound bore
 * goes down a 7 % open cut on the road's line, under its roof where it is 6 m down, west under the apron in front of
 * the hangars, round a turning loop under the apron's west end, and back east in the eastbound bore beside it, up the
 * same cut onto the road. Right-hand traffic: westbound on the north side, eastbound on the south, a median between.
 *
 * The loop is a light bulb: a right turn of APRON_LOOP_SWING at APRON_LOOP_EASE, a left turn all the way round at
 * APRON_LOOP_RADIUS, and a right turn of APRON_LOOP_SWING again, which lands it in the eastbound bore's line. About
 * 35 m long west of AIRPORT_UNDERPASS_LOOP_X and 28 m across, clear of the Mudshark Tunnel's run along x 182 below.
 */
export const APRON_LOOP_RADIUS = 14;
const APRON_LOOP_EASE = 14;
/** The swing that brings the loop out exactly in the other bore's line (solved for the radii above). */
const APRON_LOOP_SWING = 0.84425;
/** The underpass's road level under the apron: half a metre under a portal's depth, so the ramp is fully down by its roof. */
const APRON_LOW = -TUNNEL_COVER - 0.5;

const APRON_PATH = planPath(AIRPORT_UNDERPASS_EAST, AIRPORT_APRON_Z - TUNNEL_BORE_OFFSET, Math.PI, [
  { to: [AIRPORT_UNDERPASS_LOOP_X, AIRPORT_APRON_Z - TUNNEL_BORE_OFFSET] },
  { radius: APRON_LOOP_EASE, turn: APRON_LOOP_SWING },
  { radius: APRON_LOOP_RADIUS, turn: -(Math.PI + 2 * APRON_LOOP_SWING) },
  { radius: APRON_LOOP_EASE, turn: APRON_LOOP_SWING },
  { to: [AIRPORT_UNDERPASS_EAST, AIRPORT_APRON_Z + TUNNEL_BORE_OFFSET] },
]);

/** The road's height along the loop: down the cut, level under the apron and round the loop, and up the cut again. */
const APRON_RAMP = (ROAD_H - APRON_LOW) / TUNNEL_GRADE;
const APRON_BASE = buildViaduct({ id: 'apron-underpass', path: APRON_PATH.map((p) => ({ x: p.x, z: p.z })), height: () => 0, width: TUNNEL_BORE_WIDTH, depth: BORE_DEPTH, closed: false });
const APRON_LENGTH = APRON_BASE.s.at(-1)!;
const APRON_PROFILE = verticalProfile(
  [
    [0, ROAD_H],
    [APRON_RAMP, APRON_LOW],
    [APRON_LENGTH - APRON_RAMP, APRON_LOW],
    [APRON_LENGTH, ROAD_H],
  ],
  VERTICAL_CURVE,
);
export const APRON_UNDERPASS: Viaduct = { ...APRON_BASE, points: APRON_BASE.points.map((q, i): ViaductPoint => ({ x: q.x, z: q.z, h: APRON_PROFILE(APRON_BASE.s[i]!) })), tunnel: true };

/** The underpass's cut: from the road's end down the ramp to where the road is a portal's depth down (under its roof from there). */
export const APRON_CUT_LENGTH = ((): number => {
  let s = 0;
  while (APRON_PROFILE(s) > -TUNNEL_COVER) s += 0.25;
  return s;
})();

/** Every bore: the Mudshark Tunnel's two, and the apron road's underpass loop. */
export const TUNNEL_BORES: readonly Viaduct[] = [TUNNEL_TO_AIRPORT, TUNNEL_TO_MAINLAND, APRON_UNDERPASS];

/** Half the tunnel's width outside its walls. */
export const TUNNEL_HALF = TUNNEL_BORE_OFFSET + TUNNEL_BORE_WIDTH / 2 + TUNNEL_WALL;

/**
 * The portal island: made land off the mainland's east shore that holds the first cut and the start of the first
 * curve, in two pieces (the curve's south side is its own, so the cruisers moored by the mainland's south seawall
 * still have water ahead of their bows). Its north shore is the cut's north wall (z 52): a beach's reach (2 x 37 m) of
 * water from Boomer Key's coast to the north.
 */
export const TUNNEL_PORTAL_LANDS: readonly Land[] = [
  { name: 'Mudshark portal', kind: 'land', west: 43, east: 192, north: 52, south: 76, ownShelf: true },
  { name: 'Mudshark portal south', kind: 'land', west: 150, east: 192, north: 76, south: 96, ownShelf: true },
];

/**
 * The tunnel's mouth on the mainland: from avenue 32's east kerb across the promenade to the portal island, as wide as
 * the two bores. The street runs on into it there, so the avenue's kerb is broken across it (block-view.ts) and the
 * promenade's lawn stops short of it (ground-zones.ts).
 */
export const TUNNEL_MOUTH = { west: START.x - 0.5, east: TUNNEL_PORTAL_LANDS[0]!.west, north: START.z - BORE_OUTER, south: START.z + BORE_OUTER } as const;

/** Whether a layout has the tunnel. */
export const hasTunnel = (lands: readonly { name: string }[]): boolean => lands.some((l) => l.name === TUNNEL_PORTAL_LANDS[0]!.name);

/**
 * The open cuts, as rectangles of ground taken away down to the road (both run straight along x): the portal island's,
 * from the mainland's shore to the first portal, and the airport's, from its portal to where the road is back up.
 */
export const TUNNEL_CUTS: readonly { west: number; east: number; north: number; south: number }[] = [
  { west: TUNNEL_PORTAL_LANDS[0]!.west, east: FIRST_CURVE_X, north: START.z - TUNNEL_HALF, south: START.z + TUNNEL_HALF },
  { west: TUNNEL_RUN_X + CURVE, east: TUNNEL_SHORE_END, north: TUNNEL_SHORE_Z - TUNNEL_HALF, south: TUNNEL_SHORE_Z + TUNNEL_HALF },
  // The apron road's underpass: its ramp down from the road's end.
  { west: AIRPORT_UNDERPASS_EAST - APRON_CUT_LENGTH, east: AIRPORT_UNDERPASS_EAST, north: AIRPORT_APRON_Z - TUNNEL_HALF, south: AIRPORT_APRON_Z + TUNNEL_HALF },
];

/**
 * The separate tunnels, each with its bores and cuts: the Mudshark Tunnel, and the apron road's underpass at the airport.
 * The client draws each as its own meshes, hidden past the draw distance from its own bounds, so the underpass isn't
 * drawn (or counted) from the mainland just because the Mudshark Tunnel is near.
 */
export const TUNNEL_SITES: readonly { name: string; bores: readonly Viaduct[]; cuts: typeof TUNNEL_CUTS }[] = [
  { name: 'mudshark-tunnel', bores: [TUNNEL_TO_AIRPORT, TUNNEL_TO_MAINLAND], cuts: TUNNEL_CUTS.slice(0, 2) },
  { name: 'apron-underpass', bores: [APRON_UNDERPASS], cuts: TUNNEL_CUTS.slice(2) },
];

/**
 * What the tunnel is at a point of its road (x, z, the road's height h): down in an open cut, still at street level
 * on the mainland before the first cut (just road), or under its roof.
 */
export function tunnelSection(x: number, z: number, h: number): 'cut' | 'surface' | 'covered' {
  if (tunnelCutAt(x, z) >= 0) return 'cut';
  return h > -0.3 ? 'surface' : 'covered';
}

/** A cut's index at (x, z), or -1. */
export const tunnelCutAt = (x: number, z: number): number => TUNNEL_CUTS.findIndex((c) => x > c.west && x < c.east && z > c.north && z < c.south);

const INDEX = new ViaductIndex(TUNNEL_BORES);
/** The bores' whole width, walls and all, for {@link tunnelUnder}: the roof spans the walls too. */
const WIDE = new ViaductIndex(TUNNEL_BORES.map((v) => ({ ...v, width: v.width + 2 * TUNNEL_WALL + 2 * (TUNNEL_BORE_OFFSET - TUNNEL_BORE_WIDTH / 2) })));

/**
 * The tunnel's road at (x, z) under something at height `ref`, if `ref` is inside it: under its roof (or, in an open
 * cut, under the ground's level, as the cut has none). A car on the ground over a covered stretch, or a swimmer over the
 * tube, is not inside it.
 */
export function tunnelRoadAt(x: number, z: number, ref: number): number | undefined {
  const s = INDEX.surfaceAt(x, z, ref);
  if (!s || (ref >= s.h + TUNNEL_COVER && tunnelCutAt(x, z) < 0)) return undefined;
  return s.h;
}

/** The road under (x, z) wherever the tunnel is there, whatever the height (inside its whole width, walls included). */
export function tunnelUnder(x: number, z: number): number | undefined {
  const s = WIDE.surfaceAt(x, z);
  return s?.h;
}

/**
 * The dry volume: true when (x, y, z) is inside a bore's air, between its road (less half a metre, for the wheels and
 * a body on the ground) and its ceiling. The sea, swimming, sinking and the underwater view leave it alone.
 */
export function tunnelDryAt(x: number, y: number, z: number): boolean {
  const s = WIDE.surfaceAt(x, z, y + 0.5);
  return !!s && y > s.h - 0.5 && y < s.h + TUNNEL_HEADROOM;
}

/** How far each wall, median and roof piece reaches past its joint with the next on a straight (m). */
const JOINT_OVERLAP = 0.15;

/** A static box turned to lie along a run (as viaduct-physics.ts's): centre, half sizes and turn. */
export interface TunnelBox {
  kind: 'wall' | 'roof';
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  q: { x: number; y: number; z: number; w: number };
}

/**
 * The tunnel's solids, beyond each bore's road and barriers (viaductColliders): along each straight run of a bore, its
 * outer wall (from under the road up to the roof where it's covered, or to a parapet over the ground in a cut), its
 * inner wall and its roof where it's covered. Runs are split where a cut ends, so a wall is the right one either side.
 */
export function tunnelStatics(bores: readonly Viaduct[] = TUNNEL_BORES): TunnelBox[] {
  const out: TunnelBox[] = [];
  for (const v of bores) {
    const runs = splitRuns(v);
    // A run's plan direction, to find the turn at each of its ends.
    const dir = (r: { i0: number; i1: number } | undefined): [number, number] | undefined => {
      if (!r) return undefined;
      const [a, b] = [v.points[r.i0]!, v.points[r.i1]!];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      return len < 1e-6 ? undefined : [(b.x - a.x) / len, (b.z - a.z) / len];
    };
    for (let r = 0; r < runs.length; r++) {
      const { i0, i1 } = runs[r]!;
      const [a, b] = [v.points[i0]!, v.points[i1]!];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 1e-6) continue;
      const [dx, dz] = [(b.x - a.x) / len, (b.z - a.z) / len];
      const grade = (b.h - a.h) / len;
      const q = runQuat(dx, dz, grade);
      const slope = Math.hypot(1, grade);
      // Each end reaches past its joint far enough to close the wedge on the outside of a bend, out to the farthest
      // face (the roof's and the median's, TUNNEL_BORE_OFFSET from the bore's line), so no daylight, sea or seabed
      // shows between the pieces round a curve; on a straight it's the plain 15 cm overlap. A piece tilted to its grade
      // leans its end back by the grade over its height, so it reaches that much further too (the plumb wall of a cut
      // doesn't lean, and stops short of the headwall over the portal).
      const reach = (other: [number, number] | undefined, lean: number): number => {
        if (!other) return JOINT_OVERLAP;
        const turn = Math.abs(Math.atan2(dx * other[1] - dz * other[0], dx * other[0] + dz * other[1]));
        return JOINT_OVERLAP + TUNNEL_BORE_OFFSET * Math.tan(Math.min(turn, 0.5) / 2) + lean;
      };
      const tilt = (TUNNEL_COVER + BORE_DEPTH) * Math.abs(grade);
      const [e0, e1] = [reach(dir(runs[r - 1]), tilt), reach(dir(runs[r + 1]), tilt)];
      const [p0, p1] = [reach(dir(runs[r - 1]), 0), reach(dir(runs[r + 1]), 0)];
      const half = (len * slope + e0 + e1) / 2;
      // The box's centre moves along the run by half the difference of its two ends' reach.
      const shift = (e1 - e0) / 2 / slope;
      const [mx, mz, mh] = [(a.x + b.x) / 2 + dx * shift, (a.z + b.z) / 2 + dz * shift, (a.h + b.h) / 2 + grade * shift];
      const [ux, uy, uz] = [(-dx * grade) / slope, 1 / slope, (-dz * grade) / slope];
      // A box `off` right of the bore's line (right of travel is (-dz, dx)), from y0 to y1 over its road, hz across.
      const box = (kind: TunnelBox['kind'], off: number, y0: number, y1: number, hz: number): TunnelBox => {
        const [cx, cz] = [mx - dz * off, mz + dx * off];
        const lift = (y0 + y1) / 2;
        return { kind, x: cx + ux * lift, y: mh + uy * lift, z: cz + uz * lift, hx: half, hy: (y1 - y0) / 2, hz, q };
      };
      // Each bore's right is the tunnel's outside (right-hand traffic both ways); the centreline is on its left.
      const edge = TUNNEL_BORE_WIDTH / 2 + TUNNEL_WALL / 2;
      // The median from the bore's inside edge to the centreline (the other bore's half meets it there).
      const [m0, m1] = [-TUNNEL_BORE_OFFSET, -TUNNEL_BORE_WIDTH / 2];
      const section = tunnelSection(mx, mz, mh);
      if (section === 'surface') continue;
      if (section === 'cut') {
        // In a cut: the outer retaining wall up to a parapet over the ground, and a solid median to barrier height.
        // The outer wall stands plumb (level along the run) from under the lower end's road to the parapet's top, since
        // the ground it holds back is level while the road falls away from it.
        const plumb = (p1 - p0) / 2 - shift;
        const [cx, cz] = [mx + dx * plumb - dz * edge, mz + dz * plumb + dx * edge];
        const [y0, y1] = [Math.min(a.h, b.h) - BORE_DEPTH, Math.max(TUNNEL_PARAPET, Math.max(a.h, b.h) + TUNNEL_PARAPET)];
        out.push({ kind: 'wall', x: cx, y: (y0 + y1) / 2, z: cz, hx: (len + p0 + p1) / 2, hy: (y1 - y0) / 2, hz: TUNNEL_WALL / 2, q: runQuat(dx, dz, 0) });
        out.push(box('wall', (m0 + m1) / 2, -BORE_DEPTH, TUNNEL_PARAPET, (m1 - m0) / 2));
        continue;
      }
      out.push(box('wall', edge, -BORE_DEPTH, TUNNEL_HEADROOM, TUNNEL_WALL / 2));
      out.push(box('wall', (m0 + m1) / 2, -BORE_DEPTH, TUNNEL_HEADROOM, (m1 - m0) / 2));
      // The roof from the outer wall's face to the centreline (the other bore's roof meets it there).
      const [r0, r1] = [-TUNNEL_BORE_OFFSET, TUNNEL_BORE_WIDTH / 2 + TUNNEL_WALL];
      out.push(box('roof', (r0 + r1) / 2, TUNNEL_HEADROOM, TUNNEL_COVER, (r1 - r0) / 2));
    }
  }
  return out;
}

/** A bore's straight runs (viaductRuns), also split where it goes in or out of a cut. */
function splitRuns(v: Viaduct): { i0: number; i1: number }[] {
  const inCut = (i: number) => tunnelCutAt(v.points[i]!.x, v.points[i]!.z) >= 0;
  return viaductRuns(v).flatMap(({ i0, i1 }) => {
    const out: { i0: number; i1: number }[] = [];
    let start = i0;
    for (let i = i0 + 1; i < i1; i++) {
      if (inCut(i) !== inCut(i - 1)) {
        out.push({ i0: start, i1: i });
        start = i;
      }
    }
    out.push({ i0: start, i1 });
    return out;
  });
}

/** A seawall the tube passes through: the shore's line (z), the span along it (x) and the roof's top there. */
export interface TunnelSeawallGap {
  at: number;
  from: number;
  to: number;
  top: number;
}

/**
 * Where the tube passes through a seawall: the portal island's south shore (on the first curve) and the airport
 * island's north shore (on the run). The seawall stands only over the roof there (physics.ts, block-view.ts).
 */
export function tunnelSeawallGaps(): TunnelSeawallGap[] {
  return [TUNNEL_PORTAL_LANDS[1]!.south, AIRPORT_NORTH_SHORE].map((z) => {
    let [from, to, low] = [Infinity, -Infinity, -Infinity];
    for (let x = TUNNEL_RUN_X - 60; x <= TUNNEL_RUN_X + 60; x += 0.25) {
      for (const dz of [-0.5, 0, 0.5]) {
        const h = tunnelUnder(x, z + dz);
        if (h === undefined) continue;
        from = Math.min(from, x);
        to = Math.max(to, x);
        low = Math.max(low, h);
      }
    }
    return { at: z, from: from - 0.5, to: to + 0.5, top: low + TUNNEL_COVER };
  });
}

/**
 * Traffic's lanes through the tunnel, one per bore (lanes.ts joins each end to the street lane heading the same way:
 * street 61 at the mainland, where the way in waits for avenue 32's lights, and the kerb road at the airport). They are the highway's network, like the interchange's
 * ramps: the city's own cars stay in the city, and the tunnel's cars are its own (server traffic.ts).
 */
export const TUNNEL_RAMPS: readonly Ramp[] = [TUNNEL_TO_AIRPORT, TUNNEL_TO_MAINLAND].map((viaduct) => ({
  viaduct,
  laneFrom: 1,
  laneTo: viaduct.s.at(-1)! - 1,
  speed: TUNNEL_SPEED,
  ...(viaduct === TUNNEL_TO_AIRPORT ? { signalled: true } : {}),
}));

/** A sign over a bore's mouth: its face's centre, which way it faces (unit, towards the traffic coming in) and size (m). */
export interface TunnelSign {
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  w: number;
  h: number;
}

/**
 * The green "Mudshark Tunnel" signs: one over the mouth of each bore where traffic goes in under the roof, on the
 * portal's headwall (between the roof's underside and the parapet), facing down the cut at the cars coming in.
 */
export function tunnelSigns(): TunnelSign[] {
  const out: TunnelSign[] = [];
  // The Mudshark Tunnel's own two bores: the apron underpass (a bore too) carries no name.
  for (const v of [TUNNEL_TO_AIRPORT, TUNNEL_TO_MAINLAND]) {
    for (let i = 0; i + 1 < v.points.length; i++) {
      const [a, b] = [v.points[i]!, v.points[i + 1]!];
      if (tunnelCutAt(a.x, a.z) < 0 || tunnelCutAt(b.x, b.z) >= 0 || b.h > -0.3) continue;
      // Where the bore leaves the cut, between a (in it) and b (under the roof).
      let [lo, hi] = [0, 1];
      for (let k = 0; k < 30; k++) {
        const t = (lo + hi) / 2;
        if (tunnelCutAt(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) >= 0) lo = t;
        else hi = t;
      }
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const [dx, dz] = [(b.x - a.x) / len, (b.z - a.z) / len];
      const [x, z, h] = [a.x + (b.x - a.x) * lo, a.z + (b.z - a.z) * lo, a.h + (b.h - a.h) * lo];
      const [y0, y1] = [h + TUNNEL_HEADROOM, TUNNEL_PARAPET];
      const size = Math.min(1.8, y1 - y0 - 0.2);
      // On the headwall's face (it stands on the cut's end, TUNNEL_WALL thick), a hand's width proud of it.
      const off = TUNNEL_WALL / 2 + 0.06;
      out.push({ x: x - dx * off, y: (y0 + y1) / 2, z: z - dz * off, nx: -dx, nz: -dz, w: 6.4, h: size });
    }
  }
  return out;
}
