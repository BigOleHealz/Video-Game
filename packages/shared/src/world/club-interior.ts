import type { StaticBox } from '../casino/geometry';
import { LUCERO, LUCERO_DOOR, LUCERO_TURN, luceroPlan, luceroWorld } from './club-lucero';

/**
 * Club Lucero inside: you walk in off the red carpet through the front door (no prompt, no teleport). A low black
 * vestibule with the host stand turns you through a curtained arch into the main room: a mirrored main stage along the
 * south wall with two chrome poles, a runway down the middle to a round pole platform, low tub chairs along the tip
 * rail, a long backlit bar down the east wall, velvet booths down the west wall, a roped-off VIP lounge on a step up in
 * the south-west corner, and a DJ booth in the south-east corner. Everything solid here is a collider (luceroStatics),
 * so the server, prediction, bullets and the camera agree on it; the client draws the same parts (club-interior.ts) and
 * puts the dancers, the bartender and the patrons (scenery, not people the server knows about) where this file says.
 *
 * The plan is laid out as the club was first built, with its door on the north face: "north" below means the front, the
 * door's side. The club then turned half round to face the casino (club-lucero.ts), so the plan's constants here are in
 * that frame and LUCERO_INTERIOR is the plan turned into the world (luceroWorld). The client draws LUCERO_PLAN in a group
 * turned the same way.
 *
 * The upper storey is a closed volume over the ceiling. Every part is a plain box, so the destruction work can cut the
 * walls into chunks later the way it cuts kit buildings.
 */

/** What a part is, for the renderer (and whether it collides). */
export type ClubSurface =
  | 'wall' // outer walls and the vestibule partition: black lacquer below, dark velvet above (client)
  | 'floor'
  | 'ceiling'
  | 'stage' // the main stage, runway and pole platform: black gloss with a pink LED lip
  | 'step'
  | 'mirror' // smoked mirror behind the stage (on the wall, not solid)
  | 'bar' // the bar counter: quilted black front, onyx top
  | 'backbar' // the backlit bottle shelves
  | 'banquette' // velvet booth seats and backs
  | 'table'
  | 'dj'
  | 'host'
  | 'vip' // the VIP lounge's raised floor
  | 'rail'; // brass drink ledge round the runway

export interface ClubPart {
  surface: ClubSurface;
  /** Centre in the floor plane, and size along X and Z (m). */
  x: number;
  z: number;
  w: number;
  d: number;
  bottom: number;
  top: number;
  solid: boolean;
}

/** A chrome dance pole from the stage to the ceiling. */
export interface ClubPole {
  x: number;
  z: number;
  /** The stage top it stands on. */
  base: number;
}

/** A dancer's mark: where she stands and faces (yaw 0 faces +Z, south), the clip she starts on, and the pole she works (if any). */
export interface ClubDancer {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Which tier draws her: 0 every tier, 1 Medium and up, 2 High only. */
  tier: 0 | 1 | 2;
  pole: number | null;
}

/** A seat a patron sits in: the seat's front edge centre, its height, the way the sitter faces, and what it is. */
export interface ClubSeat {
  x: number;
  z: number;
  yaw: number;
  seat: 'tub' | 'banquette' | 'sofa' | 'stool';
  /** Somebody sits here on this tier and up (0 every tier, 1 Medium and up, 2 High only); null: an empty seat. */
  tier: 0 | 1 | 2 | null;
}

/** A model standing in the room (the client picks it by kind), drawn only: the parts carry the collision. */
export interface ClubProp {
  kind: 'tub-chair' | 'bar-stool' | 'sofa-red' | 'cocktail-table';
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** A loose seat: knocked over by anyone who walks into it (props.ts looseSeats), drawn by the seats view. Only empty seats are. */
  loose?: true;
}

const QUARTER = Math.PI / 2;

/** Outer wall thickness inside the footprint (the exterior's black skin stands outside it). */
export const LUCERO_WALL = 0.25;
export const LUCERO_IN = {
  west: LUCERO.x - LUCERO.w / 2 + LUCERO_WALL,
  east: LUCERO.x + LUCERO.w / 2 - LUCERO_WALL,
  north: LUCERO.z - LUCERO.d / 2 + LUCERO_WALL,
  south: LUCERO.z + LUCERO.d / 2 - LUCERO_WALL,
} as const;
/** Underside of the ceiling (the storey above is a closed volume). */
export const LUCERO_CEILING = 4.4;
/** The front door's clear height. */
export const LUCERO_DOOR_HEIGHT = 2.95;

/** The vestibule partition (its south face) and the arch through it into the main room. */
export const LUCERO_PARTITION = { z: LUCERO_IN.north + 2.95, t: 0.25, arch: { x: LUCERO.x, halfWidth: 1.1, height: 2.8 } } as const;

/** The main stage along the south wall, its runway north down the middle and the round pole platform at its end. */
export const LUCERO_STAGE = { west: LUCERO.x - 3.5, east: LUCERO.x + 3.5, north: LUCERO_IN.south - 3.15, top: 0.8 } as const;
export const LUCERO_RUNWAY = { halfWidth: 0.75, north: LUCERO_STAGE.north - 4 } as const;
export const LUCERO_ROUND = { x: LUCERO.x, z: LUCERO_RUNWAY.north - 0.35, r: 1.15 } as const;

/** The bar down the east wall: counter (west face at `front`), the bartender's aisle, and the back bar on the wall. */
export const LUCERO_BAR = { front: LUCERO_IN.east - 2.65, depth: 0.7, north: LUCERO_PARTITION.z + 1.0, south: LUCERO_PARTITION.z + 7.6, height: 1.1, backDepth: 0.55 } as const;

/** The VIP lounge in the south-west corner, beside the stage: a step up, roped off along its north edge with a gap by the stage steps. */
export const LUCERO_VIP = { west: LUCERO_IN.west, east: LUCERO_STAGE.west, north: LUCERO_STAGE.north - 1.2, south: LUCERO_IN.south, top: 0.2 } as const;

/** The way into the VIP lounge: this much of its rope line, at the stage end, is open (m). */
export const LUCERO_VIP_GAP = 1.1;

/** The DJ booth in the south-east corner. */
export const LUCERO_DJ = { west: LUCERO_STAGE.east + 0.9, east: LUCERO_IN.east, north: LUCERO_STAGE.north + 0.3, south: LUCERO_IN.south, top: 0.3 } as const;

/** Booth centres down the west wall (z), each 2.4 m long. */
export const LUCERO_BOOTHS: readonly number[] = [LUCERO_PARTITION.z + 1.9, LUCERO_PARTITION.z + 4.7];
const BOOTH = { long: 2.4, seatDepth: 0.6, seatTop: 0.45, backTop: 1.15, armLength: 0.7 } as const;

/** The poles: two on the main stage, one on the round platform. */
export const LUCERO_POLES: readonly ClubPole[] = [
  { x: LUCERO.x - 2.1, z: LUCERO_IN.south - 1.65, base: LUCERO_STAGE.top },
  { x: LUCERO.x + 2.1, z: LUCERO_IN.south - 1.65, base: LUCERO_STAGE.top },
  { x: LUCERO_ROUND.x, z: LUCERO_ROUND.z, base: LUCERO_STAGE.top },
];

/** Room-sized boxes for "inside" and for the camera's ceiling. */
export const LUCERO_ROOMS: readonly { west: number; east: number; north: number; south: number; ceiling: number }[] = [
  { west: LUCERO_IN.west, east: LUCERO_IN.east, north: LUCERO_IN.north, south: LUCERO_IN.south, ceiling: LUCERO_CEILING },
];

function box(surface: ClubSurface, x0: number, x1: number, z0: number, z1: number, bottom: number, top: number, solid = true): ClubPart {
  return { surface, x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: Math.abs(x1 - x0), d: Math.abs(z1 - z0), bottom, top, solid };
}

export interface LuceroInterior {
  parts: readonly ClubPart[];
  poles: readonly ClubPole[];
  dancers: readonly ClubDancer[];
  seats: readonly ClubSeat[];
  props: readonly ClubProp[];
  /** Behind the bar, facing the counter. */
  bartender: { x: number; z: number; yaw: number };
  /** Standing at the bar or by the arch: people who don't sit. */
  standing: readonly { x: number; z: number; yaw: number; tier: 0 | 1 | 2 }[];
  /** Where the client hangs its few real lights (stage, bar, room). */
  lights: readonly { x: number; y: number; z: number; color: number }[];
}

function build(): LuceroInterior {
  const parts: ClubPart[] = [];
  const add = (p: ClubPart) => parts.push(p);
  const { west: W, east: E, north: N, south: S } = LUCERO_IN;
  const [OW, OE, ON, OS] = [LUCERO.x - LUCERO.w / 2, LUCERO.x + LUCERO.w / 2, LUCERO.z - LUCERO.d / 2, LUCERO.z + LUCERO.d / 2];
  const C = LUCERO_CEILING;

  // Outer walls, inside the footprint, to the ceiling (the closed storey above is one solid block). The north wall has
  // the front door in it.
  const doorX = luceroPlan(LUCERO_DOOR).x;
  const d0 = doorX - LUCERO_DOOR.halfWidth;
  const d1 = doorX + LUCERO_DOOR.halfWidth;
  add(box('wall', OW, d0, ON, N, 0, C));
  add(box('wall', d1, OE, ON, N, 0, C));
  add(box('wall', d0, d1, ON, N, LUCERO_DOOR_HEIGHT, C));
  add(box('wall', OW, OE, S, OS, 0, C));
  add(box('wall', OW, W, N, S, 0, C));
  add(box('wall', E, OE, N, S, 0, C));
  // The storey above, over the ceiling: solid, so nothing reaches into it.
  add(box('ceiling', OW, OE, ON, OS, C, LUCERO.h));
  add(box('floor', W, E, N, S, 0, 0.02, false));

  // The vestibule partition with its curtained arch.
  const P = LUCERO_PARTITION;
  const a0 = P.arch.x - P.arch.halfWidth;
  const a1 = P.arch.x + P.arch.halfWidth;
  add(box('wall', W, a0, P.z - P.t, P.z, 0, C));
  add(box('wall', a1, E, P.z - P.t, P.z, 0, C));
  add(box('wall', a0, a1, P.z - P.t, P.z, P.arch.height, C));
  // The host stand, in the vestibule's east half, facing the door.
  add(box('host', LUCERO.x + 2.6, LUCERO.x + 3.6, N + 1.0, N + 1.55, 0, 1.12));

  // The main stage, the runway and the round platform (its collider a square inside the circle, a step round it).
  const st = LUCERO_STAGE;
  add(box('stage', st.west, st.east, st.north, S, 0, st.top));
  const rw = LUCERO_RUNWAY;
  add(box('stage', LUCERO.x - rw.halfWidth, LUCERO.x + rw.halfWidth, rw.north, st.north, 0, st.top));
  const r = LUCERO_ROUND.r * Math.SQRT1_2;
  add(box('stage', LUCERO_ROUND.x - r, LUCERO_ROUND.x + r, LUCERO_ROUND.z - r, LUCERO_ROUND.z + r, 0, st.top));
  // Steps up onto the stage at its north-west corner, 0.2 m a step (what a walker climbs without jumping).
  for (let i = 0; i < 3; i++) add(box('step', st.west + 0.2, st.west + 1.4, st.north - 0.9 + i * 0.3, st.north - 0.6 + i * 0.3, 0, 0.2 * (i + 1)));
  // Smoked mirror on the wall behind the stage.
  add(box('mirror', st.west, st.east, S - 0.04, S, st.top, C - 0.3, false));
  // The brass drink ledge round the runway's sides, a hand's width out from its edge (a lip at elbow height when seated).
  for (const s of [-1, 1]) add(box('rail', LUCERO.x + s * (rw.halfWidth + 0.05) - 0.12, LUCERO.x + s * (rw.halfWidth + 0.05) + 0.12, rw.north + 0.2, st.north - 0.3, st.top, st.top + 0.06, false));

  // The bar: counter, the back bar on the wall, a flap gap at the south end for the bartender.
  const bar = LUCERO_BAR;
  add(box('bar', bar.front, bar.front + bar.depth, bar.north, bar.south, 0, bar.height));
  add(box('bar', bar.front, E, bar.north - bar.depth, bar.north, 0, bar.height));
  add(box('backbar', E - bar.backDepth, E, bar.north, bar.south + 0.8, 0, 2.6));

  // Booths down the west wall: a velvet back along the wall, seats on three sides and a table.
  for (const c of LUCERO_BOOTHS) {
    const z0 = c - BOOTH.long / 2;
    const z1 = c + BOOTH.long / 2;
    add(box('banquette', W, W + 0.25, z0, z1, 0, BOOTH.backTop));
    add(box('banquette', W + 0.25, W + 0.25 + BOOTH.seatDepth, z0, z1, 0, BOOTH.seatTop));
    for (const [e0, e1] of [[z0, z0 + 0.22], [z1 - 0.22, z1]] as const) {
      add(box('banquette', W + 0.25, W + 0.25 + BOOTH.seatDepth + BOOTH.armLength, e0, e1, 0, BOOTH.backTop));
    }
    add(box('table', W + 1.1, W + 1.75, c - 0.45, c + 0.45, 0, 0.72));
  }

  // The VIP lounge: a step up, its rope along the north edge (posts and rope drawn, the rope's line solid).
  const v = LUCERO_VIP;
  add(box('vip', v.west, v.east, v.north, v.south, 0, v.top));
  add(box('rail', v.west + 0.25, v.east - LUCERO_VIP_GAP, v.north + 0.1, v.north + 0.2, v.top, v.top + 0.95));

  // The DJ booth: a platform with a desk on its north edge.
  const dj = LUCERO_DJ;
  add(box('dj', dj.west, dj.east, dj.north, dj.south, 0, dj.top));
  add(box('dj', dj.west, dj.east - 0.6, dj.north, dj.north + 0.6, dj.top, dj.top + 1.0));

  const poles = LUCERO_POLES;
  const dancers: ClubDancer[] = [
    // The round platform's pole: everybody sees her from the door. She faces the room with the pole at her raised (left) hand.
    { x: LUCERO_ROUND.x + 0.32, y: st.top, z: LUCERO_ROUND.z + 0.08, yaw: Math.PI, tier: 0, pole: 2 },
    // The main stage's west pole.
    { x: poles[0]!.x + 0.32, y: st.top, z: poles[0]!.z - 0.08, yaw: Math.PI, tier: 1, pole: 0 },
    // Centre stage, dancing free between the poles.
    { x: LUCERO.x, y: st.top, z: S - 1.9, yaw: Math.PI, tier: 0, pole: null },
    // The east pole.
    { x: poles[1]!.x + 0.32, y: st.top, z: poles[1]!.z - 0.08, yaw: Math.PI, tier: 2, pole: 1 },
    // A private dance in the VIP lounge, facing the sofa.
    { x: v.west + 1.9, y: v.top, z: v.south - 2.2, yaw: -QUARTER, tier: 1, pole: null },
  ];

  // Seats. Tub chairs along the runway face it; booth sitters face the room; the VIP sofa faces east.
  const seats: ClubSeat[] = [];
  const props: ClubProp[] = [];
  const tub = (x: number, z: number, yaw: number, tier: ClubSeat['tier']) => {
    seats.push({ x, z, yaw, seat: 'tub', tier });
    props.push({ kind: 'tub-chair', x, y: 0, z, yaw, ...(tier === null ? { loose: true as const } : {}) });
  };
  const railX = rw.halfWidth + 0.75;
  tub(LUCERO.x - railX, rw.north + 1.0, QUARTER, 0);
  tub(LUCERO.x - railX, rw.north + 2.4, QUARTER, 1);
  tub(LUCERO.x + railX, rw.north + 1.2, -QUARTER, 1);
  tub(LUCERO.x + railX, rw.north + 2.7, -QUARTER, 2);
  tub(LUCERO_ROUND.x - 0.9, LUCERO_ROUND.z - LUCERO_ROUND.r - 0.75, 0.35, 0);
  tub(LUCERO_ROUND.x + 0.9, LUCERO_ROUND.z - LUCERO_ROUND.r - 0.75, -0.35, null);
  // Cocktail tables either side of the walk in from the arch, two chairs behind each, facing the stage.
  for (const [tx, tier] of [[LUCERO.x - 2.8, 1], [LUCERO.x + 2.6, 2]] as const) {
    const tz = P.z + 2.4;
    props.push({ kind: 'cocktail-table', x: tx, y: 0, z: tz, yaw: 0 });
    tub(tx - 0.45, tz - 0.75, 0, tier);
    tub(tx + 0.45, tz - 0.75, 0, null);
  }
  for (const c of LUCERO_BOOTHS) {
    seats.push({ x: W + 0.25 + BOOTH.seatDepth, z: c - 0.45, yaw: QUARTER, seat: 'banquette', tier: c === LUCERO_BOOTHS[0] ? 0 : 1 });
    seats.push({ x: W + 0.25 + BOOTH.seatDepth, z: c + 0.5, yaw: QUARTER, seat: 'banquette', tier: c === LUCERO_BOOTHS[0] ? 2 : null });
  }
  props.push({ kind: 'sofa-red', x: v.west + 0.55, y: v.top, z: v.south - 2.2, yaw: QUARTER });
  seats.push({ x: v.west + 0.95, z: v.south - 2.2, yaw: QUARTER, seat: 'sofa', tier: 1 });
  props.push({ kind: 'cocktail-table', x: v.west + 1.0, y: v.top, z: v.south - 0.75, yaw: 0 });
  // Bar stools along the counter (empty ones too).
  for (let i = 0; i < 5; i++) props.push({ kind: 'bar-stool', x: bar.front - 0.45, y: 0, z: bar.north + 0.7 + i * 1.2, yaw: QUARTER, loose: true });

  return {
    parts,
    poles,
    dancers,
    seats,
    props,
    bartender: { x: E - bar.backDepth - 0.55, z: bar.north + 2.6, yaw: -QUARTER },
    standing: [
      { x: bar.front - 0.55, z: bar.north + 2.5, yaw: QUARTER, tier: 0 },
      { x: bar.front - 0.6, z: bar.north + 4.3, yaw: QUARTER - 0.5, tier: 2 },
    ],
    lights: [
      { x: LUCERO.x, y: C - 0.4, z: st.north - 1.2, color: 0xff3aa8 },
      { x: bar.front + 0.6, y: C - 0.5, z: (bar.north + bar.south) / 2, color: 0xffb070 },
      { x: v.west + 1.6, y: C - 0.6, z: v.north + 2.4, color: 0x9a4dff },
    ],
  };
}

/** The interior in the plan's frame (door north), for drawing in a group turned into place. */
export const LUCERO_PLAN: LuceroInterior = build();

/** The plan turned into the world: half a turn about the footprint's centre (boxes stay boxes, headings turn by pi). */
function turn(plan: LuceroInterior): LuceroInterior {
  const at = <T extends { x: number; z: number }>(p: T): T => ({ ...p, ...luceroWorld(p) });
  const faced = <T extends { x: number; z: number; yaw: number }>(p: T): T => ({ ...at(p), yaw: p.yaw + LUCERO_TURN });
  return {
    parts: plan.parts.map(at),
    poles: plan.poles.map(at),
    dancers: plan.dancers.map(faced),
    seats: plan.seats.map(faced),
    props: plan.props.map(faced),
    bartender: faced(plan.bartender),
    standing: plan.standing.map(faced),
    lights: plan.lights.map(at),
  };
}

/** The interior where it stands in the world: what the colliders, the loose seats and the tests use. */
export const LUCERO_INTERIOR: LuceroInterior = turn(LUCERO_PLAN);

/** The bar's guest side where you order, and where a glass goes on the counter, in the world. */
export const LUCERO_BAR_SERVICE = ((): { zone: { x0: number; x1: number; z0: number; z1: number }; counter: { x: number; y: number; z: number } } => {
  const b = LUCERO_BAR;
  const [a, c] = [luceroWorld({ x: b.front - 2.2, z: b.north - 0.2 }), luceroWorld({ x: b.front, z: b.south + 0.2 })];
  return {
    zone: { x0: Math.min(a.x, c.x), x1: Math.max(a.x, c.x), z0: Math.min(a.z, c.z), z1: Math.max(a.z, c.z) },
    counter: { ...luceroWorld({ x: b.front + 0.3, z: (b.north + b.south) / 2 }), y: b.height },
  };
})();

/** The seats that knock over: the bar stools and the tub chairs nobody sits in (a patron's chair stays put under them). */
export const LUCERO_LOOSE: readonly ClubProp[] = LUCERO_INTERIOR.props.filter((p) => p.loose);

/** Every solid part as a collider box. */
export function luceroStatics(): StaticBox[] {
  return LUCERO_INTERIOR.parts.filter((p) => p.solid).map((p) => ({ x: p.x, y: (p.bottom + p.top) / 2, z: p.z, hx: p.w / 2, hy: (p.top - p.bottom) / 2, hz: p.d / 2 }));
}

/** Inside the club's walls (the vestibule too). */
export function inLucero(x: number, z: number): boolean {
  ({ x, z } = luceroPlan({ x, z }));
  return x > LUCERO_IN.west && x < LUCERO_IN.east && z > LUCERO_IN.north && z < LUCERO_IN.south;
}

/** The room the point is in (for the camera's ceiling), or null outside. */
export function luceroRoomAt(x: number, z: number): (typeof LUCERO_ROOMS)[number] | null {
  ({ x, z } = luceroPlan({ x, z }));
  return LUCERO_ROOMS.find((r) => x > r.west && x < r.east && z > r.north && z < r.south) ?? null;
}
