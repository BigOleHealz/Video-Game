import type { StaticBox } from '../casino/geometry';

/**
 * Harbor Key Beach Club, ported from the old game's beach-club.js: an open-air limestone deck laid on the sand, with a
 * bar and pergola on the promenade (west) side, a lit pool sunk into the sand in the middle, cabanas along the bay side,
 * and a DJ stage with a dance floor at the north end.
 *
 * The old layout is kept piece for piece, moved onto this map's footprint (centre 52, -204). The old deck stood a
 * metre up on stairs; here it's a paving slab a step high, so you walk straight on from the sand and off again.
 * Everything here is geometry: the deck and fixtures' colliders, the pool's pit, the floor height peds stand at, and
 * the cast's marks.
 */

/** The deck: a slab of paving `y` high, a step up from the sand (the walk's controller steps up 0.3 m). */
export const CLUB_DECK = { x: 52, z: -204, w: 17.8, d: 20.2, y: 0.12 } as const;
/**
 * The pool: steps down at the north end into a waist-deep shallow end `depth` below the deck's top, then two more
 * steps down to a deep end `deep` below it, deep enough to swim (swim.ts: the water there is over the swim draft).
 */
export const CLUB_POOL = { x: 52.9, z: -200.6, w: 6.8, d: 7.4, depth: 1.12, deep: 2.42 } as const;
/** The pool's water, a little below the deck's paving. */
export const CLUB_POOL_SURFACE = CLUB_DECK.y - 0.07;
export const CLUB_STAGE = { x: 52.9, z: -210.8, w: 7.6, d: 3, rise: 0.28 } as const;
export const DANCE_FLOOR = { x: 52.9, z: -207, w: 8.8, d: 3.8 } as const;
/** The bar counter's guest-side face (x), and where the club's music plays from. */
export const BAR_FRONT = 46.9;
export const CLUB_DJ = { x: CLUB_STAGE.x, z: -210.85, y: CLUB_DECK.y + CLUB_STAGE.rise + 1.4 } as const;
export const CLUB_TEMPO = 118;
export const CABANA_ROWS = [-196.9, -200.6, -204.3] as const;

/** A hole cut into a land's ground slab, down to `floor` (physics.ts). */
export interface Pit {
  west: number;
  east: number;
  north: number;
  south: number;
  floor: number;
}
/** The pool's pit in the beach's sand. */
export const CLUB_PIT: Pit = {
  west: CLUB_POOL.x - CLUB_POOL.w / 2,
  east: CLUB_POOL.x + CLUB_POOL.w / 2,
  north: CLUB_POOL.z - CLUB_POOL.d / 2,
  south: CLUB_POOL.z + CLUB_POOL.d / 2,
  floor: CLUB_DECK.y - CLUB_POOL.deep,
};
/** Steps down into the pool at its north end (towards the dance floor): this many treads, each this deep. */
export const POOL_TREADS = 4;
export const POOL_TREAD_RUN = 0.5;
/** Each step's rise: the deck to the shallow end in POOL_TREADS + 1 equal steps, under the controller's 0.3 m. */
const POOL_RISE = CLUB_POOL.depth / (POOL_TREADS + 1);
/** The shallow end's length (m) past the treads, and the two steps down to the deep end, each this deep. */
const SHALLOW_RUN = 1.2;
const DEEP_STEP_RUN = 0.4;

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
  /** A cabana's corner post: it stands and falls with its roof (the cabana fixture), which is the knockable prop. */
  of?: 'cabana';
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
    ...[57.65, 60.55].flatMap((x) => [-1.5, 1.5].map((dz): Fixture => ({ kind: 'post', x, z: z + dz, w: 0.13, d: 0.13, h: 2.6, of: 'cabana' }))),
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

/**
 * The pool's floor from north to south as bands (north and south edges in z, and the height of each one's top): the
 * entry treads, the shallow end, two steps down and the deep end, which runs on to the south wall.
 */
export function poolBands(): { north: number; south: number; top: number }[] {
  const out: { north: number; south: number; top: number }[] = [];
  let z = CLUB_PIT.north;
  const band = (run: number, top: number) => {
    out.push({ north: z, south: z + run, top });
    z += run;
  };
  for (let i = 1; i <= POOL_TREADS; i++) band(POOL_TREAD_RUN, CLUB_DECK.y - i * POOL_RISE);
  band(SHALLOW_RUN, CLUB_DECK.y - CLUB_POOL.depth);
  const drop = (CLUB_POOL.deep - CLUB_POOL.depth) / 3;
  for (let i = 1; i <= 2; i++) band(DEEP_STEP_RUN, CLUB_DECK.y - CLUB_POOL.depth - i * drop);
  band(CLUB_PIT.south - z, CLUB_PIT.floor);
  return out;
}
const BANDS = poolBands();

/** The pool's floor at z: down its treads from the north end, the shallow end, then the deep end. */
export function clubPoolFloor(z: number): number {
  for (const b of BANDS) if (z < b.south) return b.top;
  return CLUB_PIT.floor;
}

/** The pool's floor and steps as colliders. Walkers stand on them; swimmers pass over them (physics.ts). */
export const CLUB_POOL_FLOORS: readonly StaticBox[] = BANDS.map((b) => ({
  x: CLUB_POOL.x,
  y: (CLUB_PIT.floor - 0.5 + b.top) / 2,
  z: (b.north + b.south) / 2,
  hx: CLUB_POOL.w / 2,
  hy: (b.top - (CLUB_PIT.floor - 0.5)) / 2,
  hz: (b.south - b.north) / 2,
}));

/**
 * Everything at the club a vehicle can knock about (shared/props.ts): the stools, sofas, daybeds and tables, the
 * planters, the DJ booth and its speakers, and the cabanas (roof and posts come down together). The fire bowl's table,
 * the bar's counter and shelves, the pergola and the gateway stay put.
 */
export const knockableFixture = (f: Fixture): boolean =>
  (f.kind === 'stool' || f.kind === 'sofa' || f.kind === 'daybed' || f.kind === 'table' || f.kind === 'planter' || f.kind === 'booth' || f.kind === 'speaker' || f.kind === 'cabana') && !f.fireBowl;
export const CLUB_LOOSE: readonly Fixture[] = CLUB_FIXTURES.filter(knockableFixture);

/** The deck's paving slabs round the pool: a step up from the sand that cars drive up onto (physics.ts carGround). */
export function clubDeckSlabs(): StaticBox[] {
  // The four slabs and the stage's step (index 8, after the pit walls): cars drive up onto the stage like the deck.
  const all = clubStatics(true);
  return [...all.slice(0, 4), all[8]!];
}

/**
 * Colliders: the deck (as four slabs round the pool), the walls of the pool's pit below the sand's slab (which has the
 * pit cut out of it: physics.ts; the pool's floor is CLUB_POOL_FLOORS), the stage, and every fixture people can bump
 * into. Roofs stand above head height and have none. The loose furniture only with `all` (it's knockable props otherwise).
 */
export function clubStatics(all = false): StaticBox[] {
  const D = CLUB_DECK;
  const box = (west: number, east: number, north: number, south: number, bottom: number, top: number): StaticBox => ({ x: (west + east) / 2, y: (bottom + top) / 2, z: (north + south) / 2, hx: (east - west) / 2, hy: (top - bottom) / 2, hz: (south - north) / 2 });
  const [dw, de, dn, ds] = [D.x - D.w / 2, D.x + D.w / 2, D.z - D.d / 2, D.z + D.d / 2];
  const { west: pw, east: pe, north: pn, south: ps, floor } = CLUB_PIT;
  const out: StaticBox[] = [
    box(dw, pw, dn, ds, 0, D.y),
    box(pe, de, dn, ds, 0, D.y),
    box(pw, pe, dn, pn, 0, D.y),
    box(pw, pe, ps, ds, 0, D.y),
    // The pit's walls below the sand's slab (which is a metre deep), down past the deep end's floor.
    box(pw - 0.5, pw, pn - 0.5, ps + 0.5, floor - 0.5, -1),
    box(pe, pe + 0.5, pn - 0.5, ps + 0.5, floor - 0.5, -1),
    box(pw, pe, pn - 0.5, pn, floor - 0.5, -1),
    box(pw, pe, ps, ps + 0.5, floor - 0.5, -1),
  ];
  const S = CLUB_STAGE;
  out.push(box(S.x - S.w / 2, S.x + S.w / 2, S.z - S.d / 2, S.z + S.d / 2, D.y, D.y + S.rise));
  for (const f of CLUB_FIXTURES) {
    if (ROOFS.has(f.kind) || (!all && (knockableFixture(f) || f.of === 'cabana'))) continue;
    const base = fixtureBase(f);
    out.push({ x: f.x, y: base + f.h / 2, z: f.z, hx: f.w / 2, hy: f.h / 2, hz: f.d / 2 });
  }
  return out;
}

/** Everything solid at the club but the deck's slabs and the stage (clubDeckSlabs) and the loose furniture (knockable props). */
export const CLUB_STATICS: readonly StaticBox[] = (() => {
  const all = clubStatics();
  return [...all.slice(4, 8), ...all.slice(9)];
})();
export const CLUB_DECK_SLABS: readonly StaticBox[] = clubDeckSlabs();

/**
 * The floor height someone standing at (x, z) is on, or undefined off the club: the deck, the pool's floor or treads,
 * or the stage. (Peds are drawn at it; fixtures are ignored, as nobody stands on them.)
 */
export function beachClubFloor(x: number, z: number): number | undefined {
  if (!within(x, z, CLUB_DECK)) return undefined;
  if (within(x, z, CLUB_POOL)) return clubPoolFloor(z);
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
