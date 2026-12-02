import { CLUB_DECK, CLUB_PIT, CLUB_POOL_SURFACE, beachClubFloor, clubPoolFloor } from './beach-club';

/**
 * The Beach Club's day party: the crowd on the deck (dancers on the dance floor, people at the bar, on the daybeds
 * and sofas, chatting in groups, swimming in the pool) and the club's walkways, which they run out along when there's
 * trouble and stroll back along once it's quiet. Pure layout: the server's BeachClub moves them, and the client draws
 * what each one is doing (its `act`) from the snapshot.
 *
 * Every mark is placed clear of the club's furniture (shared/leisure/beach-club.ts CLUB_FIXTURES), so nobody stands in
 * a sofa or a stool: a seated mark is where the pelvis goes, on top of the seat.
 */

/** What a partier is doing, sent in the pedestrian snapshot (3 bits). 0 is an ordinary pedestrian. */
export const PartyAct = {
  None: 0,
  /** On the dance floor: the client picks the dance (twist, salsa, charleston) and when they cheer. */
  Dance: 1,
  /** Hands in the air. */
  Cheer: 2,
  /** Standing with a drink. */
  Drink: 3,
  /** Standing talking, with their hands. */
  Chat: 4,
  /** Sitting: on a stool, a daybed or a sofa (the client puts the pelvis on the seat). */
  Sit: 5,
  /** Treading water in the pool's deep end. */
  Swim: 6,
  /** A dancer at Club Lucero: on a pole where there's one under her hand, else swaying and posing. */
  Pole: 7,
} as const;
export type PartyAct = (typeof PartyAct)[keyof typeof PartyAct];

/** One partier's place: where (a seated one's pelvis), facing (yaw 0 faces -Z), doing what, and the walkway node they reach it from. */
export interface PartySpot {
  x: number;
  z: number;
  yaw: number;
  act: PartyAct;
  /** For a seated mark: the seat's top above the deck. */
  seat?: number;
  /** The walkway node (CLUB_WALKS) they walk to from here, in a straight line clear of the furniture. */
  via: number;
}

/** Facing from (x, z) towards (tx, tz). */
const face = (x: number, z: number, tx: number, tz: number): number => Math.atan2(-(tx - x), -(tz - z));

/**
 * The club's walkways as a small graph: nodes in the aisles between the furniture, the three ways off the deck (the
 * promenade gate, and onto the sand at the north-east and south-east corners) and, past each, a place on open ground
 * where people gather when they've run out.
 */
export const CLUB_WALKS: readonly { x: number; z: number }[] = [
  { x: 41.6, z: -195.3 }, //  0 out through the gate, on the promenade side
  { x: 44.6, z: -195.3 }, //  1 inside the gate
  { x: 48.6, z: -195.4 }, //  2 the south strip, bar end
  { x: 52.9, z: -195.4 }, //  3 the south strip, middle
  { x: 56.6, z: -194.95 }, // 4 the south strip, bay end (between the planter and the first cabana's posts)
  { x: 63.5, z: -194.9 }, //  5 off the deck onto the sand, south-east
  { x: 56.95, z: -200.6 }, // 6 the bay-side aisle, between the pool and the cabanas
  { x: 56.95, z: -205.2 }, // 7 the bay-side aisle's north end
  { x: 48.6, z: -200.6 }, //  8 the bar-side aisle, between the stools and the pool
  { x: 48.75, z: -204.9 }, // 9 the bar-side aisle's north end
  { x: 52.9, z: -206.6 }, // 10 the dance floor
  { x: 57.3, z: -208.05 }, // 11 between the sunset lounge's sofa and its fire table
  { x: 62.8, z: -208.05 }, // 12 off the deck onto the sand, north-east
  { x: 52.9, z: -204.7 }, // 13 the head of the pool's steps
  { x: 47.6, z: -209.9 }, // 14 the bar-side lounge
  { x: 57.25, z: -210.4 }, // 15 beside the stage, by the sunset lounge
  { x: 52.9, z: -202.6 }, // 16 on the pool's steps (in the water)
  { x: 57.0, z: -196.9 }, // 17 the bay-side aisle in front of the first cabana
];
const EDGES: readonly [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [6, 7], [7, 10], [7, 11], [7, 13], [2, 8], [8, 9], [9, 10], [9, 13],
  [10, 11], [10, 13], [10, 14], [11, 12], [11, 15], [13, 16], [4, 17], [17, 6],
];

/** The ways off the deck: the walkway node they leave by, where they gather once out, and where newcomers come from (far enough off to arrive unseen). */
export const CLUB_EXITS: readonly { node: number; gather: { x: number; z: number }; from: { x: number; z: number } }[] = [
  { node: 0, gather: { x: 37.6, z: -187 }, from: { x: 36.5, z: -238 } },
  { node: 5, gather: { x: 63.8, z: -180 }, from: { x: 63.5, z: -160 } },
  { node: 12, gather: { x: 64, z: -224 }, from: { x: 63.5, z: -252 } },
];

/** Seat tops above the deck: the bar stools, the daybeds' cushions, the sofas' cushions. */
const STOOL = 0.78;
const DAYBED = 0.45;
const SOFA = 0.42;
const DJ = { x: 52.9, z: -210.85 };
const W = Math.PI / 2;

const dancers = (): PartySpot[] => {
  const marks: [number, number, PartyAct][] = [
    [50.0, -208.3, PartyAct.Dance], [51.6, -208.35, PartyAct.Dance], [53.4, -208.3, PartyAct.Cheer], [55.1, -208.35, PartyAct.Dance], [56.5, -208.2, PartyAct.Dance],
    [49.4, -206.9, PartyAct.Dance], [50.5, -206.95, PartyAct.Dance], [52.5, -206.85, PartyAct.Dance], [54.2, -206.95, PartyAct.Dance], [55.8, -206.8, PartyAct.Cheer],
    [52.7, -205.65, PartyAct.Dance], [54.6, -205.7, PartyAct.Dance],
  ];
  return marks.map(([x, z, act], i) => {
    // The second row's first two dance as a couple, facing each other; everyone else faces the DJ.
    const yaw = i === 5 ? face(x, z, 50.5, -206.95) : i === 6 ? face(x, z, 49.4, -206.9) : face(x, z, DJ.x, DJ.z);
    return { x, z, yaw, act, via: 10 };
  });
};

export const PARTY_SPOTS: readonly PartySpot[] = [
  ...dancers(),
  // At the bar: two on the middle stools, two standing with a drink at the counter (clear of the ends, where the club's guests stop).
  { x: 47.35, z: -199.7, yaw: W, act: PartyAct.Sit, seat: STOOL, via: 8 },
  { x: 47.35, z: -201.9, yaw: W, act: PartyAct.Sit, seat: STOOL, via: 8 },
  { x: 48.25, z: -198.7, yaw: W + 0.25, act: PartyAct.Drink, via: 8 },
  { x: 48.3, z: -202.85, yaw: W - 0.2, act: PartyAct.Drink, via: 8 },
  // On the daybeds' front edges, facing the pool.
  { x: 58.65, z: -196.45, yaw: W, act: PartyAct.Sit, seat: DAYBED, via: 17 },
  { x: 58.65, z: -197.35, yaw: W - 0.15, act: PartyAct.Sit, seat: DAYBED, via: 17 },
  { x: 58.65, z: -200.15, yaw: W + 0.1, act: PartyAct.Sit, seat: DAYBED, via: 6 },
  { x: 58.65, z: -204.75, yaw: W, act: PartyAct.Sit, seat: DAYBED, via: 7 },
  // The sunset lounge: the sofa south of the fire bowl faces north to it, the one north of it faces south.
  { x: 58.45, z: -207.1, yaw: 0, act: PartyAct.Sit, seat: SOFA, via: 11 },
  { x: 59.75, z: -207.1, yaw: 0, act: PartyAct.Sit, seat: SOFA, via: 11 },
  { x: 58.5, z: -211.3, yaw: Math.PI, act: PartyAct.Sit, seat: SOFA, via: 15 },
  // The bar-side lounge's south sofa, facing its table.
  { x: 45.3, z: -207.95, yaw: 0, act: PartyAct.Sit, seat: SOFA, via: 14 },
  // A pair talking on the south strip by the pool, and a trio on the sand outside the cabanas (one with a drink).
  { x: 54.75, z: -196.15, yaw: face(54.75, -196.15, 55.65, -195.75), act: PartyAct.Chat, via: 3 },
  { x: 55.65, z: -195.75, yaw: face(55.65, -195.75, 54.75, -196.15), act: PartyAct.Drink, via: 4 },
  { x: 62.6, z: -201.35, yaw: face(62.6, -201.35, 63.25, -201.25), act: PartyAct.Chat, via: 5 },
  { x: 63.7, z: -200.7, yaw: face(63.7, -200.7, 63.05, -201.3), act: PartyAct.Drink, via: 5 },
  { x: 63.45, z: -201.95, yaw: face(63.45, -201.95, 63.0, -201.0), act: PartyAct.Chat, via: 5 },
  // Two standing in the shallow end, talking, and three treading water in the deep end.
  { x: 51.9, z: -201.75, yaw: face(51.9, -201.75, 52.8, -201.55), act: PartyAct.Chat, via: 16 },
  { x: 52.8, z: -201.55, yaw: face(52.8, -201.55, 51.9, -201.75), act: PartyAct.Chat, via: 16 },
  { x: 51.0, z: -198.4, yaw: face(51.0, -198.4, 52.4, -197.7), act: PartyAct.Swim, via: 16 },
  { x: 52.4, z: -197.7, yaw: face(52.4, -197.7, 51.0, -198.4), act: PartyAct.Swim, via: 16 },
  { x: 54.9, z: -198.9, yaw: -2.4, act: PartyAct.Swim, via: 16 },
];

/** Deep enough at (x, z) that someone there swims rather than stands: in the pool, past the shallow end. */
export function deepWater(x: number, z: number): boolean {
  const inPool = x > CLUB_PIT.west && x < CLUB_PIT.east && z > CLUB_PIT.north && z < CLUB_PIT.south;
  return inPool && clubPoolFloor(z) < CLUB_POOL_SURFACE - 1.3;
}

/** Where a swimmer's feet hang, matching swim.ts (SWIM_DRAFT under the water). */
const DRAFT = 1.25;

/**
 * The height a partier's feet are at, (x, z) being where they stand (a seated one's pelvis): a swimmer floats at the
 * pool's surface, a seated one is on their seat (feet on the floor, but their body as low as a crouch for gunfire),
 * and everyone else stands on the club's floor or the ground (`ground`, off the deck).
 */
export function partierFloor(x: number, z: number, ground: number): number {
  if (deepWater(x, z)) return Math.fround(CLUB_POOL_SURFACE - DRAFT);
  return beachClubFloor(x, z) ?? ground;
}

/** Shortest walk (as walkway node indices) from node `from` to node `to`. */
export function walkRoute(from: number, to: number): number[] {
  const prev = new Array<number>(CLUB_WALKS.length).fill(-1);
  const seen = new Set([from]);
  const queue = [from];
  const dist = (a: number, b: number): number => Math.hypot(CLUB_WALKS[a]!.x - CLUB_WALKS[b]!.x, CLUB_WALKS[a]!.z - CLUB_WALKS[b]!.z);
  const d = new Array<number>(CLUB_WALKS.length).fill(Infinity);
  d[from] = 0;
  // Dijkstra over a graph this small: pick the nearest open node each time.
  while (queue.length) {
    queue.sort((a, b) => d[a]! - d[b]!);
    const u = queue.shift()!;
    if (u === to) break;
    for (const [a, b] of EDGES) {
      const v = a === u ? b : b === u ? a : -1;
      if (v < 0) continue;
      const w = d[u]! + dist(u, v);
      if (w < d[v]!) {
        d[v] = w;
        prev[v] = u;
        if (!seen.has(v)) {
          seen.add(v);
          queue.push(v);
        }
      }
    }
  }
  const out: number[] = [];
  for (let n = to; n !== -1; n = prev[n]!) {
    out.unshift(n);
    if (n === from) break;
  }
  return out[0] === from ? out : [from];
}

/** Where everyone gathers outside: an exit's gathering place, spread out per partier so they don't stand in one spot. */
export function gatherAt(exit: number, slot: number): { x: number; z: number } {
  const g = CLUB_EXITS[exit]!.gather;
  const a = slot * 2.39996;
  const r = 0.9 + (slot % 4) * 0.55;
  return { x: g.x + Math.cos(a) * r, z: g.z + Math.sin(a) * r };
}

/**
 * The way out for a partier at `slot`'s mark (or wherever they are, `at`) by exit `exit`: the walkway nodes from their
 * mark's node to the exit, then the gathering place. Points to walk through in order, as (x, z).
 */
export function wayOut(slot: number, exit: number, at: { x: number; z: number }): { x: number; z: number }[] {
  const spot = PARTY_SPOTS[slot]!;
  // Someone knocked off their mark heads for whichever node is nearer: their own, or the nearest of all.
  let start = spot.via;
  const d0 = Math.hypot(at.x - CLUB_WALKS[start]!.x, at.z - CLUB_WALKS[start]!.z);
  if (d0 > 3) {
    let best = d0;
    CLUB_WALKS.forEach((n, i) => {
      const d = Math.hypot(at.x - n.x, at.z - n.z);
      if (d < best) {
        best = d;
        start = i;
      }
    });
  }
  // A partier on the sand outside (the trio by the cabanas) runs straight out onto the beach.
  const off = beachClubFloor(at.x, at.z) === undefined;
  const nodes = off ? [] : walkRoute(start, CLUB_EXITS[exit]!.node).map((n) => CLUB_WALKS[n]!);
  return [...nodes, gatherAt(exit, slot)];
}

/** The way back to `slot`'s mark from exit `exit`'s gathering place (or from where newcomers arrive, with `arriving`). */
export function wayIn(slot: number, exit: number, arriving: boolean): { x: number; z: number }[] {
  const spot = PARTY_SPOTS[slot]!;
  const e = CLUB_EXITS[exit]!;
  const first = arriving ? [e.from, e.gather] : [gatherAt(exit, slot)];
  const outside = beachClubFloor(spot.x, spot.z) === undefined;
  const nodes = outside ? [] : walkRoute(e.node, spot.via).map((n) => CLUB_WALKS[n]!);
  return [...first, ...nodes, { x: spot.x, z: spot.z }];
}

/** Whether (x, z) is on the club's deck or its sand right round it (for the snapshot: who's near enough to see the party). */
export const nearClub = (x: number, z: number, range: number): boolean =>
  Math.hypot(Math.max(0, Math.abs(x - CLUB_DECK.x) - CLUB_DECK.w / 2), Math.max(0, Math.abs(z - CLUB_DECK.z) - CLUB_DECK.d / 2)) < range;
