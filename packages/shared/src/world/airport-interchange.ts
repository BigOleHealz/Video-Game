import { buildViaduct, planPath, verticalProfile, VIADUCT_BARRIER_WIDTH, type BarrierGap, type PathPiece, type Viaduct } from '../viaduct';
import type { Ramp, Road } from './block';
import { APPROACH_DEPTH, CARRIAGEWAY, EB_Z, HIGHWAY_EAST, HIGHWAY_LANE_OFFSET, HIGHWAY_PROFILE, HIGHWAY_SPEED, HIGHWAY_WEST, HIGHWAY_WIDTH, MEDIAN, OUTER_SHOULDER, PARAPET_END, WB_Z } from './isla-highway';
import { CROSSING_Z } from './isla-larga';
import { AIRPORT_ISLAND, AIRPORT_SPUR_X } from './isla-larga';
import { PILAR_MIDDLE, PILAR_STREET_WIDTH } from './cayo-pilar';
import { TUNNEL_SHORE_END, TUNNEL_SHORE_Z } from './mudshark-tunnel';

/**
 * The highway's interchange at Cayo Pilar (docs/PLAN.md, "Port the brother's airport, Mudshark Tunnel, Cayo Pilar and
 * Fort Boomer"): a diamond at the island's middle avenue (x 646), in place of the airport trumpet it replaced. Every
 * movement between the highway and the island, so Pilar, the airport (over the drawbridge from Pilar's south shore)
 * and Isla Larga all reach each other, on one-lane ramps with only merges and diverges up top.
 *
 *  - South side (eastbound): off by a taper and a short deceleration lane on the climb from the mainland, out on a
 *    reverse curve to run beside the deck on its own girder, down to a short ramp street across the middle avenue;
 *    on from that street's east end, up beside the deck, in on a reverse curve to an acceleration lane and a taper.
 *  - North side (westbound): the same, mirrored: off east of the avenue, on west of it.
 *
 * How a ramp meets the highway, as on a real interchange: the ramp's own deck overlaps the carriageway's outer
 * shoulder, so its lane runs right beside the outer through lane (an auxiliary lane), with a 75 m reverse-curve taper
 * at its tip. Where the ramp turns away, the lines part at the gore and the paved gore between them widens until the
 * ramp's deck edge leaves the carriageway's: the nose, where the two barriers meet back to back. Past it the decks are
 * separate structures. Both share the highway's height up to the nose (the ramp follows the highway's profile there),
 * so a car sees one road surface across the join. Past the nose each ramp runs straight beside the deck, a metre off
 * its edge, down (or up) about 12 m at under 7 % between the island's piers.
 */

/** One lane between barriers: 3.65 m, a 1.2 m left and 2.4 m right shoulder, the barriers' feet (m). */
export const SLIP_WIDTH = 7.5;
/** A ramp's girder under its road (m). */
export const SLIP_DEPTH = 1.8;
/** Road height where a ramp meets its street (the island's roads stand a couple of centimetres over the ground). */
const PAD_H = 0.02;
/** Fastest a ramp is driven (m/s, 56 mph); the curves set lower speeds (lanes.ts). */
export const SLIP_SPEED = 25;
/** The island's two-lane streets put traffic 2.5 m right of the centre line (lanes.ts LANE_OFFSET). */
const STREET_LANE = 2.5;

// ---------------------------------------------------------------------------------------------------------------
// Where a ramp meets a carriageway

/** The outer through lane's edge, from a carriageway's centre line (m): its outer shoulder lies past it. */
export const THROUGH_EDGE = CARRIAGEWAY / 2 - OUTER_SHOULDER;
/**
 * A ramp's centreline outside the through lane's edge where its lane runs alongside as an auxiliary lane: the ramp's
 * left line (1.3 to 1.45 m from its deck's left edge) on the through lane's edge line.
 */
export const AUX_OFFSET = 2.45;
/** At the taper's tip: the ramp's right edge on the carriageway's, so its outer barrier carries the carriageway's on. */
export const TIP_OFFSET = OUTER_SHOULDER - SLIP_WIDTH / 2;
/** The taper: a reverse curve, 75 m along the highway, out from the tip to the auxiliary lane (3.2 m). */
export const TAPER_LENGTH = 75;
const TAPER_TURN = 2 * Math.atan((AUX_OFFSET - TIP_OFFSET) / TAPER_LENGTH);
const TAPER_RADIUS = TAPER_LENGTH / (2 * Math.sin(TAPER_TURN));
const TAPER_OUT: readonly PathPiece[] = [{ radius: TAPER_RADIUS, turn: TAPER_TURN }, { radius: TAPER_RADIUS, turn: -TAPER_TURN }];
const TAPER_IN: readonly PathPiece[] = [{ radius: TAPER_RADIUS, turn: -TAPER_TURN }, { radius: TAPER_RADIUS, turn: TAPER_TURN }];

/** The two carriageways: their outer through-lane edge, deck edge and which way is outward (z), and travel along x. */
const SIDES = {
  eb: { id: 'highway-eb', through: EB_Z + THROUGH_EDGE, edge: EB_Z + CARRIAGEWAY / 2, out: 1, dir: 1 },
  wb: { id: 'highway-wb', through: WB_Z - THROUGH_EDGE, edge: WB_Z - CARRIAGEWAY / 2, out: -1, dir: -1 },
} as const;
type Side = keyof typeof SIDES;

/**
 * Where a ramp meets the highway, along the ramp (s, m): its taper's tip at one end, the end of the taper, the gore
 * (where its lines part from the through lane's) and the nose (where its deck's inner edge leaves the carriageway's
 * and the two barriers start back to back). An exit runs tip, taper, gore, nose; an entry nose, gore, taper, tip.
 */
export interface RampJunction {
  ramp: string;
  carriageway: string;
  kind: 'exit' | 'entry';
  /** The through lane's edge line, the carriageway's deck edge (z) and which way is outward from the highway. */
  throughZ: number;
  edgeZ: number;
  out: 1 | -1;
  /** Along the ramp. */
  tipS: number;
  taperS: number;
  goreS: number;
  noseS: number;
  /** Along the highway (x): the tip, and the nose at the ramp's inner deck edge. The carriageway is open between. */
  tipX: number;
  noseX: number;
  /** Where the nose's section (square to the ramp there) crosses the through lane's edge line (x). */
  noseThroughX: number;
}

/** A barrier nose: where two barriers meet back to back, the way it faces, and whether a crash cushion guards it. */
export interface BarrierNose {
  x: number;
  z: number;
  h: number;
  /** Unit plan direction the nose faces (the way traffic comes at it, for a cushion; else down the gore). */
  dx: number;
  dz: number;
  cushion: boolean;
  /** The ramp it's drawn with. */
  owner: string;
  /** Its grade along (dx, dz). */
  grade: number;
}

/** A crash cushion's plan length and width, and its height (m): a nine-bay redirective attenuator in front of a nose. */
export const CUSHION = { length: 6.4, width: 0.86, height: 0.84 } as const;

// ---------------------------------------------------------------------------------------------------------------
// Paths

type Pt = { x: number; z: number };

/** Plan distances along a path to each of its points. */
function along(path: readonly Pt[]): number[] {
  const s = [0];
  for (let i = 1; i < path.length; i++) s.push(s[i - 1]! + Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.z - path[i - 1]!.z));
  return s;
}

/** A point on a path at plan distance s, with its unit heading. */
function poseOn(path: readonly Pt[], s: readonly number[], at: number): { x: number; z: number; dx: number; dz: number } {
  let i = 0;
  while (i < path.length - 2 && s[i + 1]! < at) i++;
  const [a, b] = [path[i]!, path[i + 1]!];
  const len = s[i + 1]! - s[i]! || 1;
  const t = Math.max(0, Math.min(1, (at - s[i]!) / len));
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len };
}

/**
 * The junction of a ramp's path with a carriageway: its tip at the path's start (an exit) or end (an entry), and the
 * taper's end, gore and nose found along it from there.
 */
function junctionOf(id: string, path: readonly Pt[], side: Side, kind: 'exit' | 'entry'): RampJunction {
  const c = SIDES[side];
  const s = along(path);
  const length = s.at(-1)!;
  // Walked from the tip: the plan distance from it, and the outward offsets of the centre (from the through edge) and
  // of the inner deck edge (from the carriageway's edge).
  const w = SLIP_WIDTH / 2;
  const fromTip = (d: number) => (kind === 'exit' ? d : length - d);
  const offsets = (d: number) => {
    const p = poseOn(path, s, fromTip(d));
    // The inner edge is the ramp's left: (dz, -dx) of its heading.
    const centre = (p.z - c.through) * c.out;
    const inner = (p.z + p.dx * -w - c.edge) * c.out;
    return { p, centre, inner };
  };
  let taper = 0;
  let gore = 0;
  let nose = 0;
  for (let d = 0; d <= length; d += 0.25) {
    const o = offsets(d);
    if (!taper && o.centre >= AUX_OFFSET - 0.01) taper = d;
    if (taper && !gore && o.centre > AUX_OFFSET + 0.02) gore = d;
    if (gore && o.inner >= 0) {
      nose = d;
      break;
    }
  }
  if (!nose) throw new Error(`airport interchange: ${id} never leaves the carriageway`);
  const n = offsets(nose).p;
  const tip = kind === 'exit' ? path[0]! : path.at(-1)!;
  // The inner edge there (left of the heading), and on along the section (its right, (-dz, dx)) to the through edge.
  const [ix, iz] = [n.x + n.dz * w, n.z - n.dx * w];
  const across = (c.through - iz) / n.dx;
  return {
    ramp: id,
    carriageway: c.id,
    kind,
    throughZ: c.through,
    edgeZ: c.edge,
    out: c.out,
    tipS: fromTip(0),
    taperS: fromTip(taper),
    goreS: fromTip(gore),
    noseS: fromTip(nose),
    tipX: tip.x,
    noseX: ix,
    noseThroughX: ix - n.dz * across,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Profiles

/** A ramp's vertical curves (m): gentle enough at ramp speeds (under 0.1 g at 25 m/s needs 640 m). */
const RAMP_CURVE = 640;

/**
 * A ramp's road height along it: the highway's own between the tip and the nose (the two decks are one road there),
 * then down or up through `pvis` (distance along, height) to its other end, the first vertical curve starting at the
 * nose with the highway's grade, so there's no kink where the ramp leaves.
 */
function tiedProfile(path: readonly Pt[], j: RampJunction, pvis: readonly (readonly [number, number])[]): (d: number) => number {
  const s = along(path);
  const hw = (d: number) => HIGHWAY_PROFILE(poseOn(path, s, d).x);
  const N = j.noseS;
  const hN = hw(N);
  const g = (hw(N + 1) - hw(N - 1)) / 2;
  const exit = j.kind === 'exit';
  // How far from the nose the tangent runs on to its point of intersection: the curve's half length, so it starts at
  // the nose and no sooner.
  const other = exit ? pvis[0]! : pvis.at(-1)!;
  let c = 20;
  for (let k = 0; k < 20; k++) {
    const g2 = exit ? (other[1] - (hN + g * c)) / (other[0] - N - c) : ((hN - g * c) - other[1]) / (N - c - other[0]);
    c = Math.max(1, (RAMP_CURVE * Math.abs(g2 - g)) / 2) + 0.5;
  }
  const tie: (readonly [number, number])[] = exit
    ? [[N - 200, hN - 200 * g], [N + c, hN + g * c], ...pvis]
    : [...pvis, [N - c, hN - g * c], [N + 200, hN + 200 * g]];
  const v = verticalProfile(tie, RAMP_CURVE);
  return (d: number) => ((exit ? d <= N : d >= N) ? hw(d) : v(d));
}

function buildRamp(id: string, path: Pt[], height: (d: number) => number, gaps: BarrierGap[], lane: [number, number]): Ramp {
  const length = along(path).at(-1)!;
  const viaduct = buildViaduct({ id, path, height: (d) => height(d), width: SLIP_WIDTH, depth: SLIP_DEPTH, gaps });
  return { viaduct, laneFrom: lane[0], laneTo: length - lane[1], speed: SLIP_SPEED };
}

/** How far along a ramp's taper traffic's lane starts (or before its end it stops), joined to the highway's lane. */
const JOIN_RUN = 20;

// ---------------------------------------------------------------------------------------------------------------
// The four ramps

/** A ramp's centreline beside the deck past the nose (z): a metre off the carriageway's outer edge. */
export const RAMP_SOUTH_Z = SIDES.eb.edge + 1 + SLIP_WIDTH / 2;
export const RAMP_NORTH_Z = SIDES.wb.edge - 1 - SLIP_WIDTH / 2;
/** Where each ramp meets its ramp street on the ground (x): either side of the middle avenue. */
/** How far either side of the middle avenue the ramps reach the ground (m). */
export const PILAR_RAMP_STREET = 30;
const FOOT_WEST = PILAR_MIDDLE - PILAR_RAMP_STREET;
const FOOT_EAST = PILAR_MIDDLE + PILAR_RAMP_STREET;
/** The reverse curve between the auxiliary lane's line and the line beside the deck. */
const SWING_RADIUS = 400;
/** How long a ramp runs straight beside the deck from its foot before it swings in (or after it swings out): its slope's length. */
const SLOPE_RUN = 215;
/** Deceleration and acceleration lanes (m): the exits' short (the west exit is on the climb off the mainland), the entries' as long as there's room. */
const DECEL = 30;
const ACCEL_EAST = 150;
const ACCEL_WEST = 55;

/** The reverse curve from one line to another `shift` metres to the left (+) or right (-) of the heading. */
function swing(shift: number): PathPiece[] {
  const turn = Math.acos(1 - Math.abs(shift) / (2 * SWING_RADIUS));
  const t = Math.sign(shift) * turn;
  return [{ radius: SWING_RADIUS, turn: t }, { radius: SWING_RADIUS, turn: -t }];
}
/** A swing's run along the highway. */
const swingRun = (shift: number) => 2 * SWING_RADIUS * Math.sin(Math.acos(1 - Math.abs(shift) / (2 * SWING_RADIUS)));

const plan = (x: number, z: number, heading: number, pieces: readonly PathPiece[]) => planPath(x, z, heading, pieces).map((p) => ({ x: p.x, z: p.z }));

/** An exit: from its taper's tip on the carriageway, out to the line beside the deck, and straight down it to its foot. */
function exitPath(side: Side, foot: number): Pt[] {
  const c = SIDES[side];
  const besideZ = side === 'eb' ? RAMP_SOUTH_Z : RAMP_NORTH_Z;
  const auxZ = c.through + c.out * AUX_OFFSET;
  const shift = (besideZ - auxZ) * c.dir;
  const tipX = foot - c.dir * (SLOPE_RUN + swingRun(shift) + DECEL + TAPER_LENGTH);
  return plan(tipX, c.through + c.out * TIP_OFFSET, c.dir > 0 ? 0 : Math.PI, [...TAPER_OUT, { line: DECEL }, ...swing(shift), { to: [foot, besideZ] }]);
}

/** An entry: from its foot on the ground, straight up beside the deck, in to the auxiliary lane and its taper's tip. */
function entryPath(side: Side, foot: number, accel: number): Pt[] {
  const c = SIDES[side];
  const besideZ = side === 'eb' ? RAMP_SOUTH_Z : RAMP_NORTH_Z;
  const auxZ = c.through + c.out * AUX_OFFSET;
  const shift = (auxZ - besideZ) * c.dir;
  return plan(foot, besideZ, c.dir > 0 ? 0 : Math.PI, [{ line: SLOPE_RUN }, ...swing(shift), { line: accel }, ...TAPER_IN]);
}

const EB_EXIT = (() => {
  const path = exitPath('eb', FOOT_WEST);
  return { path, junction: junctionOf('ramp-pilar-eb-off', path, 'eb', 'exit') };
})();
const EB_ENTRY = (() => {
  const path = entryPath('eb', FOOT_EAST, ACCEL_EAST);
  return { path, junction: junctionOf('ramp-pilar-eb-on', path, 'eb', 'entry') };
})();
const WB_EXIT = (() => {
  const path = exitPath('wb', FOOT_EAST);
  return { path, junction: junctionOf('ramp-pilar-wb-off', path, 'wb', 'exit') };
})();
const WB_ENTRY = (() => {
  const path = entryPath('wb', FOOT_WEST, ACCEL_WEST);
  return { path, junction: junctionOf('ramp-pilar-wb-on', path, 'wb', 'entry') };
})();

const lengthOf = (path: readonly Pt[]) => along(path).at(-1)!;

const exitRamp = (e: { path: Pt[]; junction: RampJunction }): Ramp =>
  buildRamp(e.junction.ramp, e.path, tiedProfile(e.path, e.junction, [[lengthOf(e.path), PAD_H]]), [{ side: -1, s0: -1, s1: e.junction.noseS }], [JOIN_RUN, 0]);
const entryRamp = (e: { path: Pt[]; junction: RampJunction }): Ramp =>
  buildRamp(e.junction.ramp, e.path, tiedProfile(e.path, e.junction, [[0, PAD_H]]), [{ side: -1, s0: e.junction.noseS, s1: lengthOf(e.path) + 1 }], [0, JOIN_RUN]);

const EB_OFF = exitRamp(EB_EXIT);
const EB_ON = entryRamp(EB_ENTRY);
const WB_OFF = exitRamp(WB_EXIT);
const WB_ON = entryRamp(WB_ENTRY);

/**
 * The ramp streets: from the west ramps' feet to the east ramps', across the middle avenue (a signalled crossing, like
 * any of the island's). Each lies so that the lane its ramps use runs on in line with them: the south street's
 * eastbound lane on the south ramps' line, the north street's westbound lane on the north ramps'.
 */
export const PILAR_RAMP_ROADS: readonly Road[] = [
  { axis: 'ew', at: RAMP_SOUTH_Z - STREET_LANE, width: PILAR_STREET_WIDTH, from: FOOT_WEST, to: FOOT_EAST, frontsAlong: true },
  { axis: 'ew', at: RAMP_NORTH_Z + STREET_LANE, width: PILAR_STREET_WIDTH, from: FOOT_WEST, to: FOOT_EAST, frontsAlong: true },
];

export const INTERCHANGE_RAMPS: readonly Ramp[] = [WB_OFF, EB_OFF, WB_ON, EB_ON];
export const INTERCHANGE_RAMP_VIADUCTS: readonly Viaduct[] = INTERCHANGE_RAMPS.map((r) => r.viaduct);
/** Each ramp's junction with the highway. */
export const RAMP_JUNCTIONS: readonly RampJunction[] = [WB_EXIT.junction, EB_EXIT.junction, WB_ENTRY.junction, EB_ENTRY.junction];

/** Where each ramp leaves or joins the highway: the stretch of carriageway (x) open to it, from the tip to the nose. */
const gap = (j: RampJunction) => ({ from: Math.min(j.tipX, j.noseX), to: Math.max(j.tipX, j.noseX) });
export const RAMP_JOINS = {
  ebExit: gap(EB_EXIT.junction),
  ebEntry: gap(EB_ENTRY.junction),
  wbExit: gap(WB_EXIT.junction),
  wbEntry: gap(WB_ENTRY.junction),
} as const;

/** The free-flowing nodes on the highway, at each taper's tip, where traffic carries straight on or takes a ramp: no signals (lanes.ts). */
export const RAMP_NODES: readonly number[] = [RAMP_JOINS.ebExit.from, RAMP_JOINS.wbEntry.from, RAMP_JOINS.wbExit.to, RAMP_JOINS.ebEntry.to];

/**
 * The barrier noses: at each junction's nose (a crash cushion in front of the exits'; the entries' face down their
 * gores, away from traffic).
 */
export const BARRIER_NOSES: readonly BarrierNose[] = (() => {
  const out: BarrierNose[] = [];
  const at = (r: Ramp, d: number) => {
    const v = r.viaduct;
    const s = along(v.points);
    const p = poseOn(v.points, s, d);
    const i = Math.max(0, s.findIndex((q) => q >= d) - 1);
    const grade = (v.points[Math.min(i + 1, v.points.length - 1)]!.h - v.points[i]!.h) / (s[i + 1]! - s[i]! || 1);
    return { ...p, h: v.points[i]!.h + grade * (d - s[i]!), grade };
  };
  for (const [r, j] of [[WB_OFF, WB_EXIT.junction], [EB_OFF, EB_EXIT.junction], [WB_ON, WB_ENTRY.junction], [EB_ON, EB_ENTRY.junction]] as const) {
    const p = at(r, j.noseS);
    const w = SLIP_WIDTH / 2;
    // The point where the two barriers' backs meet: the ramp's inner edge (its left), the carriageway's edge there.
    const [x, z] = [p.x + p.dz * w, j.edgeZ];
    // Faces back up the gore, along the bisector of the highway's and the ramp's headings.
    const dirX = SIDES[j.carriageway === 'highway-eb' ? 'eb' : 'wb'].dir;
    const [bx, bz] = [(p.dx + dirX) / 2, p.dz / 2];
    const l = Math.hypot(bx, bz);
    const sign = j.kind === 'exit' ? -1 : 1;
    out.push({ x, z, h: p.h, dx: (sign * bx) / l, dz: (sign * bz) / l, cushion: j.kind === 'exit', owner: j.ramp, grade: sign * p.grade });
  }
  return out;
})();

// ---------------------------------------------------------------------------------------------------------------
// The carriageways

const carriageway = (id: string, z: number, joins: readonly { from: number; to: number }[], right: -1 | 1): Viaduct =>
  buildViaduct({
    // The median side's barrier is backed across half the gap: the two meet as one closed median barrier.
    backing: { side: (-right) as -1 | 1, width: MEDIAN / 2 },
    id,
    path: planPath(HIGHWAY_WEST, z, 0, [{ line: HIGHWAY_EAST - HIGHWAY_WEST }]).map((p) => ({ x: p.x, z: p.z })),
    height: (_s, x) => HIGHWAY_PROFILE(x),
    width: CARRIAGEWAY,
    depth: APPROACH_DEPTH,
    gaps: [
      ...([-1, 1] as const).map((side) => ({ side, s0: PARAPET_END - HIGHWAY_WEST, s1: HIGHWAY_EAST - HIGHWAY_WEST + 1 })),
      ...joins.map((j) => ({ side: right, s0: j.from - HIGHWAY_WEST, s1: j.to - HIGHWAY_WEST })),
    ],
  });

// The points run west to east on both, so eastbound's right (south) is side 1 and westbound's (north) side -1.
export const HIGHWAY_EB = carriageway('highway-eb', EB_Z, [RAMP_JOINS.ebExit, RAMP_JOINS.ebEntry], 1);
export const HIGHWAY_WB = carriageway('highway-wb', WB_Z, [RAMP_JOINS.wbExit, RAMP_JOINS.wbEntry], -1);
export const HIGHWAY_VIADUCTS: readonly Viaduct[] = [HIGHWAY_EB, HIGHWAY_WB];

/**
 * The highway as a road, for traffic lanes and the map: from the mainland's avenue 32 (whose crossing it starts at) to
 * Isla Larga's first avenue (x 4680). It goes in the layout's `highways`: the viaducts carry it, and only its short
 * mouth on the mainland (x 37..43) is drawn as street.
 */
export const HIGHWAY_ROAD: Road = {
  axis: 'ew',
  at: CROSSING_Z,
  width: HIGHWAY_WIDTH,
  from: 27,
  to: 4700,
  laneOffset: HIGHWAY_LANE_OFFSET,
  speed: HIGHWAY_SPEED,
  nodes: RAMP_NODES,
};

/**
 * The barrier noses' colliders: the nose block where two barriers end back to back, and the cushion in front of an
 * exit's. Boxes: centre, half extents along (dx, dz), up and across, and the turn about y.
 */
export function noseColliders(): { x: number; y: number; z: number; hx: number; hy: number; hz: number; yaw: number }[] {
  return BARRIER_NOSES.flatMap((n) => {
    const yaw = Math.atan2(-n.dz, n.dx);
    const back = 2 * VIADUCT_BARRIER_WIDTH;
    // The rounded end in front of the barriers' ends, and the cushion in front of that.
    const parts = [{ along: back / 4, length: back / 2, height: 1.1, width: back }];
    if (n.cushion) parts.push({ along: back / 2 + CUSHION.length / 2, length: CUSHION.length, height: CUSHION.height, width: CUSHION.width });
    return parts.map((p) => ({
      x: n.x + n.dx * p.along,
      y: n.h + n.grade * p.along + p.height / 2,
      z: n.z + n.dz * p.along,
      hx: p.length / 2,
      hy: p.height / 2,
      hz: p.width / 2,
      yaw,
    }));
  });
}

/**
 * The terminal forecourt: a road east from the spur north of the apron road, and down to the apron road's east end, so
 * traffic that comes over the drawbridge can loop round and go back (spur, apron road, forecourt, spur). It carries on
 * south past the runway's east end to the kerb road on the island's south shore, where the Mudshark Tunnel comes up. One T with
 * signals where it leaves the spur; the far corners are bends. The island's roads carry the highway's traffic, not the
 * city's (`highway`).
 */
// Its east side joins the apron road's end at a bend: the apron road runs on to this road's far kerb.
const FORECOURT = { north: 262, east: AIRPORT_ISLAND.east - 15 } as const;
export const AIRPORT_FORECOURT_ROADS: readonly Road[] = [
  { axis: 'ew', at: FORECOURT.north, width: 10, from: AIRPORT_SPUR_X - 5, to: FORECOURT.east + 5, highway: true },
  // On south past the runway's east end to the south shore's kerb road, which it meets at a bend.
  { axis: 'ns', at: FORECOURT.east, width: 10, from: FORECOURT.north - 5, to: TUNNEL_SHORE_Z + 5, highway: true },
  // The south shore's kerb road: on from the Mudshark Tunnel's cut (mudshark-tunnel.ts) east to the perimeter road.
  { axis: 'ew', at: TUNNEL_SHORE_Z, width: 10, from: TUNNEL_SHORE_END, to: FORECOURT.east + 5, highway: true },
];
