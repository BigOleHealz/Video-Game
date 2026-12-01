import type { StaticBox } from '../casino/geometry';
import { palazzoMare } from './palazzo-mare';

/**
 * Lantern Point's two mansions as walk-in buildings, at their true place in the world: Palazzo Mare (an Italian villa
 * in stucco with arched windows, a loggia and two set-back upper storeys under a tiled hip roof) and Casa Luma (a
 * modern glass villa: a long two-storey gallery with a floating roof and two single-storey wings round a court).
 *
 * Ported from the old game's plans (public/palazzo-mare.js and casa-luma.js in BigOleHealz/crowd-sourced-game), moved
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
export type HouseSurface = 'stucco' | 'stone' | 'pane' | 'window' | 'wood' | 'plaster' | 'floor' | 'worktop' | 'roof' | 'metal' | 'slab';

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
  /** The floor it opens from (m), when it isn't on the ground floor. */
  bottom?: number;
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
}

/** A room-sized box of the ground floor, for "inside" and for the camera's ceiling. */
export interface HouseRoom {
  west: number;
  east: number;
  north: number;
  south: number;
  /** Underside of the ceiling (m). */
  ceiling: number;
  /** The room's floor (m), when it isn't on the ground floor. */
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
/** Slab thickness under a roof terrace (m). */
const SLAB = 0.24;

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
// Casa Luma
// ---------------------------------------------------------------------------------------------------------------

/** The gallery and its two wings (old casa-luma.js villaWings). */
const LUMA_GALLERY = { x: -25, z: -423, w: 30, d: 8 } as const;
const LUMA_WINGS = [
  { x: -36.3, z: -410.5, w: 7.4, d: 17 },
  { x: -13.7, z: -410.5, w: 7.4, d: 17 },
] as const;
/** Heights: the gallery's ground storey, its upper floor and roof; the wings' roof terraces. */
const LUMA_UPPER = 3.97;
const LUMA_UPPER_SLAB = 0.52;
const LUMA_ROOF = 7.4;
const LUMA_TERRACE = 4.1;
/** Glass walls are mullioned into bays about this wide (m). */
export const LUMA_BAY = 2.5;

function casaLuma(): House {
  const parts: HousePart[] = [];
  const doors: HouseDoor[] = [];
  const add = (p: HousePart) => parts.push(p);
  const G = LUMA_GALLERY;
  const [gw, ge, gn, gs] = [G.x - G.w / 2, G.x + G.w / 2, G.z - G.d / 2, G.z + G.d / 2];
  const groundTop = LUMA_UPPER - LUMA_UPPER_SLAB;

  /**
   * A wall run on a line, from `low` to `high` along it, split at doorways into glass (or stone, or interior plaster)
   * runs. Each glass run is one collider; the renderer mullions it.
   */
  const wall = (alongX: boolean, line: number, low: number, high: number, bottom: number, top: number, side: 1 | -1, runs: [number, number, HouseSurface | 'door'][]) => {
    let at = low;
    for (const [from, to, surface] of [...runs, [high, high, 'pane'] as [number, number, HouseSurface]]) {
      if (from > at + 0.001) addRun(alongX, line, at, from, bottom, top, side, 'pane');
      if (surface === 'door') {
        const mid = (from + to) / 2;
        doors.push({ x: alongX ? mid : line, z: alongX ? line : mid, alongX, width: to - from, height: DOOR_HEIGHT, side, kind: 'slide' });
        // A glass transom over the sliding panels, up to the ceiling.
        addRun(alongX, line, from, to, bottom + DOOR_HEIGHT, top, side, 'pane');
      } else if (to > from) addRun(alongX, line, from, to, bottom, top, side, surface);
      at = Math.max(at, to);
    }
  };
  const addRun = (alongX: boolean, line: number, a: number, b: number, bottom: number, top: number, side: 1 | -1, surface: HouseSurface) => {
    const thick = surface === 'stone' ? 0.32 : surface === 'plaster' ? 0.16 : 0.12;
    const [x0, x1, z0, z1] = alongX ? [a, b, line - thick / 2, line + thick / 2] : [line - thick / 2, line + thick / 2, a, b];
    add(boxPart(surface, x0, x1, z0, z1, bottom, top, true, { alongX, side }));
  };

  // The gallery's ground storey. The north wall has the old stone spine at the west passage; the south wall opens on
  // the court through the front door, and into each wing.
  wall(true, gn, gw, ge, 0, groundTop, -1, [[-37.15, -33.05, 'stone']]);
  wall(false, gw, gn, gs, 0, groundTop, -1, []);
  wall(false, ge, gn, gs, 0, groundTop, 1, []);
  wall(true, gs, gw, ge, 0, groundTop, 1, [
    [gw, -37.65, 'plaster'],
    [-37.65, -35.25, 'door'],
    [-35.25, -33.05, 'stone'],
    [-33.05, -32.6, 'plaster'],
    [-26.55, -23.45, 'door'],
    [-17.4, -14.95, 'plaster'],
    [-14.95, -12.55, 'door'],
    [-12.55, ge, 'plaster'],
  ]);
  // The upper storey: glass all round, closed for now, on a thick slab; the floating roof above.
  add(boxPart('slab', gw - 0.15, ge + 0.15, gn - 0.15, gs + 0.15, groundTop, LUMA_UPPER));
  const upTop = LUMA_ROOF - 0.24;
  for (const [alongX, line, side] of [[true, gn, -1], [true, gs, 1], [false, gw, -1], [false, ge, 1]] as const) {
    const [low, high] = alongX ? [gw, ge] : [gn, gs];
    if (alongX) add(boxPart('window', low, high, line - 0.06, line + 0.06, LUMA_UPPER, upTop, true, { alongX, side }));
    else add(boxPart('window', line - 0.06, line + 0.06, low, high, LUMA_UPPER, upTop, true, { alongX, side }));
  }
  add(boxPart('stone', -37.15, -33.05, gn - 0.16, gn + 0.16, LUMA_UPPER, LUMA_ROOF - 0.12));
  add(boxPart('plaster', gw + 0.1, ge - 0.1, gn + 0.1, gs - 0.1, LUMA_UPPER, upTop));
  add(boxPart('slab', gw - 0.55, ge + 0.55, gn - 0.55, gs + 0.55, upTop, LUMA_ROOF));

  // The wings: glass on both long sides (sliding doors onto the court), a stone end wall, a roof terrace slab.
  for (const [i, b] of LUMA_WINGS.entries()) {
    const [w, e, n, s] = [b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2];
    const outer = i === 0 ? w : e;
    const inner = i === 0 ? e : w;
    const out: 1 | -1 = i === 0 ? -1 : 1;
    const top = LUMA_TERRACE - SLAB;
    wall(false, outer, n, s - 0.34, 0, top, out, []);
    wall(false, inner, n, s - 0.34, 0, top, (-out) as 1 | -1, [
      [-416.4, -414.1, 'door'],
      [-406.2, -403.9, 'door'],
    ]);
    add(boxPart('stone', w - 0.06, e + 0.06, s - 0.5, s - 0.18, 0, top, true, { alongX: true, side: 1 }));
    add(boxPart('slab', w - 0.15, e + 0.15, n, s + 0.15, top, LUMA_TERRACE));
  }
  for (const r of [[gw, ge, gn, gs], ...LUMA_WINGS.map((b) => [b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2])] as const) {
    add(boxPart('floor', r[0] + 0.08, r[1] - 0.08, r[2] + 0.08, r[3] - 0.08, 0, 0.02, false));
  }
  // The east wing's kitchen: a worktop run along its outer glass, and an island.
  add(boxPart('wood', -10.95, -10.2, -416.6, -406.6, 0, 0.9));
  add(boxPart('worktop', -11.0, -10.12, -416.65, -406.55, 0.9, 0.94));
  add(boxPart('wood', -14.6, -13.4, -414.0, -410.6, 0, 0.94));
  add(boxPart('worktop', -14.65, -13.35, -414.05, -410.55, 0.94, 0.98));

  const W0 = LUMA_WINGS[0];
  const furniture: HouseFurniture[] = [
    // The gallery's living room: a leather sofa facing the court over a low table, lounge chairs, two sideboards.
    piece('sofa-chesterfield', -31.6, -422.95, 0, 1.81, 0.82, 0.71),
    piece('coffee-table-modern', -31.6, -421.35, QUARTER, 0.6, 1.2, 0.39),
    piece('lounge-chair-mid-century', -33.6, -420.6, 3 * QUARTER, 1.01, 1.19, 1.17),
    piece('lounge-chair-mid-century', -29.6, -420.6, QUARTER, 1.01, 1.19, 1.17),
    piece('sideboard-modern', -35.1, -426.5, 0, 2.44, 0.52, 0.68),
    piece('sideboard-modern', -15.7, -426.45, 0, 2.44, 0.52, 0.68),
    piece('pendant-globe', -31.6, -421.6, 0, 0.43, 0.43, 0.95, groundTop - 0.95, false),
    piece('plant-potted', -39.3, -426.3, 0, 0.6, 0.6, 1.2),
    piece('plant-potted', -10.7, -426.3, 0, 0.6, 0.6, 1.2),
    piece('plant-potted', -27.3, -419.7, 0, 0.6, 0.6, 1.2),
    piece('plant-potted', -22.7, -419.7, 0, 0.6, 0.6, 1.2),
    // The west wing's den, where the safe is: armchairs and an ottoman by the glass, a sideboard.
    piece('armchair-modern', W0.x - 2.4, -412.5, QUARTER, 0.82, 0.99, 1.02),
    piece('armchair-modern', W0.x - 2.4, -410, QUARTER, 0.82, 0.99, 1.02),
    piece('ottoman-leather', W0.x - 0.9, -411.25, QUARTER, 0.88, 0.62, 0.62),
    piece('sideboard-modern', W0.x - 3.35, -416.4, QUARTER, 2.44, 0.52, 0.68),
    piece('plant-potted', W0.x + 3.0, -418.3, 0, 0.6, 0.6, 1.2),
    // The east wing's kitchen: stools at the island, a pendant over it; lounge chairs at the court end.
    ...[-413.3, -412.3, -411.3].map((z) => piece('stool-metal', -15.15, z, 0, 0.45, 0.47, 0.46)),
    piece('pendant-globe', -14, -412.3, 0, 0.43, 0.43, 0.95, LUMA_TERRACE - SLAB - 0.95, false),
    piece('lounge-chair-mid-century', -15.2, -405.3, 3 * QUARTER, 1.01, 1.19, 1.17),
    piece('coffee-table-modern', -13.4, -405.3, 0, 0.6, 1.2, 0.39),
    piece('plant-potted', -10.8, -403.2, 0, 0.6, 0.6, 1.2),
  ];
  // The safe: in the west wing's stone end wall, facing north into the den, behind a painting.
  const safe: HouseSafe = { x: W0.x + 1.6, z: W0.z + W0.d / 2 - 0.5, facing: Math.PI, pad: { x: W0.x + 1.6, z: W0.z + W0.d / 2 - 1.45 } };
  return {
    id: 'casa',
    buildings: ['estate-casa-luma', 'luma-wing-west', 'luma-wing-east'],
    parts,
    doors,
    furniture,
    rooms: [
      { west: gw, east: ge, north: gn, south: gs, ceiling: groundTop },
      ...LUMA_WINGS.map((b) => ({ west: b.x - b.w / 2, east: b.x + b.w / 2, north: b.z - b.d / 2, south: b.z + b.d / 2, ceiling: LUMA_TERRACE - SLAB })),
    ],
    safe,
    lights: [
      { x: -31, y: 2.9, z: -423 },
      { x: -19, y: 2.9, z: -423 },
      { x: -36.3, y: 3.2, z: -410 },
      { x: -13.7, y: 3.2, z: -410 },
    ],
    bounds: { west: gw - 1, east: ge + 1, north: gn - 1, south: -401, top: LUMA_ROOF + 0.5 },
  };
}

export const HOUSES: readonly House[] = [palazzoMare(), casaLuma()];

/** The house with this id. */
export function houseOf(id: HouseId): House {
  return HOUSES.find((h) => h.id === id)!;
}

/**
 * The house with a room containing (x, z) at height `y` (feet, m; the ground floor when left out), with the room, or
 * null. A room holds you from half a metre under its floor (a step up onto it) to its ceiling.
 */
export function houseAt(x: number, z: number, y = 0): { house: House; room: HouseRoom } | null {
  for (const house of HOUSES) {
    for (const room of house.rooms) {
      if (x < room.west || x > room.east || z < room.north || z > room.south) continue;
      if (y >= (room.floor ?? 0) - 0.5 && y < room.ceiling) return { house, room };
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
