import type { CasaDecor } from './casa-luma-upstairs';
import type { StaticBox } from '../casino/geometry';
import type { WallRun } from '../breakable-walls';
import { casaLuma } from './casa-luma';
import { palazzoMare } from './palazzo-mare';

/**
 * Lantern Point's two mansions as walk-in buildings, at their true place in the world: Palazzo Mare (an Italian villa
 * in stucco with arched windows, a loggia and two set-back upper storeys under a tiled hip roof) and Casa Luma (a
 * contemporary travertine, glass and bronze waterfront villa: estates/casa-luma.ts has its plan and grounds).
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
  /** Drawn as one shape (an arch, a column, a roof): one chunk, never cut into panels (estates/house-chunks.ts). */
  whole?: true;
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
  /** Stands outside the rooms (a terrace, a court). */
  outdoor?: boolean;
  /** The house's own view draws it (instanced with its twins) instead of the interior loading a model for it. */
  view?: boolean;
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
  /** A stairwell: inside this footprint the camera's ceiling is `ceiling` (the upper level's) instead of the room's. */
  well?: { west: number; east: number; north: number; south: number; ceiling: number };
}

/** Where the safe stands: the middle of its footprint on the floor, its door facing into the room (`facing` is the yaw it looks along). */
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
  /** The fixed furniture: collides and is drawn with the house. The loose seats (`loose`) are not in this list. */
  furniture: readonly HouseFurniture[];
  /** Chairs and stools that knock over (shared/props.ts looseSeats): knockable props, not part of the house's colliders. */
  loose: readonly HouseFurniture[];
  /** Casa Luma's coloured boxes, mirrors, lamps and bookshelves (casa-luma-upstairs.ts), drawn by its view. */
  decor?: CasaDecor;
  rooms: readonly HouseRoom[];
  safe: HouseSafe;
  /** Warm lights for the interior: points in the rooms (the client lights a few of them). */
  lights: readonly { x: number; y: number; z: number }[];
  /** Street and garden walls a vehicle can smash through (breakable-walls.ts): drawn and collided as panels, not parts. */
  walls: readonly WallRun[];
  /** Bounds of everything, for culling. */
  bounds: { west: number; east: number; north: number; south: number; top: number };
}

/** The French doors' and sliding panels' clear height (m). */
export const DOOR_HEIGHT = 2.64;

const QUARTER = Math.PI / 2;

/** A house as its file builds it, before its loose seats are told from the fixed furniture. */
export type HouseDraft = Omit<House, 'loose'>;

/**
 * The chairs and stools that go over when someone walks or drives into them, by furniture kind: the model each is
 * drawn with and how heavy a seat it is ('armchair' is an office or lounge chair, 'stool' a bar stool).
 */
export const LOOSE_SEATS: Readonly<Record<string, { model: string; seat: 'chair' | 'stool' | 'armchair' }>> = {
  'dining-chair-tufted': { model: 'props/estate/dining-chair-tufted', seat: 'chair' },
  'casa/dining-chair': { model: 'props/casa/dining-chair', seat: 'chair' },
  'bar-stool-leather': { model: 'props/casino/bar-stool-leather', seat: 'stool' },
  'counter-stool': { model: 'props/palazzo/counter-stool', seat: 'stool' },
  'estate/stool-metal': { model: 'props/estate/stool-metal', seat: 'stool' },
  'stool-metal': { model: 'props/estate/stool-metal', seat: 'stool' },
  'estate/armchair-modern': { model: 'props/estate/armchair-modern', seat: 'armchair' },
  'armchair-modern': { model: 'props/estate/armchair-modern', seat: 'armchair' },
};

/** Whether a piece is a loose seat: a solid chair or stool standing on a ground floor. */
export const isLooseSeat = (f: HouseFurniture): boolean => f.solid && !f.outdoor && f.y === 0 && f.kind in LOOSE_SEATS;

/** Splits a house's furniture into what stays put and the seats that knock over. */
export function withLoose(draft: HouseDraft): House {
  return { ...draft, furniture: draft.furniture.filter((f) => !isLooseSeat(f)), loose: draft.furniture.filter(isLooseSeat) };
}

export const HOUSES: readonly House[] = [palazzoMare(), casaLuma()].map(withLoose);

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

/** The ceiling over (x, z) in a room: the room's own, or the upper level's inside its stairwell. */
export function roomCeiling(room: { ceiling: number; well?: HouseRoom['well'] }, x: number, z: number): number {
  const w = room.well;
  return w && x >= w.west && x <= w.east && z >= w.north && z <= w.south ? w.ceiling : room.ceiling;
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

/** Every breakable wall run of these houses, in house order (the panel ids follow it). */
export function houseWalls(houses: readonly House[]): WallRun[] {
  return houses.flatMap((h) => h.walls);
}

/** The houses whose buildings are all in the layout (a test layout without Lantern Point has none). */
export function housesIn(buildings: readonly { id: string }[]): House[] {
  return HOUSES.filter((h) => h.buildings.every((id) => buildings.some((b) => b.id === id)));
}
