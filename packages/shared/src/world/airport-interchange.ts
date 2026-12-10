import { buildViaduct, planPath, verticalProfile, VIADUCT_BARRIER_WIDTH, type BarrierGap, type PathPiece, type Viaduct } from '../viaduct';
import type { Ramp, Road } from './block';
import { APPROACH_DEPTH, CARRIAGEWAY, EB_Z, HIGHWAY_EAST, HIGHWAY_LANE_OFFSET, HIGHWAY_PROFILE, HIGHWAY_SPEED, HIGHWAY_WEST, HIGHWAY_WIDTH, MEDIAN, OUTER_SHOULDER, PARAPET_END, WB_Z } from './isla-highway';
import { AIRPORT_ISLAND, AIRPORT_LANDING, AIRPORT_SPUR_X, CROSSING_Z } from './isla-larga';
import { TUNNEL_SHORE_END, TUNNEL_SHORE_Z } from './mudshark-tunnel';

/**
 * The airport interchange (docs/PLAN.md, "Airport interchange: a trumpet"): every movement between the highway and the
 * airport on free-flowing one-lane ramps, with only merges and diverges, never a crossing at road level.
 *
 *  - The spur runs north from the drawbridge's landing on x 675 (southbound) and x 689 (northbound), under the highway
 *    at +6 m, where the highway is 18 m up.
 *  - Westbound to the airport: a taper and a deceleration lane on the highway's north side, a painted gore and a nose
 *    with a crash cushion, an S-bend out to z -50 over the spur, and a 60 m loop turning 270 degrees down onto the
 *    southbound spur north of the highway.
 *  - The airport to westbound: the northbound spur carries on under the highway and swings round outside the loop,
 *    comes in at an angle to a gore, and runs on as an acceleration lane that tapers into the highway.
 *  - Eastbound to the airport: a taper and deceleration lane on the south side, a gore and nose, then round a 90 m
 *    curve and down beside the southbound spur.
 *  - The airport to eastbound: off the northbound spur at the landing, round a curve and up a long converging climb
 *    (the highway itself climbs 3 to 4.5 %), into an acceleration lane on the highway's south side.
 *
 * How a ramp meets the highway, as on a real interchange: the ramp's own deck overlaps the carriageway's outer
 * shoulder, so its lane runs right beside the outer through lane (an auxiliary lane), with a 75 m reverse-curve taper
 * at its tip. Where the ramp turns away, the lines part at the gore and the paved gore between them widens until the
 * ramp's deck edge leaves the carriageway's: the nose, where the two barriers meet back to back. Past it the decks are
 * separate structures. Both share the highway's height up to the nose (the ramp follows the highway's profile there),
 * so a car sees one road surface across the join.
 *
 * Both spur carriageways are one lane, like the drawbridge they lead to. The landing is the fork: the two southbound
 * ramps meet the bridge road's southbound lane there and the northbound lane splits into two.
 */

/** One lane between barriers: 3.65 m, a 1.2 m left and 2.4 m right shoulder, the barriers' feet (m). */
export const SLIP_WIDTH = 7.5;
/** A ramp's girder under its road (m). */
export const SLIP_DEPTH = 1.8;
/** Plan centrelines of the two spur carriageways. */
export const SPUR_SB_X = AIRPORT_SPUR_X - 5;
export const SPUR_NB_X = AIRPORT_SPUR_X + 9;
/** The spur's level under the highway, and where it's at that level (z). */
export const SPUR_LEVEL = 6;
const SPUR_LEVEL_SOUTH = 10;
/** Road height at the landing (the island road's, a couple of centimetres over the ground). */
const PAD_H = 0.02;
/** Where the ramps meet the bridge road on the landing (its road starts here). */
export const PAD_Z = AIRPORT_LANDING.north + 2;
/** The loop: its centre and radius, and the outer connector's radius round the same centre. */
export const LOOP = { x: SPUR_SB_X - 60, z: -110, radius: 60 } as const;
const OUTER = SPUR_NB_X - LOOP.x;
/** Fastest a ramp is driven (m/s, 56 mph); the curves set lower speeds (lanes.ts). */
export const SLIP_SPEED = 25;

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

/** The plan distance along a path to the first point past a test. */
function sAt(path: readonly Pt[], test: (p: Pt, i: number) => boolean): number {
  const s = along(path);
  const i = path.findIndex(test);
  return s[i < 0 ? s.length - 1 : i]!;
}

/** A path piece, or a straight whose length is solved for (`solve` 0 or 1) so the path ends on a target. */
type Piece = PathPiece | { solve: 0 | 1 };

/**
 * A plan path through pieces with two straights of unknown length, solved so it ends at `target`. A straight's length
 * only slides everything after it along its own heading, so the end is linear in the two lengths.
 */
function solvedPath(x: number, z: number, heading: number, pieces: readonly Piece[], target: readonly [number, number]): { path: Pt[]; lengths: [number, number] } {
  const run = (a: number, b: number) => planPath(x, z, heading, pieces.map((p) => ('solve' in p ? { line: p.solve === 0 ? a : b } : p))).map((p) => ({ x: p.x, z: p.z }));
  const end = (a: number, b: number) => run(a, b).at(-1)!;
  // Probe with long straights (a zero-length one drops out, and its heading with it).
  const L = 100;
  const e0 = end(L, L);
  const ea = end(2 * L, L);
  const eb = end(L, 2 * L);
  const [ux, uz, vx, vz] = [(ea.x - e0.x) / L, (ea.z - e0.z) / L, (eb.x - e0.x) / L, (eb.z - e0.z) / L];
  const [rx, rz] = [target[0] - e0.x, target[1] - e0.z];
  const det = ux * vz - uz * vx;
  const a = L + (rx * vz - rz * vx) / det;
  const b = L + (ux * rz - uz * rx) / det;
  if (a < -1e-6 || b < -1e-6) throw new Error(`airport interchange: no path (straights ${a.toFixed(1)}, ${b.toFixed(1)} m)`);
  return { path: run(Math.max(0, a), Math.max(0, b)), lengths: [a, b] };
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

/** Eastbound to the airport: its tip at x 305 (clear of the spawn's view on Low), a 30 m deceleration lane, out on a 500 m curve to the nose, and round 90 m down beside the southbound spur. */
const EB_EXIT_TIP = 305;
const EB_EXIT_X = SPUR_SB_X - SLIP_WIDTH;
const EB_EXIT = (() => {
  const c = SIDES.eb;
  const turn = 0.16;
  const { path, lengths } = solvedPath(EB_EXIT_TIP, c.through + c.out * TIP_OFFSET, 0, [
    ...TAPER_OUT,
    { line: 30 },
    { radius: 500, turn },
    { solve: 0 },
    { radius: 90, turn: Math.PI / 2 - turn },
    { solve: 1 },
  ], [EB_EXIT_X, PAD_Z]);
  return { path, beside: PAD_Z - lengths[1], junction: junctionOf('ramp-eb-airport', path, 'eb', 'exit') };
})();
/** Where the eastbound exit comes out of its last curve onto the straight beside the southbound spur (z). */
const EB_EXIT_BESIDE = EB_EXIT.beside;

/** Westbound to the airport: a 100 m deceleration lane, an S-bend of 300 m curves out to z -50 (the nose on the first), 30 m on, the loop, and the southbound spur to the landing. */
const WB_EXIT = (() => {
  const c = SIDES.wb;
  const radius = 300;
  const out = (c.through + c.out * AUX_OFFSET - (LOOP.z + LOOP.radius)) * -c.out;
  const turn = Math.acos(1 - Math.abs(out) / (2 * radius));
  const tip = LOOP.x + 30 + 2 * radius * Math.sin(turn) + 100 + TAPER_LENGTH;
  const path = planPath(tip, c.through + c.out * TIP_OFFSET, Math.PI, [
    ...TAPER_OUT,
    { line: 100 },
    { radius, turn },
    { radius, turn: -turn },
    { to: [LOOP.x, LOOP.z + LOOP.radius] },
    { radius: LOOP.radius, turn: (3 * Math.PI) / 2 },
    { to: [SPUR_SB_X, PAD_Z] },
  ]).map((p) => ({ x: p.x, z: p.z }));
  return { path, junction: junctionOf('ramp-wb-airport', path, 'wb', 'exit') };
})();

/**
 * The airport to westbound: up the northbound spur, round outside the loop, a 60 m curve in at 0.2 rad to a gore on a
 * 300 m curve, 55 m of acceleration lane and the taper, its tip at x 303 (all the room there is between the loop and
 * the spawn's view on Low).
 */
const WB_ENTRY_TIP = 303;
const WB_ENTRY = (() => {
  const c = SIDES.wb;
  const angle = 0.2;
  const { path } = solvedPath(SPUR_NB_X, PAD_Z, -Math.PI / 2, [
    { to: [SPUR_NB_X, LOOP.z] },
    { radius: OUTER, turn: -Math.PI },
    { solve: 0 },
    { radius: 60, turn: Math.PI / 2 - angle },
    { solve: 1 },
    { radius: 300, turn: angle },
    { line: 55 },
    ...TAPER_IN,
  ], [WB_ENTRY_TIP, c.through + c.out * TIP_OFFSET]);
  return { path, junction: junctionOf('ramp-airport-wb', path, 'wb', 'entry') };
})();

/** The airport to eastbound: off the northbound spur at the landing, round 90 m, a long climb converging at 0.03 rad, 150 m of acceleration lane and the taper. */
const AIRPORT_TO_EB_X = SPUR_NB_X + SLIP_WIDTH;
const EB_ENTRY = (() => {
  const c = SIDES.eb;
  const angle = 0.03;
  const radius = 90;
  // The tip where the straights work out: the climb's straight as long as the landing's room allows.
  const first = 10;
  const climb = (PAD_Z - first - radius * Math.cos(angle) - 800 * (1 - Math.cos(angle)) - (c.through + c.out * AUX_OFFSET)) / Math.sin(angle);
  const tip = AIRPORT_TO_EB_X + radius * (1 - Math.sin(angle)) + climb * Math.cos(angle) + 800 * Math.sin(angle) + 150 + TAPER_LENGTH;
  const { path, lengths } = solvedPath(AIRPORT_TO_EB_X, PAD_Z, -Math.PI / 2, [
    { solve: 0 },
    { radius, turn: Math.PI / 2 - angle },
    { solve: 1 },
    { radius: 800, turn: angle },
    { line: 150 },
    ...TAPER_IN,
  ], [tip, c.through + c.out * TIP_OFFSET]);
  return { path, turn: PAD_Z - lengths[0], junction: junctionOf('ramp-airport-eb', path, 'eb', 'entry') };
})();
/** Where the on-ramp to eastbound starts to turn away from the northbound spur (z). */
const AIRPORT_TO_EB_TURN = EB_ENTRY.turn;

const lengthOf = (path: readonly Pt[]) => along(path).at(-1)!;

const EB_TO_AIRPORT = buildRamp(
  'ramp-eb-airport',
  EB_EXIT.path,
  tiedProfile(EB_EXIT.path, EB_EXIT.junction, [[lengthOf(EB_EXIT.path), PAD_H]]),
  [
    { side: -1, s0: -1, s1: EB_EXIT.junction.noseS },
    // Beside the westbound exit's ramp down the southbound spur, the last stretch to the landing.
    { side: -1, s0: sAt(EB_EXIT.path, (p) => p.z >= EB_EXIT_BESIDE - 0.01 && Math.abs(p.x - EB_EXIT_X) < 0.01), s1: lengthOf(EB_EXIT.path) + 1 },
  ],
  [JOIN_RUN, 0],
);

const WB_TO_AIRPORT = buildRamp(
  'ramp-wb-airport',
  WB_EXIT.path,
  (() => {
    const path = WB_EXIT.path;
    const loopIn = sAt(path, (p) => p.x <= LOOP.x + 0.01);
    const loopOut = loopIn + (3 * Math.PI * LOOP.radius) / 2;
    const level = sAt(path, (p) => p.x >= SPUR_SB_X - 0.01 && p.z >= SPUR_LEVEL_SOUTH);
    return tiedProfile(path, WB_EXIT.junction, [[loopIn, 14], [loopOut, SPUR_LEVEL], [level, SPUR_LEVEL], [lengthOf(path), PAD_H]]);
  })(),
  [
    { side: -1, s0: -1, s1: WB_EXIT.junction.noseS },
    { side: 1, s0: sAt(WB_EXIT.path, (p) => p.x >= SPUR_SB_X - 0.01 && p.z >= EB_EXIT_BESIDE - 0.01), s1: lengthOf(WB_EXIT.path) + 1 },
  ],
  [JOIN_RUN, 0],
);

const AIRPORT_TO_WB = buildRamp(
  'ramp-airport-wb',
  WB_ENTRY.path,
  (() => {
    const path = WB_ENTRY.path;
    const level = sAt(path, (p) => p.z <= SPUR_LEVEL_SOUTH);
    const levelEnd = sAt(path, (p) => p.z <= LOOP.z + 0.01);
    return tiedProfile(path, WB_ENTRY.junction, [[0, PAD_H], [level, SPUR_LEVEL], [levelEnd, SPUR_LEVEL]]);
  })(),
  [
    // Beside the on-ramp to eastbound until it turns away.
    { side: 1, s0: -1, s1: PAD_Z - AIRPORT_TO_EB_TURN },
    { side: -1, s0: WB_ENTRY.junction.noseS, s1: lengthOf(WB_ENTRY.path) + 1 },
  ],
  [0, JOIN_RUN],
);

const AIRPORT_TO_EB = buildRamp(
  'ramp-airport-eb',
  EB_ENTRY.path,
  tiedProfile(EB_ENTRY.path, EB_ENTRY.junction, [[0, PAD_H]]),
  [
    { side: -1, s0: -1, s1: PAD_Z - AIRPORT_TO_EB_TURN },
    { side: -1, s0: EB_ENTRY.junction.noseS, s1: lengthOf(EB_ENTRY.path) + 1 },
  ],
  [0, JOIN_RUN],
);

export const AIRPORT_RAMPS: readonly Ramp[] = [WB_TO_AIRPORT, EB_TO_AIRPORT, AIRPORT_TO_WB, AIRPORT_TO_EB];
export const AIRPORT_RAMP_VIADUCTS: readonly Viaduct[] = AIRPORT_RAMPS.map((r) => r.viaduct);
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
 * gores, away from traffic), and on the landing where the southbound ramps merge and the northbound ones part.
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
  for (const [r, j] of [[WB_TO_AIRPORT, WB_EXIT.junction], [EB_TO_AIRPORT, EB_EXIT.junction], [AIRPORT_TO_WB, WB_ENTRY.junction], [AIRPORT_TO_EB, EB_ENTRY.junction]] as const) {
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
  // The landing: the southbound ramps' barriers meet where the eastbound exit comes alongside (facing south, down the
  // merge), and the northbound ones' part where the on-ramp to eastbound turns away (a cushion facing the landing).
  const merge = at(EB_TO_AIRPORT, sAt(EB_EXIT.path, (p) => p.z >= EB_EXIT_BESIDE - 0.01 && Math.abs(p.x - EB_EXIT_X) < 0.01));
  out.push({ x: EB_EXIT_X + SLIP_WIDTH / 2, z: merge.z, h: merge.h, dx: 0, dz: 1, cushion: false, owner: EB_TO_AIRPORT.viaduct.id, grade: merge.grade });
  const split = at(AIRPORT_TO_WB, PAD_Z - AIRPORT_TO_EB_TURN);
  out.push({ x: SPUR_NB_X + SLIP_WIDTH / 2, z: split.z, h: split.h, dx: 0, dz: 1, cushion: true, owner: AIRPORT_TO_WB.viaduct.id, grade: -split.grade });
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
