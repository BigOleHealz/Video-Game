import type { StaticBox } from '../casino/geometry';
import { basinPolygon, offsetPolygon, type Basin } from './block';

/**
 * Fort Boomer, on Cayo Pilar's north-west headland (cayo-pilar.ts): a five-sided brick star fort, in a moat. Plan (metres, x east, z south):
 * a regular pentagon of curtain walls round FORT_CENTRE with a point to the north, their outer faces FORT_APOTHEM from
 * the middle, 5 m thick and 8 m high to the top of the parapet; and on each of its five corners a bastion, an
 * arrowhead of solid brick thrown out into the moat, its two flanks square to the curtains either side and its two
 * faces meeting at a salient (FORT_SALIENT from the middle), where a sentry box stands. The whole outline is the
 * trace (fortTrace). The gate is a 4 m arch through the middle of the south curtain, which faces the road's turning
 * circle across the moat; a causeway carries the way over the water to it. Inside, the parade ground: grass, open to
 * the sky.
 *
 * The moat (FORT_MOAT) follows the trace 2.5 m out from the walls' feet (its scarp), out to a pentagon (its
 * counterscarp), its banks sloping down to a 2 m deep floor under its water. The island's ground is cut to its shape
 * (block.ts basinGround) in the colliders, carGround and the swimming (pools.ts), and the client draws the same banks.
 *
 * The walls are solid (fortStatics, the bastions fortBastions); the client draws the brick, granite trim and the
 * casemates' arches on the same plan (client fort-view.ts).
 */

export const FORT_NAME = 'Fort Boomer';

/**
 * The fort's middle (its parade ground), and the map marker: on Cayo Pilar's headland, due north of avenue 500's end at
 * the far north street, so the avenue's road runs on north to the gate (ported from the brother's fork, where it stood
 * on its own Boomer Key off the mainland's north street).
 */
export const FORT_CENTRE = { x: 500, z: -240 } as const;

/** Five sides, the first side's normal turned 36 degrees east of north: a point to the north, a side facing south. */
export const FORT_SIDES = 5;
export const FORT_TURN = Math.PI / 5;
/**
 * The walls' outer faces from the middle (apothem), their thickness, the walkway along their tops (the terreplein, where
 * the guns stand), and the parapet along its outer edge, up to FORT_HEIGHT.
 */
export const FORT_APOTHEM = 15;
export const FORT_WALL = 5;
export const FORT_WALKWAY = 7;
export const FORT_HEIGHT = 8;
export const FORT_PARAPET = 0.8;
/** The gate's arch through the south wall: its width and the height of its opening. */
export const FORT_GATE = { width: 4, height: 4.2 } as const;

/** Grass between the walls' feet and the moat's edge. */
const BERM = 2.5;
/** The moat's water, a metre under the grass, and its floor, 2 m under that. */
export const MOAT_SURFACE = -1;
const MOAT_FLOOR = -3;
/** The banks fall at 0.8 (about 39 degrees): steep, but a swimmer can still wade out up them. */
const MOAT_BANK = 0.8;
/** The causeway's width over the moat to the gate. */
export const CAUSEWAY_WIDTH = 6;

/**
 * The bastions: each flank leaves its curtain FORT_FLANK_AT along from the curtain's middle and runs FORT_FLANK out,
 * square to it; the faces meet FORT_SALIENT from the middle, on the corner's line.
 */
export const FORT_HALF_SIDE = FORT_APOTHEM * Math.tan(Math.PI / FORT_SIDES);
export const FORT_FLANK_AT = FORT_HALF_SIDE - 4.5;
export const FORT_FLANK = 3.5;
export const FORT_SALIENT = 26;

const MOAT_INNER = FORT_APOTHEM + BERM;
/** The counterscarp, square to the sides: as far out as the moat round the plain pentagon was, the salients inside it. */
const MOAT_OUTER = 31;

/** Each side's outward normal heading (from north toward east). (FORT_HALF_SIDE is its half-length at the walls' face.) */
export const fortSide = (k: number): number => FORT_TURN + (k * 2 * Math.PI) / FORT_SIDES;
/** The side the gate is in: the one facing south. */
export const FORT_GATE_SIDE = 2;

/** A point `along` the side's face (toward its east-turning end) and `out` from the middle, at side k. */
export function fortPoint(k: number, along: number, out: number): { x: number; z: number } {
  const a = fortSide(k);
  // The side's normal is (sin a, -cos a); along it runs (cos a, sin a).
  return { x: FORT_CENTRE.x + Math.sin(a) * out + Math.cos(a) * along, z: FORT_CENTRE.z - Math.cos(a) * out + Math.sin(a) * along };
}

/**
 * The bastion on corner k, where side k's +along end meets side k+1: its outline round from side k's curtain, out
 * its flank, along its faces through the salient and back in down the other flank to side k+1's curtain.
 */
export function fortBastion(k: number): [number, number][] {
  const j = (k + 1) % FORT_SIDES;
  const corner = fortSide(k) + Math.PI / FORT_SIDES;
  const at = (p: { x: number; z: number }): [number, number] => [p.x, p.z];
  return [
    at(fortPoint(k, FORT_FLANK_AT, FORT_APOTHEM)),
    at(fortPoint(k, FORT_FLANK_AT, FORT_APOTHEM + FORT_FLANK)),
    [FORT_CENTRE.x + Math.sin(corner) * FORT_SALIENT, FORT_CENTRE.z - Math.cos(corner) * FORT_SALIENT],
    at(fortPoint(j, -FORT_FLANK_AT, FORT_APOTHEM + FORT_FLANK)),
    at(fortPoint(j, -FORT_FLANK_AT, FORT_APOTHEM)),
  ];
}

/** The fort's trace: the walls' outer faces all the way round, curtain and bastion in turn (25 corners). */
export function fortTrace(): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k < FORT_SIDES; k++) {
    const p = fortPoint(k, -FORT_FLANK_AT, FORT_APOTHEM);
    out.push([p.x, p.z], ...fortBastion(k).slice(0, 4));
  }
  return out;
}

/** The moat round the walls, its scarp the trace moved out by the berm, with the causeway across its south side to the gate. */
export const FORT_MOAT: Basin = {
  x: FORT_CENTRE.x,
  z: FORT_CENTRE.z,
  sides: FORT_SIDES,
  turn: FORT_TURN,
  inner: MOAT_INNER,
  outer: MOAT_OUTER,
  surface: MOAT_SURFACE,
  floor: MOAT_FLOOR,
  bank: MOAT_BANK,
  dry: [{ west: FORT_CENTRE.x - CAUSEWAY_WIDTH / 2, east: FORT_CENTRE.x + CAUSEWAY_WIDTH / 2, north: FORT_CENTRE.z + MOAT_INNER - 1, south: FORT_CENTRE.z + MOAT_OUTER + 1 }],
  scarp: offsetPolygon(fortTrace(), BERM),
};

/**
 * Where the road to the gate ends (z): the north edge of its turning circle, a few metres short of the moat's
 * counterscarp across from the causeway (cayo-pilar.ts FORT_ROAD).
 */
export const FORT_ROAD_END_Z = FORT_CENTRE.z + MOAT_OUTER + 6;

/** The fort's outline at an apothem (the curtains' faces, the counterscarp), counter-clockwise in x/z. */
export const fortPolygon = (apothem: number): [number, number][] => basinPolygon(FORT_MOAT, apothem);

/**
 * A box standing on the line from p to q (x along it), its outer face on the line and `depth` deep toward `inside`,
 * from y0 to y1.
 */
export function edgeBox(p: readonly [number, number], q: readonly [number, number], inside: readonly [number, number], y0: number, y1: number, depth: number): StaticBox {
  const [ex, ez] = [q[0] - p[0], q[1] - p[1]];
  const len = Math.hypot(ex, ez);
  // The side's normal toward `inside`.
  let [nx, nz] = [ez / len, -ex / len];
  if ((inside[0] - p[0]) * nx + (inside[1] - p[1]) * nz < 0) [nx, nz] = [-nx, -nz];
  return {
    x: (p[0] + q[0]) / 2 + (nx * depth) / 2,
    y: (y0 + y1) / 2,
    z: (p[1] + q[1]) / 2 + (nz * depth) / 2,
    hx: len / 2,
    hy: (y1 - y0) / 2,
    hz: depth / 2,
    // x along the line: three's and Rapier's turn about +y carries x to (cos, -sin).
    ry: -Math.atan2(ez, ex),
  };
}

/** The middle of a bastion's outline: inside it, for edgeBox. */
export function bastionMiddle(b: readonly (readonly [number, number])[]): [number, number] {
  return [b.reduce((s, p) => s + p[0], 0) / b.length, b.reduce((s, p) => s + p[1], 0) / b.length];
}

/**
 * The casemates: two tiers of rooms inside every curtain but the gate's, open to the parade ground through an arcade
 * of three arches a tier, with gun ports in the outer wall, and the walkway (the gun deck) on their roof: the fort's
 * ground floor, its second floor and its top. Measured in the side's frame (fortPoint: `along` from the curtain's
 * middle, `out` from the fort's), the rooms run the length of the curtain's inner face but its corners (±half), from
 * the arcade's piers back to the outer wall (`back`). One straight stair climbs along the back of each curtain's rooms,
 * from the ground floor at the -along end up to a landing on the second floor in the middle, and on up to the gun deck
 * at the +along end, through wells in the floor and the roof with a rail round each.
 */
export const CASEMATE = {
  /** The rooms' length either side of the curtain's middle (the corners stay solid). */
  half: 5.5,
  /** The outer wall's inner face, 1 m in from the outer face. */
  back: FORT_APOTHEM - 1,
  /** The arcade's piers, from the inner face out to here. */
  front: FORT_APOTHEM - FORT_WALL + 0.8,
  /** The arches' middles along the curtain, and their width. */
  bays: [-3.7, 0, 3.7],
  bay: 2.6,
  /** The ground floor's arches' height, the second floor's level and the slab under it, its arches' height. */
  door: 2.8,
  floor: 3.6,
  slab: 0.3,
  upperDoor: 6.2,
  /** The roof's thickness (its top is the walkway). */
  roof: 0.4,
  /** The stair's width, against the outer wall. */
  lane: 1.2,
  /** The rails round the wells and along the second floor's arches: high and thick. */
  rail: 1,
  railThick: 0.2,
  /**
   * The stair: room at its foot to step onto it square, then treads 0.28 m deep, 15 risers of 0.24 m to the second
   * floor, a 1.4 m landing, 14 of 0.243 m to the top (all under the walker's 0.3 m step).
   */
  foot: 0.8,
  run: 0.28,
  lowerRisers: 15,
  upperRisers: 14,
  landing: 1.4,
} as const;

/** The sides with casemates: all but the gate's. */
export const CASEMATE_SIDES: readonly number[] = Array.from({ length: FORT_SIDES }, (_, k) => k).filter((k) => k !== FORT_GATE_SIDE);

/** Where the stair reaches the second floor (along), and where its upper flight starts from the landing. */
const LOWER_FOOT = -CASEMATE.half + CASEMATE.foot;
export const CASEMATE_LANDING = { from: LOWER_FOOT + CASEMATE.lowerRisers * CASEMATE.run, to: LOWER_FOOT + CASEMATE.lowerRisers * CASEMATE.run + CASEMATE.landing } as const;

/** What a piece of the casemates is, for the client to draw it: brick walls, a floor slab, a rail or a stair's tread. */
export type CasematePart = 'wall' | 'floor' | 'rail' | 'tread';

/** A box in side k's frame: from `from` to `to` along, y0 to y1, `inner` to `outer` out from the middle. */
function sidePiece(k: number, from: number, to: number, y0: number, y1: number, inner: number, outer: number): StaticBox {
  const c = fortPoint(k, (from + to) / 2, (inner + outer) / 2);
  // A box's x runs along the side: turned by -a about +y (three's and Rapier's rotation carries x to (cos, -sin)).
  return { x: c.x, y: (y0 + y1) / 2, z: c.z, hx: (to - from) / 2, hy: (y1 - y0) / 2, hz: (outer - inner) / 2, ry: -fortSide(k) };
}

/** The casemates in curtain k, piece by piece: its walls, floors, rails and the stair's treads (each solid to its top). */
export function casemateParts(k: number): { part: CasematePart; box: StaticBox }[] {
  const C = CASEMATE;
  const out: { part: CasematePart; box: StaticBox }[] = [];
  const add = (part: CasematePart, from: number, to: number, y0: number, y1: number, inner: number, outer: number): void => {
    out.push({ part, box: sidePiece(k, from, to, y0, y1, inner, outer) });
  };
  const inside = FORT_APOTHEM - FORT_WALL;
  const top = FORT_WALKWAY;
  const lane = C.back - C.lane;
  const { from: landing, to: upper } = CASEMATE_LANDING;
  // The outer wall, the whole curtain's length; the solid corners either end of the rooms.
  add('wall', -FORT_HALF_SIDE, FORT_HALF_SIDE, 0, top, C.back, FORT_APOTHEM);
  for (const s of [-1, 1]) add('wall', s === -1 ? -FORT_HALF_SIDE : C.half, s === -1 ? -C.half : FORT_HALF_SIDE, 0, top, inside, C.back);
  // The arcade's piers between the arches, both tiers high; over the arches, the lintels; along the second floor's
  // arches, its breastwork.
  const stops = [-C.half, ...C.bays.flatMap((b) => [b - C.bay / 2, b + C.bay / 2]), C.half];
  for (let i = 0; i + 1 < stops.length; i += 2) add('wall', stops[i]!, stops[i + 1]!, 0, top, inside, C.front);
  add('wall', -C.half, C.half, C.door, C.floor - C.slab, inside, C.front);
  add('wall', -C.half, C.half, C.floor, C.floor + C.rail, inside, inside + 0.4);
  add('wall', -C.half, C.half, C.upperDoor, top - C.roof, inside, C.front);
  // The second floor, its stairwell open over the lower flight; the roof, its well open over the upper flight.
  add('floor', -C.half, C.half, C.floor - C.slab, C.floor, inside, lane);
  add('floor', landing, C.half, C.floor - C.slab, C.floor, lane, C.back);
  add('floor', -C.half, C.half, top - C.roof, top, inside, lane);
  add('floor', -C.half, upper, top - C.roof, top, lane, C.back);
  // Rails round the wells, leaving the stair's head open: along the stairwell's side on the second floor, and along
  // the roof's well and across its landing end.
  add('rail', -C.half, landing - 0.6, C.floor, C.floor + C.rail, lane - C.railThick, lane);
  add('rail', upper, C.half - 0.6, top, top + C.rail, lane - C.railThick, lane);
  add('rail', upper - C.railThick, upper, top, top + C.rail, lane, C.back);
  // The stair: the lower flight from the ground floor to the landing, the upper from it to the roof (its last tread
  // on to the corner, where the walkway carries on).
  const lowerRise = C.floor / C.lowerRisers;
  for (let i = 1; i <= C.lowerRisers; i++) add('tread', LOWER_FOOT + (i - 1) * C.run, LOWER_FOOT + i * C.run, 0, i * lowerRise, lane, C.back);
  const upperRise = (top - C.floor) / C.upperRisers;
  for (let i = 1; i <= C.upperRisers; i++) add('tread', upper + (i - 1) * C.run, i === C.upperRisers ? C.half : upper + i * C.run, C.floor, C.floor + i * upperRise, lane, C.back);
  return out;
}

/**
 * The walls' solids: the gate's curtain up to the walkway, in two pieces either side of the arch with a lintel over
 * it, every other curtain its casemates (casemateParts, part by part); then the parapet along each curtain between
 * its bastions' flanks. In that order, side by side; then each bastion's parapet along its flanks and faces, bastion
 * by bastion. (The bastions' bodies are fortBastions' hulls.)
 */
export function fortStatics(): StaticBox[] {
  const out: StaticBox[] = [];
  for (let k = 0; k < FORT_SIDES; k++) {
    const [inside, face] = [FORT_APOTHEM - FORT_WALL, FORT_APOTHEM];
    const piece = (from: number, to: number, y0: number, y1: number, inner: number, outer: number): void => {
      out.push(sidePiece(k, from, to, y0, y1, inner, outer));
    };
    if (k !== FORT_GATE_SIDE) out.push(...casemateParts(k).map((p) => p.box));
    else {
      const g = FORT_GATE.width / 2;
      piece(-FORT_HALF_SIDE, -g, 0, FORT_WALKWAY, inside, face);
      piece(g, FORT_HALF_SIDE, 0, FORT_WALKWAY, inside, face);
      piece(-g, g, FORT_GATE.height, FORT_WALKWAY, inside, face);
    }
    piece(-FORT_FLANK_AT, FORT_FLANK_AT, FORT_WALKWAY, FORT_HEIGHT, face - FORT_PARAPET, face);
  }
  for (let k = 0; k < FORT_SIDES; k++) {
    const b = fortBastion(k);
    const mid = bastionMiddle(b);
    for (let i = 0; i + 1 < b.length; i++) out.push(edgeBox(b[i]!, b[i + 1]!, mid, FORT_WALKWAY, FORT_HEIGHT, FORT_PARAPET));
  }
  return out;
}

/** Each bastion's body, solid from the ground up to the walkway: the corners of a convex hull, x y z in turn. */
export function fortBastions(): number[][] {
  return Array.from({ length: FORT_SIDES }, (_, k) => fortBastion(k).flatMap(([x, z]) => [x, 0, z, x, FORT_WALKWAY, z]));
}
