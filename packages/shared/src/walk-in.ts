import { createRng } from './rng';
import type { BlockLayout, Footprint } from './world/block';
import { venueFurniture } from './walk-in-venues';
import { HOTEL_BUILDING, hotelLobbyFurniture } from './towers/hotel-lobby';
import { flatStyleOf, householdOf, venueOf, type Household, type VenueKind } from './world/venues';
import { DOOR_OPENINGS, plannedPieces, sides, storeys, towerWalkIn, type Side, type Storeys } from './world/kit-plan';

/**
 * The inside of a walk-in kit building (every destructible one): its open street doors, a floor slab under each upper
 * storey, partition walls splitting each storey into rooms with doorways between them, and furniture against the
 * walls. Pure and deterministic (seeded by building id), so the server's collision, the destruction chunks and the
 * client's drawing all come from the same plan. Rooms are modular on purpose: a handful of room types, laid out by
 * rule, so any footprint gets believable rooms behind every wall a blast can open.
 */

/** Exterior wall thickness: the kit's walls, whose inner plaster face is this far in from the facade. */
export const OUTER_WALL = 0.3;
/** Floor slabs and the roof deck. */
export const SLAB_THICKNESS = 0.3;
/** Interior partition walls. */
export const PARTITION_THICKNESS = 0.14;
/** Doorways through partitions. */
export const INNER_DOOR_WIDTH = 1.0;
export const INNER_DOOR_HEIGHT = 2.2;
/** Stairs: the tallest riser (the character steps up 0.3 m), the tread, each flight's width and the landings' depth. */
/** Stock racks along a shop's outside walls: tall enough to cover the street windows' heads. */
export const STOCK_RACK_HEIGHT = 3.1;
export const STAIR_RISE = 0.19;
export const STAIR_TREAD = 0.27;
export const STAIR_LANE = 1.5;
/** The thin wall between the up and down flights. */
export const STAIR_GAP = 0.12;
export const STAIR_LANDING = 1.7;
/** A tread or landing is a block this thick under its top (the flights stack, so they can't run solid to the floor). */
export const STAIR_THICKNESS = 0.3;
/** The balustrade round the flights: bars in a thin frame, so the stairs show from the room. */
export const STAIR_RAIL = 0.05;
/** The roof bulkhead over the stairwell: how far its cap stands over the roof deck, and the knee wall over the top flight's edge. */
export const BULKHEAD_HEIGHT = 2.6;
export const KNEE_WALL = 1.05;
/** The bulkhead's doorway onto the roof: its width, and how high it goes (a steel door stands open against the wall beside it). */
export const ROOF_DOOR_WIDTH = 1.0;
export const ROOF_DOOR_HEIGHT = 2.2;

export interface PlanRect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** An open street door: the gap through the exterior wall, and how high it goes. */
export interface Doorway extends PlanRect {
  top: number;
  /** The facade it is in (index into `sides()`), and its span along that facade (m from the facade's start). */
  side: number;
  a0: number;
  a1: number;
  /** One of a venue's open bays (ground-rollup-open): a module-wide opening that its template may furnish along, like the beach bar's drink rail. */
  bay?: boolean;
}

/** One straight run of partition wall on a storey, running along `axis` at a fixed `at`, from `from` to `to`. */
export interface WalkInPartition {
  storey: number;
  axis: 'x' | 'z';
  at: number;
  from: number;
  to: number;
  /** The doorway's span along the run, if it has one. */
  door: [number, number] | null;
  /** A wall that stands between these heights instead of floor to ceiling (the roof bulkhead's). */
  y0?: number;
  y1?: number;
}

export type RoomUse = 'shop' | 'stock' | 'cafe' | 'workshop' | 'living' | 'kitchen' | 'bedroom' | 'office' | 'lobby' | 'bar' | 'bodega' | 'venue' | 'open-office' | 'boardroom';

export interface WalkInRoom extends PlanRect {
  storey: number;
  use: RoomUse;
  /** Which half of a split venue front this room is (venues.ts `halves`). */
  venue?: VenueKind;
}

export type FurnitureKind =
  | 'counter' | 'shelf' | 'shelf-double' | 'pallet' | 'bench' | 'cabinet' | 'drums' | 'tyres'
  | 'sofa' | 'armchair' | 'tv' | 'coffee-table' | 'rug' | 'kitchen' | 'fridge' | 'dining' | 'chair'
  | 'bed' | 'nightstand' | 'wardrobe' | 'desk' | 'filing' | 'plant'
  | 'stair' | 'stair-rail' | 'stair-sign' | 'door-frame' | 'door-leaf'
  // Venues (walk-in-venues.ts).
  | 'bar-counter' | 'back-bar' | 'stool' | 'drink-rail' | 'high-top' | 'pool-table' | 'wall-tv' | 'string-lights'
  | 'lining' | 'surfboard' | 'life-ring' | 'cooler' | 'counter-cage' | 'cig-rack' | 'atm' | 'hot-counter' | 'news-rack'
  | 'ice-chest' | 'flyers' | 'ceiling-light' | 'floor-boards' | 'floor-checker' | 'floor-tile'
  | 'range-wall' | 'gun-wall' | 'display-case' | 'range-booth' | 'target' | 'kiosk' | 'board-rack' | 'clothes-rail' | 'spinner' | 'slushie'
  | 'barber-chair' | 'mirror' | 'barber-pole' | 'pawn-wall' | 'ice-table' | 'chest-freezer' | 'tackle-wall' | 'washer' | 'dryer' | 'laundry-cart' | 'booth' | 'ventanita'
  | 'car-lift' | 'car-shell' | 'tool-chest' | 'tyre-rack' | 'rib-boat' | 'outboard'
  // Households (venues.ts HOUSEHOLDS).
  | 'bunk-bed' | 'beanbag' | 'toys' | 'grow-tent'
  // Lobbies by tenant and offices by company.
  | 'turnstile' | 'key-wall' | 'luggage-cart' | 'plant-wall' | 'mailbox-wall' | 'bike-rack' | 'parcels' | 'cubicle' | 'boardroom-table'
  // A framed picture hung on a partition (homes, offices, lobbies); a round flush light on a home's ceiling.
  | 'wall-art' | 'flush-light' | 'whiteboard' | 'office-chair'
  // A collision box the kit doesn't draw: a bespoke interior's piece, drawn by its own view (Hotel Maravela's lobby).
  | 'fixture';

/**
 * One piece of furniture: a box `w` wide (its local x), `d` deep (local z, +z is its front) and `h` tall, standing on
 * the storey's floor at (x, z), turned by `yaw` (a multiple of a quarter turn). The client draws it by kind.
 */
export interface Furniture {
  kind: FurnitureKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
  h: number;
  storey: number;
  /** Players and cars collide with it. */
  solid: boolean;
  /** sRGB colour for its painted or upholstered surfaces. */
  tint: number;
  /** Where it is held up, if not under itself: the stairs hang off the landing they start from (destruction furnitureOwners). */
  anchor?: { x: number; z: number };
  /** Its collision box where that differs from what you see (Item.hit). */
  hit?: FurnitureHit;
}

/**
 * A solid item's collision box when it isn't the item itself: its depth and the offset of its centre along the
 * item's own z. A coffee table's box runs on to the sofa beside it, so the 0.4 m gap between them (narrower than a
 * walker) has no corner to jam in: a walker pushed into one ground through 20 slide iterations a tick (issue #1655).
 */
export interface FurnitureHit {
  d: number;
  oz: number;
}

/**
 * The stairwell of a building with upper floors: a switchback stair against the back wall, the same place on every
 * storey. From each floor's landing (in the corner, open to the room) the up flight climbs along the back wall to a
 * half landing at the far end, and the down flight beside it comes back to the next floor's landing. `hole` is cut out
 * of every upper slab; walls close the shaft's room side and far end.
 */
export interface Stairwell {
  /** The whole shaft, the floor landing included. */
  shaft: PlanRect;
  /** The floor landing in the corner, where you step on and off. */
  landing: PlanRect;
  /** The opening in each upper floor's slab and in the roof deck: the shaft less the landing. */
  hole: PlanRect;
  /** The top of the roof bulkhead built over the shaft (its walls, door and cap are chunks; see `fracture`). */
  bulkheadTop: number;
  /**
   * Whether the stair goes on up to the roof deck (through `hole` in it, into the bulkhead). Every stairwell does, towers'
   * included: an intact tower's kit-city roof has the opening cut out of its drawing, and its bulkhead is drawn with its
   * rooms (kit-view `buildCity`, `ChunkSkin`).
   */
  roof: boolean;
}

export interface WalkInLevel {
  /** Top of the floor this storey stands on. */
  floor: number;
  /** Underside of the slab (or roof deck) above. */
  ceiling: number;
}

export interface WalkInPlan {
  building: Footprint;
  storeys: Storeys;
  /** A tower (kit-plan towerWalkIn): an open lobby on the street floor, light partitions, drawn whole until damaged. */
  tower: boolean;
  /** Inside the exterior walls. */
  inner: PlanRect;
  levels: WalkInLevel[];
  doors: Doorway[];
  partitions: WalkInPartition[];
  rooms: WalkInRoom[];
  furniture: Furniture[];
  stairwell: Stairwell | null;
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Direction x up: the facade's facadeOutward normal. */
export const facadeOutward = (s: Side): [number, number] => [-s.dz, s.dx];

/** The plan box of a span [a0, a1] along a facade, `depth` deep into the building from its face. */
export function facadeRect(s: Side, a0: number, a1: number, depth: number): PlanRect {
  const [nx, nz] = facadeOutward(s);
  const p0x = s.ox + s.dx * a0;
  const p0z = s.oz + s.dz * a0;
  const p1x = s.ox + s.dx * a1 - nx * depth;
  const p1z = s.oz + s.dz * a1 - nz * depth;
  return { x0: Math.min(p0x, p1x), x1: Math.max(p0x, p1x), z0: Math.min(p0z, p1z), z1: Math.max(p0z, p1z) };
}

/** The street doors of a walk-in building, from its kit plan's open door pieces. */
export function doorways(b: Footprint, layout: BlockLayout): Doorway[] {
  const faces = sides(b, layout);
  const out: Doorway[] = [];
  for (const p of plannedPieces(b, layout)) {
    const o = DOOR_OPENINGS[p.piece];
    if (!o) continue;
    const dx = Math.cos(p.yaw);
    const dz = -Math.sin(p.yaw);
    const side = faces.findIndex((f) => Math.abs(f.dx - dx) < 1e-6 && Math.abs(f.dz - dz) < 1e-6);
    const f = faces[side]!;
    const start = (p.x - f.ox) * f.dx + (p.z - f.oz) * f.dz;
    const a0 = start + o.x0 * p.sx;
    const a1 = start + o.x1 * p.sx;
    out.push({ ...facadeRect(f, a0, a1, OUTER_WALL), top: o.top * p.sy, side, a0, a1, ...(p.piece === 'ground-rollup-open' && { bay: true }) });
  }
  return out;
}

/** Each storey's floor and ceiling heights. */
export function walkInLevels(s: Storeys): WalkInLevel[] {
  const out: WalkInLevel[] = [];
  const floorOf = (f: number) => (f === 0 ? 0 : s.ground + (f - 1) * s.floorHeight);
  for (let f = 0; f <= s.floors; f++) {
    const next = f === s.floors ? s.roof : floorOf(f + 1);
    out.push({ floor: floorOf(f), ceiling: next - SLAB_THICKNESS });
  }
  return out;
}

const SHOPS = new Set(['storefront', 'market', 'fuel']);

/** Who a tower's lobby serves (docs/PLAN.md M6c, "lobbies by tenant"). */
export type Tenant = 'hotel' | 'corporate' | 'residential';
/** The company on an office floor, one per storey. */
export type Company = 'law' | 'startup' | 'call-centre' | 'bank';

export function tenantOf(b: Footprint): Tenant {
  if (b.name?.startsWith('Hotel')) return 'hotel';
  if (b.kind === 'hero' || b.kind === 'bank' || (b.kind === 'tower' && b.h >= 26)) return 'corporate';
  return 'residential';
}

/** The company on a storey of an office building: the bank's own floors, otherwise picked by the building and floor. */
export function companyOf(b: Footprint, storey: number): Company {
  if (b.kind === 'bank') return 'bank';
  return (['law', 'startup', 'call-centre'] as const)[hash(`${b.id}:${storey}`) % 3]!;
}

/** What a room's furniture is styled by, beyond its use. */
interface Flavour {
  home?: Household | null;
  tenant?: Tenant;
  company?: Company | undefined;
}

/** What each room on a storey is for, by the kind of building. */
function useFor(b: Footprint, storey: number, index: number): RoomUse {
  if (b.kind === 'cafe') return 'cafe';
  if (b.kind === 'hero' && b.name?.startsWith('Hotel')) {
    // Hotel floors: guest rooms, with a suite's sitting room now and then.
    return (['bedroom', 'bedroom', 'living', 'bedroom'] as const)[(index + storey) % 4]!;
  }
  // The bank's tower: its top floor's third room is the boardroom (the floors under it are open plan, planned above).
  if (b.kind === 'bank') return index === 2 ? 'boardroom' : index === 0 ? 'kitchen' : 'office';
  if (b.kind === 'hero' || (b.kind === 'tower' && b.h >= 26)) {
    // Office floors, with a break room and a lounge.
    return (['office', 'office', 'kitchen', 'office', 'living', 'office'] as const)[(index + storey * 2) % 6]!;
  }
  if (storey === 0) {
    if (SHOPS.has(b.kind)) return 'shop';
    if (b.kind === 'garage') return 'workshop';
    const home = householdOf(b.id);
    if (home) return home.rooms[index % home.rooms.length]!;
    if (b.kind === 'house') return (['living', 'kitchen', 'bedroom', 'bedroom', 'office'] as const)[index % 5]!;
  }
  if (b.kind === 'house') return index % 3 === 2 ? 'office' : 'bedroom';
  if (b.kind === 'garage') return 'office';
  // Flats over the shops: a living room and a bedroom each, with the odd office.
  const cycle: RoomUse[] = ['living', 'bedroom', 'kitchen', 'bedroom', 'office'];
  return cycle[(index + storey) % cycle.length]!;
}

/** Splits [lo, hi] into `n` near-equal parts, snapping each cut to the nearest seam (wall module joints) when one is close. */
function cuts(lo: number, hi: number, n: number, seams: number[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < n; i++) {
    const t = lo + ((hi - lo) * i) / n;
    let best = t;
    for (const s of seams) if (Math.abs(s - t) < Math.abs(best - t) && Math.abs(s - t) < 1.6) best = s;
    out.push(best);
  }
  return out;
}

/** Risers between two floors `rise` apart: an even number (one flight each way), none taller than STAIR_RISE. */
export const stairRisers = (rise: number): number => 2 * Math.ceil(rise / STAIR_RISE / 2);

/**
 * The shaft in the building's own frame: `along` is distance from the end it starts at (the landing, 0 to
 * STAIR_LANDING), `across` distance in from the back wall's inner face (the up flight's lane first).
 */
interface Shaft {
  /** Plan box from along (a0..a1) and across (c0..c1) coordinates; the flights run along `axis`. */
  frame: (a0: number, a1: number, c0: number, c1: number) => PlanRect;
  axis: 'x' | 'z';
  end: number;
  dir: number;
  back: number;
  out: number;
  length: number;
  width: number;
}

/** The stair from storey `f`'s floor to the next (the top storey's goes up to the roof): treads and the half landing (solid blocks), the balustrades along both flights and the sign over the landing. */
function flights(sh: Shaft, f: number, lv: WalkInLevel[], anchor: { x: number; z: number }): Furniture[] {
  const at = sh.frame;
  const floor = lv[f]!.floor;
  const rise = lv[f + 1]!.floor - floor;
  const n = stairRisers(rise);
  const step = rise / n;
  const half = n / 2;
  const out: Furniture[] = [];
  const tint = 0xbdb5a8;
  const put = (kind: FurnitureKind, t0: number, t1: number, c0: number, c1: number, y0: number, y1: number, solid = true, colour = tint): void => {
    const r = at(sh.end + sh.dir * t0, sh.end + sh.dir * t1, sh.back + sh.out * c0, sh.back + sh.out * c1);
    out.push({ kind, x: (r.x0 + r.x1) / 2, y: y0, z: (r.z0 + r.z1) / 2, yaw: 0, w: r.x1 - r.x0, d: r.z1 - r.z0, h: y1 - y0, storey: f, solid, tint: colour, anchor });
  };
  const block = (top: number): [number, number] => [Math.max(floor, top - STAIR_THICKNESS), top];
  const T = STAIR_LANDING;
  const laneB0 = STAIR_LANE + STAIR_GAP;
  // Up along the back wall: treads 1 .. half-1, the half-th riser onto the half landing.
  for (let k = 1; k < half; k++) put('stair', T + (k - 1) * STAIR_TREAD, T + k * STAIR_TREAD, 0, STAIR_LANE, ...block(floor + k * step));
  const turn = T + (half - 1) * STAIR_TREAD;
  put('stair', turn, sh.length - PARTITION_THICKNESS / 2, 0, sh.width - PARTITION_THICKNESS / 2, ...block(floor + half * step));
  // Back down the room side to the next floor's landing.
  for (let j = 1; j < half; j++) put('stair', turn - j * STAIR_TREAD, turn - (j - 1) * STAIR_TREAD, laneB0, sh.width - PARTITION_THICKNESS / 2, ...block(floor + (half + j) * step));
  // The balustrades, floor to floor: between the flights, and along the room side (bars, so the stairs show from the room).
  put('stair-rail', T, turn, STAIR_LANE, laneB0, floor, floor + rise, true, 0x2a2b2d);
  put('stair-rail', T, sh.length, sh.width - STAIR_RAIL, sh.width, floor, floor + rise, true, 0x2a2b2d);
  // An exit-style sign hung over the landing's open side, facing the room.
  const c = at(sh.end + sh.dir * (T / 2), sh.end + sh.dir * (T / 2), sh.back + sh.out * (sh.width + 0.03), sh.back + sh.out * (sh.width + 0.03));
  const yaw = sh.axis === 'x' ? (sh.out > 0 ? 0 : Math.PI) : sh.out * (Math.PI / 2);
  out.push({ kind: 'stair-sign', x: c.x0, y: floor, z: c.z0, yaw, w: T - 0.1, d: 0.06, h: lv[f]!.ceiling - floor, storey: f, solid: false, tint: 0x1fa65a, anchor });
  return out;
}

export function walkInPlan(b: Footprint, layout: BlockLayout): WalkInPlan {
  const s = storeys(b.h);
  const lv = walkInLevels(s);
  const tower = towerWalkIn(b, s);
  const faces = sides(b, layout);
  const inner: PlanRect = { x0: b.x - b.w / 2 + OUTER_WALL, x1: b.x + b.w / 2 - OUTER_WALL, z0: b.z - b.d / 2 + OUTER_WALL, z1: b.z + b.d / 2 - OUTER_WALL };
  // Every walk-in building has open street doors, towers included.
  const doors = doorways(b, layout);
  const rng = createRng(hash(b.id + ':inside'));
  const alongX = b.w >= b.d;
  // The long axis runs along x when the building is wider than deep.
  const [l0, l1] = alongX ? [inner.x0, inner.x1] : [inner.z0, inner.z1];
  const [s0, s1] = alongX ? [inner.z0, inner.z1] : [inner.x0, inner.x1];
  // Module joints along the long walls: partitions meet the facade between windows, not across one.
  const longFace = faces.find((f) => (alongX ? f.dz === 0 : f.dx === 0))!;
  const n = Math.max(1, Math.round(longFace.length / 3));
  const seams = Array.from({ length: n - 1 }, (_, i) => (alongX ? b.x - b.w / 2 : b.z - b.d / 2) + ((i + 1) * longFace.length) / n);
  // The front is the long side with the most doors; a back corridor of rooms goes against the other.
  const frontDoors = (sign: number) => doors.filter((d) => (alongX ? Math.sign((d.z0 + d.z1) / 2 - b.z) : Math.sign((d.x0 + d.x1) / 2 - b.x)) === sign).length;
  const frontSign = frontDoors(1) > frontDoors(-1) ? 1 : -1;

  const partitions: WalkInPartition[] = [];
  const rooms: WalkInRoom[] = [];
  const rect = (a0: number, a1: number, c0: number, c1: number): PlanRect => (alongX
    ? { x0: Math.min(a0, a1), x1: Math.max(a0, a1), z0: Math.min(c0, c1), z1: Math.max(c0, c1) }
    : { x0: Math.min(c0, c1), x1: Math.max(c0, c1), z0: Math.min(a0, a1), z1: Math.max(a0, a1) });
  const shaft = lv.length > 1 ? placeShaft(lv, doors, [l0, l1], [s0, s1], frontSign, rect) : null;
  // A room cut close to the shaft's wall across the long axis moves onto it, so that wall is the room's (no sliver between).
  const shaftWall = !shaft ? 0 : shaft.axis === (alongX ? 'x' : 'z') ? shaft.end + shaft.dir * shaft.length : shaft.back + shaft.out * shaft.width;
  const snap = (cs: number[]): number[] => (shaft ? cs.map((c) => (Math.abs(c - shaftWall) < 1.3 ? shaftWall : c)) : cs);
  const run = (storey: number, along: boolean, at: number, from: number, to: number, door: boolean): void => {
    // `along`: the run follows the long axis.
    const axis: 'x' | 'z' = along === alongX ? 'x' : 'z';
    const mid = (from + to) / 2 + (to - from > 3.5 ? (rng.next() - 0.5) * (to - from - 3) * 0.5 : 0);
    partitions.push({ storey, axis, at, from, to, door: door && to - from > INNER_DOOR_WIDTH + 0.6 ? [mid - INNER_DOOR_WIDTH / 2, mid + INNER_DOOR_WIDTH / 2] : null });
  };

  for (let storey = 0; storey < lv.length; storey++) {
    if (tower && storey === 0) {
      // A tower's street floor: one open lobby.
      rooms.push({ ...rect(l0, l1, s0, s1), storey, use: 'lobby' });
      continue;
    }
    if (b.kind === 'bank' && storey < lv.length - 1) {
      // The bank's offices: a security lobby on the street, open-plan floors above it, the boardroom floor on top.
      rooms.push({ ...rect(l0, l1, s0, s1), storey, use: storey === 0 ? 'lobby' : 'open-office' });
      continue;
    }
    const venue = storey === 0 ? venueOf(b.id) : null;
    if (venue) {
      // A venue (venues.ts): one open floor, furnished by its template.
      const use: RoomUse = venue.kind === 'beach-bar' ? 'bar' : venue.kind === 'bodega' ? 'bodega' : 'venue';
      if (venue.halves) {
        // Two venues side by side behind one front: a light party wall (no door) across the middle of the long axis.
        const mid = (l0 + l1) / 2;
        partitions.push({ storey, axis: alongX ? 'z' : 'x', at: mid, from: s0, to: s1, door: null });
        rooms.push({ ...rect(l0, mid, s0, s1), storey, use, venue: venue.halves[0] });
        rooms.push({ ...rect(mid, l1, s0, s1), storey, use, venue: venue.halves[1] });
      } else rooms.push({ ...rect(l0, l1, s0, s1), storey, use });
      continue;
    }
    const shopFloor = storey === 0 && (SHOPS.has(b.kind) || b.kind === 'garage' || b.kind === 'cafe');
    const depth = s1 - s0;
    const length = l1 - l0;
    if (b.kind === 'cafe' || (shopFloor && depth < 9)) {
      // One open shop floor.
      rooms.push({ ...rect(l0, l1, s0, s1), storey, use: useFor(b, storey, 0) });
      continue;
    }
    if (shopFloor) {
      // The shop floor in front, a stock room across the back.
      const back = frontSign > 0 ? s0 + 3.2 : s1 - 3.2;
      run(storey, true, back, l0, l1, true);
      const [f0, f1] = frontSign > 0 ? [back, s1] : [s0, back];
      const [b0, b1] = frontSign > 0 ? [s0, back] : [back, s1];
      rooms.push({ ...rect(l0, l1, f0, f1), storey, use: b.kind === 'garage' ? 'workshop' : 'shop' });
      rooms.push({ ...rect(l0, l1, b0, b1), storey, use: 'stock' });
      continue;
    }
    // Rooms in a row along the long axis, two rows deep when the building is deep enough for it.
    const twoRows = depth >= 10.5;
    // A house's street floor has its household's rooms (venues.ts HOUSEHOLDS), a row of them or two.
    const home = storey === 0 ? householdOf(b.id) : null;
    const k = home ? Math.ceil(home.rooms.length / (twoRows ? 2 : 1)) : Math.max(1, Math.round(length / 6));
    let across = snap(cuts(l0, l1, k, seams));
    if (home) {
      // A household's partitions keep out of its street doorways: a cut that would land in one moves past its nearer jamb.
      across = across.map((c) => {
        for (const d of doors) {
          const [d0, d1] = alongX ? [d.x0, d.x1] : [d.z0, d.z1];
          if (d1 - d0 > 0.6 && c > d0 - 0.5 && c < d1 + 0.5) return c - (d0 - 0.5) < d1 + 0.5 - c ? d0 - 0.5 : d1 + 0.5;
        }
        return c;
      });
    }
    const split = twoRows ? (frontSign > 0 ? s0 + depth * 0.45 : s1 - depth * 0.45) : null;
    if (split !== null) {
      const edges = [l0, ...across, l1];
      for (let i = 0; i + 1 < edges.length; i++) run(storey, true, split, edges[i]!, edges[i + 1]!, true);
    }
    for (const at of across) {
      if (split === null) run(storey, false, at, s0, s1, true);
      else {
        run(storey, false, at, s0, split, true);
        run(storey, false, at, split, s1, true);
      }
    }
    const edges = [l0, ...across, l1];
    const bands = split === null ? [[s0, s1]] : [[s0, split], [split, s1]];
    let index = 0;
    for (const [c0, c1] of bands) {
      for (let i = 0; i + 1 < edges.length; i++) {
        rooms.push({ ...rect(edges[i]!, edges[i + 1]!, c0!, c1!), storey, use: useFor(b, storey, index++) });
      }
    }
  }

  const furniture: Furniture[] = [];
  let stairwell: Stairwell | null = null;
  const blocked: PlanRect[] = [];
  if (shaft) {
    const { end, dir, back, out, length, width, frame: rect } = shaft;
    const T = STAIR_LANDING;
    const hw = PARTITION_THICKNESS / 2;
    stairwell = {
      shaft: rect(end, end + dir * (length + hw), back, back + out * (width + hw)),
      landing: rect(end, end + dir * T, back, back + out * width),
      hole: rect(end + dir * T, end + dir * (length - hw), back, back + out * width),
      bulkheadTop: s.roof + BULKHEAD_HEIGHT,
      roof: true,
    };
    // Partitions crossing the shaft stop at its walls; a doorway that fell inside moves to the longest piece left.
    const sr = stairwell.shaft;
    const cut: WalkInPartition[] = [];
    for (const p of partitions) {
      const [lo, hi] = p.axis === 'x' ? [sr.z0, sr.z1] : [sr.x0, sr.x1];
      const [r0, r1] = p.axis === 'x' ? [sr.x0, sr.x1] : [sr.z0, sr.z1];
      if (p.at < lo - 0.08 || p.at > hi + 0.08 || p.to <= r0 || p.from >= r1) {
        cut.push(p);
        continue;
      }
      const pieces = [[p.from, Math.min(p.to, r0)], [Math.max(p.from, r1), p.to]].filter(([a, c]) => c! - a! > 0.3) as [number, number][];
      const keeps = (q: [number, number]) => p.door && p.door[0] >= q[0] && p.door[1] <= q[1];
      const longest = pieces.reduce<[number, number] | null>((m, q) => (!m || q[1] - q[0] > m[1] - m[0] ? q : m), null);
      for (const q of pieces) {
        let door: [number, number] | null = keeps(q) ? p.door : null;
        if (p.door && !pieces.some(keeps) && q === longest && q[1] - q[0] > INNER_DOOR_WIDTH + 0.6) {
          const mid = (q[0] + q[1]) / 2;
          door = [mid - INNER_DOOR_WIDTH / 2, mid + INNER_DOOR_WIDTH / 2];
        }
        cut.push({ ...p, from: q[0], to: q[1], door });
      }
    }
    partitions.length = 0;
    partitions.push(...cut);
    // The shaft's walls on every storey: along its room side past the landing, and across its far end.
    const longAxis = shaft.axis;
    const crossAxis: 'x' | 'z' = longAxis === 'x' ? 'z' : 'x';
    const span = (a: number, c: number): [number, number] => [Math.min(a, c), Math.max(a, c)];
    for (let storey = 0; storey < lv.length; storey++) {
      // Only the far end is walled; the room side is a balustrade (furniture), so the stairs show from the room.
      const [c0, c1] = span(back, back + out * (width - hw));
      partitions.push({ storey, axis: crossAxis, at: end + dir * length, from: c0, to: c1, door: null });
    }
    // The street floor's way in: a partition across the front of the stair (a stock room's) opens along the whole shaft.
    const zone = shaft.frame(end, end + dir * length, back + out * (width - 0.2), back + out * (width + 1.6));
    for (const p of partitions) {
      if (p.storey !== 0 || !p.door) continue;
      const [lo, hi] = p.axis === 'x' ? [zone.z0, zone.z1] : [zone.x0, zone.x1];
      const [r0, r1] = p.axis === 'x' ? [sr.x0, sr.x1] : [sr.z0, sr.z1];
      if (p.at <= lo || p.at >= hi || p.to <= r0 || p.from >= r1) continue;
      const a = Math.max(p.from, r0);
      const c = Math.min(p.to, r1);
      if (c - a > INNER_DOOR_WIDTH) p.door = [a, c];
    }
    const l = stairwell.landing;
    const anchor = { x: (l.x0 + l.x1) / 2, z: (l.z0 + l.z1) / 2 };
    // One more level above the top floor: the roof deck, which the last flight climbs to.
    const up: WalkInLevel[] = stairwell.roof ? [...lv, { floor: s.roof, ceiling: s.roof + BULKHEAD_HEIGHT }] : lv;
    for (let f = 0; f + 1 < up.length; f++) furniture.push(...flights(shaft, f, up, anchor));
    // The bulkhead on the roof over the shaft: walls all round, a door off the landing, a knee wall across the top flight's far lane.
    const wall = (axis: 'x' | 'z', at: number, a: number, c: number, y1: number, door: [number, number] | null = null): void => {
      const [from, to] = span(a, c);
      partitions.push({ storey: s.floors, axis, at, from, to, door, y0: s.roof, y1 });
    };
    if (stairwell.roof) {
      const top = s.roof + BULKHEAD_HEIGHT;
      // A doorway in the middle of the landing's side, a door's width.
      const d0 = T / 2 - ROOF_DOOR_WIDTH / 2;
      const d1 = T / 2 + ROOF_DOOR_WIDTH / 2;
      const doorSpan = span(end + dir * d0, end + dir * d1);
      wall(longAxis, back + out * hw, end, end + dir * (length + hw), top);
      wall(longAxis, back + out * width, end, end + dir * (length + hw), top, doorSpan);
      wall(crossAxis, end + dir * hw, back + out * 2 * hw, back + out * (width - hw), top);
      wall(crossAxis, end + dir * length, back + out * 2 * hw, back + out * (width - hw), top);
      wall(crossAxis, end + dir * T, back + out * 2 * hw, back + out * (STAIR_LANE + STAIR_GAP), s.roof + KNEE_WALL);
      // Its frame, and the steel door swung right round against the wall outside, beyond the hinge jamb. Both go with the
      // bulkhead's wall (destruction furnitureOwners).
      const yaw = longAxis === 'x' ? (out > 0 ? 0 : Math.PI) : out * (Math.PI / 2);
      const piece = (kind: FurnitureKind, a0: number, a1: number, c0: number, c1: number, h: number, tint: number): void => {
        const r = shaft.frame(end + dir * a0, end + dir * a1, back + out * c0, back + out * c1);
        const along = longAxis === 'x' ? r.x1 - r.x0 : r.z1 - r.z0;
        const across = longAxis === 'x' ? r.z1 - r.z0 : r.x1 - r.x0;
        furniture.push({ kind, x: (r.x0 + r.x1) / 2, y: s.roof, z: (r.z0 + r.z1) / 2, yaw, w: along, d: across, h, storey: s.floors, solid: false, tint });
      };
      piece('door-frame', d0 - 0.06, d1 + 0.06, width - hw - 0.02, width + hw + 0.02, ROOF_DOOR_HEIGHT + 0.06, 0x5d6266);
      piece('door-leaf', d1 + 0.03, d1 + 0.03 + ROOF_DOOR_WIDTH - 0.06, width + hw + 0.005, width + hw + 0.05, ROOF_DOOR_HEIGHT - 0.03, 0x7f8a8f);
    }
    // Keep furniture out of the shaft and off the floor in front of its landing.
    blocked.push(sr, rect(end, end + dir * (T + 0.4), back, back + out * (width + 1.4)));
  }
  // The floor inside each balcony door stays clear, so you can walk out through the shot-out glass.
  const balconies = balconyDoors(b, layout, lv);
  for (const room of rooms) {
    const venue = room.storey === 0 ? venueOf(b.id) : null;
    if (room.storey === 0 && b.id === HOTEL_BUILDING) {
      // Hotel Maravela's lobby is laid out by hand (towers/hotel-lobby.ts) and drawn by its own view.
      furniture.push(...hotelLobbyFurniture(lv[0]!.floor));
    } else if (venue) {
      // A half of a split front is furnished as its own venue, inside the party wall's faces.
      const half = PARTITION_THICKNESS / 2;
      const r: PlanRect = room.venue ? { x0: room.x0 + (room.x0 > inner.x0 + 0.01 ? half : 0), x1: room.x1 - (room.x1 < inner.x1 - 0.01 ? half : 0), z0: room.z0 + (room.z0 > inner.z0 + 0.01 ? half : 0), z1: room.z1 - (room.z1 < inner.z1 - 0.01 ? half : 0) } : room;
      furniture.push(...venueFurniture(room.venue ? { ...venue, kind: room.venue } : venue, { room: r, floor: lv[0]!.floor, ceiling: lv[0]!.ceiling, doors, blocked }));
    }
    else {
      furnish(room, lv[room.storey]!.floor, partitions, doors, inner, rng, furniture, [...blocked, ...(balconies.get(room.storey) ?? [])], { home: (room.storey === 0 ? householdOf(b.id) : null) ?? (tenantOf(b) === 'residential' && b.kind !== 'house' && room.storey > 0 ? flatStyleOf(b.id, room.storey) : null), tenant: tenantOf(b), company: tenantOf(b) === 'corporate' ? companyOf(b, room.storey) : undefined });
      lightRoom(room, lv[room.storey]!.ceiling, blocked, furniture);
    }
  }
  return { building: b, storeys: s, tower, inner, levels: lv, doors, partitions, rooms, furniture, stairwell };
}

/**
 * Where the stairwell goes: in a corner, its flights along one wall, keeping clear of the street doors. Against the
 * back wall along the long axis if it can, otherwise along whichever wall leaves the doors clear, long enough for the
 * tallest storey's flights.
 */
function placeShaft(lv: WalkInLevel[], doors: Doorway[], [l0, l1]: number[], [s0, s1]: number[], frontSign: number, rect: (a0: number, a1: number, c0: number, c1: number) => PlanRect): Shaft {
  let flight = 0;
  for (let f = 0; f + 1 < lv.length; f++) flight = Math.max(flight, (stairRisers(lv[f + 1]!.floor - lv[f]!.floor) / 2 - 1) * STAIR_TREAD);
  const length = STAIR_LANDING + flight + STAIR_LANDING;
  const width = 2 * STAIR_LANE + STAIR_GAP + PARTITION_THICKNESS / 2;
  const longAxis: 'x' | 'z' = rect(0, 1, 0, 0).x1 > 0 ? 'x' : 'z';
  const options: { shaft: Shaft; cost: number }[] = [];
  for (const alongLong of [true, false]) {
    // Along the long axis the shaft's along runs over [l0, l1] and its across from a long wall; along the short axis, swapped.
    const [e0, e1] = alongLong ? [l0!, l1!] : [s0!, s1!];
    const [b0, b1] = alongLong ? [s0!, s1!] : [l0!, l1!];
    if (length > e1 - e0 - 1 || width > b1 - b0 - 2) continue;
    const frame = alongLong ? rect : (a0: number, a1: number, c0: number, c1: number) => rect(c0, c1, a0, a1);
    const axis: 'x' | 'z' = alongLong ? longAxis : longAxis === 'x' ? 'z' : 'x';
    // The back wall (away from the front doors) first.
    const backs = !alongLong ? [[b0, 1], [b1, -1]] : frontSign > 0 ? [[b0, 1], [b1, -1]] : [[b1, -1], [b0, 1]];
    backs.forEach(([back, out], i) => {
      for (const [end, dir] of [[e0, 1], [e1, -1]]) {
        const shaft: Shaft = { frame, axis, end: end!, dir: dir!, back: back!, out: out!, length, width };
        const r = frame(shaft.end, shaft.end + shaft.dir * length, shaft.back, shaft.back + shaft.out * width);
        const clash = doors.filter((d) => overlaps(d, r, 1.2)).length;
        options.push({ shaft, cost: clash * 10 + (alongLong ? 0 : 2) + (alongLong && i > 0 ? 1 : 0) });
      }
    });
  }
  return options.reduce((best, o) => (o.cost < best.cost ? o : best)).shaft;
}

// ---- Furniture ----

interface Item {
  kind: FurnitureKind;
  w: number;
  d: number;
  h: number;
  solid: boolean;
  tint: number;
  /** Offset of this item's centre from the group's centre, in the group's frame (x along, z out from the wall). */
  ox?: number;
  oz?: number;
  /** Extra quarter turns relative to the group. */
  turn?: number;
  hit?: FurnitureHit;
}

const FABRIC = [0x5b6b7a, 0x8a5a44, 0x46604f, 0x9b8b74, 0x3f4a5c, 0xa86f4c, 0x6d4f6b];
const WOOD = [0x8b6a4a, 0x6e5038, 0xa98563, 0x5a4330];
const PAINT = [0xeae6dc, 0xdcd4c4, 0xc9d3d6, 0xe2d6c0];

const pick = <T>(rng: { next(): number }, list: readonly T[]): T => list[Math.floor(rng.next() * list.length)]!;

/** A group of items that goes against a wall as one block: its size, and its items laid out in its own frame. */
interface Group {
  w: number;
  d: number;
  items: Item[];
  /** Goes against a partition rather than under the windows (tall things). */
  tall?: boolean;
  /** Stands free in the room rather than against a wall. */
  free?: boolean;
  /** Free groups of this kind spread out in a row across the middle of the room instead of packing from one end. */
  spread?: boolean;
}

const one = (item: Item, tall = item.h > 1.2): Group => ({ w: item.w, d: item.d, items: [{ ...item, ox: 0, oz: 0 }], tall });

function groupsFor(use: RoomUse, room: PlanRect, rng: { next(): number }, flavour: Flavour = {}): Group[] {
  const home = flavour.home ?? null;
  const fabric = pick(rng, home?.fabric ?? FABRIC);
  const wood = pick(rng, home?.wood ?? WOOD);
  const paint = home ? home.paint : pick(rng, PAINT);
  if (home) {
    const own = householdGroups(home, use, room, rng, fabric, wood);
    if (own) return own;
  }
  const roomW = room.x1 - room.x0;
  const roomD = room.z1 - room.z0;
  const small = Math.min(roomW, roomD) < 3.2;
  switch (use) {
    case 'shop': {
      const out: Group[] = [one({ kind: 'counter', w: 2.4, d: 0.7, h: 1.0, solid: true, tint: wood }, false)];
      for (let i = 0; i < 8; i++) out.push(one({ kind: 'shelf', w: 1.8, d: 0.45, h: 1.9, solid: true, tint: 0xd8dde0 }, true));
      // Free-standing double shelves down the middle.
      for (let i = 0; i < 6; i++) out.push({ ...one({ kind: 'shelf-double', w: 1.8, d: 0.9, h: 1.5, solid: true, tint: 0xd8dde0 }, false), free: true });
      out.push(one({ kind: 'plant', w: 0.5, d: 0.5, h: 1.3, solid: false, tint: 0x4f7a3c }, false));
      return out;
    }
    case 'stock': {
      const out: Group[] = [];
      for (let i = 0; i < 4; i++) out.push(one({ kind: 'shelf', w: 1.8, d: 0.5, h: 2.1, solid: true, tint: 0x9aa3a8 }, true));
      for (let i = 0; i < 4; i++) out.push(one({ kind: 'pallet', w: 1.2, d: 1.0, h: 0.6 + rng.next() * 0.8, solid: true, tint: 0xb89b6e }, false));
      return out;
    }
    case 'workshop':
      return [
        one({ kind: 'bench', w: 2.0, d: 0.75, h: 0.95, solid: true, tint: 0x5f6b73 }, false),
        one({ kind: 'cabinet', w: 1.0, d: 0.5, h: 1.8, solid: true, tint: 0xb3392f }, true),
        one({ kind: 'bench', w: 2.0, d: 0.75, h: 0.95, solid: true, tint: 0x5f6b73 }, false),
        one({ kind: 'drums', w: 1.3, d: 0.65, h: 0.9, solid: true, tint: 0x2f5d8a }, false),
        one({ kind: 'tyres', w: 0.75, d: 0.75, h: 1.0, solid: true, tint: 0x1e1e1e }, false),
        one({ kind: 'cabinet', w: 1.0, d: 0.5, h: 1.8, solid: true, tint: 0xb3392f }, true),
        one({ kind: 'shelf', w: 1.8, d: 0.5, h: 2.0, solid: true, tint: 0x9aa3a8 }, true),
      ];
    case 'cafe':
    case 'bar':
    case 'bodega':
    case 'venue':
      return [];
    case 'lobby': {
      // A reception desk against a wall, facing sofas round low tables out in the room, armchairs and plants; then
      // what its tenant adds (docs/PLAN.md M6c).
      const tenant = flavour.tenant ?? 'residential';
      const area = roomW * roomD;
      const out: Group[] = [one({ kind: 'counter', w: 3.0, d: 0.8, h: 1.1, solid: true, tint: tenant === 'corporate' ? 0x2c2f33 : wood }, false)];
      if (tenant === 'hotel') {
        out.push(one({ kind: 'key-wall', w: 2.4, d: 0.3, h: 2.2, solid: true, tint: 0x6e4a32 }, true));
        out.push({ w: 3.4, d: 1.5, items: [
          { kind: 'bar-counter', w: 3.0, d: 0.7, h: 1.05, solid: true, tint: 0x4a2f20, ox: 0, oz: -0.4 },
          { kind: 'stool', w: 0.42, d: 0.42, h: 0.75, solid: false, tint: 0x8a2a24, ox: -0.9, oz: 0.35, turn: 2 },
          { kind: 'stool', w: 0.42, d: 0.42, h: 0.75, solid: false, tint: 0x8a2a24, ox: 0, oz: 0.35, turn: 2 },
          { kind: 'stool', w: 0.42, d: 0.42, h: 0.75, solid: false, tint: 0x8a2a24, ox: 0.9, oz: 0.35, turn: 2 },
        ] });
        for (let i = 0; i < 2; i++) out.push(one({ kind: 'luggage-cart', w: 0.7, d: 1.1, h: 1.8, solid: false, tint: 0xc9a74a }, false));
      } else if (tenant === 'corporate') {
        out.push(one({ kind: 'plant-wall', w: Math.min(5, roomW * 0.4), d: 0.25, h: 3.0, solid: false, tint: 0x3f6b33 }, true));
        out.push(one({ kind: 'turnstile', w: 3.6, d: 0.6, h: 1.0, solid: false, tint: 0xb8bec2 }, false));
      } else {
        out.push(one({ kind: 'mailbox-wall', w: 2.2, d: 0.35, h: 1.9, solid: true, tint: 0xa9a28f }, true));
        out.push(one({ kind: 'bike-rack', w: 2.0, d: 0.6, h: 1.0, solid: false, tint: 0x5f6b73 }, false));
        out.push(one({ kind: 'parcels', w: 1.0, d: 0.6, h: 0.6, solid: false, tint: 0xb89b6e }, false));
      }
      // A big lobby gets more of everything (about one seating group per 110 m²).
      for (let i = 0; i < Math.max(2, Math.round(area / 110)); i++) {
        out.push({ w: 2.4, d: 3.2, free: true, spread: true, items: [
          { kind: 'sofa', w: 2.1, d: 0.9, h: 0.8, solid: true, tint: fabric, ox: 0, oz: -1.15 },
          { kind: 'coffee-table', w: 1.2, d: 0.6, h: 0.4, solid: true, tint: wood, ox: 0, oz: 0, hit: { d: 1.4, oz: 0 } },
          { kind: 'sofa', w: 2.1, d: 0.9, h: 0.8, solid: true, tint: fabric, ox: 0, oz: 1.15, turn: 2 },
        ] });
      }
      for (let i = 0; i < 2; i++) out.push(one({ kind: 'armchair', w: 0.9, d: 0.85, h: 0.85, solid: true, tint: pick(rng, FABRIC) }, false));
      for (let i = 0; i < 2 + Math.round(area / 90); i++) out.push(one({ kind: 'plant', w: 0.6, d: 0.6, h: 1.6, solid: false, tint: 0x4f7a3c }, false));
      return out;
    }
    case 'living': {
      const out: Group[] = [
        // A sofa with a coffee table in front of it.
        { w: 2.2, d: 2.0, items: [
          { kind: 'sofa', w: 2.1, d: 0.9, h: 0.85, solid: true, tint: fabric, ox: 0, oz: -0.55 },
          { kind: 'coffee-table', w: 1.1, d: 0.6, h: 0.42, solid: true, tint: wood, ox: 0, oz: 0.65, hit: { d: 1.05, oz: -0.225 } },
        ] },
        one({ kind: 'tv', w: 1.7, d: 0.45, h: 0.55, solid: true, tint: wood }, false),
      ];
      if (!small) out.push(one({ kind: 'armchair', w: 0.9, d: 0.85, h: 0.85, solid: true, tint: pick(rng, FABRIC) }, false));
      out.push(one({ kind: 'plant', w: 0.5, d: 0.5, h: 1.4, solid: false, tint: 0x4f7a3c }, false));
      out.push(one({ kind: 'shelf', w: 1.2, d: 0.35, h: 1.9, solid: true, tint: wood }, true));
      return out;
    }
    case 'kitchen': {
      const run = Math.min(3.0, Math.max(roomW, roomD) - 1.6);
      const out: Group[] = [
        one({ kind: 'kitchen', w: Math.max(1.6, run), d: 0.62, h: 0.92, solid: true, tint: paint }, false),
        one({ kind: 'fridge', w: 0.75, d: 0.7, h: 1.85, solid: true, tint: 0xe8e8e6 }, true),
      ];
      if (!small) {
        out.push({ w: 2.4, d: 1.9, free: true, items: [
          { kind: 'dining', w: 1.6, d: 0.9, h: 0.75, solid: true, tint: wood, ox: 0, oz: 0 },
          { kind: 'chair', w: 0.45, d: 0.45, h: 0.9, solid: false, tint: wood, ox: -0.4, oz: -0.7 },
          { kind: 'chair', w: 0.45, d: 0.45, h: 0.9, solid: false, tint: wood, ox: 0.4, oz: -0.7 },
          { kind: 'chair', w: 0.45, d: 0.45, h: 0.9, solid: false, tint: wood, ox: -0.4, oz: 0.7, turn: 2 },
          { kind: 'chair', w: 0.45, d: 0.45, h: 0.9, solid: false, tint: wood, ox: 0.4, oz: 0.7, turn: 2 },
        ] });
      }
      return out;
    }
    case 'bedroom': {
      const bed = pick(rng, [0xe9e4da, 0xc9d6df, 0xd9c7b8]);
      return [
        // The bed with its head to the wall and a nightstand either side.
        { w: 2.6, d: 2.1, items: [
          { kind: 'bed', w: 1.6, d: 2.05, h: 0.6, solid: true, tint: bed, ox: 0, oz: 0 },
          { kind: 'nightstand', w: 0.45, d: 0.4, h: 0.55, solid: true, tint: wood, ox: -1.08, oz: -0.8 },
          { kind: 'nightstand', w: 0.45, d: 0.4, h: 0.55, solid: true, tint: wood, ox: 1.08, oz: -0.8 },
        ] },
        one({ kind: 'wardrobe', w: 1.2, d: 0.6, h: 2.0, solid: true, tint: wood }, true),
        one({ kind: 'rug', w: 1.6, d: 1.1, h: 0.01, solid: false, tint: fabric }, false),
      ];
    }
    case 'open-office': {
      // An open-plan floor: desk pods spread across the room in the company's style, storage and plants on the walls.
      const company = flavour.company ?? 'bank';
      const deskWood = company === 'law' || company === 'bank' ? 0x4a2f20 : company === 'startup' ? 0xe9e6dc : 0x9aa3a8;
      const out: Group[] = [];
      const pods = Math.max(2, Math.round((roomW * roomD) / 26));
      for (let i = 0; i < pods; i++) {
        if (company === 'call-centre') out.push({ w: 3.2, d: 1.7, free: true, spread: true, items: [
          { kind: 'cubicle', w: 1.6, d: 1.6, h: 1.3, solid: true, tint: 0x6a7480, ox: -0.8, oz: 0 },
          { kind: 'cubicle', w: 1.6, d: 1.6, h: 1.3, solid: true, tint: 0x6a7480, ox: 0.8, oz: 0 },
        ] });
        else out.push({ w: 3.0, d: 2.6, free: true, spread: true, items: [
          { kind: 'desk', w: 1.4, d: 0.7, h: 0.75, solid: true, tint: deskWood, ox: -0.72, oz: -0.36, turn: 2 },
          { kind: 'desk', w: 1.4, d: 0.7, h: 0.75, solid: true, tint: deskWood, ox: 0.72, oz: -0.36, turn: 2 },
          { kind: 'desk', w: 1.4, d: 0.7, h: 0.75, solid: true, tint: deskWood, ox: -0.72, oz: 0.36 },
          { kind: 'desk', w: 1.4, d: 0.7, h: 0.75, solid: true, tint: deskWood, ox: 0.72, oz: 0.36 },
          { kind: 'office-chair', w: 0.5, d: 0.5, h: 0.95, solid: false, tint: 0x2c2f33, ox: -0.72, oz: -1.05 },
          { kind: 'office-chair', w: 0.5, d: 0.5, h: 0.95, solid: false, tint: 0x2c2f33, ox: 0.72, oz: -1.05 },
          { kind: 'office-chair', w: 0.5, d: 0.5, h: 0.95, solid: false, tint: 0x2c2f33, ox: -0.72, oz: 1.05, turn: 2 },
          { kind: 'office-chair', w: 0.5, d: 0.5, h: 0.95, solid: false, tint: 0x2c2f33, ox: 0.72, oz: 1.05, turn: 2 },
        ] });
      }
      for (let i = 0; i < 3; i++) out.push(one({ kind: 'filing', w: 0.5, d: 0.6, h: 1.3, solid: true, tint: 0x8d969c }, true));
      if (company === 'startup') for (let i = 0; i < 3; i++) out.push(one({ kind: 'beanbag', w: 0.9, d: 0.9, h: 0.6, solid: false, tint: pick(rng, [0xd94f3d, 0xf2c14e, 0x3d7dd9]) }, false));
      for (let i = 0; i < 3; i++) out.push(one({ kind: 'plant', w: 0.6, d: 0.6, h: 1.6, solid: false, tint: 0x4f7a3c }, false));
      return out;
    }
    case 'boardroom':
      return [
        { w: 4.6, d: 1.6, free: true, items: [{ kind: 'boardroom-table', w: 4.2, d: 1.0, h: 0.76, solid: true, tint: 0x3a2618, ox: 0, oz: 0 }] },
        one({ kind: 'wall-tv', w: 1.8, d: 0.12, h: 1.05, solid: false, tint: 0x1d1e20 }, false),
        one({ kind: 'shelf', w: 1.4, d: 0.4, h: 1.9, solid: true, tint: 0x3a2618 }, true),
        one({ kind: 'plant', w: 0.6, d: 0.6, h: 1.6, solid: false, tint: 0x4f7a3c }, false),
      ];
    case 'office': {
      const company = flavour.company;
      const desk = company === 'law' || company === 'bank' ? 0x4a2f20 : company === 'startup' ? 0xe9e6dc : wood;
      if (company === 'call-centre') return [
        one({ kind: 'cubicle', w: 1.6, d: 1.6, h: 1.3, solid: true, tint: 0x6a7480 }, false),
        one({ kind: 'cubicle', w: 1.6, d: 1.6, h: 1.3, solid: true, tint: 0x6a7480 }, false),
        one({ kind: 'cubicle', w: 1.6, d: 1.6, h: 1.3, solid: true, tint: 0x6a7480 }, false),
        one({ kind: 'filing', w: 0.5, d: 0.6, h: 1.3, solid: true, tint: 0x8d969c }, true),
      ];
      // A desk each for the people the room holds (about one per 9 m2), a meeting table in a big room, storage.
      const area = roomW * roomD;
      const desks = Math.max(2, Math.min(6, Math.round(area / 9)));
      const out: Group[] = [];
      for (let i = 0; i < desks; i++) out.push({ w: 1.4, d: 1.3, items: [
        { kind: 'desk', w: 1.4, d: 0.7, h: 0.75, solid: true, tint: desk, ox: 0, oz: -0.3 },
        { kind: 'office-chair', w: 0.5, d: 0.5, h: 0.95, solid: false, tint: 0x2c2f33, ox: 0, oz: 0.35, turn: 2 },
      ] });
      if (area > 22) out.push({ w: 2.8, d: 2.2, free: true, items: [
        { kind: 'dining', w: 1.8, d: 0.9, h: 0.75, solid: true, tint: desk, ox: 0, oz: 0 },
        { kind: 'office-chair', w: 0.5, d: 0.5, h: 0.95, solid: false, tint: 0x2c2f33, ox: -0.45, oz: -0.8 },
        { kind: 'office-chair', w: 0.5, d: 0.5, h: 0.95, solid: false, tint: 0x2c2f33, ox: 0.45, oz: -0.8 },
        { kind: 'office-chair', w: 0.5, d: 0.5, h: 0.95, solid: false, tint: 0x2c2f33, ox: -0.45, oz: 0.8, turn: 2 },
        { kind: 'office-chair', w: 0.5, d: 0.5, h: 0.95, solid: false, tint: 0x2c2f33, ox: 0.45, oz: 0.8, turn: 2 },
      ] });
      if (company !== 'law' && company !== 'bank') out.push(one({ kind: 'shelf', w: 1.2, d: 0.35, h: 1.9, solid: true, tint: 0xd8d2c2 }, true));
      if (company === 'law' || company === 'bank') out.push(one({ kind: 'shelf', w: 1.2, d: 0.35, h: 1.9, solid: true, tint: 0x3a2618 }, true));
      if (company === 'startup') out.push(one({ kind: 'beanbag', w: 0.9, d: 0.9, h: 0.6, solid: false, tint: pick(rng, [0xd94f3d, 0xf2c14e, 0x3d7dd9]) }, false));
      out.push(one({ kind: 'filing', w: 0.5, d: 0.6, h: 1.3, solid: true, tint: 0x8d969c }, true));
      out.push(one({ kind: 'plant', w: 0.5, d: 0.5, h: 1.3, solid: false, tint: 0x4f7a3c }, false));
      return out;
    }
  }
}

/**
 * A household's own furniture for a room (venues.ts HOUSEHOLDS), or null to furnish it as usual in the household's
 * palette. Packed against the walls like any room, so the planner's rules (doors clear, tall pieces on partitions) hold.
 */
function householdGroups(home: Household, use: RoomUse, room: PlanRect, rng: { next(): number }, fabric: number, wood: number): Group[] | null {
  const roomW = room.x1 - room.x0;
  const roomD = room.z1 - room.z0;
  const sofa = (tint: number): Group => ({ w: 2.2, d: 2.0, items: [
    { kind: 'sofa', w: 2.1, d: 0.9, h: 0.85, solid: true, tint, ox: 0, oz: -0.55 },
    { kind: 'coffee-table', w: 1.1, d: 0.6, h: 0.42, solid: true, tint: wood, ox: 0, oz: 0.65, hit: { d: 1.05, oz: -0.225 } },
  ] });
  const tv = one({ kind: 'tv', w: 1.7, d: 0.45, h: 0.55, solid: true, tint: wood }, false);
  const board = (tint: number): Group => one({ kind: 'surfboard', w: 2.0, d: 0.08, h: 0.52, solid: false, tint }, false);
  switch (home.kind) {
    case 'modern':
    case 'retro':
      // Furnished as usual, in the style's palette.
      return null;
    case 'beach-family':
      if (use === 'living') return [sofa(fabric), tv, one({ kind: 'toys', w: 1.4, d: 1.0, h: 0.3, solid: false, tint: 0xf2c14e }, false), board(0x3d7dd9), one({ kind: 'plant', w: 0.5, d: 0.5, h: 1.4, solid: false, tint: 0x4f7a3c }, false), one({ kind: 'rug', w: 1.8, d: 1.3, h: 0.01, solid: false, tint: 0x9fd0d6 }, false)];
      if (use === 'bedroom') return [
        one({ kind: 'bunk-bed', w: 1.05, d: 2.05, h: 1.65, solid: true, tint: 0x3d7dd9 }, true),
        one({ kind: 'bunk-bed', w: 1.05, d: 2.05, h: 1.65, solid: true, tint: 0xe58a3a }, true),
        one({ kind: 'toys', w: 1.2, d: 0.9, h: 0.3, solid: false, tint: 0x5aa65a }, false),
        one({ kind: 'wardrobe', w: 1.0, d: 0.6, h: 1.8, solid: true, tint: wood }, true),
        one({ kind: 'rug', w: 1.4, d: 1.0, h: 0.01, solid: false, tint: 0xf2c14e }, false),
      ];
      return null;
    case 'retirees':
      if (use === 'living') return [
        sofa(fabric),
        one({ kind: 'armchair', w: 0.9, d: 0.85, h: 0.85, solid: true, tint: pick(rng, home.fabric) }, false),
        one({ kind: 'armchair', w: 0.9, d: 0.85, h: 0.85, solid: true, tint: pick(rng, home.fabric) }, false),
        one({ kind: 'shelf', w: 1.2, d: 0.35, h: 1.9, solid: true, tint: wood }, true),
        one({ kind: 'shelf', w: 1.2, d: 0.35, h: 1.9, solid: true, tint: wood }, true),
        tv,
        one({ kind: 'plant', w: 0.5, d: 0.5, h: 1.4, solid: false, tint: 0x4f7a3c }, false),
        one({ kind: 'rug', w: 2.0, d: 1.4, h: 0.01, solid: false, tint: 0x8a3a3a }, false),
      ];
      if (use === 'bedroom') return [
        // Twin beds with a nightstand between them.
        { w: 2.6, d: 2.1, items: [
          { kind: 'bed', w: 0.95, d: 2.05, h: 0.6, solid: true, tint: fabric, ox: -0.8, oz: 0 },
          { kind: 'nightstand', w: 0.45, d: 0.4, h: 0.55, solid: true, tint: wood, ox: 0, oz: -0.8 },
          { kind: 'bed', w: 0.95, d: 2.05, h: 0.6, solid: true, tint: fabric, ox: 0.8, oz: 0 },
        ] },
        one({ kind: 'wardrobe', w: 1.2, d: 0.6, h: 2.0, solid: true, tint: wood }, true),
        one({ kind: 'armchair', w: 0.9, d: 0.85, h: 0.85, solid: true, tint: pick(rng, home.fabric) }, false),
        one({ kind: 'rug', w: 1.6, d: 1.1, h: 0.01, solid: false, tint: 0xc9b79a }, false),
      ];
      return null;
    case 'surfers':
      if (use === 'living') return [
        sofa(fabric),
        tv,
        one({ kind: 'beanbag', w: 0.9, d: 0.9, h: 0.6, solid: false, tint: 0xd94f3d }, false),
        one({ kind: 'beanbag', w: 0.9, d: 0.9, h: 0.6, solid: false, tint: 0x2f5d6e }, false),
        board(0xe07a2f),
        board(0xf0efe9),
        board(0x5fb3ad),
        one({ kind: 'drums', w: 0.6, d: 0.6, h: 0.5, solid: true, tint: 0x3d7dd9 }, false),
      ];
      if (use === 'bedroom') return [
        // A mattress on the floor, a board or two, clothes in a heap (a low rug).
        one({ kind: 'bed', w: 1.4, d: 2.0, h: 0.42, solid: true, tint: fabric }, false),
        board(rng.next() < 0.5 ? 0xe9e4d6 : 0xf2c14e),
        board(0x3d7dd9),
        one({ kind: 'shelf', w: 1.0, d: 0.35, h: 1.4, solid: true, tint: wood }, true),
        one({ kind: 'rug', w: 1.2, d: 0.9, h: 0.01, solid: false, tint: pick(rng, home.fabric) }, false),
      ];
      return null;
    case 'grow-house':
      if (use === 'living') return [
        one({ kind: 'sofa', w: 2.1, d: 0.9, h: 0.85, solid: true, tint: fabric }, false),
        tv,
        one({ kind: 'pallet', w: 1.2, d: 1.0, h: 0.6, solid: true, tint: 0x6e6a62 }, false),
      ];
      if (use === 'bedroom') {
        // Tents wall to wall, each under its lamp, with a walkway down the middle.
        const out: Group[] = [];
        const n = Math.max(2, Math.min(4, Math.floor((roomW * roomD) / 6)));
        for (let i = 0; i < n; i++) out.push(one({ kind: 'grow-tent', w: 1.2, d: 1.2, h: 2.0, solid: true, tint: 0x2a2b2d }, true));
        out.push(one({ kind: 'drums', w: 1.3, d: 0.65, h: 0.9, solid: true, tint: 0x2f5d8a }, false));
        return out;
      }
      return null;
  }
}

const overlaps = (a: PlanRect, b: PlanRect, margin = 0): boolean => a.x0 < b.x1 + margin && b.x0 < a.x1 + margin && a.z0 < b.z1 + margin && b.z0 < a.z1 + margin;
/** Whether any of `taken` overlaps the box (x0..x1, z0..z1) by `overlaps`' test: a plain loop, no rect or closure made. */
function hitsAny(taken: readonly PlanRect[], x0: number, x1: number, z0: number, z1: number, margin: number): boolean {
  return firstHit(taken, x0, x1, z0, z1, margin) !== undefined;
}
/** The first of `taken` that overlaps the box, if any (`hitsAny` saying which). */
function firstHit(taken: readonly PlanRect[], x0: number, x1: number, z0: number, z1: number, margin: number): PlanRect | undefined {
  for (const t of taken) if (t.x0 < x1 + margin && x0 < t.x1 + margin && t.z0 < z1 + margin && z0 < t.z1 + margin) return t;
  return undefined;
}

/** One wall of a room: where it runs, which way is into the room, and whether it is a partition (or the facade). */
interface Edge {
  /** Start point and direction along the wall, with the room on the left of the direction... */
  ax: number;
  az: number;
  dx: number;
  dz: number;
  length: number;
  /** ...so into the room is (dz, -dx) turned: (-dz, dx). Kept explicit. */
  ix: number;
  iz: number;
  partition: boolean;
}

function edgesOf(r: PlanRect, inner: PlanRect): Edge[] {
  const e = 0.02;
  return [
    // North wall (z0), running +x, into the room is +z.
    { ax: r.x0, az: r.z0, dx: 1, dz: 0, length: r.x1 - r.x0, ix: 0, iz: 1, partition: r.z0 > inner.z0 + e },
    // East wall (x1), running +z, into the room is -x.
    { ax: r.x1, az: r.z0, dx: 0, dz: 1, length: r.z1 - r.z0, ix: -1, iz: 0, partition: r.x1 < inner.x1 - e },
    // South wall (z1), running -x, into the room is -z.
    { ax: r.x1, az: r.z1, dx: -1, dz: 0, length: r.x1 - r.x0, ix: 0, iz: -1, partition: r.z1 < inner.z1 - e },
    // West wall (x0), running -z, into the room is +x.
    { ax: r.x0, az: r.z1, dx: 0, dz: -1, length: r.z1 - r.z0, ix: 1, iz: 0, partition: r.x0 > inner.x0 + e },
  ];
}

/** Places a room's furniture against its walls (and, for free-standing pieces, in rows down the middle), clear of doors. */
function furnish(room: WalkInRoom, floor: number, partitions: WalkInPartition[], doors: Doorway[], inner: PlanRect, rng: { next(): number }, out: Furniture[], blocked: PlanRect[] = [], flavour: Flavour = {}): void {
  const first = out.length;
  // The room inside its partitions' faces.
  const half = PARTITION_THICKNESS / 2;
  const r: PlanRect = {
    x0: room.x0 + (room.x0 > inner.x0 + 0.01 ? half : 0),
    x1: room.x1 - (room.x1 < inner.x1 - 0.01 ? half : 0),
    z0: room.z0 + (room.z0 > inner.z0 + 0.01 ? half : 0),
    z1: room.z1 - (room.z1 < inner.z1 - 0.01 ? half : 0),
  };
  // Keep the floor in front of every doorway clear, 1.3 m in and a little wider than the door.
  const keepOut: PlanRect[] = [];
  const clear = 1.3;
  for (const d of doors) {
    if (room.storey !== 0) continue;
    keepOut.push({ x0: d.x0 - clear, x1: d.x1 + clear, z0: d.z0 - clear, z1: d.z1 + clear });
  }
  for (const p of partitions) {
    if (p.storey !== room.storey || !p.door || p.y0 !== undefined) continue;
    const [a0, a1] = p.door;
    keepOut.push(p.axis === 'x' ? { x0: a0 - 0.3, x1: a1 + 0.3, z0: p.at - clear, z1: p.at + clear } : { x0: p.at - clear, x1: p.at + clear, z0: a0 - 0.3, z1: a1 + 0.3 });
  }
  const taken: PlanRect[] = [...keepOut, ...blocked];
  const edges = edgesOf(r, inner);
  const emit = (g: Group, cx: number, cz: number, yaw: number): void => {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    for (const it of g.items) {
      const ox = it.ox ?? 0;
      const oz = it.oz ?? 0;
      // Local x turns to (cos, -sin), local z to (sin, cos): the usual yaw about +y.
      const x = cx + ox * c + oz * s;
      const z = cz - ox * s + oz * c;
      out.push({ kind: it.kind, x, y: floor, z, yaw: yaw + ((it.turn ?? 0) * Math.PI) / 2, w: it.w, d: it.d, h: it.h, storey: room.storey, solid: it.solid, tint: it.tint, ...(it.hit && { hit: it.hit }) });
    }
  };
  const footprint = (cx: number, cz: number, w: number, d: number, yaw: number): PlanRect => {
    const turned = Math.abs(Math.sin(yaw)) > 0.5;
    const hw = (turned ? d : w) / 2;
    const hd = (turned ? w : d) / 2;
    return { x0: cx - hw, x1: cx + hw, z0: cz - hd, z1: cz + hd };
  };
  const inside = (f: PlanRect): boolean => f.x0 >= r.x0 - 1e-6 && f.x1 <= r.x1 + 1e-6 && f.z0 >= r.z0 - 1e-6 && f.z1 <= r.z1 + 1e-6;
  const start = Math.floor(rng.next() * 4);
  const groups = groupsFor(room.use, r, rng, flavour);
  // Rugs go in the middle, under everything else.
  for (const g of groups.filter((x) => x.items[0]!.kind === 'rug')) {
    const cx = (r.x0 + r.x1) / 2;
    const cz = (r.z0 + r.z1) / 2;
    const yaw = r.x1 - r.x0 >= r.z1 - r.z0 ? 0 : Math.PI / 2;
    const it = g.items[0]!;
    if (blocked.some((t) => overlaps(t, footprint(cx, cz, it.w, it.d, yaw)))) continue;
    emit(g, cx, cz, yaw);
  }
  // A shop reads as a shop, not a glass box: stock racks up to the window heads along its back wall (the outside wall
  // opposite its street doors), so you can't look straight through the building to the street behind. Street-facing
  // windows stay clear, so a shot-out front can be climbed through.
  if (room.use === 'shop' && room.storey === 0) {
    const edgeStrip = (e: Edge): PlanRect => footprint(e.ax + (e.dx * e.length) / 2 + e.ix * 0.2, e.az + (e.dz * e.length) / 2 + e.iz * 0.2, Math.abs(e.dx) * e.length + 0.4, Math.abs(e.dz) * e.length + 0.4, 0);
    const front = edges.find((e) => !e.partition && doors.some((d) => overlaps(d, edgeStrip(e), 0.3)));
    const back = front && edges.find((e) => !e.partition && e.ix === -front.ix && e.iz === -front.iz && !doors.some((d) => overlaps(d, edgeStrip(e), 0.3)));
    if (back) {
      const e = back;
      const w = 1.8;
      const yaw = Math.atan2(e.ix, e.iz);
      for (let a = 0.05 + w / 2; a <= e.length - w / 2 - 0.05 + 1e-6; a += w) {
        const cx = e.ax + e.dx * a + e.ix * (0.45 / 2 + 0.03);
        const cz = e.az + e.dz * a + e.iz * (0.45 / 2 + 0.03);
        const f = footprint(cx, cz, w, 0.45, yaw);
        if (!inside(f) || hitsAny(taken, f.x0, f.x1, f.z0, f.z1, 0.05)) continue;
        taken.push(f);
        emit({ w, d: 0.45, items: [{ kind: 'shelf', w, d: 0.45, h: STOCK_RACK_HEIGHT, solid: true, tint: 0xd8dde0, ox: 0, oz: 0 }] }, cx, cz, yaw);
      }
    }
  }
  // Against the walls: tall pieces on partitions first, then everything else wherever it fits.
  const turnedEdges = edges.map((_, i) => edges[(i + start) % 4]!);
  const byPartition = (tall: boolean) => [...turnedEdges].sort((a, b) => Number(b.partition === tall) - Number(a.partition === tall));
  const tallOrder = byPartition(true);
  const lowOrder = byPartition(false);
  const anyPartition = edges.some((x) => x.partition);
  for (const g of groups.filter((x) => !x.free && x.items[0]!.kind !== 'rug')) {
    const order = g.tall ? tallOrder : lowOrder;
    let placed = false;
    for (const e of order) {
      if (placed) break;
      if (g.tall && !e.partition && anyPartition) continue;
      // Its back to the wall: local +z (its front) points into the room.
      const yaw = Math.atan2(e.ix, e.iz);
      // `footprint`'s box, worked out in place: a rect is made only for the spot it takes.
      const turned = Math.abs(Math.sin(yaw)) > 0.5;
      const hw = (turned ? g.d : g.w) / 2;
      const hd = (turned ? g.w : g.d) / 2;
      // The rect that stopped the last spot usually stops the next one too (0.3 m on): try it before the rest.
      let last: PlanRect | undefined;
      for (let a = 0.05 + g.w / 2; a <= e.length - g.w / 2 - 0.05 + 1e-6; a += 0.3) {
        const cx = e.ax + e.dx * a + e.ix * (g.d / 2 + 0.03);
        const cz = e.az + e.dz * a + e.iz * (g.d / 2 + 0.03);
        const x0 = cx - hw;
        const x1 = cx + hw;
        const z0 = cz - hd;
        const z1 = cz + hd;
        if (!(x0 >= r.x0 - 1e-6 && x1 <= r.x1 + 1e-6 && z0 >= r.z0 - 1e-6 && z1 <= r.z1 + 1e-6)) continue;
        if (last && last.x0 < x1 + 0.05 && x0 < last.x1 + 0.05 && last.z0 < z1 + 0.05 && z0 < last.z1 + 0.05) continue;
        last = firstHit(taken, x0, x1, z0, z1, 0.05);
        if (last) continue;
        taken.push({ x0, x1, z0, z1 });
        emit(g, cx, cz, yaw);
        placed = true;
        break;
      }
    }
  }
  // Free-standing pieces: rows along the room's long axis, 1.4 m aisles either side.
  const free = groups.filter((x) => x.free);
  if (free.length) {
    const alongX = r.x1 - r.x0 >= r.z1 - r.z0;
    const yaw = alongX ? 0 : Math.PI / 2;
    const [a0, a1] = alongX ? [r.x0, r.x1] : [r.z0, r.z1];
    const [c0, c1] = alongX ? [r.z0, r.z1] : [r.x0, r.x1];
    const aisle = 1.4;
    const unit = free[0]!;
    if (unit.spread) {
      // Spread out in one row across the middle of the room, a walk's width between them (a lobby's seating).
      const step = unit.w + 2.2;
      const n = free.length;
      const c = (c0 + c1) / 2;
      for (let i = 0; i < n; i++) {
        const a = (a0 + a1) / 2 + (i - (n - 1) / 2) * step;
        const g = free[0]!;
        const [cx, cz] = alongX ? [a, c] : [c, a];
        const f = footprint(cx, cz, g.w, g.d, yaw);
        if (!inside(f) || hitsAny(taken, f.x0, f.x1, f.z0, f.z1, 0.05)) break;
        taken.push(f);
        emit(g, cx, cz, yaw);
        free.shift();
      }
    }
    for (let c = c0 + 0.6 + aisle + unit.d / 2; c <= c1 - 0.6 - aisle - unit.d / 2 + 1e-6 && free.length; c += unit.d + aisle) {
      for (let a = a0 + aisle + unit.w / 2; a <= a1 - aisle - unit.w / 2 + 1e-6 && free.length; a += unit.w + 0.1) {
        const g = free[0]!;
        const [cx, cz] = alongX ? [a, c] : [c, a];
        const f = footprint(cx, cz, g.w, g.d, yaw);
        if (!inside(f) || hitsAny(taken, f.x0, f.x1, f.z0, f.z1, 0.05)) continue;
        taken.push(f);
        emit(g, cx, cz, yaw);
        free.shift();
      }
    }
    // A kitchen too narrow for the rows' wide aisles (most flats' are 5 to 6 m) still gets its table: wherever it fits
    // nearest the middle, 0.6 m of floor round the chairs and clear of the counters, doors and stairs.
    const table = free[0];
    if (table && table.items[0]!.kind === 'dining') {
      // Failing that, a small square table for two.
      const it = table.items[0]!;
      const chair = table.items[1]!;
      const pair: Group = { w: 0.9, d: 1.75, free: true, items: [
        { ...it, w: 0.8, d: 0.8 },
        { ...chair, ox: 0, oz: -0.6 },
        { ...chair, ox: 0, oz: 0.6, turn: 2 },
      ] };
      const mx = (r.x0 + r.x1) / 2;
      const mz = (r.z0 + r.z1) / 2;
      // Only what stands in or against this room can block it (the storey's other rooms' pieces can't), and a half-metre
      // grid is plenty: this runs for every kitchen when a room's world is built.
      const near = taken.filter((t) => overlaps(t, r, 0.6));
      for (const g of [table, pair]) {
        let best: [number, number, number, number] | null = null;
        for (const yaw of [0, Math.PI / 2]) {
          const f0 = footprint(0, 0, g.w, g.d, yaw);
          // Out from the middle in half-metre steps.
          const [lx, hx, lz, hz] = [r.x0 + 0.6 - f0.x0, r.x1 - 0.6 - f0.x1, r.z0 + 0.6 - f0.z0, r.z1 - 0.6 - f0.z1];
          for (let i = -Math.ceil((mx - lx) / 0.5); mx + i * 0.5 <= hx + 1e-6; i++) {
            const cx = mx + i * 0.5;
            if (cx < lx - 1e-6) continue;
            for (let j = -Math.ceil((mz - lz) / 0.5); mz + j * 0.5 <= hz + 1e-6; j++) {
              const cz = mz + j * 0.5;
              if (cz < lz - 1e-6) continue;
              const dist = (cx - mx) ** 2 + (cz - mz) ** 2;
              if (best && dist >= best[3] - 1e-9) continue;
              const f = footprint(cx, cz, g.w, g.d, yaw);
              if (near.some((t) => overlaps(t, f, 0.6))) continue;
              best = [cx, cz, yaw, dist];
            }
          }
        }
        if (!best) continue;
        taken.push(footprint(best[0], best[1], g.w, g.d, best[2]));
        emit(g, best[0], best[1], best[2]);
        free.shift();
        break;
      }
    }
  }
  if (ART_ROOMS.has(room.use)) hangArt(room, floor, r, partitions, edges, out, first);
}

/**
 * The ceiling light of a furnished room: fluorescent strips down an office (two in a big one), a round flush light in
 * the middle of a home's room. Hung from the ceiling (destruction.ts furnitureHold: it goes with the slab over it), and
 * never over the stairwell's opening.
 */
function lightRoom(room: WalkInRoom, ceiling: number, blocked: readonly PlanRect[], out: Furniture[]): void {
  if (room.use === 'shop' || room.use === 'stock' || room.use === 'workshop' || room.use === 'lobby') return;
  const office = room.use === 'office' || room.use === 'open-office' || room.use === 'boardroom';
  const w = room.x1 - room.x0;
  const d = room.z1 - room.z0;
  const alongX = w >= d;
  const n = office && Math.max(w, d) > 7 ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const x = alongX ? room.x0 + w * t : (room.x0 + room.x1) / 2;
    const z = alongX ? (room.z0 + room.z1) / 2 : room.z0 + d * t;
    const [lw, ld, lh] = office ? [1.2, 0.3, 0.06] : [0.42, 0.42, 0.12];
    const r: PlanRect = { x0: x - lw / 2, x1: x + lw / 2, z0: z - ld / 2, z1: z + ld / 2 };
    if (blocked.some((b) => overlaps(b, r))) continue;
    out.push({ kind: office ? 'ceiling-light' : 'flush-light', x, y: ceiling - lh - 0.01, z, yaw: alongX ? 0 : Math.PI / 2, w: lw, d: ld, h: lh, storey: room.storey, solid: false, tint: 0xfffbf0 });
  }
}

/** Rooms that get pictures on their partitions. */
/** Rooms whose first hung piece is a whiteboard. */
const BOARD_ROOMS = new Set<RoomUse>(['office', 'open-office', 'boardroom']);
const ART_ROOMS = new Set<RoomUse>(['living', 'bedroom', 'office', 'lobby', 'boardroom', 'open-office']);
/** A picture's bottom edge over the floor. */
const ART_SILL = 1.3;
/** Coastal prints: teal, sand, coral, navy, sage, terracotta (the canvas's main colour; the client paints the rest). */
const ART_TINTS = [0x2f7f8a, 0xd9c49a, 0xe0735a, 0x24405e, 0x8fa88a, 0xb8603e, 0xe8dcc4];

/**
 * Up to two framed pictures in a room, each in the middle (or a third) of a partition wall run that has no doorway in
 * the way and nothing standing in front of it taller than the picture's bottom edge. Hung pieces go with the wall behind
 * them (destruction.ts furnitureHold). Drawn with their own deterministic pick (the room's corner), so the rest of the
 * plan's random draws are untouched.
 */
function hangArt(room: WalkInRoom, floor: number, r: PlanRect, partitions: WalkInPartition[], edges: Edge[], out: Furniture[], first: number): void {
  let seed = (Math.round(room.x0 * 10) * 73856093) ^ (Math.round(room.z0 * 10) * 19349663) ^ (room.storey * 83492791);
  const next = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 0) / 4294967296;
  };
  const mine = out.slice(first);
  // The height a piece's top reaches over the floor (a TV's screen and a desk's monitor stand on them; beds have headboards).
  const top = (f: Furniture): number => (f.kind === 'tv' ? f.h + 0.8 : f.kind === 'desk' ? f.h + 0.5 : f.kind === 'bed' || f.kind === 'bunk-bed' ? 2 : f.h);
  let hung = 0;
  for (const e of edges) {
    if (hung >= 2) break;
    if (!e.partition || e.length < 1.8) continue;
    const alongX = Math.abs(e.dx) > 0.5;
    const line = alongX ? e.az : e.ax;
    // The partition panels along this run and their doorways, as distances along the edge: a picture hangs on one panel.
    const gaps: [number, number][] = [];
    const panels: [number, number][] = [];
    const start = alongX ? e.ax : e.az;
    const dir = alongX ? e.dx : e.dz;
    const span = (u: number, v: number): [number, number] => [Math.min((u - start) * dir, (v - start) * dir), Math.max((u - start) * dir, (v - start) * dir)];
    for (const p of partitions) {
      if (p.storey !== room.storey || p.y0 !== undefined || (p.axis === 'x') !== alongX || Math.abs(p.at - line) > PARTITION_THICKNESS) continue;
      panels.push(span(p.from, p.to));
      if (p.door) gaps.push(span(p.door[0], p.door[1]));
    }
    // An office's first piece is a whiteboard, lower and wider than a picture.
    const board = hung === 0 && BOARD_ROOMS.has(room.use);
    const w = board ? Math.min(1.8, e.length * 0.45) : Math.min(1.3, Math.max(0.6, e.length * 0.35)) * (0.8 + next() * 0.25);
    const h = board ? 0.9 : Math.min(0.95, w * (0.62 + next() * 0.2));
    const sill = board ? 1.0 : ART_SILL;
    for (const t of [0.5, 0.33, 0.67]) {
      const a = e.length * t;
      if (a - w / 2 < 0.3 || a + w / 2 > e.length - 0.3) continue;
      if (gaps.some(([g0, g1]) => a + w / 2 > g0 - 0.25 && a - w / 2 < g1 + 0.25)) continue;
      if (!panels.some(([p0, p1]) => a - w / 2 > p0 + 0.15 && a + w / 2 < p1 - 0.15)) continue;
      const cx = e.ax + e.dx * a;
      const cz = e.az + e.dz * a;
      // The wall strip in front of the picture, 0.7 m deep.
      const strip: PlanRect = {
        x0: Math.min(cx - (Math.abs(e.dx) * w) / 2, cx + e.ix * 0.7), x1: Math.max(cx + (Math.abs(e.dx) * w) / 2, cx + e.ix * 0.7),
        z0: Math.min(cz - (Math.abs(e.dz) * w) / 2, cz + e.iz * 0.7), z1: Math.max(cz + (Math.abs(e.dz) * w) / 2, cz + e.iz * 0.7),
      };
      if (mine.some((f) => top(f) > sill - 0.05 && overlaps(strip, plan2dOf(f)))) continue;
      if (cx < r.x0 - 0.01 || cx > r.x1 + 0.01 || cz < r.z0 - 0.01 || cz > r.z1 + 0.01) continue;
      const d = 0.04;
      out.push({ kind: board ? 'whiteboard' : 'wall-art', x: cx + e.ix * (d / 2 + 0.005), y: floor + sill, z: cz + e.iz * (d / 2 + 0.005), yaw: Math.atan2(e.ix, e.iz), w, d, h, storey: room.storey, solid: false, tint: ART_TINTS[Math.floor(next() * ART_TINTS.length)]! });
      hung++;
      break;
    }
  }
}

/** The floor just inside each of the kit's balcony doors (`wall-balcony`), by storey: 1.4 m in, a little wider than the door. */
function balconyDoors(b: Footprint, layout: BlockLayout, lv: readonly { floor: number }[]): Map<number, PlanRect[]> {
  const out = new Map<number, PlanRect[]>();
  if (!b.destructible) return out;
  for (const p of plannedPieces(b, layout)) {
    if (p.piece !== 'wall-balcony') continue;
    const storey = lv.findIndex((l) => Math.abs(l.floor - p.y) < 0.6);
    if (storey < 0) continue;
    const [c, s] = [Math.cos(p.yaw), Math.sin(p.yaw)];
    const world = (x: number, z: number): [number, number] => [p.x + x * p.sx * c + z * s, p.z - x * p.sx * s + z * c];
    const [ax, az] = world(0.4, 0);
    const [bx, bz] = world(2.6, -1.4);
    (out.get(storey) ?? out.set(storey, []).get(storey)!).push({ x0: Math.min(ax, bx), x1: Math.max(ax, bx), z0: Math.min(az, bz), z1: Math.max(az, bz) });
  }
  return out;
}

/** A piece's plan footprint (quarter turns). */
function plan2dOf(f: Furniture): PlanRect {
  const turned = Math.abs(Math.sin(f.yaw)) > 0.5;
  const hw = (turned ? f.d : f.w) / 2;
  const hd = (turned ? f.w : f.d) / 2;
  return { x0: f.x - hw, x1: f.x + hw, z0: f.z - hd, z1: f.z + hd };
}

/**
 * The storey of a walk-in building someone at (x, y, z) is standing in (y at the feet), as the camera sees it: its
 * ceiling, or under the stairwell's opening in the slab above the ceiling of the storey above, so the camera can rise up the shaft. Null
 * outside every building's walls (or above its roof).
 */
export function walkInRoomAt(plans: readonly WalkInPlan[], x: number, z: number, y: number): { ceiling: number } | null {
  for (const p of plans) {
    const r = p.inner;
    if (x < r.x0 || x > r.x1 || z < r.z0 || z > r.z1) continue;
    for (let i = 0; i < p.levels.length; i++) {
      const l = p.levels[i]!;
      if (y < l.floor - 0.5 || y >= l.ceiling) continue;
      const h = p.stairwell?.hole;
      const up = p.levels[i + 1];
      const inShaft = !!h && x >= h.x0 && x <= h.x1 && z >= h.z0 && z <= h.z1;
      // The top storey's shaft opens into the roof bulkhead.
      const over = up ? up.ceiling : p.stairwell?.roof ? p.stairwell.bulkheadTop : l.ceiling;
      return { ceiling: inShaft ? over : l.ceiling };
    }
    // Inside the roof bulkhead, over the top flight and its landing.
    const w = p.stairwell;
    const roof = p.storeys.roof;
    if (w?.roof && y >= roof - 0.5 && y < w.bulkheadTop && x >= w.shaft.x0 && x <= w.shaft.x1 && z >= w.shaft.z0 && z <= w.shaft.z1) return { ceiling: w.bulkheadTop };
  }
  return null;
}
