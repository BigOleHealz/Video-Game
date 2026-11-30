import type { StaticBox } from '../casino/geometry';

/**
 * Harbor Key Beach Club, ported from the old game's beach-club.js: an open-air limestone deck on the sand, 0.99 m up,
 * with a bar and pergola on the promenade (west) side, a lit wading pool in the middle, cabanas along the bay side,
 * and a DJ stage with a dance floor at the north end. Stairs lead up from the promenade gateway and from the courts.
 *
 * The old layout is kept piece for piece, moved onto this map's footprint (centre 52, -204). Everything here is
 * geometry: the deck and fixtures' colliders, the floor height peds stand at, and the cast's marks.
 */

export const CLUB_DECK = { x: 52, z: -204, w: 17.8, d: 20.2, y: 0.99 } as const;
export const CLUB_POOL = { x: 52.9, z: -200.6, w: 6.8, d: 7.4, depth: 0.6 } as const;
export const CLUB_STAGE = { x: 52.9, z: -210.8, w: 7.6, d: 3, rise: 0.28 } as const;
export const DANCE_FLOOR = { x: 52.9, z: -207, w: 8.8, d: 3.8 } as const;
/** The bar counter's guest-side face (x), and where the club's music plays from. */
export const BAR_FRONT = 46.9;
export const CLUB_DJ = { x: CLUB_STAGE.x, z: -210.85, y: CLUB_DECK.y + CLUB_STAGE.rise + 1.4 } as const;
export const CLUB_TEMPO = 118;
export const CABANA_ROWS = [-196.9, -200.6, -204.3] as const;

/** Stairs up to the deck: three 0.2475 m treads, 0.35 m deep, outside the deck's edge. */
export interface ClubStairs {
  /** Which edge: the west (promenade) or north (towards the courts). */
  edge: 'west' | 'north';
  /** Centre along the edge, and the flight's width. */
  at: number;
  width: number;
}
export const CLUB_STAIRS: readonly ClubStairs[] = [
  { edge: 'west', at: -195.3, width: 2.8 },
  { edge: 'north', at: 59, width: 2.4 },
];
const TREADS = 3;
const RUN = 0.35;
const RISE = CLUB_DECK.y / (TREADS + 1);

export type FixtureKind =
  | 'pylon' | 'lintel' | 'planter' | 'shelf' | 'counter' | 'return' | 'stool' | 'post' | 'pergola'
  | 'cabana' | 'daybed' | 'sofa' | 'table' | 'lightPost' | 'booth' | 'speaker' | 'portalPost' | 'portal';

/**
 * One piece of the club's furniture: a box `w` × `d` standing on the deck (or the stage), `h` tall. A roof piece
 * (pergola, cabana, lintel, portal) spans from `bottom` to `h` above the deck instead.
 */
export interface Fixture {
  kind: FixtureKind;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  bottom?: number;
  fireBowl?: boolean;
}

const within = (x: number, z: number, r: { x: number; z: number; w: number; d: number }): boolean => Math.abs(x - r.x) <= r.w / 2 && Math.abs(z - r.z) <= r.d / 2;

export const CLUB_FIXTURES: readonly Fixture[] = [
  // Promenade gateway: two stucco pylons carrying a lit lintel, and planters along the edges.
  ...[-194.15, -196.45].map((z): Fixture => ({ kind: 'pylon', x: 43.4, z, w: 0.6, d: 0.5, h: 3.4 })),
  { kind: 'lintel', x: 43.4, z: -195.3, w: 0.7, d: 2.8, bottom: 3.0, h: 3.45 },
  ...[47.5, 52.5, 57.5].map((x): Fixture => ({ kind: 'planter', x, z: -194.2, w: 3, d: 0.5, h: 0.62 })),
  ...[-208.4, -212.15].map((z): Fixture => ({ kind: 'planter', x: 43.4, z, w: 0.5, d: 2.3, h: 0.62 })),
  // The bar: back bar units, a lit onyx counter in two runs, returns and stools, under a pergola.
  ...[-198.75, -202.85].map((z): Fixture => ({ kind: 'shelf', x: 43.65, z, w: 0.7, d: 4.1, h: 2.9 })),
  ...[-199.2, -202.4].map((z): Fixture => ({ kind: 'counter', x: 46.5, z, w: 0.8, d: 3.2, h: 1.08 })),
  ...[-197.35, -204.25].map((z): Fixture => ({ kind: 'return', x: 45.7, z, w: 1, d: 0.5, h: 1.08 })),
  ...[-197.65, -199.7, -201.9, -203.75].map((z): Fixture => ({ kind: 'stool', x: 47.35, z, w: 0.42, d: 0.42, h: 0.78 })),
  ...[-196.5, -205.1].map((z): Fixture => ({ kind: 'post', x: 48.25, z, w: 0.16, d: 0.16, h: 3.0 })),
  { kind: 'pergola', x: 45.95, z: -200.8, w: 4.9, d: 9, bottom: 3.0, h: 3.28 },
  // Cabanas along the bay: four posts, a canvas roof with drapes, a daybed.
  ...CABANA_ROWS.flatMap((z): Fixture[] => [
    ...[57.65, 60.55].flatMap((x) => [-1.5, 1.5].map((dz): Fixture => ({ kind: 'post', x, z: z + dz, w: 0.13, d: 0.13, h: 2.6 }))),
    { kind: 'cabana', x: 59.1, z, w: 3.3, d: 3.4, bottom: 2.55, h: 2.82 },
    { kind: 'daybed', x: 59.25, z, w: 2, d: 1.9, h: 0.45 },
  ]),
  // The sunset lounge on the bay side with a fire bowl, and the bar-side lounge.
  ...[-207.0, -211.4].map((z): Fixture => ({ kind: 'sofa', x: 59.1, z, w: 2.5, d: 0.8, h: 0.78 })),
  { kind: 'table', x: 59.1, z: -209.2, w: 1, d: 1, h: 0.42, fireBowl: true },
  ...[-207.9, -211.9].map((z): Fixture => ({ kind: 'sofa', x: 45.8, z, w: 2.3, d: 0.8, h: 0.78 })),
  { kind: 'table', x: 45.8, z: -209.9, w: 0.9, d: 0.9, h: 0.42 },
  // Festoon poles at the dance floor's corners.
  ...[48.3, 57.85].flatMap((x) => [-205.65, -209.0].map((z): Fixture => ({ kind: 'lightPost', x, z, w: 0.11, d: 0.11, h: 3.7 }))),
  // The DJ stage: booth, line arrays and the LED portal behind the decks.
  { kind: 'booth', x: CLUB_STAGE.x, z: -210.15, w: 2.1, d: 0.7, h: 1.05 },
  ...[49.65, 56.15].map((x): Fixture => ({ kind: 'speaker', x, z: -210.0, w: 0.62, d: 0.58, h: 1.95 })),
  ...[49.25, 56.55].map((x): Fixture => ({ kind: 'portalPost', x, z: -212.0, w: 0.36, d: 0.36, h: 4.4 })),
  { kind: 'portal', x: CLUB_STAGE.x, z: -212.0, w: 7.66, d: 0.36, bottom: 3.95, h: 4.45 },
];

/** The floor a fixture stands on: the stage's top inside it, else the deck. */
export const fixtureBase = (f: Pick<Fixture, 'x' | 'z'>): number => CLUB_DECK.y + (within(f.x, f.z, CLUB_STAGE) ? CLUB_STAGE.rise : 0);

const ROOFS = new Set<FixtureKind>(['pergola', 'cabana', 'lintel', 'portal']);

/** The stairs' treads as boxes (centre, half sizes), top tread first. */
export function stairTreads(s: ClubStairs): { x: number; z: number; hx: number; hz: number; top: number }[] {
  const D = CLUB_DECK;
  const out: { x: number; z: number; hx: number; hz: number; top: number }[] = [];
  for (let k = 1; k <= TREADS; k++) {
    const out_ = (k - 0.5) * RUN;
    const top = D.y - k * RISE;
    if (s.edge === 'west') out.push({ x: D.x - D.w / 2 - out_, z: s.at, hx: RUN / 2, hz: s.width / 2, top });
    else out.push({ x: s.at, z: D.z - D.d / 2 - out_, hx: s.width / 2, hz: RUN / 2, top });
  }
  return out;
}

/** Where the pool's floor steps down: two 0.2 m treads at its north end, onto the dance floor. */
function poolFloor(z: number): number {
  const north = CLUB_POOL.z - CLUB_POOL.d / 2;
  return z < north + 0.7 ? CLUB_DECK.y - 0.2 : z < north + 1.4 ? CLUB_DECK.y - 0.4 : CLUB_DECK.y - CLUB_POOL.depth;
}

/**
 * Colliders: the deck (as four slabs round the pool), the pool's floor and treads, the stage, both flights of stairs,
 * and every fixture people can bump into. Roofs stand above head height and have none.
 */
export function clubStatics(): StaticBox[] {
  const D = CLUB_DECK;
  const P = CLUB_POOL;
  const box = (west: number, east: number, north: number, south: number, bottom: number, top: number): StaticBox => ({ x: (west + east) / 2, y: (bottom + top) / 2, z: (north + south) / 2, hx: (east - west) / 2, hy: (top - bottom) / 2, hz: (south - north) / 2 });
  const [dw, de, dn, ds] = [D.x - D.w / 2, D.x + D.w / 2, D.z - D.d / 2, D.z + D.d / 2];
  const [pw, pe, pn, ps] = [P.x - P.w / 2, P.x + P.w / 2, P.z - P.d / 2, P.z + P.d / 2];
  const out: StaticBox[] = [
    box(dw, pw, dn, ds, 0, D.y),
    box(pe, de, dn, ds, 0, D.y),
    box(pw, pe, dn, pn, 0, D.y),
    box(pw, pe, ps, ds, 0, D.y),
    box(pw, pe, pn, ps, 0, D.y - P.depth),
    box(pw, pe, pn, pn + 0.7, 0, D.y - 0.2),
    box(pw, pe, pn + 0.7, pn + 1.4, 0, D.y - 0.4),
  ];
  const S = CLUB_STAGE;
  out.push(box(S.x - S.w / 2, S.x + S.w / 2, S.z - S.d / 2, S.z + S.d / 2, D.y, D.y + S.rise));
  for (const s of CLUB_STAIRS) for (const t of stairTreads(s)) out.push({ x: t.x, y: t.top / 2, z: t.z, hx: t.hx, hy: t.top / 2, hz: t.hz });
  for (const f of CLUB_FIXTURES) {
    if (ROOFS.has(f.kind)) continue;
    const base = fixtureBase(f);
    out.push({ x: f.x, y: base + f.h / 2, z: f.z, hx: f.w / 2, hy: f.h / 2, hz: f.d / 2 });
  }
  return out;
}

export const CLUB_STATICS: readonly StaticBox[] = clubStatics();

/**
 * The floor height someone standing at (x, z) is on, or undefined off the club: the deck, the pool's floor, the stage
 * or a stair tread. (Peds are drawn at it; fixtures are ignored, as nobody stands on them.)
 */
export function beachClubFloor(x: number, z: number): number | undefined {
  for (const s of CLUB_STAIRS) for (const t of stairTreads(s)) if (Math.abs(x - t.x) <= t.hx && Math.abs(z - t.z) <= t.hz) return t.top;
  if (!within(x, z, CLUB_DECK)) return undefined;
  if (within(x, z, CLUB_POOL)) return poolFloor(z);
  return within(x, z, CLUB_STAGE) ? CLUB_DECK.y + CLUB_STAGE.rise : CLUB_DECK.y;
}

/** Whether (x, y, z) is on the club's deck (for the music and the prompt): on its floor, give or take a step. */
export const atBeachClub = (x: number, y: number, z: number): boolean => {
  const f = beachClubFloor(x, z);
  return f !== undefined && Math.abs(y - f) < 1.2;
};

/** The cast's marks: who works or visits the club, where, facing which way (yaw 0 faces -Z), and their look. */
export const CLUB_CAST = [
  { role: 'bar', name: 'Marisol', x: 45.25, z: -200.8, yaw: -Math.PI / 2, look: 3 },
  { role: 'dj', name: 'DJ Sol', x: CLUB_DJ.x, z: CLUB_DJ.z, yaw: Math.PI, look: 7 },
  { role: 'guest', name: 'Paz', x: 51.0, z: -195.7, yaw: 1.8, look: 9 },
  { role: 'guest', name: 'Emil', x: 51.3, z: -205.05, yaw: 1.4, look: 12 },
] as const;
/** Where guests stop at the bar: its two ends, clear of the middle where players order. */
export const BAR_ENDS = [
  { x: BAR_FRONT + 1.1, z: -197.05 },
  { x: BAR_FRONT + 1.1, z: -204.45 },
] as const;
/** A guest's visit to the bar: a 68 s cycle, walking out at 27 s and back at 44 s, 7 s each way. */
export const GUEST_CYCLE = 68;

/** Where guest `i` (0 or 1) is at `seconds`, and whether they're walking. Pure, so tests can pin it. */
export function guestAt(i: number, seconds: number): { x: number; z: number; yaw: number; moving: boolean } {
  const home = CLUB_CAST[2 + i]!;
  const end = BAR_ENDS[i]!;
  const time = (((seconds + i * 29) % GUEST_CYCLE) + GUEST_CYCLE) % GUEST_CYCLE;
  const travel = Math.max(0, Math.min(1, (time - 27) / 7, (51 - time) / 7));
  const x = home.x + (end.x - home.x) * travel;
  const z = home.z + (end.z - home.z) * travel;
  const moving = (time > 27 && time < 34) || (time > 44 && time < 51);
  let yaw: number = home.yaw;
  if (moving) {
    const out = time < 34;
    const [dx, dz] = out ? [end.x - home.x, end.z - home.z] : [home.x - end.x, home.z - end.z];
    yaw = Math.atan2(-dx, -dz);
  } else if (travel > 0.99) yaw = Math.atan2(-(BAR_FRONT - end.x), 0);
  return { x, z, yaw, moving };
}
