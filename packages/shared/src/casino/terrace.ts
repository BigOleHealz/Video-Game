import type { StaticBox } from './geometry';

/**
 * Palma de Sal's waterfront terrace: the open quay round the resort that isn't the forecourt. The south terrace (between
 * the Supper Club, the courtyard hedge and the seawall) carries a fire-and-water pool with daybeds, a marble compass with a
 * bronze statue, a round champagne bar and fire lounges; four cabanas stand south of the Supper Club; a palm walk runs
 * behind the tower; the north side has a helipad and two supercar turntables. Everything is in metres, on the quay
 * (resort.ts PALMA_QUAY: x -156..-76, z 4..92). The client draws it (casino-terrace.ts); the solids below are its collision.
 */

export interface TerraceRect {
  west: number;
  east: number;
  north: number;
  south: number;
}

/** The paved areas, each laid in travertine with a white-marble lattice. */
export const TERRACE_SOUTH: TerraceRect = { west: -122, east: -76, north: 65.4, south: 92 };
export const TERRACE_PAVING: readonly TerraceRect[] = [
  TERRACE_SOUTH,
  // Beside the tower's south-east corner, between the Supper Club and the forecourt.
  { west: -122, east: -114, north: 59, south: 65.4 },
  // South of the Supper Club, where the cabanas stand.
  { west: -156, east: -122, north: 81, south: 92 },
  // Behind the tower and its wings, the palm walk.
  { west: -156, east: -146, north: 4, south: 81 },
  // The north side, and the strip beside the Fan Hall.
  { west: -122, east: -76, north: 4, south: 22 },
  { west: -146, east: -122, north: 4, south: 6 },
  { west: -122, east: -114, north: 22, south: 29 },
];

/** The marble promenade along the south seawall and the terrace's east seawall: its inner edge. */
export const PROMENADE = { southZ: 89, eastX: -79 } as const;

/** The fire-and-water pool: water area (centre and half sizes) and its coping's width and height. */
export const TERRACE_POOL = { x: -100, z: 84.5, hx: 12, hz: 1.2, coping: 0.4, height: 0.45 } as const;

/** Daybeds in pairs facing the water, with a gold umbrella between each pair. */
export const DAYBED = { hx: 0.4, hz: 1.0, height: 0.42, offset: 0.75 } as const;
export const DAYBED_PAIRS: readonly { x: number; z: number }[] = [-109, -103, -97, -91].map((x) => ({ x, z: 87.35 }));

/** The marble compass in the middle of the terrace, and the bronze statue's plinth at its centre. */
export const COMPASS = { x: -100, z: 74.5, radius: 5, plinth: 0.8, plinthHeight: 1.1 } as const;

/** The round champagne bar under its gold-glass canopy (a gap in the counter on the west side lets the barman in). */
export const TERRACE_BAR = { x: -86.5, z: 76.5, outer: 3, inner: 2.2, height: 1.1, canopy: 4.6, canopyHeight: 3.6, columns: 8, gap: 0.5 } as const;
/** Stools round the bar, on the counter's outside. */
export const BAR_STOOLS: readonly { x: number; z: number; yaw: number }[] = Array.from({ length: 14 }, (_, i) => {
  const a = Math.PI + TERRACE_BAR.gap + (i + 0.5) * ((Math.PI * 2 - TERRACE_BAR.gap * 2) / 14);
  const r = TERRACE_BAR.outer + 0.55;
  return { x: TERRACE_BAR.x + Math.cos(a) * r, z: TERRACE_BAR.z + Math.sin(a) * r, yaw: -a - Math.PI / 2 };
});

/** Fire lounges: a U of sofas open to the east round a bronze fire table. */
export const FIRE_LOUNGES: readonly { x: number; z: number }[] = [
  { x: -116.5, z: 71 },
  { x: -116.5, z: 79.5 },
];

/** Cabanas south of the Supper Club, open to the water: centre, half sizes. */
export const CABANA = { hx: 2, hz: 2.2, height: 3 } as const;
export const CABANAS: readonly { x: number; z: number }[] = [-149, -142, -135, -128].map((x) => ({ x, z: 84.6 }));

/** Palms, each in a black-marble planter. */
export const PLANTER = { half: 0.9, height: 0.5 } as const;
export const TERRACE_PALMS: readonly { x: number; z: number }[] = [
  // South terrace.
  { x: -119.5, z: 66.6 }, { x: -108, z: 67 }, { x: -92, z: 67 }, { x: -80.5, z: 67 },
  { x: -114.5, z: 84.5 }, { x: -85.5, z: 84.5 },
  { x: -119.5, z: 86.8 },
  // Cabana strip.
  { x: -152.6, z: 84.6 }, { x: -124.6, z: 84.6 },
  // Palm walk behind the tower.
  ...[12, 22, 32, 42, 52, 62, 72].map((z) => ({ x: -151, z })),
  // North side.
  { x: -119, z: 8 }, { x: -79, z: 8 }, { x: -119, z: 19 }, { x: -79, z: 19 },
];

/** Brass lanterns along the promenade (posts on its inner edge). */
export const LANTERNS: readonly { x: number; z: number }[] = [
  ...[-146, -134, -110, -98, -86].map((x) => ({ x, z: PROMENADE.southZ + 0.3 })),
  ...[72, 80].map((z) => ({ x: PROMENADE.eastX + 0.3, z })),
  ...[16, 30, 46, 58, 68, 78].map((z) => ({ x: -146.6, z })),
];

/** The north side: a helipad (paint and lights, nothing solid) and two supercar turntables. */
export const HELIPAD = { x: -99, z: 13, radius: 6.5 } as const;
export const TURNTABLES: readonly { x: number; z: number; radius: number }[] = [
  { x: -113, z: 13, radius: 3.2 },
  { x: -85, z: 13, radius: 3.2 },
];

const box = (x: number, y: number, z: number, hx: number, hy: number, hz: number): StaticBox => ({ x, y, z, hx, hy, hz });

/** Collision for the terrace: everything solid that it draws. Daybeds, sofas and the bar are walls (you can't sit yet). */
export const TERRACE_STATICS: readonly StaticBox[] = [
  // The pool and its coping (no swimming in it).
  box(TERRACE_POOL.x, TERRACE_POOL.height / 2, TERRACE_POOL.z, TERRACE_POOL.hx + TERRACE_POOL.coping, TERRACE_POOL.height / 2, TERRACE_POOL.hz + TERRACE_POOL.coping),
  // Daybeds and the umbrella poles between them.
  ...DAYBED_PAIRS.flatMap((p) => [
    box(p.x - DAYBED.offset, DAYBED.height / 2, p.z, DAYBED.hx, DAYBED.height / 2, DAYBED.hz),
    box(p.x + DAYBED.offset, DAYBED.height / 2, p.z, DAYBED.hx, DAYBED.height / 2, DAYBED.hz),
    box(p.x, 1.3, p.z - DAYBED.hz + 0.15, 0.06, 1.3, 0.06),
  ]),
  // The statue's plinth.
  box(COMPASS.x, COMPASS.plinthHeight / 2, COMPASS.z, COMPASS.plinth, COMPASS.plinthHeight / 2, COMPASS.plinth),
  // The bar's round counter, as three overlapping boxes, and the canopy's columns.
  ...[[TERRACE_BAR.outer, 1.25], [2.55, 2.3], [1.25, TERRACE_BAR.outer]].map(([hx, hz]) => box(TERRACE_BAR.x, TERRACE_BAR.height / 2, TERRACE_BAR.z, hx!, TERRACE_BAR.height / 2, hz!)),
  ...Array.from({ length: TERRACE_BAR.columns }, (_, i) => {
    const a = ((i + 0.5) / TERRACE_BAR.columns) * Math.PI * 2;
    return box(TERRACE_BAR.x + Math.cos(a) * (TERRACE_BAR.canopy - 0.3), TERRACE_BAR.canopyHeight / 2, TERRACE_BAR.z + Math.sin(a) * (TERRACE_BAR.canopy - 0.3), 0.12, TERRACE_BAR.canopyHeight / 2, 0.12);
  }),
  // Fire lounges: the sofas (back, two arms of the U) and the fire table.
  ...FIRE_LOUNGES.flatMap((l) => [
    box(l.x - 1.6, 0.4, l.z, 0.45, 0.4, 2),
    box(l.x + 0.1, 0.4, l.z - 1.6, 1.35, 0.4, 0.45),
    box(l.x + 0.1, 0.4, l.z + 1.6, 1.35, 0.4, 0.45),
    box(l.x + 0.3, 0.2, l.z, 0.55, 0.2, 0.55),
  ]),
  // Cabanas: four posts and the daybed inside (the canopy is overhead).
  ...CABANAS.flatMap((c) => [
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => box(c.x + sx * (CABANA.hx - 0.1), CABANA.height / 2, c.z + sz * (CABANA.hz - 0.1), 0.1, CABANA.height / 2, 0.1))),
    box(c.x, 0.25, c.z - 0.3, 1.3, 0.25, 1.1),
  ]),
  // Planters, and the lanterns' posts.
  ...TERRACE_PALMS.map((p) => box(p.x, PLANTER.height / 2, p.z, PLANTER.half, PLANTER.height / 2, PLANTER.half)),
  ...LANTERNS.map((p) => box(p.x, 1.4, p.z, 0.09, 1.4, 0.09)),
  // The turntables' low drums (the cars on them stand inside).
  ...TURNTABLES.map((t) => box(t.x, 0.6, t.z, t.radius * 0.8, 0.6, t.radius * 0.8)),
];
