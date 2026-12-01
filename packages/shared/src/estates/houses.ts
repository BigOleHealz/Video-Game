import type { StaticBox } from '../casino/geometry';
import { casaLuma } from './casa-luma';

/**
 * Lantern Point's two mansions as walk-in buildings, at their true place in the world: Palazzo Mare (an Italian villa
 * in stucco with arched windows, a loggia and two set-back upper storeys under a tiled hip roof) and Casa Luma (a
 * contemporary travertine, glass and bronze waterfront villa: estates/casa-luma.ts has its plan and grounds).
 *
 * Palazzo Mare is ported from the old game's plan (public/palazzo-mare.js in BigOleHealz/crowd-sourced-game), moved
 * 18 m north with the rest of Lantern Point (old z - 18) and standing on the island's ground (y 0) rather than the old
 * quay (y 0.80). The ground floors are open: real doorways, real rooms, furniture you walk round. The upper storeys
 * are closed volumes for now (their stairs and floors are the next step).
 *
 * Everything solid here is a collider (HOUSE_STATICS), so the server, the client's prediction, bullets and the camera
 * all agree on it. The client draws the same parts (client/src/estate-houses.ts).
 */

export type HouseId = 'palazzo' | 'casa';

/**
 * What a part is made of, for the renderer: stucco walls, stone trim (piers, sills, heads, cornices, columns), clear
 * ground-floor glass (`pane`), opaque upper-floor glass that glows at night (`window`), wood (jambs and millwork),
 * interior plaster, the floor, worktops, a tiled hip roof, and dark metal (mullions, fascias).
 */
export type HouseSurface =
  | 'stucco'
  | 'stone'
  | 'pane'
  | 'window'
  | 'wood'
  | 'plaster'
  | 'floor'
  | 'worktop'
  | 'roof'
  | 'metal'
  | 'slab'
  // Casa Luma's (estates/casa-luma.ts): cladding and floors, the upper level's skin and soffit, interior finishes,
  // upholstery, the floating stair, and the pool and basin.
  | 'travertine'
  | 'bronze'
  | 'teak'
  | 'walnut'
  | 'marble'
  | 'onyx'
  | 'steel'
  | 'linen'
  | 'leather'
  | 'stair'
  | 'coping'
  | 'weir'
  | 'water'
  | 'basin'
  | 'hedge';

export interface HousePart {
  surface: HouseSurface;
  /** Centre in the floor plane, and size along X and Z (m). */
  x: number;
  z: number;
  w: number;
  d: number;
  /** Bottom and top (m above the ground). */
  bottom: number;
  top: number;
  /** Collides (walls, glass, slabs, columns, millwork). The floor and roof dressing don't. */
  solid: boolean;
  /** A window or wall run on a facade: which way it runs and which way is out (+1 or -1 along the other axis). */
  face?: { alongX: boolean; side: 1 | -1 };
}

/** A doorway: Palazzo Mare's are walnut French doors that swing in, Casa Luma's glass panels that slide aside. */
export interface HouseDoor {
  x: number;
  z: number;
  /** The wall it is in runs along X (it faces north and south) or along Z. */
  alongX: boolean;
  /** Clear width and height of the opening (m). */
  width: number;
  height: number;
  /** Which way is out of the room it opens from (+1 or -1 across the wall). Swinging leaves open the other way. */
  side: 1 | -1;
  kind: 'swing' | 'slide';
  /** The floor it stands on, when not the ground (m). */
  y?: number;
}

/** A furniture model standing in a room. The client picks the model by `kind`; the collider is the box w x d x h. */
export interface HouseFurniture {
  kind: string;
  x: number;
  z: number;
  /** Turn about +Y, radians: 0 faces +Z (south). Multiples of a quarter turn, so the collider stays axis-aligned. */
  yaw: number;
  /** Footprint along the piece's own width and depth, and its height (m). */
  w: number;
  d: number;
  h: number;
  /** Where it stands (on the floor, or on another piece, or hanging), m. */
  y: number;
  solid: boolean;
  /** Stands outside the rooms (a terrace, a court). */
  outdoor?: boolean;
}

/** A room-sized box of the ground floor, for "inside" and for the camera's ceiling. */
export interface HouseRoom {
  west: number;
  east: number;
  north: number;
  south: number;
  /** Underside of the ceiling (m). */
  ceiling: number;
  /** The floor (m), when not the ground: an upper storey. */
  floor?: number;
}

/** Where the wall safe is: its face in a wall, facing into the room (`facing` is the yaw it looks along). */
export interface HouseSafe {
  x: number;
  z: number;
  facing: number;
  /** Stand within the estate's reach of this spot to work the dial. */
  pad: { x: number; z: number };
}

export interface House {
  id: HouseId;
  /** The layout buildings this house replaces (drawn and collided here, not by the kit). */
  buildings: readonly string[];
  parts: readonly HousePart[];
  doors: readonly HouseDoor[];
  furniture: readonly HouseFurniture[];
  rooms: readonly HouseRoom[];
  safe: HouseSafe;
  /** Warm lights for the interior: points in the rooms (the client lights a few of them). */
  lights: readonly { x: number; y: number; z: number }[];
  /** Bounds of everything, for culling. */
  bounds: { west: number; east: number; north: number; south: number; top: number };
}

/** The French doors' and sliding panels' clear height (m). */
export const DOOR_HEIGHT = 2.64;

const QUARTER = Math.PI / 2;

/** Builders: parts given by their x and z ranges. */
function boxPart(surface: HouseSurface, x0: number, x1: number, z0: number, z1: number, bottom: number, top: number, solid = true, face?: HousePart['face']): HousePart {
  const part: HousePart = { surface, x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: Math.abs(x1 - x0), d: Math.abs(z1 - z0), bottom, top, solid };
  if (face) part.face = face;
  return part;
}

/** Furniture: `w` x `d` along the piece's own axes; the turn swaps them in the world. */
function piece(kind: string, x: number, z: number, yaw: number, w: number, d: number, h: number, y = 0, solid = true): HouseFurniture {
  return { kind, x, z, yaw, w, d, h, y, solid };
}

// ---------------------------------------------------------------------------------------------------------------
// Palazzo Mare
// ---------------------------------------------------------------------------------------------------------------

interface Tier {
  x: number;
  z: number;
  w: number;
  d: number;
  bottom: number;
  top: number;
}

/** The limestone ground floor, then the piano nobile and the penthouse stepping back from it (old palazzo-mare.js). */
const MARE_TIERS: readonly Tier[] = [
  { x: 25, z: -462, w: 29, d: 14, bottom: 0, top: 4.1 },
  { x: 24, z: -463.2, w: 25, d: 11.4, bottom: 4.1, top: 7.9 },
  { x: 21.8, z: -464.3, w: 16.5, d: 8.9, bottom: 7.9, top: 10.9 },
];
const SLAB = 0.24;
/** Slabs stand this far proud of the walls: a cornice. */
const SLAB_PROUD = 0.32;
/** The tiled hip roof over the penthouse: its eaves rect, foot height and pitch (radians). */
export const MARE_ROOF = { x: 21.8, z: -464.3, w: 17.9, d: 10.3, bottom: 10.95, pitch: 0.4 } as const;
/** The ground floor's front doors (south face, x) and its garden door (east face, z). */
const MARE_FRONT_DOORS = [15.4, 25];
const MARE_EAST_DOOR = -459;
const MARE_DOOR_HALF = 1.36;
/** The loggia along the front: its roof and its columns, short of the reflecting pools (z -452.5). */
const MARE_LOGGIA = { west: 10.9, east: 39.1, north: -455, south: -452.6, top: 4.12, columns: [12.2, 18.6, 22.5, 27.5, 31.4, 37.8], columnZ: -452.95, column: 0.54 };

function palazzo(): House {
  const parts: HousePart[] = [];
  const doors: HouseDoor[] = [];
  const add = (p: HousePart) => parts.push(p);

  /** One facade of a tier (old facade()): stone piers framing one arched window per bay, and the doorways. */
  const facade = (b: Tier, alongX: boolean, side: 1 | -1, doorways: number[]) => {
    const ground = b.bottom === 0;
    const center = alongX ? b.x : b.z;
    const span = alongX ? b.w : b.d;
    const edge = (alongX ? b.z : b.x) + (side * (alongX ? b.d : b.w)) / 2;
    const lo = ground ? 0 : b.bottom;
    const hi = b.top - SLAB;
    const face = { alongX, side };
    const course = (surface: HouseSurface, start: number, end: number, depth: number, bottom: number, top: number, withFace = false) => {
      if (end - start <= 0.001) return;
      const [x0, x1, z0, z1] = alongX ? [start, end, edge - depth / 2, edge + depth / 2] : [edge - depth / 2, edge + depth / 2, start, end];
      add(boxPart(surface, x0, x1, z0, z1, bottom, top, true, withFace ? face : undefined));
    };
    const windowBay = (a: number, c: number) => {
      if (c - a < 0.35) return;
      const bays = Math.max(1, Math.round((c - a) / 3.8));
      const step = (c - a) / bays;
      // Broad French windows on the ground floor; tall and narrow upstairs.
      const pier = ground ? 0.35 : Math.max(0.27, (step - 1.7) / 2);
      for (let j = 0; j < bays; j++) {
        const start = a + j * step;
        const end = start + step;
        course('stucco', start, start + pier, 0.25, lo, hi);
        course('stucco', end - pier, end, 0.25, lo, hi);
        course('stone', start + pier, end - pier, 0.22, lo, lo + 0.62);
        course(ground ? 'pane' : 'window', start + pier, end - pier, 0.055, lo + 0.62, hi - 0.25, true);
        course('stone', start + pier, end - pier, 0.22, hi - 0.25, hi);
      }
    };
    let start = center - span / 2;
    for (const door of doorways) {
      const a = door - MARE_DOOR_HALF;
      const c = door + MARE_DOOR_HALF;
      windowBay(start, a);
      course('stone', a, c, 0.3, lo + DOOR_HEIGHT - 0.01, hi);
      for (const end of [a, c]) course('wood', end - 0.063, end + 0.063, 0.34, lo, lo + DOOR_HEIGHT);
      doors.push({ x: alongX ? door : edge, z: alongX ? edge : door, alongX, width: 2 * MARE_DOOR_HALF - 0.13, height: DOOR_HEIGHT, side, kind: 'swing' });
      start = c;
    }
    windowBay(start, center + span / 2);
  };

  for (const [i, b] of MARE_TIERS.entries()) {
    facade(b, true, -1, []);
    facade(b, false, -1, []);
    facade(b, true, 1, i === 0 ? MARE_FRONT_DOORS : []);
    facade(b, false, 1, i === 0 ? [MARE_EAST_DOOR] : []);
    // The slab over each tier, proud of its walls as a cornice.
    const [w, e, n, s] = [b.x - b.w / 2 - SLAB_PROUD, b.x + b.w / 2 + SLAB_PROUD, b.z - b.d / 2 - SLAB_PROUD, b.z + b.d / 2 + SLAB_PROUD];
    add(boxPart('slab', w, e, n, s, b.top - SLAB, b.top));
    // Upper storeys are closed for now: one solid volume inside the walls.
    if (i > 0) add(boxPart('plaster', b.x - b.w / 2 + 0.15, b.x + b.w / 2 - 0.15, b.z - b.d / 2 + 0.15, b.z + b.d / 2 - 0.15, b.bottom, b.top - SLAB));
  }
  // The ground floor: marble, and two partitions (old palazzo-mare.js): the kitchen and dining room on the east, behind
  // a thick hall wall that holds the safe, with a doorway between them.
  const base = MARE_TIERS[0]!;
  const [bw, be, bn, bs] = [base.x - base.w / 2, base.x + base.w / 2, base.z - base.d / 2, base.z + base.d / 2];
  add(boxPart('floor', bw + 0.12, be - 0.12, bn + 0.12, bs - 0.12, 0, 0.02, false));
  const ceiling = base.top - SLAB;
  add(boxPart('plaster', 31.05, 31.35, bn + 0.12, -461.85, 0, ceiling));
  add(boxPart('plaster', 32.5, be - 0.12, -463.19, -463.01, 0, ceiling));
  // The kitchen: a worktop run along the north wall, and an island.
  add(boxPart('wood', 31.9, 39.2, bn + 0.13, bn + 0.78, 0, 0.88));
  add(boxPart('worktop', 31.88, 39.22, bn + 0.12, bn + 0.82, 0.88, 0.92));
  add(boxPart('wood', 34.1, 37.1, -466.2, -465.3, 0, 0.94));
  add(boxPart('worktop', 34.05, 37.15, -466.25, -465.25, 0.94, 0.98));
  // The living room's cocktail bar against the north wall.
  add(boxPart('wood', 12.75, 15.75, bn + 0.13, bn + 0.95, 0, 1.02));
  add(boxPart('worktop', 12.7, 15.8, bn + 0.12, bn + 1.0, 1.02, 1.07));

  // The loggia: a slab roof on stone columns along the front, level with the ground floor's cornice.
  const L = MARE_LOGGIA;
  add(boxPart('slab', L.west, L.east, L.north, L.south, L.top - 0.26, L.top));
  for (const x of L.columns) add(boxPart('stone', x - L.column / 2, x + L.column / 2, L.columnZ - L.column / 2, L.columnZ + L.column / 2, 0, L.top - 0.26));
  // The hip roof's collision: a slab over the penthouse (the slopes themselves are drawn by the client).
  add(boxPart('roof', MARE_ROOF.x - MARE_ROOF.w / 2, MARE_ROOF.x + MARE_ROOF.w / 2, MARE_ROOF.z - MARE_ROOF.d / 2, MARE_ROOF.z + MARE_ROOF.d / 2, MARE_ROOF.bottom - 0.05, MARE_ROOF.bottom + 0.6));

  const furniture: HouseFurniture[] = [
    // The living room: a sofa facing the garden over a carved table, two armchairs across it, a bar on the north wall.
    piece('sofa-classic', 13.25, -462.75, 0, 1.57, 0.66, 0.8),
    piece('coffee-table-carved', 13.25, -461.25, 0, 1.54, 0.97, 0.52),
    piece('armchair-classic', 12.15, -459.5, Math.PI, 0.85, 0.77, 1.07),
    piece('armchair-classic', 14.35, -459.5, Math.PI, 0.85, 0.77, 1.07),
    piece('vase-blue-white', 13.4, bn + 0.55, 0, 0.26, 0.26, 0.44, 1.07, false),
    piece('plant-potted', 11.1, -455.7, 0, 0.6, 0.6, 1.2),
    // The hall: a carved console with a marble bust under the chandelier, plants by the front door.
    piece('console-carved', 19.6, -455.5, Math.PI, 1.54, 0.59, 0.95),
    piece('bust-marble', 19.6, -455.5, Math.PI, 0.27, 0.3, 0.51, 0.95, false),
    piece('plant-potted', 23.1, -455.6, 0, 0.6, 0.6, 1.2),
    piece('plant-potted', 26.9, -455.6, 0, 0.6, 0.6, 1.2),
    piece('chandelier-brass', 26.5, -461, 0, 0.75, 0.82, 0.8, ceiling - 0.8, false),
    // The dining room: a round pedestal table under a chandelier, four tufted chairs.
    piece('table-round-pedestal', 35.4, -459.2, 0, 1.4, 1.4, 0.8),
    piece('dining-chair-tufted', 35.4, -460.35, 0, 0.43, 0.58, 0.97),
    piece('dining-chair-tufted', 35.4, -458.05, Math.PI, 0.43, 0.58, 0.97),
    piece('dining-chair-tufted', 34.25, -459.2, QUARTER, 0.43, 0.58, 0.97),
    piece('dining-chair-tufted', 36.55, -459.2, -QUARTER, 0.43, 0.58, 0.97),
    piece('chandelier-brass', 35.4, -459.2, 0, 0.75, 0.82, 0.8, ceiling - 0.8, false),
    piece('armchair-green', 38.7, -456.1, -QUARTER, 0.67, 0.66, 1.06),
    piece('plant-potted', 38.9, -462.4, 0, 0.6, 0.6, 1.2),
  ];

  // The safe: in the hall wall, facing west, behind a painting.
  const safe: HouseSafe = { x: 31.05, z: -466.4, facing: -QUARTER, pad: { x: 30.1, z: -466.4 } };
  return {
    id: 'palazzo',
    buildings: ['estate-palazzo-mare'],
    parts,
    doors,
    furniture,
    rooms: [{ west: bw, east: be, north: bn, south: bs, ceiling }],
    safe,
    lights: [
      { x: 14, y: 3.2, z: -461 },
      { x: 26, y: 3.2, z: -461 },
      { x: 35.4, y: 3.2, z: -460 },
    ],
    bounds: { west: bw - 1, east: be + 1, north: bn - 1, south: L.south + 0.5, top: MARE_ROOF.bottom + 2.5 },
  };
}

export const HOUSES: readonly House[] = [palazzo(), casaLuma()];

/** The house with this id. */
export function houseOf(id: HouseId): House {
  return HOUSES.find((h) => h.id === id)!;
}

/**
 * The house and room containing (x, z), or null. Without a height it is the ground floor's room; with one (feet, m)
 * it is the storey whose floor and ceiling bracket it, so someone upstairs is in the upper room.
 */
export function houseAt(x: number, z: number, y?: number): { house: House; room: HouseRoom } | null {
  for (const house of HOUSES) {
    for (const room of house.rooms) {
      if (x < room.west || x > room.east || z < room.north || z > room.south) continue;
      const floor = room.floor ?? 0;
      if (y === undefined ? floor === 0 : y >= floor - 0.6 && y < room.ceiling) return { house, room };
    }
  }
  return null;
}

/** A piece's footprint in the world, given its quarter turn. */
export function furnitureExtent(f: HouseFurniture): { hx: number; hz: number } {
  const turned = Math.abs(Math.round(f.yaw / QUARTER)) % 2 === 1;
  return turned ? { hx: f.d / 2, hz: f.w / 2 } : { hx: f.w / 2, hz: f.d / 2 };
}

/** Collision for one house: its solid parts and furniture. */
export function houseStatics(house: House): StaticBox[] {
  const out: StaticBox[] = [];
  for (const p of house.parts) {
    if (!p.solid) continue;
    // Glass is drawn thin; its collider is at least 12 cm thick, so nothing tunnels through it.
    const hx = Math.max(p.w / 2, p.face && !p.face.alongX ? 0.06 : 0);
    const hz = Math.max(p.d / 2, p.face && p.face.alongX ? 0.06 : 0);
    out.push({ x: p.x, y: (p.bottom + p.top) / 2, z: p.z, hx, hy: (p.top - p.bottom) / 2, hz });
  }
  for (const f of house.furniture) {
    if (!f.solid) continue;
    const { hx, hz } = furnitureExtent(f);
    out.push({ x: f.x, y: f.y + f.h / 2, z: f.z, hx, hy: f.h / 2, hz });
  }
  return out;
}

/** The houses whose buildings are all in the layout (a test layout without Lantern Point has none). */
export function housesIn(buildings: readonly { id: string }[]): House[] {
  return HOUSES.filter((h) => h.buildings.every((id) => buildings.some((b) => b.id === id)));
}
