import { buildViaduct, planPath, verticalProfile, type BarrierGap, type PathPiece, type Viaduct } from '../viaduct';
import type { Ramp, Road } from './block';
import { CARRIAGEWAY, EB_Z, HIGHWAY_PROFILE, RAMP_JOINS, WB_Z } from './isla-highway';
import { AIRPORT_APRON_Z, AIRPORT_ISLAND, AIRPORT_LANDING, AIRPORT_SPUR_X } from './isla-larga';

/**
 * The airport interchange (docs/PLAN.md, "Airport interchange: a trumpet"): every movement between the highway and the
 * airport on free-flowing one-lane ramps, with only merges and diverges, never a crossing at road level.
 *
 *  - The spur runs north from the drawbridge's landing on x 675 (southbound) and x 689 (northbound), under the highway
 *    at +6 m, where the highway is 18 m up.
 *  - Westbound to the airport: off the highway's north side at x 905, an S-bend to z -50, over the spur, into a 60 m
 *    loop turning 270 degrees down onto the southbound spur north of the highway.
 *  - The airport to westbound: the northbound spur carries on under the highway and swings round outside the loop
 *    (74 m, then 80 m radius) onto the highway's north side, merging by x 315.
 *  - Eastbound to the airport: off the south side at x 300, round a 90 m curve and down beside the southbound spur.
 *  - The airport to eastbound: off the northbound spur at the landing, round a 100 m curve and up beside the highway's
 *    south side at 5.8 % (the highway itself climbs 3 %), merging by x 1360.
 *
 * Both spur carriageways are one lane, like the drawbridge they lead to (the spec's 2+2 would narrow to one lane at the
 * bridge anyway). The landing is the fork: the two southbound ramps meet the bridge road's southbound lane there and the
 * northbound lane splits into two.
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
/** Beside each carriageway, a ramp's centreline: its edge against the carriageway's. */
const EB_SIDE = EB_Z + CARRIAGEWAY / 2 + SLIP_WIDTH / 2;
const WB_SIDE = WB_Z - CARRIAGEWAY / 2 - SLIP_WIDTH / 2;
/** The loop: its centre and radius, and the outer connector's radius round the same centre. */
export const LOOP = { x: SPUR_SB_X - 60, z: -110, radius: 60 } as const;
const OUTER = SPUR_NB_X - LOOP.x;
/** The westbound exit's S-bend: two 150 m arcs taking it out 25 m to z -50, where it passes over the spur. */
const S_RADIUS = 150;
const S_TURN = Math.acos(1 - (WB_SIDE - (LOOP.z + LOOP.radius)) / (2 * S_RADIUS));
/** The eastbound exit's curve, and where it comes alongside the southbound spur (z) down to the landing. */
const EB_EXIT_RADIUS = 90;
const EB_EXIT_BESIDE = EB_SIDE + EB_EXIT_RADIUS;
const EB_EXIT_X = SPUR_SB_X - SLIP_WIDTH;
/** The outer connector's last curve onto the highway's north side. */
const OUTER_TURN = 80;
/** The on-ramp to eastbound: its curve, its line beside the northbound spur, and where it starts to turn (z). */
const AIRPORT_TO_EB_RADIUS = 100;
const AIRPORT_TO_EB_X = SPUR_NB_X + SLIP_WIDTH;
const AIRPORT_TO_EB_TURN = EB_SIDE + AIRPORT_TO_EB_RADIUS;
/** How far traffic runs alongside the highway before a ramp's own lane starts (or after it ends), lanes.ts. */
const JOIN_RUN = 30;
/** Fastest a ramp is driven (m/s, 56 mph); the curves set lower speeds (lanes.ts). */
export const SLIP_SPEED = 25;

/** Plan distances along a path to each of its points. */
function along(path: readonly { x: number; z: number }[]): number[] {
  const s = [0];
  for (let i = 1; i < path.length; i++) s.push(s[i - 1]! + Math.hypot(path[i]!.x - path[i - 1]!.x, path[i]!.z - path[i - 1]!.z));
  return s;
}

/** The plan distance along a path to the first point past a test. */
function sAt(path: readonly { x: number; z: number }[], test: (p: { x: number; z: number }) => boolean): number {
  const s = along(path);
  const i = path.findIndex(test);
  return s[i < 0 ? s.length - 1 : i]!;
}

interface RampSpec {
  id: string;
  start: [number, number, number];
  pieces: readonly PathPiece[];
  /** Points of intersection (distance along, height), built once the path is known. */
  profile: (path: readonly { x: number; z: number }[]) => (readonly [number, number])[];
  gaps: (path: readonly { x: number; z: number }[], length: number) => BarrierGap[];
  /** Traffic's lane along it: from and to (m, from each end). */
  lane: [number, number];
}

/** A ramp's vertical curves (m): gentle enough at ramp speeds (under 0.1 g at 25 m/s needs 640 m). */
const RAMP_CURVE = 640;

function buildRamp(spec: RampSpec): Ramp {
  const path = planPath(spec.start[0], spec.start[1], spec.start[2], spec.pieces).map((p) => ({ x: p.x, z: p.z }));
  const s = along(path);
  const length = s[s.length - 1]!;
  const profile = verticalProfile(spec.profile(path), RAMP_CURVE);
  const viaduct = buildViaduct({
    id: spec.id,
    path,
    height: (d) => profile(d),
    width: SLIP_WIDTH,
    depth: SLIP_DEPTH,
    gaps: spec.gaps(path, length),
  });
  return { viaduct, laneFrom: spec.lane[0], laneTo: length - spec.lane[1], speed: SLIP_SPEED };
}

/** Westbound to the airport: the exit, the S-bend over the spur, the loop and the southbound spur to the landing. */
const WB_TO_AIRPORT = buildRamp({
  id: 'ramp-wb-airport',
  start: [RAMP_JOINS.wbExit.to, WB_SIDE, Math.PI],
  pieces: [
    { line: RAMP_JOINS.wbExit.to - RAMP_JOINS.wbExit.from },
    { radius: S_RADIUS, turn: S_TURN },
    { radius: S_RADIUS, turn: -S_TURN },
    { to: [LOOP.x, LOOP.z + LOOP.radius] },
    { radius: LOOP.radius, turn: (3 * Math.PI) / 2 },
    { to: [SPUR_SB_X, PAD_Z] },
  ],
  profile: (path) => {
    const loopIn = sAt(path, (p) => p.x <= LOOP.x + 0.01);
    const loopOut = loopIn + (3 * Math.PI * LOOP.radius) / 2;
    const level = sAt(path, (p) => p.x >= SPUR_SB_X - 0.01 && p.z >= SPUR_LEVEL_SOUTH);
    const end = along(path).at(-1)!;
    const split = RAMP_JOINS.wbExit.to - RAMP_JOINS.wbExit.from;
    return [
      [0, HIGHWAY_PROFILE(RAMP_JOINS.wbExit.to)],
      [split, HIGHWAY_PROFILE(RAMP_JOINS.wbExit.from)],
      [loopIn, 14],
      [loopOut, SPUR_LEVEL],
      [level, SPUR_LEVEL],
      [end, PAD_H],
    ];
  },
  gaps: (path, length) => [
    { side: -1, s0: -1, s1: RAMP_JOINS.wbExit.to - RAMP_JOINS.wbExit.from },
    // Beside the eastbound exit's ramp down the last stretch to the landing.
    { side: 1, s0: sAt(path, (p) => p.x >= SPUR_SB_X - 0.01 && p.z >= EB_EXIT_BESIDE), s1: length + 1 },
  ],
  lane: [JOIN_RUN, 0],
});


/** Eastbound to the airport: off the south side, round a 90 m curve and down beside the southbound spur. */
const EB_TO_AIRPORT = buildRamp({
  id: 'ramp-eb-airport',
  start: [RAMP_JOINS.ebExit.from, EB_SIDE, 0],
  pieces: [{ to: [EB_EXIT_X - EB_EXIT_RADIUS, EB_SIDE] }, { radius: EB_EXIT_RADIUS, turn: Math.PI / 2 }, { to: [EB_EXIT_X, PAD_Z] }],
  profile: (path) => {
    const split = RAMP_JOINS.ebExit.to - RAMP_JOINS.ebExit.from;
    return [
      [0, HIGHWAY_PROFILE(RAMP_JOINS.ebExit.from)],
      [split, HIGHWAY_PROFILE(RAMP_JOINS.ebExit.to)],
      [along(path).at(-1)!, PAD_H],
    ];
  },
  gaps: (path, length) => [
    { side: -1, s0: -1, s1: RAMP_JOINS.ebExit.to - RAMP_JOINS.ebExit.from },
    { side: -1, s0: sAt(path, (p) => p.z >= EB_EXIT_BESIDE), s1: length + 1 },
  ],
  lane: [JOIN_RUN, 0],
});

/** The airport to westbound: the northbound spur under the highway, round outside the loop and onto the north side. */
const AIRPORT_TO_WB = buildRamp({
  id: 'ramp-airport-wb',
  start: [SPUR_NB_X, PAD_Z, -Math.PI / 2],
  pieces: [
    { to: [SPUR_NB_X, LOOP.z] },
    { radius: OUTER, turn: -Math.PI },
    { line: WB_SIDE - OUTER_TURN - LOOP.z },
    { radius: OUTER_TURN, turn: Math.PI / 2 },
    { to: [RAMP_JOINS.wbEntry.from, WB_SIDE] },
  ],
  profile: (path) => {
    const level = sAt(path, (p) => p.z <= SPUR_LEVEL_SOUTH);
    const levelEnd = sAt(path, (p) => p.z <= LOOP.z + 0.01);
    // Up to the highway's height a little before the merge stretch, then down with it (westbound is downhill).
    const meet = RAMP_JOINS.wbEntry.to + 20;
    const atMeet = sAt(path, (p) => p.z <= WB_SIDE + 0.01 && p.x <= meet);
    const end = along(path).at(-1)!;
    return [
      [0, PAD_H],
      [level, SPUR_LEVEL],
      [levelEnd, SPUR_LEVEL],
      [atMeet, HIGHWAY_PROFILE(meet)],
      [end, HIGHWAY_PROFILE(RAMP_JOINS.wbEntry.from)],
    ];
  },
  gaps: (path, length) => [
    { side: 1, s0: -1, s1: PAD_Z - AIRPORT_TO_EB_TURN },
    { side: -1, s0: sAt(path, (p) => p.z <= WB_SIDE + 0.01 && p.x <= RAMP_JOINS.wbEntry.to), s1: length + 1 },
  ],
  lane: [0, JOIN_RUN],
});

/** The airport to eastbound: off the northbound spur at the landing, round a 100 m curve and up beside the south side. */
const AIRPORT_TO_EB = buildRamp({
  id: 'ramp-airport-eb',
  start: [AIRPORT_TO_EB_X, PAD_Z, -Math.PI / 2],
  pieces: [{ to: [AIRPORT_TO_EB_X, AIRPORT_TO_EB_TURN] }, { radius: AIRPORT_TO_EB_RADIUS, turn: Math.PI / 2 }, { to: [RAMP_JOINS.ebEntry.to, EB_SIDE] }],
  profile: (path) => {
    const meet = sAt(path, (p) => p.x >= RAMP_JOINS.ebEntry.from);
    return [
      [0, PAD_H],
      [meet, HIGHWAY_PROFILE(RAMP_JOINS.ebEntry.from)],
      [along(path).at(-1)!, HIGHWAY_PROFILE(RAMP_JOINS.ebEntry.to)],
    ];
  },
  gaps: (path, length) => [
    { side: -1, s0: -1, s1: PAD_Z - AIRPORT_TO_EB_TURN },
    { side: -1, s0: sAt(path, (p) => p.x >= RAMP_JOINS.ebEntry.from), s1: length + 1 },
  ],
  lane: [0, JOIN_RUN],
});

export const AIRPORT_RAMPS: readonly Ramp[] = [WB_TO_AIRPORT, EB_TO_AIRPORT, AIRPORT_TO_WB, AIRPORT_TO_EB];
export const AIRPORT_RAMP_VIADUCTS: readonly Viaduct[] = AIRPORT_RAMPS.map((r) => r.viaduct);

/**
 * The terminal forecourt: a road east from the spur north of the apron road, and down to the apron road's east end, so
 * traffic that comes over the drawbridge can loop round and go back (spur, apron road, forecourt, spur). One T with
 * signals where it leaves the spur; the far corners are bends. The island's roads carry the highway's traffic, not the
 * city's (`highway`).
 */
// Its east side joins the apron road's end at a bend: the apron road runs on to this road's far kerb.
const FORECOURT = { north: 262, east: AIRPORT_ISLAND.east - 15 } as const;
export const AIRPORT_FORECOURT_ROADS: readonly Road[] = [
  { axis: 'ew', at: FORECOURT.north, width: 10, from: AIRPORT_SPUR_X - 5, to: FORECOURT.east + 5, highway: true },
  { axis: 'ns', at: FORECOURT.east, width: 10, from: FORECOURT.north - 5, to: AIRPORT_APRON_Z + 5, highway: true },
];
