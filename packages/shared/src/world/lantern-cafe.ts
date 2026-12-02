import type { StaticBox } from '../casino/geometry';
import type { Chunk, ChunkFixture, ChunkKind } from '../destruction';
import { ceilingOwner, cutPiece, dressOwner, type Box } from '../estates/house-chunks';
import type { Footprint } from './block';

/**
 * Caffè Lanterna: the espresso and gelato café on Lantern Point's east block (it was a plain shop box, the "yacht club").
 * A single-storey Miami Deco front on its south face: stepped parapet, striped awning, glass bays either side of an open
 * doorway, and a paved terrace with bistro tables. Walk-in: you go through the doorway into a furnished room (a counter
 * with a gelato case and a back bar with the espresso machine on the east side, banquette and bistro tables on the west,
 * a window bar with stools), and the barista, a scooper and a customer are real pedestrians. Everything solid is a
 * collider (cafeStatics), so the server, prediction, bullets and the camera agree on it; the client draws the same parts
 * (client lantern-cafe.ts).
 *
 * Destructible (cafeChunks): its walls, glass and roof are chunks like a mansion's, and its counters, bar, banquette
 * and tables go down with the roof over them (cafeFixtures). Only the terrace's tables and planters never fall.
 *
 * Plan (metres, x east, z south): the footprint is x 13..37, z -418..-408; walls are 0.3 thick; the front (the south
 * face) is the street side.
 */
export const CAFE: Footprint = { id: 'lantern-cafe', kind: 'cafe', name: 'Caffè Lanterna', x: 25, z: -413, w: 24, d: 10, h: 5, open: true, bespoke: true, front: 's' };

export const CAFE_WEST = CAFE.x - CAFE.w / 2;
export const CAFE_EAST = CAFE.x + CAFE.w / 2;
export const CAFE_NORTH = CAFE.z - CAFE.d / 2;
export const CAFE_SOUTH = CAFE.z + CAFE.d / 2;
export const CAFE_WALL = 0.3;
/** The underside of the roof slab, and its top. */
export const CAFE_CEILING = 4.2;
export const CAFE_ROOF_TOP = 4.45;
/** The glass bays' sill and head on the front, and the doorway's height. */
export const CAFE_SILL = 0.55;
export const CAFE_GLASS_TOP = 3.3;
export const CAFE_DOOR_HEIGHT = 2.7;
/** The doorway: centred on the front, 3 m clear. */
export const CAFE_DOOR = { x: CAFE.x, halfWidth: 1.5 } as const;

/** A solid or glazed span, as an axis-aligned box. */
export interface CafeBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

/** A hole in a wall: from `a` to `b` along it (x on the front, z on the ends), from `y0` up to `y1`. */
export interface CafeOpening {
  a: number;
  b: number;
  y0: number;
  y1: number;
}

/**
 * The front's glass bays, from the west corner to the east: symmetrical about the door, with a stucco pier between each
 * (and either side of the doorway).
 */
export const CAFE_BAYS: readonly [number, number][] = [
  [13.3, 18.8],
  [19.4, 23.0],
  [27.0, 30.6],
  [31.2, 36.7],
];

/** Where the end walls' tall windows are (z along the wall). */
export const CAFE_END_WINDOWS: readonly [number, number][] = [
  [-416.6, -415.2],
  [-412.9, -411.5],
];
export const CAFE_END_WINDOW = { y0: 0.9, y1: 3.3 } as const;

export const CAFE_FRONT_OPENINGS: readonly CafeOpening[] = [
  ...CAFE_BAYS.map(([a, b]): CafeOpening => ({ a, b, y0: CAFE_SILL, y1: CAFE_GLASS_TOP })),
  { a: CAFE_DOOR.x - CAFE_DOOR.halfWidth, b: CAFE_DOOR.x + CAFE_DOOR.halfWidth, y0: 0, y1: CAFE_DOOR_HEIGHT },
];
export const CAFE_END_OPENINGS: readonly CafeOpening[] = CAFE_END_WINDOWS.map(([a, b]) => ({ a, b, y0: CAFE_END_WINDOW.y0, y1: CAFE_END_WINDOW.y1 }));

/**
 * The boxes that fill a wall from `from` to `to` (along it) between y 0 and `height`, round the openings: the full-height
 * spans between them, and the spans under and over each.
 */
export function wallSpans(from: number, to: number, height: number, openings: readonly CafeOpening[]): { a: number; b: number; y0: number; y1: number }[] {
  const out: { a: number; b: number; y0: number; y1: number }[] = [];
  const sorted = [...openings].sort((p, q) => p.a - q.a);
  let at = from;
  for (const o of sorted) {
    if (o.a > at) out.push({ a: at, b: o.a, y0: 0, y1: height });
    if (o.y0 > 0) out.push({ a: o.a, b: o.b, y0: 0, y1: o.y0 });
    if (o.y1 < height) out.push({ a: o.a, b: o.b, y0: o.y1, y1: height });
    at = o.b;
  }
  if (at < to) out.push({ a: at, b: to, y0: 0, y1: height });
  return out;
}

/** The four walls' solid parts, then the roof slab. */
export function cafeWalls(): CafeBox[] {
  const out: CafeBox[] = [];
  const h = CAFE_CEILING;
  // Front: the outer face at CAFE_SOUTH.
  for (const s of wallSpans(CAFE_WEST, CAFE_EAST, h, CAFE_FRONT_OPENINGS)) out.push({ x0: s.a, x1: s.b, y0: s.y0, y1: s.y1, z0: CAFE_SOUTH - CAFE_WALL, z1: CAFE_SOUTH });
  // North: plain.
  out.push({ x0: CAFE_WEST, x1: CAFE_EAST, y0: 0, y1: h, z0: CAFE_NORTH, z1: CAFE_NORTH + CAFE_WALL });
  // West and east ends, with their tall windows.
  for (const [x0, x1] of [[CAFE_WEST, CAFE_WEST + CAFE_WALL], [CAFE_EAST - CAFE_WALL, CAFE_EAST]] as const) {
    for (const s of wallSpans(CAFE_NORTH + CAFE_WALL, CAFE_SOUTH - CAFE_WALL, h, CAFE_END_OPENINGS)) out.push({ x0, x1, y0: s.y0, y1: s.y1, z0: s.a, z1: s.b });
  }
  // The roof slab.
  out.push({ x0: CAFE_WEST, x1: CAFE_EAST, y0: h, y1: CAFE_ROOF_TOP, z0: CAFE_NORTH, z1: CAFE_SOUTH });
  return out;
}

/** The glazing, whole: a thin pane in each bay and each end window. */
function glassRuns(): CafeBox[] {
  const t = 0.05;
  const out: CafeBox[] = [];
  const zf = CAFE_SOUTH - CAFE_WALL / 2;
  for (const [a, b] of CAFE_BAYS) out.push({ x0: a, x1: b, y0: CAFE_SILL, y1: CAFE_GLASS_TOP, z0: zf - t, z1: zf + t });
  for (const x of [CAFE_WEST + CAFE_WALL / 2, CAFE_EAST - CAFE_WALL / 2]) {
    for (const [a, b] of CAFE_END_WINDOWS) out.push({ x0: x - t, x1: x + t, y0: CAFE_END_WINDOW.y0, y1: CAFE_END_WINDOW.y1, z0: a, z1: b });
  }
  return out;
}

/** A furnishing: a box in the floor plane (centre, size) from the floor to `top`. */
export interface CafePiece {
  x: number;
  z: number;
  w: number;
  d: number;
  top: number;
}

/** The service counter, east from x 24.2 to the east wall, with the gelato and pastry cases on it. */
export const CAFE_COUNTER: CafePiece = { x: 30.45, z: -414.6, w: 12.5, d: 0.8, top: 1.05 };
/** The back counter under the shelves on the north wall (the espresso machine, grinder and cake stands stand on it). */
export const CAFE_BACK_COUNTER: CafePiece = { x: 31, z: -417.4, w: 11.4, d: 0.6, top: 0.95 };
/** The gelato case on the counter (glass, with the tubs inside), then the pastry case. */
export const CAFE_GELATO_CASE = { x0: 26.6, x1: 32.4 } as const;
export const CAFE_PASTRY_CASE = { x0: 33.0, x1: 36.2 } as const;
/** The window bar along the east half of the front, with its stools. */
export const CAFE_WINDOW_BAR: CafePiece = { x: 32.2, z: -409.1, w: 8, d: 0.55, top: 1.1 };
export const CAFE_STOOLS: readonly { x: number; z: number }[] = [29.2, 30.8, 32.4, 34.0, 35.6].map((x) => ({ x, z: -410.0 }));
/** The banquette along the north wall in the west half. */
export const CAFE_BANQUETTE: CafePiece = { x: 18.3, z: -417.2, w: 8.4, d: 0.9, top: 0.5 };

/** A round bistro table and the chairs round it (a yaw facing the table, as the chair's front). */
export interface CafeTable {
  x: number;
  z: number;
  r: number;
  chairs: { x: number; z: number; yaw: number }[];
}

const table = (x: number, z: number, seats: ('n' | 's' | 'e' | 'w')[], r = 0.4): CafeTable => ({
  x,
  z,
  r,
  chairs: seats.map((s) => {
    const o = r + 0.32;
    const dx = s === 'e' ? o : s === 'w' ? -o : 0;
    const dz = s === 's' ? o : s === 'n' ? -o : 0;
    // The chair faces the table: yaw 0 faces +z (south).
    const yaw = s === 'n' ? 0 : s === 's' ? Math.PI : s === 'e' ? -Math.PI / 2 : Math.PI / 2;
    return { x: x + dx, z: z + dz, yaw };
  }),
});

/** Inside: three tables against the banquette, three in the middle row. */
export const CAFE_TABLES: readonly CafeTable[] = [
  table(15.4, -415.9, ['s']),
  table(18.2, -415.9, ['s']),
  table(21.0, -415.9, ['s']),
  table(15.6, -412.0, ['n', 's']),
  table(18.6, -412.0, ['n', 's']),
  table(21.4, -412.0, ['n', 's']),
];

/** On the terrace, flanking the door's walk: the four with parasols. */
export const CAFE_TERRACE_TABLES: readonly CafeTable[] = [
  table(15.4, -405.4, ['w', 'e']),
  table(19.4, -405.4, ['w', 'e']),
  table(30.6, -405.4, ['w', 'e']),
  table(34.6, -405.4, ['w', 'e']),
];

/** Planters along the terrace's far edge (z -402.7), leaving the central walk open. */
export const CAFE_PLANTERS: readonly { x: number; z: number; w: number; d: number }[] = [
  { x: 14.6, z: -402.7, w: 2.4, d: 0.7 },
  { x: 17.6, z: -402.7, w: 2.4, d: 0.7 },
  { x: 20.6, z: -402.7, w: 2.4, d: 0.7 },
  { x: 29.4, z: -402.7, w: 2.4, d: 0.7 },
  { x: 32.4, z: -402.7, w: 2.4, d: 0.7 },
  { x: 35.4, z: -402.7, w: 2.4, d: 0.7 },
];

/** The people: the barista and the scooper behind the counter facing the room, and a customer ordering. Yaw 0 faces south. */
export interface CafeStaff {
  x: number;
  z: number;
  yaw: number;
  /** An index into the client's street cast. */
  look: number;
}
export const CAFE_STAFF: readonly CafeStaff[] = [
  { x: 30.4, z: -415.9, yaw: 0, look: 4 },
  { x: 34.6, z: -415.9, yaw: 0, look: 9 },
  { x: 28.4, z: -413.4, yaw: Math.PI, look: 6 },
];

const piece = (p: CafePiece): StaticBox => ({ x: p.x, y: p.top / 2, z: p.z, hx: p.w / 2, hy: p.top / 2, hz: p.d / 2 });
const fromBox = (b: CafeBox): StaticBox => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, z: (b.z0 + b.z1) / 2, hx: (b.x1 - b.x0) / 2, hy: (b.y1 - b.y0) / 2, hz: (b.z1 - b.z0) / 2 });

/** Every solid part of the café, whole: walls, glass, roof, the counters, bar, banquette, tables and planters. */
export function cafeStatics(): StaticBox[] {
  const out = [...cafeWalls(), ...glassRuns()].map(fromBox);
  out.push(piece(CAFE_COUNTER), piece(CAFE_BACK_COUNTER), piece(CAFE_WINDOW_BAR), piece(CAFE_BANQUETTE));
  for (const t of [...CAFE_TABLES, ...CAFE_TERRACE_TABLES]) out.push({ x: t.x, y: 0.375, z: t.z, hx: 0.3, hy: 0.375, hz: 0.3 });
  for (const p of CAFE_PLANTERS) out.push({ x: p.x, y: 0.4, z: p.z, hx: p.w / 2, hy: 0.4, hz: p.d / 2 });
  return out;
}

/** Every solid part of the café that never falls: the terrace's tables and planters (the rest is chunks and fixtures). */
export function cafeFixedStatics(): StaticBox[] {
  const out: StaticBox[] = [];
  for (const t of CAFE_TERRACE_TABLES) out.push({ x: t.x, y: 0.375, z: t.z, hx: 0.3, hy: 0.375, hz: 0.3 });
  for (const p of CAFE_PLANTERS) out.push({ x: p.x, y: 0.4, z: p.z, hx: p.w / 2, hy: 0.4, hz: p.d / 2 });
  return out;
}

export interface CafeChunking {
  chunks: Chunk[];
  /** The chunks each wall and roof box (cafeWalls, in order) was cut into. */
  walls: number[][];
  /** The chunks each run of glass was cut into: one pane each. */
  glass: number[][];
}

/**
 * The café as a destructible building: its walls and roof slab, then its glass, cut into panels and tiles like a
 * mansion's parts (cutPiece). Deterministic: the same chunks in the same order every time (chunk ids are network ids).
 */
export function cafeChunks(firstId: number): CafeChunking {
  const chunks: Chunk[] = [];
  const add = (kind: ChunkKind, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): number => {
    const id = firstId + chunks.length;
    chunks.push({ id, building: CAFE.id, x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, hz: (z1 - z0) / 2, kind, storey: 0 });
    return id;
  };
  const walls = cafeWalls().map((b) => cutPiece(fromBox(b), false, add));
  const glass = glassRuns().map((b) => cutPiece(fromBox(b), false, add));
  return { chunks, walls, glass };
}

/** The glazing as panes, one per glass chunk (solid to bullets and bodies until it breaks; it comes down with its chunk). */
export function cafeGlass(): CafeBox[] {
  const { chunks, glass } = cafeChunks(0);
  return glass.flat().map((id) => {
    const c = chunks[id]!;
    return { x0: c.x - c.hx, x1: c.x + c.hx, y0: c.y - c.hy, y1: c.y + c.hy, z0: c.z - c.hz, z1: c.z + c.hz };
  });
}

/**
 * The chunk a drawn piece of the café goes with (its view and its furniture alike): the wall or roof it is on or
 * against; indoors, failing that, the roof over it (so the room's furniture is buried when the roof comes down on it);
 * outdoors on the ground nothing (-1).
 */
export function cafeOwner(chunks: readonly Chunk[], box: Box): number {
  const on = dressOwner(chunks, box);
  if (on >= 0) return on;
  const x = (box.x0 + box.x1) / 2;
  const z = (box.z0 + box.z1) / 2;
  const inside = x > CAFE_WEST && x < CAFE_EAST && z > CAFE_NORTH && z < CAFE_SOUTH;
  return inside && box.y1 > 0.3 ? ceilingOwner(chunks, x, Math.min(box.y1, CAFE_CEILING - 0.1), z, 6) : -1;
}

/** The room's counters, bar, banquette and tables as fixtures, each going with its chunk (cafeOwner). */
export function cafeFixtures(chunks: readonly Chunk[]): ChunkFixture[] {
  const boxes: StaticBox[] = [piece(CAFE_COUNTER), piece(CAFE_BACK_COUNTER), piece(CAFE_WINDOW_BAR), piece(CAFE_BANQUETTE)];
  for (const t of CAFE_TABLES) boxes.push({ x: t.x, y: 0.375, z: t.z, hx: 0.3, hy: 0.375, hz: 0.3 });
  return boxes.map((b) => ({ owner: cafeOwner(chunks, { x0: b.x - b.hx, x1: b.x + b.hx, y0: b.y - b.hy, y1: b.y + b.hy, z0: b.z - b.hz, z1: b.z + b.hz }), building: CAFE.id, ...b }));
}
