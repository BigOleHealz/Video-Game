import { buildViaduct, planPath, verticalProfile, VIADUCT_STEP, type Viaduct } from '../viaduct';
import type { Road } from './block';
import { CROSSING_Z } from './isla-larga';

/**
 * The Isla Larga highway (docs/PLAN.md, "Isla Larga fixed highway"): a dual carriageway on structure from the mainland's
 * bayfront (x 43) to Isla Larga (x 4593), straight along z -9, climbing over the airport spur and up to the high
 * cable-stayed bridge over the cruise channel, then down onto the island. Each carriageway is its own viaduct with a
 * barrier both sides; the median between them is 1.2 m, closed over by one double-faced median barrier.
 */

/** Where the structure starts (the mainland's seawall) and where it touches down on Isla Larga's boulevard. */
export const HIGHWAY_WEST = 43;
export const HIGHWAY_EAST = 4700;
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
/** The road's crest: level for a few metres in the middle, and over +84 across the whole channel. */
export const CREST = 85;

/**
 * The road profile through its points of intersection (x, height). Level at street height off the mainland, 2.9 % up
 * to +34.5 at x 1200, 4.5 % up and 4.4 % down through the crest over the channel, and level onto the island's
 * boulevard. Vertical curves of 8.2 km (under 0.1 g at 89 m/s) except at the ends, where cars are slowing for the
 * streets: the landing on Isla Larga is a 3 km sag (0.27 g at top speed).
 */
const PVIS: readonly (readonly [number, number])[] = [
  [HIGHWAY_WEST, 0.02],
  [HIGHWAY_WEST + 40, 0.02],
  [1200, 34.5],
  [1200 + (CREST - 34.5) / 0.045, CREST],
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

/**
 * Where the airport interchange's ramps (airport-interchange.ts) leave and join the highway, by x: each is open to its
 * carriageway (no barrier between them) over that stretch, on the carriageway's right. Eastbound's right is the south
 * side, westbound's the north.
 */
export const RAMP_JOINS = {
  /** Eastbound exit to the airport: the ramp runs alongside from x 300 and peels away south past x 420. */
  ebExit: { from: 300, to: 420 },
  /** The on-ramp from the airport, alongside from x 1250 and merged by x 1360. */
  ebEntry: { from: 1250, to: 1360 },
  /** Westbound exit to the airport (the loop): alongside from x 905, peeling away north past x 840. */
  wbExit: { from: 840, to: 905 },
  /** The outer connector from the airport, alongside from x 461 and merged by x 315. */
  wbEntry: { from: 315, to: 461 },
} as const;

/** The free-flowing nodes on the highway where traffic carries straight on or takes a ramp: no signals (lanes.ts). */
export const RAMP_NODES: readonly number[] = [RAMP_JOINS.ebExit.from, RAMP_JOINS.wbEntry.from, RAMP_JOINS.wbExit.to, RAMP_JOINS.ebEntry.to];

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

/** Points the viaducts are sampled at (for tests and builders that walk them). */
export const HIGHWAY_STEP = VIADUCT_STEP;
