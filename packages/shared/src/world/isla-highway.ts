import { verticalProfile, VIADUCT_BARRIER, VIADUCT_BARRIER_WIDTH, VIADUCT_STEP } from '../viaduct';
import { WATER_LEVEL } from '../water';
import { CROSSING_Z, ISLA_WEST_SHORE } from './isla-larga';
import type { Road } from './block';

/**
 * The Isla Larga highway (docs/PLAN.md, "Isla Larga fixed highway"): a dual carriageway on structure from the mainland's
 * bayfront (x 43) to Isla Larga (x 4593), straight along z -9, held at +12 over Cayo Pilar (its diamond at x 646) and up to the high
 * cable-stayed bridge over the cruise channel, then down onto the island. Each carriageway is its own viaduct with a
 * barrier both sides; the median between them is 1.2 m, closed over by one double-faced median barrier.
 */

/** Where the structure starts (the mainland's seawall) and where it touches down on Isla Larga's boulevard. */
export const HIGHWAY_WEST = 43;
export const HIGHWAY_EAST = 4700;
/**
 * A highway's run on the mainland, from the avenue whose junction it starts at out to the seawall: street, not viaduct.
 * The junction treats it as the street's fourth arm (signals, kerbs, crosswalks and paint stop at its edges).
 */
export const highwayMouth = (h: Road): Road => ({ ...h, to: HIGHWAY_WEST });

/** One carriageway: two 3.65 m lanes, a 3.0 m outer shoulder and a 1.2 m inner one. */
export const LANE_WIDTH = 3.65;
export const OUTER_SHOULDER = 3.0;
export const INNER_SHOULDER = 1.2;
export const MEDIAN = 1.2;
export const CARRIAGEWAY = 2 * LANE_WIDTH + OUTER_SHOULDER + INNER_SHOULDER;
/** The whole highway's width, barrier face to barrier face (24.2 m). */
export const HIGHWAY_WIDTH = 2 * CARRIAGEWAY + MEDIAN;
/** Each carriageway's centre line (z): eastbound on the south side (right-hand traffic), westbound on the north. */
export const EB_Z = CROSSING_Z + MEDIAN / 2 + CARRIAGEWAY / 2;
export const WB_Z = CROSSING_Z - MEDIAN / 2 - CARRIAGEWAY / 2;
/** Traffic keeps to the right-hand (outer) lane: its centre from the highway's centre line. */
export const HIGHWAY_LANE_OFFSET = MEDIAN / 2 + INNER_SHOULDER + LANE_WIDTH + LANE_WIDTH / 2;
/** The speed limit, 80 mph, which highway traffic cruises at. */
export const HIGHWAY_SPEED = 36;

/** The cruise channel under the main span (x), and the main span's pylons and anchor piers. */
export const CHANNEL = { west: 2400, east: 2600 } as const;
export const PYLONS = [2300, 2700] as const;
export const ANCHOR_PIERS = [2100, 2900] as const;
/** The box girder's depth under the road: deeper on the cable-stayed spans. */
export const APPROACH_DEPTH = 2.6;
export const MAIN_SPAN_DEPTH = 3.5;
/** The road's crest: level for a few metres in the middle, and over +74 across the whole channel (lowered from +85 for Cayo Pilar, the owner's choice B2). */
export const CREST = 75;
/** The deck's height held over Cayo Pilar (cayo-pilar.ts), shore to shore: its streets and the camp pass under it. */
export const PILAR_DECK = 12;
/** Where the deck is up at PILAR_DECK (the climb off the mainland's point of intersection) and where it starts the climb to the crest (x). */
const PILAR_UP = 340;
const PILAR_LEAVE = 1010;
/** The climb from Cayo Pilar to the crest. */
const CREST_CLIMB = 0.048;

/**
 * The road profile through its points of intersection (x, height). Level at street height off the mainland, up about
 * 4.7 % to +12 by Cayo Pilar's west shore, held there over the island to x 1010, then 4.8 % up to the crest over the
 * channel, 4.4 % down, and level onto Isla Larga's boulevard. Vertical curves of 8.2 km (under 0.1 g at 89 m/s) where
 * there's room; each is held to half the tangents either side of it (viaduct.ts verticalProfile), so the short climb
 * off the mainland rounds over tighter curves. The landing on Isla Larga is a 3 km sag (0.27 g at top speed).
 */
const PVIS: readonly (readonly [number, number])[] = [
  [HIGHWAY_WEST, 0.02],
  [HIGHWAY_WEST + 40, 0.02],
  [PILAR_UP, PILAR_DECK],
  [PILAR_LEAVE, PILAR_DECK],
  [PILAR_LEAVE + (CREST - PILAR_DECK) / CREST_CLIMB, CREST],
  [4627 - (CREST - 0.02) / 0.044, CREST],
  [4627, 0.02],
  [4760, 0.02],
];
export const HIGHWAY_PROFILE: (x: number) => number = ((profile) => (x: number) => profile(x - HIGHWAY_WEST))(
  verticalProfile(PVIS.map(([x, h]) => [x - HIGHWAY_WEST, h] as const), 8200),
);

/** The girder's depth at x: the main span's deeper box between the anchor piers, the approaches' elsewhere. */
export const girderDepth = (x: number): number => (x >= ANCHOR_PIERS[0] && x <= ANCHOR_PIERS[1] ? MAIN_SPAN_DEPTH : APPROACH_DEPTH);

/** Where the parapets end on Isla Larga: once the road is down near the ground, it runs on as the boulevard, open to the avenue. */
export const PARAPET_END = 4655;

/** The median barrier's half width over all (m): the two decks' inner parapets and the gap closed between them. */
export const MEDIAN_BARRIER_HALF = MEDIAN / 2 + VIADUCT_BARRIER_WIDTH;

/**
 * The median barrier's two ends, where traffic meets it head on: off the mainland (eastbound drivers come at it from
 * the street) and on Isla Larga (westbound drivers come off the boulevard at it). Each has a crash cushion in front of
 * it, as real highways do: a galvanised, fish-scaled attenuator the barrier's full width with a yellow-and-black nose.
 * `dir` is the way the cushion points out of the barrier along x.
 */
export const MEDIAN_ENDS: readonly { x: number; dir: -1 | 1 }[] = [
  { x: HIGHWAY_WEST, dir: -1 },
  { x: PARAPET_END, dir: 1 },
];
/** A crash cushion's length along the road and its height (m). */
export const CUSHION_LENGTH = 4.2;
export const CUSHION_HEIGHT = 0.85;
/** The outer parapets' ends on Isla Larga turn down to the road over this length past PARAPET_END (m): no blunt end. */
export const PARAPET_TAPER = 4;

/**
 * The crossing's end treatments as convex solids (flat x, y, z lists), shared by the view and the physics so what a
 * car hits is what's drawn: each median end's crash cushion, and on Isla Larga each outer parapet's sloped end.
 */
export function highwayTerminalHulls(): number[][] {
  const out: number[][] = [];
  const corners = (pts: [number, number, number][]): number[] => pts.flat();
  for (const { x, dir } of MEDIAN_ENDS) {
    const x1 = x + dir * CUSHION_LENGTH;
    const [h0, h1] = [HIGHWAY_PROFILE(x), HIGHWAY_PROFILE(x1)];
    const pts: [number, number, number][] = [];
    for (const [px, h] of [[x, h0], [x1, h1]] as const)
      for (const z of [CROSSING_Z - MEDIAN_BARRIER_HALF, CROSSING_Z + MEDIAN_BARRIER_HALF]) pts.push([px, h - 0.05, z], [px, h + CUSHION_HEIGHT, z]);
    out.push(corners(pts));
  }
  const x1 = PARAPET_END + PARAPET_TAPER;
  const [h0, h1] = [HIGHWAY_PROFILE(PARAPET_END), HIGHWAY_PROFILE(x1)];
  for (const side of [-1, 1]) {
    const [outer, inner] = [CROSSING_Z + side * (HIGHWAY_WIDTH / 2), CROSSING_Z + side * (HIGHWAY_WIDTH / 2 - VIADUCT_BARRIER_WIDTH)];
    out.push(corners([
      [PARAPET_END, h0 - 0.05, outer], [PARAPET_END, h0 - 0.05, inner], [PARAPET_END, h0 + VIADUCT_BARRIER, outer], [PARAPET_END, h0 + VIADUCT_BARRIER, inner],
      [x1, h1 - 0.05, outer], [x1, h1 - 0.05, inner], [x1, h1 + 0.03, outer], [x1, h1 + 0.03, inner],
    ]));
  }
  return out;
}

/** Points the viaducts are sampled at (for tests and builders that walk them). */
export const HIGHWAY_STEP = VIADUCT_STEP;

/**
 * The crossing's supports, shared by the view (highway-view.ts) and the physics (highway-structure colliders), so what
 * stands in the sea is what boats, aircraft and people meet.
 */

/**
 * Approach piers: where they stand along the crossing (60 m spans, longer over the reef wall). Over Cayo Pilar they
 * stand on its ground, off its streets: the end streets (x 362, 930) fall between piers, and the middle avenue (x 646)
 * under a 60 m span (625..685).
 */
export const PIER_XS: readonly number[] = (() => {
  const xs = [100, 160, 220, 310, 400, 460, 520, 580, 625, 685, 730];
  for (let x = 790; x < ANCHOR_PIERS[0]; x += 60) xs.push(x);
  for (let x = ANCHOR_PIERS[1] + 60; x < ISLA_WEST_SHORE - 20; x += 60) xs.push(x);
  return xs;
})();

/** An axis-aligned box: its centre and full size. */
export interface StructureBox {
  x: number;
  y: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
}

/** A square-section leg in the plane x = const, from (y0, z0) to (y1, z1): `w` along the road (x), `t` across. */
export interface StructureLeg {
  x: number;
  y0: number;
  z0: number;
  y1: number;
  z1: number;
  w: number;
  t: number;
}

/**
 * A pier at x, if it stands clear of the water (the low deck off the mainland sits on its abutment instead): a
 * hammerhead cap under both girders and a column under the median down to `foot`.
 */
export function pierBoxes(x: number, foot: number): StructureBox[] {
  const anchor = (ANCHOR_PIERS as readonly number[]).includes(x);
  const top = HIGHWAY_PROFILE(x) - girderDepth(x);
  const capDepth = anchor ? 3 : 2;
  const capBottom = top - capDepth;
  if (capBottom < WATER_LEVEL + 0.5) return [];
  return [
    { x, y: top - capDepth / 2, z: CROSSING_Z, sx: anchor ? 5 : 3.5, sy: capDepth, sz: HIGHWAY_WIDTH - 2 },
    { x, y: (foot + capBottom) / 2, z: CROSSING_Z, sx: anchor ? 4.5 : 3, sy: capBottom - foot, sz: anchor ? 9 : 6 },
  ];
}

/** The pylons' top, and the stays' anchorage in the column (the top 55 m): 10 m lower with the crest (+85 to +75). */
export const PYLON_TOP = 175;
/**
 * The pylon's legs (an inverted Y, or a diamond's top half): they stand outside the deck, clear of its edges by
 * PYLON_CLEARANCE, up past a high truck's roof (KNEE_RISE over the road), then lean in to meet over the median at
 * JOIN_RISE, where the column carrying the stays rises from. The deck passes between the legs on a cross beam.
 */
export const PYLON_CLEARANCE = 2.3;
export const PYLON_LEG = 4.2;
const KNEE_RISE = 7;
const JOIN_RISE = 40;
/** The legs' centre lines across (from the crossing's centre line): at the pile cap, at the knee, and where they meet. */
const LEG_FOOT_Z = 18.5;
export const LEG_KNEE_Z = HIGHWAY_WIDTH / 2 + PYLON_CLEARANCE + PYLON_LEG / 2;
const LEG_JOIN_Z = 1.5;

/** A pylon's parts: the pile cap, four leg pieces (lower and upper each side), the knees, the column and the cross beam. */
export interface PylonFrame {
  cap: StructureBox;
  legs: StructureLeg[];
  /** Blocks over the legs' joints: the knees, and the crotch where they meet under the column. */
  joints: StructureBox[];
  column: StructureBox;
  beam: StructureBox;
  /** Where the legs meet (y), for the aviation lights. */
  join: number;
}

/** The pylon at x. `far` is the distant proxy's: thinner legs and a pile cap that stops at the waterline. */
export function pylonFrame(x: number, far = false): PylonFrame {
  const h = HIGHWAY_PROFILE(x);
  const knee = h + KNEE_RISE;
  const join = h + JOIN_RISE;
  const base = WATER_LEVEL + 3;
  const leg = far ? 3.8 : PYLON_LEG;
  const capFoot = far ? WATER_LEVEL - 0.2 : WATER_LEVEL - 4;
  const legs: StructureLeg[] = [];
  const joints: StructureBox[] = [];
  for (const side of [-1, 1]) {
    legs.push({ x, y0: base, z0: CROSSING_Z + side * LEG_FOOT_Z, y1: knee, z1: CROSSING_Z + side * LEG_KNEE_Z, w: leg, t: leg });
    legs.push({ x, y0: knee, z0: CROSSING_Z + side * LEG_KNEE_Z, y1: join, z1: CROSSING_Z + side * LEG_JOIN_Z, w: leg, t: leg });
    joints.push({ x, y: knee, z: CROSSING_Z + side * LEG_KNEE_Z, sx: leg + 0.2, sy: leg * 1.1, sz: leg * 1.1 });
  }
  joints.push({ x, y: join - 1, z: CROSSING_Z, sx: far ? 4.6 : 5, sy: 6, sz: 2 * (LEG_JOIN_Z + leg / 2) });
  // The cross beam under the girder, from leg to leg (into each leg's centre).
  const beamTop = h - girderDepth(x);
  const beamZ = LEG_FOOT_Z + ((LEG_KNEE_Z - LEG_FOOT_Z) * (beamTop - 1.5 - base)) / (knee - base);
  return {
    cap: { x, y: (capFoot + base) / 2, z: CROSSING_Z, sx: 26, sy: base - capFoot, sz: 50 },
    legs,
    joints,
    column: { x, y: (join + PYLON_TOP) / 2, z: CROSSING_Z, sx: far ? 4.6 : 5, sy: PYLON_TOP - join, sz: far ? 3 : 3.4 },
    beam: { x, y: beamTop - 1.5, z: CROSSING_Z, sx: 5, sy: 3, sz: 2 * beamZ },
    join,
  };
}

/** A static box for the structure's physics: centre, half extents and turn (legs lean about x). */
export interface StructureCollider {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  q: { x: number; y: number; z: number; w: number };
}

const NO_TURN = { x: 0, y: 0, z: 0, w: 1 } as const;
const fromBox = (b: StructureBox): StructureCollider => ({ x: b.x, y: b.y, z: b.z, hx: b.sx / 2, hy: b.sy / 2, hz: b.sz / 2, q: NO_TURN });

/** A leg as a box: its +y along the leg (a turn about x). */
export function legCollider(l: StructureLeg): StructureCollider {
  const [dy, dz] = [l.y1 - l.y0, l.z1 - l.z0];
  const len = Math.hypot(dy, dz);
  // A turn of a about +x takes +y to (0, cos a, sin a).
  const a = Math.atan2(dz, dy) / 2;
  return { x: l.x, y: (l.y0 + l.y1) / 2, z: (l.z0 + l.z1) / 2, hx: l.w / 2, hy: len / 2, hz: l.t / 2, q: { x: Math.sin(a), y: 0, z: 0, w: Math.cos(a) } };
}

/** How deep the piers' colliders reach: under the open sea's floor (59 m), so nothing slips under a column. */
const PIER_COLLIDER_FOOT = WATER_LEVEL - 70;

/**
 * The colliders of the crossing's supports: every pier's cap and column, and each pylon's pile cap, legs, joints,
 * column and cross beam. The stays (20 cm cables) are left out.
 */
export function highwayStructureColliders(): StructureCollider[] {
  const out: StructureCollider[] = [];
  for (const x of [...PIER_XS, ...ANCHOR_PIERS]) for (const b of pierBoxes(x, PIER_COLLIDER_FOOT)) out.push(fromBox(b));
  for (const x of PYLONS) {
    const f = pylonFrame(x);
    out.push(fromBox(f.cap), fromBox(f.column), fromBox(f.beam), ...f.joints.map(fromBox), ...f.legs.map(legCollider));
  }
  return out;
}
