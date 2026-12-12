import { balconyFixtures } from './balconies';
import { INNER_DOOR_HEIGHT, facadeRect, PARTITION_THICKNESS, SLAB_THICKNESS, walkInPlan, OUTER_WALL, type Furniture, type PlanRect, type WalkInPlan } from './walk-in';
import type { BlockLayout, Footprint } from './world/block';
import { sides } from './world/kit-plan';
import { HOUSE_TOUCH, houseChunks, houseFixtures, houseLevels } from './estates/house-chunks';
import { HOUSES, housesIn, type House, type HouseId } from './estates/houses';
import { CAFE, CAFE_ROOF_TOP, cafeChunks, cafeFixtures } from './world/lantern-cafe';
import { bankChunks, bankFixtures } from './bank/chunks';
import { BACK_WALL_Z, BANK_BUILDING_ID, BANK_ROOF, GROUND_TOP } from './bank/geometry';
import { storeyFloor, TOPPLE_OFFSET, toppleBlock, toppleField, type Topple, type ToppleDir } from './topple';
import type { PolyFracture, PolyFrame } from './world/miami/poly-fracture';
import type { PolySource } from './world/miami/poly-source';
import { MIAMI_DISTRICT_SLOT_MAX, MIAMI_DISTRICT_SLOTS } from './world/miami/grid';

export type ChunkKind = 'wall' | 'slab' | 'roof' | 'partition';

/** One pre-fractured piece of a destructible building: an axis-aligned box. */
export interface Chunk {
  /** Index into Destruction.chunks; stable for a given layout, so it is the network id. */
  id: number;
  building: string;
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  /** An exterior wall panel, a floor slab tile, a roof tile or an interior partition panel. */
  kind: ChunkKind;
  /** The storey it belongs to (0 is the street floor). A slab tile is the floor of its storey; the roof is the top storey's ceiling. */
  storey: number;
  /**
   * Never falls (a mansion's safe and the wall panel it is set in: the owner's rule is that the safes are
   * indestructible). It holds up what stands on it, like the ground.
   */
  fixed?: true;
  /** Stands on something that never falls (a mansion's static plinth or steps): grounded like one on the ground. */
  footed?: true;
  /**
   * Road vehicles pass it (a tower's street-floor wall panel): they meet the tower's car block instead (`carBlock`), one
   * smooth box as before it had a lobby, so a car scrapes along the facade and never catches a door jamb or breaks a panel.
   */
  carSkip?: true;
  /**
   * A Miami polygon building's piece: the box is turned by this much about +Y (three.js/Rapier convention); x, y, z are
   * its world centre and hx, hy, hz its half extents in its own turn. Absent: axis-aligned.
   */
  yaw?: number;
  /**
   * A Miami polygon building's slab or roof tile that isn't a plain rectangle (a cell a diagonal or curved wall
   * crosses): its exact shape as convex polygons, WORLD [x, z] points, counter-clockwise seen from above
   * (PolyFracture.pieces). Its collider is these extruded by the tile's thickness (physics.ts addChunk), and its view
   * draws them; the box (x, z, hx, hz, yaw) is their bounding box in the building's frame.
   */
  pieces?: readonly (readonly (readonly [number, number])[])[];
}

/** WalkInPartition panels are cut about this wide. */
const PANEL = 2.6;
/** Slab and roof tiles, m. */
const TILE = 3;
/** How close (m) a slab seam may come to the stairwell's opening before it moves onto its edge. */
const SNAP = 0.1;
const TOUCH = 0.05;
/** A mansion's piece holds on this many pieces out sideways from what stands on something (unsupportedHouse). */
const HOUSE_REACH = 1;
/** A mansion's piece bigger than this in plan (m²) needs holding up under three of its quarters (houseReach). */
const HOUSE_HEAVY = 30;
/** A low-rise's wall piece holds on this many pieces out sideways from a wall that stands on something (hangingWalls). */
const WALL_REACH = 1;
/**
 * A blast's reach into a polygon building (`near(..., blast)`): at most this share of the building's shorter side in its
 * own frame, so one HIMARS rocket at the wall of a small building holes it rather than reaching through it (owner's
 * rule: one rocket must not level a building). Never under POLY_BLAST_FLOOR, so the wall piece it hits still breaks.
 */
export const POLY_BLAST_SHARE = 0.35;
export const POLY_BLAST_FLOOR = 0.75;
/** The bulkhead cap's thickness, m. */
export const BULKHEAD_CAP = 0.2;

/**
 * Splits a walk-in building into chunks along its kit grid: an exterior wall panel per facade module per storey (the
 * street floor in two rows, so a doorway leaves a lintel and its jambs), the parapet, a floor slab tile grid under
 * every upper storey, the roof deck, and the partition walls between rooms (cut into panels, a lintel over each
 * doorway). Deterministic: the same footprint always gives the same chunks in the same order.
 */
export function fracture(b: Footprint, firstId: number, layout: BlockLayout, plan: WalkInPlan = walkInPlan(b, layout)): Chunk[] {
  const chunks: Chunk[] = [];
  const add = (kind: ChunkKind, storey: number, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void => {
    if (x1 - x0 < 0.04 || y1 - y0 < 0.04 || z1 - z0 < 0.04) return;
    chunks.push({ id: firstId + chunks.length, building: b.id, x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, hz: (z1 - z0) / 2, kind, storey, ...(plan.tower && kind === 'wall' && y0 < CAR_BLOCK && { carSkip: true as const }) });
  };
  const s = plan.storeys;
  const lv = plan.levels;
  // One row per storey, like the kit's pieces (so its triangles need few cuts); a doorway leaves its jambs and a lintel.
  const rows: { y0: number; y1: number; storey: number; doors: boolean }[] = [{ y0: 0, y1: s.ground, storey: 0, doors: true }];
  for (let f = 0; f < s.floors; f++) rows.push({ y0: s.ground + f * s.floorHeight, y1: s.ground + (f + 1) * s.floorHeight, storey: f + 1, doors: false });
  if (b.h - s.roof > 0.05) rows.push({ y0: s.roof, y1: b.h, storey: s.floors, doors: false });
  const faces = sides(b, layout);
  for (const row of rows) {
    faces.forEach((side, k) => {
      const n = Math.max(1, Math.round(side.length / 3));
      const size = side.length / n;
      // East and west walls fit between the north and south ones.
      const trim = k % 2 === 1;
      for (let i = 0; i < n; i++) {
        const a0 = i * size + (trim && i === 0 ? OUTER_WALL : 0);
        const a1 = (i + 1) * size - (trim && i === n - 1 ? OUTER_WALL : 0);
        const box = (from: number, to: number, y0: number, y1: number): void => {
          const r = facadeRect(side, from, to, OUTER_WALL);
          add('wall', row.storey, r.x0, r.x1, y0, y1, r.z0, r.z1);
        };
        const gaps = row.doors ? plan.doors.filter((d) => d.side === k && d.a1 > a0 && d.a0 < a1) : [];
        let at = a0;
        for (const d of gaps.sort((p, q) => p.a0 - q.a0)) {
          box(at, Math.max(at, d.a0), row.y0, row.y1);
          box(Math.max(a0, d.a0), Math.min(a1, d.a1), d.top, row.y1);
          at = Math.min(a1, d.a1);
        }
        box(at, a1, row.y0, row.y1);
      }
    });
  }
  const { x0, x1, z0, z1 } = plan.inner;
  // Slab and roof tiles on the kit's roof grid (module seams from the footprint's corner), clipped to inside the walls.
  const seams = (lo: number, length: number): number[] => {
    const n = Math.max(1, Math.round(length / TILE));
    return Array.from({ length: n + 1 }, (_, i) => lo + (length * i) / n);
  };
  // A seam within a few centimetres of the stairwell's opening moves onto its edge: otherwise the sliver between them is
  // too thin to be a tile and is dropped, leaving a slot in the floor that the storey below shows through.
  const opening = plan.stairwell?.hole;
  const snap = (cs: number[], e0: number | undefined, e1: number | undefined): number[] => cs.map((c) => (e0 !== undefined && Math.abs(c - e0) < SNAP ? e0 : e1 !== undefined && Math.abs(c - e1) < SNAP ? e1 : c));
  const xs = snap(seams(b.x - b.w / 2, b.w), opening?.x0, opening?.x1);
  const zs = snap(seams(b.z - b.d / 2, b.d), opening?.z0, opening?.z1);
  const tiles = (storey: number, top: number, kind: ChunkKind, hole: PlanRect | null = plan.stairwell?.hole ?? null): void => {
    for (let i = 0; i + 1 < xs.length; i++) {
      for (let k = 0; k + 1 < zs.length; k++) {
        const [tx0, tx1, tz0, tz1] = [Math.max(x0, xs[i]!), Math.min(x1, xs[i + 1]!), Math.max(z0, zs[k]!), Math.min(z1, zs[k + 1]!)];
        const tile = (a: number, b: number, c: number, d: number) => add(kind, storey, a, b, top - SLAB_THICKNESS, top, c, d);
        if (!hole || hole.x0 >= tx1 || hole.x1 <= tx0 || hole.z0 >= tz1 || hole.z1 <= tz0) {
          tile(tx0, tx1, tz0, tz1);
          continue;
        }
        // The stairwell's opening (through the roof deck too, where the stair comes out): what is left of the tile round it, as up to four strips.
        tile(tx0, tx1, tz0, Math.max(tz0, hole.z0));
        tile(tx0, tx1, Math.min(tz1, hole.z1), tz1);
        tile(tx0, Math.max(tx0, hole.x0), Math.max(tz0, hole.z0), Math.min(tz1, hole.z1));
        tile(Math.min(tx1, hole.x1), tx1, Math.max(tz0, hole.z0), Math.min(tz1, hole.z1));
      }
    }
  };
  for (let f = 1; f < lv.length; f++) tiles(f, lv[f]!.floor, 'slab');
  tiles(lv.length - 1, s.roof, 'roof', plan.stairwell?.roof ? plan.stairwell.hole : null);
  const half = PARTITION_THICKNESS / 2;
  for (const p of plan.partitions) {
    const { floor, ceiling } = p.y0 !== undefined ? { floor: p.y0, ceiling: p.y1! } : lv[p.storey]!;
    const panel = (a: number, c: number, y0: number, y1: number): void => {
      if (p.axis === 'x') add('partition', p.storey, a, c, y0, y1, p.at - half, p.at + half);
      else add('partition', p.storey, p.at - half, p.at + half, y0, y1, a, c);
    };
    const run = (a: number, c: number): void => {
      const n = Math.max(1, Math.round((c - a) / PANEL));
      for (let i = 0; i < n; i++) panel(a + ((c - a) * i) / n, a + ((c - a) * (i + 1)) / n, floor, ceiling);
    };
    if (!p.door) run(p.from, p.to);
    else {
      run(p.from, p.door[0]);
      panel(p.door[0], p.door[1], floor + INNER_DOOR_HEIGHT, ceiling);
      run(p.door[1], p.to);
    }
  }
  // The roof bulkhead's cap, over the whole shaft.
  const w = plan.stairwell;
  if (w?.roof) add('partition', s.floors, w.shaft.x0, w.shaft.x1, w.bulkheadTop, w.bulkheadTop + BULKHEAD_CAP, w.shaft.z0, w.shaft.z1);
  return chunks;
}

/** How tall the block a tower's footprint is to road vehicles (carBlock). */
const CAR_BLOCK = 3;

/** A box (centre and half extents) that never falls. */
export interface FixedBox {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  /** 'cars': meets road vehicles only (people and shots pass). */
  only?: 'cars';
}

/**
 * A tower's footprint up to CAR_BLOCK, solid to road vehicles only: a car meets it as one solid block, as before the
 * tower had a lobby (its street-floor wall panels are `carSkip`). A heavy facade a car can't knock out; explosives can.
 * Empty for any other building.
 */
export function carBlock(plan: WalkInPlan): FixedBox[] {
  const b = plan.building;
  return plan.tower ? [{ x: b.x, y: CAR_BLOCK / 2, z: b.z, hx: b.w / 2, hy: CAR_BLOCK / 2, hz: b.d / 2, only: 'cars' }] : [];
}

/** A solid piece of furniture's collision box, and the chunk it stands on (-1: the ground), whose fall takes it away. */
export interface ChunkFixture {
  owner: number;
  building: string;
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
}

/** A piece lifted this far off its floor is hung (on a wall, or from the ceiling), not standing. */
const HUNG_ABOVE = 0.25;
/** How close a piece's back must come to a wall panel to be fixed to it. */
const WALL_TOUCH = 0.12;
/** Skins and dressing fixed flat to a wall whatever their height off the floor (wall paint, flyers, a barber's mirror). */
const ON_WALL = new Set<string>(['lining', 'flyers', 'mirror']);

/** A piece's plan footprint (furniture turns by quarter turns only). */
function plan2d(f: Furniture): PlanRect {
  const turned = Math.abs(Math.sin(f.yaw)) > 0.5;
  const hw = (turned ? f.d : f.w) / 2;
  const hd = (turned ? f.w : f.d) / 2;
  return { x0: f.x - hw, x1: f.x + hw, z0: f.z - hd, z1: f.z + hd };
}

/** Whether chunk `c` is a wall or partition panel of the piece's storey that its footprint touches, at its height. */
function wallBehind(f: Furniture, r: PlanRect, c: Chunk): boolean {
  if ((c.kind !== 'wall' && c.kind !== 'partition') || c.storey !== f.storey) return false;
  if (f.y >= c.y + c.hy - 0.01 || f.y + f.h <= c.y - c.hy + 0.01) return false;
  return r.x0 < c.x + c.hx + WALL_TOUCH && r.x1 > c.x - c.hx - WALL_TOUCH && r.z0 < c.z + c.hz + WALL_TOUCH && r.z1 > c.z - c.hz - WALL_TOUCH;
}

/** How a piece is held up: standing on its floor, fixed to the wall behind it, or hung from the ceiling over it. */
export function furnitureHold(f: Furniture, plan: WalkInPlan, chunks: readonly Chunk[]): 'floor' | 'wall' | 'ceiling' {
  if (f.anchor || f.kind.startsWith('stair') || f.kind.startsWith('floor-')) return 'floor';
  const lv = plan.levels[f.storey]!;
  const lifted = f.y - lv.floor > HUNG_ABOVE;
  const r = plan2d(f);
  if ((lifted || ON_WALL.has(f.kind)) && chunks.some((c) => wallBehind(f, r, c))) return 'wall';
  // Lifted clear of every wall (a strip light, string lights, a range target), or a wall built as furniture from floor
  // to ceiling (the gun range's): it goes when the ceiling over it comes down.
  if (lifted || (f.solid && f.h >= lv.ceiling - lv.floor - 0.3)) return 'ceiling';
  return 'floor';
}

/** The ceiling tile over a point of storey `storey`: the slab of the storey above, or the roof deck over the top storey. */
export function ceilingOver(chunks: readonly Chunk[], storey: number, x: number, z: number, boxes = new Float64Array(chunks.length)): number {
  return nearestTile(chunks, x, z, (c) => (c.kind === 'slab' && c.storey === storey + 1) || (c.kind === 'roof' && c.storey === storey), boxes);
}

/**
 * The first chunk (of those `ok` keeps) nearest a point by box distance in plan, ties broken by centre distance x 1e-3.
 * Same answer as one pass over the full distance, in two cheaper ones: the box distances first (kept in `boxes`), whose
 * least bounds the winner's full distance (that tile's own); then the full distance only for chunks within the bound.
 * A chunk past it can't be the first minimum, and leaving those out doesn't change which one is. (A hypot for every
 * tile was most of a city build.)
 */
function nearestTile(chunks: readonly Chunk[], x: number, z: number, ok: (c: Chunk) => boolean, boxes: Float64Array): number {
  let least = Infinity;
  let at = -1;
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i]!;
    const box = ok(c) ? Math.max(0, Math.abs(x - c.x) - c.hx) + Math.max(0, Math.abs(z - c.z) - c.hz) : Infinity;
    boxes[i] = box;
    if (box < least) {
      least = box;
      at = i;
    }
  }
  if (at < 0) return -1;
  const bound = least + Math.hypot(x - chunks[at]!.x, z - chunks[at]!.z) * 1e-3;
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < chunks.length; i++) {
    const box = boxes[i]!;
    if (box > bound || box >= bestD) continue; // the tie-break term only adds
    const c = chunks[i]!;
    const d = box + Math.hypot(x - c.x, z - c.z) * 1e-3;
    if (d < bestD) {
      bestD = d;
      best = c.id;
    }
  }
  return best;
}

const NO_CHUNKS: readonly Chunk[] = [];

/**
 * A building's chunks sorted for furnitureOwners, so that each piece looks only at the chunks that can hold it, not at
 * all of them: a tower has thousands of chunks and pieces, and the all-pairs search was most of a room's opening time
 * (Destruction's constructor). Every subset keeps the chunks' own order, so ties resolve exactly as a full pass does.
 */
class OwnerIndex {
  /** Slab tiles by storey. */
  readonly slabs = new Map<number, Chunk[]>();
  /** What is over each storey: the next storey's slab tiles and this storey's roof tiles (ceilingOver's candidates). */
  readonly ceilings = new Map<number, Chunk[]>();
  /** Partitions standing on the roof (the stair bulkhead's walls). */
  readonly roofParts: Chunk[] = [];
  /** Wall and partition panels by storey (the only chunks wallBehind accepts). */
  readonly walls = new Map<number, Chunk[]>();

  constructor(chunks: readonly Chunk[], roof: number) {
    const push = <K>(m: Map<K, Chunk[]>, k: K, c: Chunk): void => {
      const list = m.get(k);
      if (list) list.push(c);
      else m.set(k, [c]);
    };
    for (const c of chunks) {
      if (c.kind === 'slab') {
        push(this.slabs, c.storey, c);
        push(this.ceilings, c.storey - 1, c);
      } else if (c.kind === 'roof') push(this.ceilings, c.storey, c);
      if (c.kind === 'partition' && c.y - c.hy >= roof - 0.01) this.roofParts.push(c);
      if (c.kind === 'wall' || c.kind === 'partition') push(this.walls, c.storey, c);
    }
  }
}

/**
 * The chunk each piece of a plan's furniture goes with: the slab tile under it (-1 on the street floor, which never
 * falls); for a piece hung on a wall (wall paint, a TV, a surfboard, a mirror), the wall or partition panel behind it;
 * for one hung from the ceiling (lights) or a floor-to-ceiling furniture wall, the slab or roof tile over it. So nothing
 * is left floating where its wall or ceiling has gone (docs/DESTRUCTION.md), and it comes back with that chunk's rebuild.
 */
export function furnitureOwners(plan: WalkInPlan, chunks: readonly Chunk[]): number[] {
  const index = new OwnerIndex(chunks, plan.storeys.roof);
  const boxes = new Float64Array(chunks.length); // nearestTile's scratch: every list searched is a part of `chunks`
  return plan.furniture.map((f) => {
    // Only the panels of its own storey can be behind it (wallBehind).
    const walls = index.walls.get(f.storey) ?? NO_CHUNKS;
    const hold = furnitureHold(f, plan, walls);
    if (hold === 'wall') {
      // The panel most of it is on (a piece near a corner touches the side wall's end too).
      let best = -1;
      let most = 0;
      for (const p of wallPatches(f, walls)) {
        const area = (p.u1 - p.u0) * (p.y1 - p.y0);
        if (area > most) {
          most = area;
          best = p.owner;
        }
      }
      if (best >= 0) return best;
      const r = plan2d(f);
      let bestD = Infinity;
      for (const c of walls) {
        if (!wallBehind(f, r, c)) continue;
        const d = Math.hypot(f.x - c.x, f.y + f.h / 2 - c.y, f.z - c.z);
        if (d < bestD) {
          bestD = d;
          best = c.id;
        }
      }
      return best;
    }
    if (hold === 'ceiling') return ceilingOver(index.ceilings.get(f.storey) ?? NO_CHUNKS, f.storey, f.x, f.z, boxes);
    if (f.storey === 0) return -1;
    const { x, z } = f.anchor ?? f;
    // Up on the roof (the bulkhead's door and frame): held by the bulkhead's nearest wall, so it goes when that does.
    const roof = plan.storeys.roof;
    if (f.y >= roof - 0.01) return nearestTile(index.roofParts, x, z, (c) => c.kind === 'partition' && c.y - c.hy >= roof - 0.01, boxes);
    return nearestTile(index.slabs.get(f.storey) ?? NO_CHUNKS, x, z, (c) => c.kind === 'slab' && c.storey === f.storey, boxes);
  });
}

/** A part of a wall skin (a lining) over one wall panel: in the piece's own x (across it) and y (up from its foot). */
export interface WallPatch {
  owner: number;
  u0: number;
  u1: number;
  y0: number;
  y1: number;
}

/**
 * A wall-hung piece cut along the panels behind it, each part going with its own panel: a lining runs the whole wall,
 * and a blast that takes two panels should take the paint off those two, not leave it all standing or strip it all.
 * Empty when no panel stands behind it (a tower's fixed storeys).
 */
export function wallPatches(f: Furniture, chunks: readonly Chunk[]): WallPatch[] {
  const r = plan2d(f);
  const c = Math.round(Math.cos(f.yaw));
  const s = Math.round(Math.sin(f.yaw));
  // The piece's own x in the world is (c, -s) (the client's Frame).
  const u = (x: number, z: number): number => (x - f.x) * c - (z - f.z) * s;
  const out: WallPatch[] = [];
  for (const k of chunks) {
    if (!wallBehind(f, r, k)) continue;
    const x0 = Math.max(r.x0, k.x - k.hx);
    const x1 = Math.min(r.x1, k.x + k.hx);
    const z0 = Math.max(r.z0, k.z - k.hz);
    const z1 = Math.min(r.z1, k.z + k.hz);
    // Along the wall the overlap; across it (the thin way) the panel is beside the piece, not over it.
    const alongX = Math.abs(c) === 1;
    const [a, b] = alongX ? [u(Math.max(x0, r.x0), f.z), u(Math.min(x1, r.x1), f.z)] : [u(f.x, Math.max(z0, r.z0)), u(f.x, Math.min(z1, r.z1))];
    const u0 = Math.max(-f.w / 2, Math.min(a, b));
    const u1 = Math.min(f.w / 2, Math.max(a, b));
    const y0 = Math.max(0, k.y - k.hy - f.y);
    const y1 = Math.min(f.h, k.y + k.hy - f.y);
    if (u1 - u0 < 0.01 || y1 - y0 < 0.01) continue;
    out.push({ owner: k.id, u0, u1, y0, y1 });
  }
  return out;
}

/** The solid furniture of a walk-in building as collision boxes. */
export function fixtures(plan: WalkInPlan, chunks: readonly Chunk[]): ChunkFixture[] {
  const owners = furnitureOwners(plan, chunks);
  const out: ChunkFixture[] = [];
  plan.furniture.forEach((f, i) => {
    if (!f.solid) return;
    const turned = Math.abs(Math.sin(f.yaw)) > 0.5;
    // Item.hit: a deeper box, its centre moved along the item's own z (which turns to (sin, cos) with the yaw).
    const d = f.hit?.d ?? f.d;
    const oz = f.hit?.oz ?? 0;
    out.push({ owner: owners[i]!, building: plan.building.id, x: f.x + oz * Math.sin(f.yaw), y: f.y + f.h / 2, z: f.z + oz * Math.cos(f.yaw), hx: (turned ? d : f.w) / 2, hy: f.h / 2, hz: (turned ? f.w : d) / 2 });
  });
  return out;
}

/** Rubble is a low heap with sloped sides, so a player walks up onto it without catching an edge. */
export const RUBBLE_HEIGHT = 0.25;
const RUBBLE_SPREAD = 0.6;
/** How far each side slopes in from the base to the top: about 35 degrees. */
const RUBBLE_SLOPE = 0.35;

/**
 * A ground footprint, centred at (x, z) with half extents (hx, hz), standing at height y (the ground, 0). `yaw`: turned
 * by that much about +Y, as its chunk was (a Miami polygon building's): the half extents are in that turn, and whoever
 * places rubbleHull's corners turns them by it. Absent: axis-aligned.
 */
export interface RubbleBox {
  x: number;
  y: number;
  z: number;
  hx: number;
  hz: number;
  yaw?: number;
}

/**
 * The coarse rubble a fallen chunk leaves: a slab RUBBLE_HEIGHT tall under the chunk's footprint,
 * spread facadeOutward so a thin wall panel leaves a strip a player can stand on. Shared, so the server's
 * collision, the client's prediction and the drawn rubble all agree.
 */
export function rubbleBox(c: Chunk): RubbleBox {
  const hx = Math.max(c.hx, RUBBLE_SPREAD);
  const hz = Math.max(c.hz, RUBBLE_SPREAD);
  return c.yaw === undefined ? { x: c.x, y: 0, z: c.z, hx, hz } : { x: c.x, y: 0, z: c.z, hx, hz, yaw: c.yaw };
}

/**
 * The heap's eight corners, relative to (r.x, 0, r.z), as flat xyz triples: the base rectangle
 * on the ground and a smaller top. Physics builds its convex hull from these and the client
 * draws the same shape.
 */
export function rubbleHull(r: RubbleBox): number[] {
  const tx = r.hx - RUBBLE_SLOPE;
  const tz = r.hz - RUBBLE_SLOPE;
  return [
    -r.hx, 0, -r.hz, r.hx, 0, -r.hz, r.hx, 0, r.hz, -r.hx, 0, r.hz,
    -tx, RUBBLE_HEIGHT, -tz, tx, RUBBLE_HEIGHT, -tz, tx, RUBBLE_HEIGHT, tz, -tx, RUBBLE_HEIGHT, tz,
  ];
}

function touching(a: Chunk, b: Chunk, touch = TOUCH): boolean {
  return Math.abs(a.x - b.x) <= a.hx + b.hx + touch && Math.abs(a.y - b.y) <= a.hy + b.hy + touch && Math.abs(a.z - b.z) <= a.hz + b.hz + touch;
}

/** A building of fewer chunks than this tries every pair even so: measured, the cells only pay from about 300 (158 chunks: 0.26 ms plain, 0.48 by cells). */
const NEIGHBOUR_BUCKETS_FROM = 256;
/** The neighbour pass's cells are at least this wide (m): about a storey, a wall piece, a floor tile. */
const NEIGHBOUR_CELL = 4;
/** ...and at most this many along an axis (a 160 m tower's are wider), so the cell table stays small. */
const NEIGHBOUR_CELLS = 24;

/**
 * Fills `out[lo..hi)` with each chunk's neighbours (the ids, `base` + index, of the chunks of `rule[lo..hi)` whose box
 * touches its own within `touch`), every list ascending.
 *
 * Plain, it tries every pair: half a million box tests for a thousand-chunk building, on its first damage. With
 * `buckets` (Miami's polygon buildings, which is where the thousand-chunk ones are) each chunk goes into the cells of
 * a grid its box reaches and is tried only against the chunks sharing one: the same test on the same pairs that pass
 * it, each list in the same order, so the support rules read exactly what they did (destruction-neighbours.test.ts
 * holds the two equal on real buildings). The kit's buildings keep the plain pass.
 */
export function neighbourLists(rule: readonly Chunk[], lo: number, hi: number, touch: number, base: number, out: (number[] | undefined)[], buckets = false): void {
  for (let i = lo; i < hi; i++) out[i] = [];
  const n = hi - lo;
  if (!buckets || n < NEIGHBOUR_BUCKETS_FROM) {
    for (let i = lo; i < hi; i++) {
      const a = rule[i]!;
      for (let k = i + 1; k < hi; k++) {
        if (!touching(a, rule[k]!, touch)) continue;
        out[i]!.push(k + base);
        out[k]!.push(i + base);
      }
    }
    return;
  }
  // Each box reaches `pad` past itself: two that touch then always share a cell (the margin over touch / 2 covers rounding).
  const pad = touch / 2 + 1e-6;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = lo; i < hi; i++) {
    const c = rule[i]!;
    x0 = Math.min(x0, c.x - c.hx - pad);
    x1 = Math.max(x1, c.x + c.hx + pad);
    y0 = Math.min(y0, c.y - c.hy - pad);
    y1 = Math.max(y1, c.y + c.hy + pad);
    z0 = Math.min(z0, c.z - c.hz - pad);
    z1 = Math.max(z1, c.z + c.hz + pad);
  }
  const cells = (span: number): number => Math.max(1, Math.min(NEIGHBOUR_CELLS, Math.ceil(span / NEIGHBOUR_CELL)));
  const nx = cells(x1 - x0), ny = cells(y1 - y0), nz = cells(z1 - z0);
  const sx = nx / (x1 - x0 || 1), sy = ny / (y1 - y0 || 1), sz = nz / (z1 - z0 || 1);
  const cell = (v: number, from: number, scale: number, count: number): number => Math.min(count - 1, Math.max(0, Math.floor((v - from) * scale)));
  // Each chunk's cell range (six numbers), then the cells' lists as one array (a counting sort: ascending within a cell).
  const range = new Int32Array(n * 6);
  const start = new Int32Array(nx * ny * nz + 1);
  for (let i = 0; i < n; i++) {
    const c = rule[lo + i]!;
    const r = i * 6;
    range[r] = cell(c.x - c.hx - pad, x0, sx, nx);
    range[r + 1] = cell(c.x + c.hx + pad, x0, sx, nx);
    range[r + 2] = cell(c.y - c.hy - pad, y0, sy, ny);
    range[r + 3] = cell(c.y + c.hy + pad, y0, sy, ny);
    range[r + 4] = cell(c.z - c.hz - pad, z0, sz, nz);
    range[r + 5] = cell(c.z + c.hz + pad, z0, sz, nz);
    for (let gx = range[r]!; gx <= range[r + 1]!; gx++) for (let gy = range[r + 2]!; gy <= range[r + 3]!; gy++) for (let gz = range[r + 4]!; gz <= range[r + 5]!; gz++) start[(gx * ny + gy) * nz + gz + 1]!++;
  }
  for (let k = 1; k < start.length; k++) start[k]! += start[k - 1]!;
  const members = new Int32Array(start[start.length - 1]!);
  const fill = start.slice(0, -1);
  for (let i = 0; i < n; i++) {
    const r = i * 6;
    for (let gx = range[r]!; gx <= range[r + 1]!; gx++) for (let gy = range[r + 2]!; gy <= range[r + 3]!; gy++) for (let gz = range[r + 4]!; gz <= range[r + 5]!; gz++) members[fill[(gx * ny + gy) * nz + gz]!++] = i;
  }
  // Chunk by chunk, ascending: the later chunks sharing a cell with it, each tried once, the ones that touch in order.
  const seen = new Int32Array(n).fill(-1);
  const found: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = rule[lo + i]!;
    const r = i * 6;
    found.length = 0;
    for (let gx = range[r]!; gx <= range[r + 1]!; gx++) {
      for (let gy = range[r + 2]!; gy <= range[r + 3]!; gy++) {
        for (let gz = range[r + 4]!; gz <= range[r + 5]!; gz++) {
          const at = (gx * ny + gy) * nz + gz;
          for (let m = start[at + 1]! - 1; m >= start[at]!; m--) {
            const k = members[m]!;
            // (A cell's list ascends: everything before this is earlier than the chunk too.)
            if (k <= i) break;
            if (seen[k] === i) continue;
            seen[k] = i;
            if (touching(a, rule[lo + k]!, touch)) found.push(k);
          }
        }
      }
    }
    found.sort((p, q) => p - q);
    const mine = out[lo + i]!;
    for (const k of found) {
      mine.push(lo + k + base);
      out[lo + k]!.push(lo + i + base);
    }
  }
}

/**
 * The heap a building's fallen upper storeys leave on its street floor: a flat-topped mound over where they stood,
 * sloping out to the ground. Unlike a chunk's thin rubble slab it blocks cars (people can climb it). Its height grows
 * with how much of the building above the street has come down, so a breach leaves none and a full collapse a mound
 * about a storey tall. A pure function of which chunks are down, so the server, prediction and the drawn heap agree.
 */
export interface Mound {
  x: number;
  /** What it stands on: the ground (0). */
  y: number;
  z: number;
  /** Half extents of its flat top. */
  hx: number;
  hz: number;
  h: number;
  /** How far its foot spreads out past the top on every side. */
  spread: number;
  /**
   * Turned by this much about +Y (three.js/Rapier convention: its local +x is world (cos yaw, 0, -sin yaw)), about its
   * centre: a Miami polygon building's heap and debris field lie in the building's own frame. hx and hz are in that
   * turn; moundHull stays local, and whoever places it turns it. Absent: axis-aligned.
   */
  yaw?: number;
}

/** A building's mound when everything above its street floor is down: this much per upper storey, up to MOUND_CAP (m). */
const MOUND_PER_STOREY = 0.75;
const MOUND_CAP = 2.6;
const TOWER_MOUND_PER_STOREY = 0.5;
const TOWER_MOUND_CAP = 5;
/** Less than this (m) is just the chunks' own rubble: no mound. */
export const MOUND_MIN = 0.6;
/** Heights move in steps this size (m), so a mound is rebuilt only when it really grows. */
const MOUND_STEP = 0.2;
/** Two slabs overlap (one over the other) when they share more than this (m) each way: tiles only touching edges don't (moundOf). */
const OVERLAP = 0.1;
/** The mound's sides: its foot spreads out this many metres per metre of height (about 33 degrees, walkable). */
const MOUND_SLOPE = 1.5;

/** The mound `down` chunks of building `b` leave, or null while too little has fallen to make one. */
export function moundOf(b: DestructibleBuilding, chunk: (id: number) => Chunk, down: (id: number) => boolean): Mound | null {
  // The heap lies on the street floor only where every floor over it has come down: over a fallen slab with no standing
  // slab under it. Where a lower floor still stands, whatever fell from above lies on that, not in the room under it: a
  // heap there was an invisible hill through an intact room, and everyone inside stood on it in mid-air (a mansion whose
  // upper walls were blown out with its ground floor's ceiling still up).
  const slabs: Chunk[] = [];
  for (let id = b.first; id < b.first + b.count; id++) {
    const c = chunk(id);
    if ((c.kind === 'slab' || c.kind === 'roof') && c.y - c.hy >= 0.5) slabs.push(c);
  }
  const overlaps = (a: Chunk, c: Chunk): boolean => Math.abs(a.x - c.x) < a.hx + c.hx - OVERLAP && Math.abs(a.z - c.z) < a.hz + c.hz - OVERLAP;
  const overStreet = (c: Chunk): boolean => !slabs.length || (slabs.includes(c) && !slabs.some((t) => t !== c && !down(t.id) && t.y + t.hy <= c.y - c.hy + 0.05 && overlaps(t, c)));
  let total = 0;
  let fallen = 0;
  let x0 = Infinity;
  let x1 = -Infinity;
  let z0 = Infinity;
  let z1 = -Infinity;
  for (let id = b.first; id < b.first + b.count; id++) {
    const c = chunk(id);
    if (c.y - c.hy < 0.5) continue;
    const v = c.hx * c.hy * c.hz;
    total += v;
    if (!down(id)) continue;
    fallen += v;
    if (!overStreet(c)) continue;
    x0 = Math.min(x0, c.x - c.hx);
    x1 = Math.max(x1, c.x + c.hx);
    z0 = Math.min(z0, c.z - c.hz);
    z1 = Math.max(z1, c.z + c.hz);
  }
  if (!total || !fallen || x0 > x1) return null;
  // A tower's heap is taller (half a metre a storey, up to TOWER_MOUND_CAP) and spills out over its sidewalk.
  const max = b.plan.tower ? Math.min(TOWER_MOUND_CAP, TOWER_MOUND_PER_STOREY * b.plan.storeys.floors + 1.5) : Math.min(MOUND_CAP, MOUND_PER_STOREY * b.plan.storeys.floors + 0.5);
  const h = Math.floor(((max * fallen) / total) / MOUND_STEP) * MOUND_STEP;
  if (h < MOUND_MIN) return null;
  // Over where the fallen pieces stood, inside the building's walls (a heap against a standing wall, not through it).
  const f = b.footprint;
  x0 = Math.max(x0, f.x - f.w / 2 + 0.4);
  x1 = Math.min(x1, f.x + f.w / 2 - 0.4);
  z0 = Math.max(z0, f.z - f.d / 2 + 0.4);
  // The bank's heap stays in the hall, clear of the vault's front: its door has to stay reachable in the rubble.
  if (b.bespoke === 'bank') z0 = Math.max(z0, BANK_MOUND_NORTH);
  // A mansion's heap leaves its safe's pad clear (the safe never falls, and is worked standing on the floor): the
  // biggest of the heaps that stop short of the pad on one side.
  const pad = b.house ? HOUSES.find((h) => h.id === b.house)?.safe.pad : undefined;
  // (Its foot spreads past the outline by half the slope's run.)
  const clear = SAFE_CLEAR + (h * MOUND_SLOPE) / 2;
  if (pad && pad.x > x0 - clear && pad.x < x1 + clear && pad.z > z0 - clear && pad.z < z1 + clear) {
    const cuts = [
      [Math.max(x0, pad.x + clear), x1, z0, z1],
      [x0, Math.min(x1, pad.x - clear), z0, z1],
      [x0, x1, Math.max(z0, pad.z + clear), z1],
      [x0, x1, z0, Math.min(z1, pad.z - clear)],
    ] as const;
    const area = (c: readonly number[]): number => Math.max(0, c[1]! - c[0]!) * Math.max(0, c[3]! - c[2]!);
    const best = cuts.reduce((p, q) => (area(q) > area(p) ? q : p));
    if (area(best) <= 0) return null;
    [x0, x1, z0, z1] = best;
  }
  z1 = Math.min(z1, f.z + f.d / 2 - 0.4);
  const spread = h * MOUND_SLOPE;
  // The top sits in from the outline by half the spread; the foot spreads out by the other half (rounded to cm).
  const r = (n: number): number => Math.round(n * 100) / 100;
  return { x: r((x0 + x1) / 2), y: 0, z: r((z0 + z1) / 2), hx: r(Math.max(0.5, (x1 - x0) / 2 - spread / 2)), hz: r(Math.max(0.5, (z1 - z0) / 2 - spread / 2)), h: r(h), spread: r(spread) };
}

/** The mound's eight corners, relative to (m.x, m.y, m.z), as flat xyz triples (its foot, then its top). */
export function moundHull(m: Mound): number[] {
  const bx = m.hx + m.spread;
  const bz = m.hz + m.spread;
  return [-bx, 0, -bz, bx, 0, -bz, bx, 0, bz, -bx, 0, bz, -m.hx, m.h, -m.hz, m.hx, m.h, -m.hz, m.hx, m.h, m.hz, -m.hx, m.h, m.hz];
}

/**
 * What a Miami polygon building carries beside the kit's fields (DestructibleBuilding.poly): its place in the blockout,
 * its own turned frame and its fracture's tables, for the views and the physics.
 */
export interface PolyBuilding {
  /** Its blockout index: its building index is POLY_INDEX + b and its chunk ids (POLY_SLOT + b) * 65536 + local. */
  b: number;
  /** Its frame (frameToWorld, worldToFrame): what `footprint`, the rules, its topple and its mound are worked out in. */
  frame: PolyFrame;
  /** Per chunk (by id - first): a clipped slab or roof tile's convex pieces, world (also on the chunk: Chunk.pieces). */
  pieces: PolyFracture['pieces'];
  /** Per chunk: the same chunk as an axis-aligned box in the frame (x = u, z = v, y from the building's base): the rules' boxes. */
  rule: readonly Chunk[];
  /** Per chunk: a wall piece's length along its wall (m), and its side by its outward normal (0 +u, 1 -u, 2 +v, 3 -v; 255: not a wall). */
  wallLength: Float32Array;
  wallSide: Uint8Array;
  /** Real storeys (about 3.4 m) in each band of `plan.storeys`, and the grid's cell (m): the fracture's size ladder. */
  bandStoreys: number;
  cell: number;
}

/** One destructible building: its plan and its run of chunk ids. */
export interface DestructibleBuilding {
  /** A kit or bespoke building's layout id; a Miami polygon building's blockout id. */
  id: string;
  /** Its place among the layout's destructible buildings: the id restore events carry. A polygon building's is POLY_INDEX + its blockout index. */
  index: number;
  /**
   * Its box in plan. **A Miami polygon building's (`poly` set) is in its own FRAME, not the world**: x and z are the
   * frame's u and v, w runs along u and d along v (PolyFracture.footprint), and `id` is the blockout's. Take a world
   * point into it with `footprintPoint(b, x, z)` before comparing, and out with `frameToWorld(b.poly.frame, u, v)`.
   */
  footprint: Footprint;
  plan: WalkInPlan;
  first: number;
  count: number;
  fixtures: ChunkFixture[];
  /** The lazy district it belongs to (Footprint.district); none for the core city's. */
  district?: string;
  /** Boxes that never fall: a tower's car block (carBlock). */
  statics?: FixedBox[];
  /** The kit's balconies on its walk-in floors, solid to stand on (balconies.ts). */
  balconies?: ChunkFixture[];
  /**
   * One of Lantern Point's mansions (estates/house-chunks.ts): its chunks are the house's own boxes and its views draw
   * it, not the kit; its plan is a bare outline (no doors, rooms or furniture of the kit's kind).
   */
  house?: HouseId;
  /** A mansion's chunks by index into its `House.parts` (houseChunks): what each solid part was cut into. */
  houseParts?: number[][];
  /**
   * A bespoke building cut like a mansion (Caffè Lanterna, world/lantern-cafe.ts cafeChunks): its own view draws its
   * chunks, and they hold each other up the way a mansion's do.
   */
  bespoke?: 'cafe' | 'bank';
  /** A bespoke building's chunks by index into its parts (the bank's BANK_LAYOUT.parts, bankChunks). */
  bespokeParts?: number[][];
  /**
   * One of real Miami's polygon buildings (docs/miami/ARCHITECTURE.md §9), cut by polyFracture when it was first hit:
   * `footprint` is in its frame, `plan` a bare outline of its storey bands (`tower`: four bands or more), no fixtures.
   */
  poly?: PolyBuilding;
}

/** A point of a building's frame in the world (PolyFrame: x = ox + u cos + v sin, z = oz - u sin + v cos). */
export const frameToWorld = (f: PolyFrame, u: number, v: number): { x: number; z: number } => ({ x: f.ox + u * f.cos + v * f.sin, z: f.oz - u * f.sin + v * f.cos });
/** A world point in a building's frame: x is u, z is v. */
export const worldToFrame = (f: PolyFrame, x: number, z: number): { x: number; z: number } => ({ x: (x - f.ox) * f.cos - (z - f.oz) * f.sin, z: (x - f.ox) * f.sin + (z - f.oz) * f.cos });
/**
 * A world point in the coordinates of a building's `footprint`: itself for a kit or bespoke building, the frame's (u, v)
 * for a Miami polygon building. What a "is this near or inside the building" test compares with `footprint`.
 */
export const footprintPoint = (b: DestructibleBuilding, x: number, z: number): { x: number; z: number } => (b.poly ? worldToFrame(b.poly.frame, x, z) : { x, z });

/** A mound worked out in a building's footprint coordinates, as the world has it: a polygon building's is turned with its frame. */
function placed(b: DestructibleBuilding, m: Mound | null): Mound | null {
  if (!m || !b.poly) return m;
  const at = frameToWorld(b.poly.frame, m.x, m.z);
  return { ...m, x: Math.round(at.x * 1000) / 1000, z: Math.round(at.z * 1000) / 1000, yaw: b.poly.frame.yaw };
}

/** Whether a building's chunks are a mansion's or a bespoke building's (drawn by their own views, held up piece by piece). */
export const ownDrawn = (b: DestructibleBuilding): boolean => !!(b.house || b.bespoke);

/** A mansion's plan as the kit's walk-in code sees it: its outline and storeys, nothing to draw or furnish. */
function housePlan(house: House, b: Footprint): WalkInPlan {
  return outlinePlan(b, houseLevels(house), house.bounds.top);
}

/** A mansion's collapse heap stops this far (m) from its safe's pad, so the safe can be worked from the floor. */
const SAFE_CLEAR = 1.6;

/** The bank's collapse heap starts this far south (m): a clear lane in front of the vault's wall and door. */
const BANK_MOUND_NORTH = BACK_WALL_Z + 3;

/** A bare plan for a building the kit doesn't draw: its outline and storeys. */
function outlinePlan(b: Footprint, levels: readonly number[], top: number): WalkInPlan {
  const lv = levels.map((floor, i) => ({ floor, ceiling: levels[i + 1] ?? top }));
  return {
    building: b,
    storeys: { ground: levels[1] ?? top, floors: levels.length - 1, floorHeight: levels.length > 1 ? levels[1]! : top, parapet: 0, roof: top },
    tower: false,
    inner: { x0: b.x - b.w / 2, x1: b.x + b.w / 2, z0: b.z - b.d / 2, z1: b.z + b.d / 2 },
    levels: lv,
    doors: [],
    partitions: [],
    rooms: [],
    furniture: [],
    stairwell: null,
  };
}

/** A tower's storey stands while at least this share of its walls' length does (failedStoreys). */
export const STOREY_HOLD = 0.5;
/** This many storeys coming down at once smash through everything under them to the street. */
export const STOREY_CRUSH = 3;

/** A side with no more than this share of its walls standing counts as gone (a topple falls toward it). */
const TOPPLE_GONE = 0.15;
/** ...and only falls toward it while at least this share of the side across from it stands. */
const TOPPLE_HOLD = 0.5;

/** Whether a chunk is in the block that falls when storey `storey` fails: it and everything over it, bar its own floor. */
function inBlock(c: Chunk, storey: number): boolean {
  return c.storey > storey || (c.storey === storey && c.kind !== 'slab');
}

/** Chunks are found through a grid of this cell size, m. */
const GRID = 8;

/**
 * Lazy districts (docs/MIAMI-ISLAND.md MI2): a district's chunk ids are `slot << DISTRICT_ID_SHIFT | local` and its
 * buildings' indices `slot << DISTRICT_INDEX_SHIFT | local`. A district named for one of Miami's canonical districts
 * (world/miami/grid.ts MIAMI_DISTRICT_SLOTS: south-beach 1, brickell 2, downtown 3, islands 4, crossings 5, the slots
 * `assets/miami/tiles/index.json` holds) has that slot whatever else the layout carries; one of any other name takes
 * the next free slot above them, in the order the names first appear. The core city is slot 0, so its ids and indices
 * are exactly what they were before districts existed.
 */
export const DISTRICT_ID_SHIFT = 16;
export const DISTRICT_INDEX_SHIFT = 10;
/** Most chunks one table (the core, or one district) may hold, and most buildings. */
export const MAX_TABLE_CHUNKS = 1 << DISTRICT_ID_SHIFT;
export const MAX_TABLE_BUILDINGS = 1 << DISTRICT_INDEX_SHIFT;
/** Most districts a layout may have (slots 1..MAX_DISTRICTS; the wire's chunk ids are 32-bit, building indices 16-bit). */
export const MAX_DISTRICTS = 63;
/** A district is built once a player comes this close (m) to its buildings, and freed DISTRICT_LINGER seconds after the last leaves. */
export const DISTRICT_REACH = 400;
export const DISTRICT_LINGER = 60;
/** The client drops a whole district's table only this much further out (m) than it builds it, so it doesn't flap at the edge. */
export const DISTRICT_SLACK = 150;

/**
 * Real Miami's polygon buildings (docs/miami/ARCHITECTURE.md §9): each has a table of its own, built at its first hit.
 * Building `b` of the blockout has slot POLY_SLOT + b, chunk ids (POLY_SLOT + b) * 65536 + local and building index
 * POLY_INDEX + b (past every district's: the last is 63 << 10 | 1023 = 65535). Chunk ids stay under 2^32 for 65,471
 * buildings; the arithmetic is by multiplication, never a shift that could go negative.
 */
export const POLY_SLOT = MAX_DISTRICTS + 1;
export const POLY_INDEX = (MAX_DISTRICTS + 1) << DISTRICT_INDEX_SHIFT;

/** A table's slot from a chunk id: 0 the core, 1..63 a district, POLY_SLOT + b a polygon building. */
export const chunkSlot = (id: number): number => Math.floor(id / MAX_TABLE_CHUNKS);
/** A table's slot from a building index (the same slots as chunkSlot). */
export const buildingSlot = (index: number): number => (index >= POLY_INDEX ? POLY_SLOT + (index - POLY_INDEX) : index >>> DISTRICT_INDEX_SHIFT);
/** A polygon building's blockout index from its building index, or -1 for any other building's. */
export const polyOfIndex = (index: number): number => (index >= POLY_INDEX ? index - POLY_INDEX : -1);
/** A polygon building's blockout index from one of its chunk ids, or -1 for any other chunk's. */
export const polyOfChunk = (id: number): number => (id >= POLY_SLOT * MAX_TABLE_CHUNKS ? Math.floor(id / MAX_TABLE_CHUNKS) - POLY_SLOT : -1);
/** A polygon building's first chunk id. */
export const polyFirstId = (b: number): number => (POLY_SLOT + b) * MAX_TABLE_CHUNKS;

/** A lazy district as the layout gives it: its destructible buildings and the box round them. */
export interface LazyDistrict {
  name: string;
  slot: number;
  footprints: Footprint[];
  west: number;
  east: number;
  north: number;
  south: number;
}

/**
 * The layout's lazy districts, in slot order (deterministic: the server and every client agree). A Miami district's
 * slot is its canonical one; any other name's is the next above them, by first appearance in the layout.
 */
export function districtsOf(layout: BlockLayout): LazyDistrict[] {
  const by = new Map<string, LazyDistrict>();
  let free = MIAMI_DISTRICT_SLOT_MAX;
  for (const b of layout.buildings) {
    if (!b.destructible || !b.district) continue;
    let d = by.get(b.district);
    if (!d) by.set(b.district, (d = { name: b.district, slot: MIAMI_DISTRICT_SLOTS[b.district] ?? ++free, footprints: [], west: Infinity, east: -Infinity, north: Infinity, south: -Infinity }));
    d.footprints.push(b);
    d.west = Math.min(d.west, b.x - b.w / 2);
    d.east = Math.max(d.east, b.x + b.w / 2);
    d.north = Math.min(d.north, b.z - b.d / 2);
    d.south = Math.max(d.south, b.z + b.d / 2);
  }
  const out = [...by.values()].sort((p, q) => p.slot - q.slot);
  if (free > MAX_DISTRICTS) throw new Error(`${free - MIAMI_DISTRICT_SLOT_MAX} lazy districts beside Miami's, at most ${MAX_DISTRICTS - MIAMI_DISTRICT_SLOT_MAX}`);
  return out;
}

/** Distance (m) in plan from a point to a district's box (0 inside). */
export function districtDistance(d: LazyDistrict, x: number, z: number): number {
  return Math.hypot(Math.max(0, d.west - x, x - d.east), Math.max(0, d.north - z, z - d.south));
}

/** One chunk table: the core city's (slot 0), or a district's while it is built. Everything in it is by local index. */
interface Table {
  slot: number;
  /** The first chunk id (slot << DISTRICT_ID_SHIFT) and building index (slot << DISTRICT_INDEX_SHIFT). */
  base: number;
  indexBase: number;
  chunks: Chunk[];
  buildings: DestructibleBuilding[];
  alive: Uint8Array;
  /** Each chunk's building, by local index into `buildings`. */
  owner: Uint16Array;
  /** Neighbours (chunk ids) per chunk, worked out per building on its first damage. */
  neighbours: (number[] | undefined)[];
  /** Chunk ids by GRID cell of their `rule` box (the world's cells for the core and the districts, the frame's for a polygon building). */
  grid: Map<number, number[]>;
  /**
   * The boxes the support rules and the grid read, by local index: the chunks themselves for the core and the
   * districts; for a polygon building the same chunks as axis-aligned boxes in its frame (PolyFracture.rule).
   */
  rule: readonly Chunk[];
  /** A polygon building's table: its frame and its fracture's wall tables. */
  poly?: PolyBuilding;
  /**
   * A polygon building's chunks that don't lie along its frame (diagonal and curved walls), by local index: the cosine
   * and sine of their turn from the frame (two a chunk), NaN for the rest, whose `rule` box is the chunk itself.
   */
  skew?: Float64Array;
}

function gridTable(t: Table): void {
  for (const c of t.rule) {
    for (let gx = Math.floor((c.x - c.hx) / GRID); gx <= Math.floor((c.x + c.hx) / GRID); gx++) {
      for (let gz = Math.floor((c.z - c.hz) / GRID); gz <= Math.floor((c.z + c.hz) / GRID); gz++) {
        const key = gx * 65536 + gz;
        const list = t.grid.get(key);
        if (list) list.push(c.id);
        else t.grid.set(key, [c.id]);
      }
    }
  }
}

function newTable(slot: number, chunks: Chunk[], buildings: DestructibleBuilding[], rule: readonly Chunk[] = chunks): Table {
  if (chunks.length > MAX_TABLE_CHUNKS) throw new Error(`${chunks.length} chunks in table ${slot}, at most ${MAX_TABLE_CHUNKS}`);
  if (buildings.length > MAX_TABLE_BUILDINGS) throw new Error(`${buildings.length} buildings in table ${slot}, at most ${MAX_TABLE_BUILDINGS}`);
  const poly = buildings[0]?.poly;
  const t: Table = { slot, base: slot * MAX_TABLE_CHUNKS, indexBase: poly ? POLY_INDEX + poly.b : slot << DISTRICT_INDEX_SHIFT, chunks, buildings, alive: new Uint8Array(chunks.length).fill(1), owner: new Uint16Array(chunks.length), neighbours: [], grid: new Map(), rule };
  buildings.forEach((b, i) => t.owner.fill(i, b.first - t.base, b.first - t.base + b.count));
  gridTable(t);
  return t;
}

/** A chunk's half extents and its `rule` box's agree to this (m): it lies along its building's frame. */
const ALIGNED = 1e-6;

/**
 * One of Miami's polygon buildings as a table of its own (docs/miami/ARCHITECTURE.md §9): its fracture's chunks (world,
 * turned), its rule boxes (frame) and a building record whose footprint and plan are the frame's.
 */
function polyTable(source: PolySource, b: number): Table | null {
  const first = polyFirstId(b);
  const f = source.fracture(b, first);
  if (!f.chunks.length) return null;
  const chunks = f.chunks;
  const id = source.ids[b]!;
  const skew = new Float64Array(chunks.length * 2).fill(NaN);
  let skewed = false;
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i]!;
    const r = f.rule[i]!;
    const shape = f.pieces[i];
    if (shape) c.pieces = shape;
    // Along the frame (or a quarter turn from it) its box in the frame is the chunk itself.
    if ((Math.abs(r.hx - c.hx) <= ALIGNED && Math.abs(r.hz - c.hz) <= ALIGNED) || (Math.abs(r.hx - c.hz) <= ALIGNED && Math.abs(r.hz - c.hx) <= ALIGNED)) continue;
    const turn = (c.yaw ?? f.frame.yaw) - f.frame.yaw;
    skew[i * 2] = Math.cos(turn);
    skew[i * 2 + 1] = Math.sin(turn);
    skewed = true;
  }
  // (Only `id` matters of the kind: nothing draws a polygon building as a kit facade.)
  const footprint: Footprint = { id, x: f.footprint.x, z: f.footprint.z, w: f.footprint.w, d: f.footprint.d, h: f.footprint.h, kind: f.tower ? 'tower' : 'apartments', destructible: true };
  const levels: number[] = [];
  for (let s = 0; s <= f.storeys.floors; s++) levels.push(storeyFloor(f.storeys, s));
  const plan: WalkInPlan = { ...outlinePlan(footprint, levels, f.storeys.roof), storeys: f.storeys, tower: f.tower };
  const poly: PolyBuilding = { b, frame: f.frame, pieces: f.pieces, rule: f.rule, wallLength: f.wallLength, wallSide: f.wallSide, bandStoreys: f.bandStoreys, cell: f.cell };
  const building: DestructibleBuilding = { id, index: POLY_INDEX + b, footprint, plan, first, count: chunks.length, fixtures: [], poly };
  const t = newTable(POLY_SLOT + b, chunks, [building], f.rule);
  t.poly = poly;
  if (skewed) t.skew = skew;
  return t;
}

/** A kit walk-in's destructible building record, its chunks starting at id `first`. */
function walkInBuilding(b: Footprint, layout: BlockLayout, first: number, index: number): { building: DestructibleBuilding; chunks: Chunk[] } {
  const plan = walkInPlan(b, layout);
  const chunks = fracture(b, first, layout, plan);
  return { chunks, building: { id: b.id, index, footprint: b, plan, first, count: chunks.length, fixtures: fixtures(plan, chunks), balconies: balconyFixtures(b, layout, chunks), statics: carBlock(plan), ...(b.district && { district: b.district }) } };
}

/**
 * Which chunks of the destructible buildings still stand. After damage, anything no longer connected to the ground
 * through standing chunks collapses too. A building can be restored whole (its rebuild). Runs identically on the server
 * and in the client's prediction.
 *
 * The core city's chunks are built with it. A lazy district's (Footprint.district) are built by `wake` (a player came
 * near, or `near`/`apply` reached into it: its first hit) and dropped by `free` once it stands whole again, so a big
 * area costs nothing until someone is there. Its chunks are the same either way (`eager` builds every district now).
 *
 * Miami's polygon buildings (docs/miami/ARCHITECTURE.md section 9) are one table each, built at the building's first
 * hit from the source `setPolySource` gave (`near` reaching its footprint, `apply`/`destroy` naming one of its chunk
 * ids) and dropped by `freePoly` once it stands whole. They are kept apart from the slots above (a map by blockout
 * index), so nothing here costs the core city more for their being possible. Their rules run on `Table.rule` (boxes in
 * the building's own frame); their chunks, mounds and fields are in the world, turned by `yaw`.
 */
export class Destruction {
  /** The core city's chunks (slot 0), by id. A district's are reached through `chunk(id)`. */
  readonly chunks: Chunk[] = [];
  /** The core city's buildings, by index. A district's are reached through `building(index)` and `loadedBuildings()`. */
  readonly buildings: DestructibleBuilding[] = [];
  /** The layout's lazy districts, in slot order (a slot is a Miami district's canonical one, so they need not run 1, 2, 3). */
  readonly districts: readonly LazyDistrict[];
  /**
   * When set, `near` builds only the districts it allows on a first hit (the server's Miami zone, miami-zone.ts: a
   * Miami district's table exists only while the zone is awake, so a rocket landing in sleeping Miami builds nothing).
   * `wake` and the ids the server names are not asked.
   */
  districtOpen: ((district: LazyDistrict) => boolean) | null = null;
  /** Tables by slot (0: the core); a district's while it is built. */
  private tables: (Table | undefined)[] = [];
  /** Miami's polygon buildings' tables, by blockout index, while each is built (its first hit to its rebuild). */
  private polyTables = new Map<number, Table>();
  /** Where polygon buildings come from (setPolySource): null far from Miami, or with its destruction switched off. */
  private polySource: PolySource | null = null;
  /** Polygon buildings the source cuts into no chunks at all (a degenerate outline): never asked again. */
  private polyEmpty = new Set<number>();
  /**
   * Polygon chunk ids `apply` was given while there was no source to cut their buildings (a client far from Miami), by
   * blockout index, in the order they came: applied when a source is set, dropped by the building's `restore`.
   */
  private deferred = new Map<number, number[]>();
  /** Each polygon low-rise's walls that stand on a wall when whole (wallReach), worked out on first damage. */
  private wallFeet = new Map<number, Uint8Array>();
  /** Each mansion's pieces' reach when whole (houseReach), by building index, worked out on its first damage. */
  private houseSlack = new Map<number, Uint8Array>();
  /** Each low-rise's wall reach when whole (hangingWalls), worked out on first damage. */
  private wallSlack = new Map<number, Uint8Array>();
  private unders = new Map<number, number>();
  /** Each tower's load-bearing walls per storey (storeyWalls), by building index. */
  private towerWalls = new Map<number, { ids: number[][]; length: number[] }>();
  /**
   * Towers toppling or toppled (phase 5b), by building index, until their rebuild. The server's rule starts one (with
   * `stop` 90 until the server works out where it lands, setTopple); a client hears of it from the server (setTopple).
   * `landed`: its block has come down, and its debris field stands.
   */
  readonly topples = new Map<number, Topple & { landed: boolean }>();
  /** Topples the rule started since takeTopples last asked (building indices). */
  private freshTopples: number[] = [];
  /** Every destroyed chunk id still down, in the order it fell. The server streams this to clients; a restore takes a building's ids out. */
  readonly order: number[] = [];
  /**
   * Called with a district's buildings the moment `wake` builds it (by a caller or on its first hit), so the simulation
   * adds their collision before anything breaks: Sim sets it.
   */
  onWake: ((buildings: readonly DestructibleBuilding[], district: LazyDistrict) => void) | null = null;
  /** Times a district has been built (tests and the debug readout). */
  wakes = 0;
  /**
   * Called with a polygon building the moment its table is built (its first hit: `near` reaching it, a chunk id of its
   * own in `destroy` or `apply`, `ensureBuilding`), before anything of it breaks: Sim starts adding its chunks'
   * collision and, once it is all in, takes it out of its shared collider part. `at`: where the query that cut it was
   * (`near`'s point), when there was one.
   */
  onPolyWake: ((building: DestructibleBuilding, at?: { x: number; y: number; z: number }) => void) | null = null;
  /** Times a polygon building has been built (tests and the debug readout). */
  polyWakes = 0;

  /** `eager`: build every lazy district now (tests: the same chunks either way). */
  constructor(private readonly layout: BlockLayout, options: { eager?: boolean } = {}) {
    for (const b of layout.buildings) {
      if (!b.destructible || b.district) continue;
      const { building, chunks } = walkInBuilding(b, layout, this.chunks.length, this.buildings.length);
      this.chunks.push(...chunks);
      this.buildings.push(building);
    }
    // The mansions, after the kit's buildings (so adding them moved no other chunk's id).
    for (const house of housesIn(layout.buildings)) {
      const b = layout.buildings.find((x) => x.id === house.buildings[0])!;
      const first = this.chunks.length;
      const { chunks, parts } = houseChunks(house, first);
      this.chunks.push(...chunks);
      this.buildings.push({ id: b.id, index: this.buildings.length, footprint: b, plan: housePlan(house, b), first, count: chunks.length, fixtures: houseFixtures(house, chunks), house: house.id, houseParts: parts });
    }
    // Caffè Lanterna, after the mansions.
    const cafe = layout.buildings.find((x) => x.id === CAFE.id && x.open);
    if (cafe) {
      const first = this.chunks.length;
      const { chunks } = cafeChunks(first);
      this.chunks.push(...chunks);
      this.buildings.push({ id: cafe.id, index: this.buildings.length, footprint: cafe, plan: outlinePlan(cafe, [0], CAFE_ROOF_TOP), first, count: chunks.length, fixtures: cafeFixtures(chunks), bespoke: 'cafe' });
    }
    // The bank, after the café: everything but its vault's block (bank/chunks.ts).
    const bank = layout.buildings.find((x) => x.id === BANK_BUILDING_ID && x.open);
    if (bank) {
      const first = this.chunks.length;
      const { chunks, parts } = bankChunks(first);
      this.chunks.push(...chunks);
      this.buildings.push({ id: bank.id, index: this.buildings.length, footprint: bank, plan: outlinePlan(bank, [0, GROUND_TOP], BANK_ROOF), first, count: chunks.length, fixtures: bankFixtures(chunks), bespoke: 'bank', bespokeParts: parts });
    }
    const core = newTable(0, this.chunks, this.buildings);
    this.tables[0] = core;
    this.districts = districtsOf(layout);
    if (options.eager) for (const d of this.districts) this.wake(d.name);
  }

  private tableOfId(id: number): Table | undefined {
    const slot = Math.floor(id / MAX_TABLE_CHUNKS);
    return slot < POLY_SLOT ? this.tables[slot] : this.polyTables.get(slot - POLY_SLOT);
  }

  private tableOf(b: DestructibleBuilding): Table {
    return b.poly ? this.polyTables.get(b.poly.b)! : this.tables[b.index >>> DISTRICT_INDEX_SHIFT]!;
  }

  /** A chunk by id, core, a built district's or a built polygon building's (undefined: no such chunk, or its table isn't built). */
  chunk(id: number): Chunk | undefined {
    if (id < MAX_TABLE_CHUNKS) return this.chunks[id];
    const t = this.tableOfId(id);
    return t?.chunks[id - t.base];
  }

  /** A building by index, core, a built district's or a built polygon building's. */
  building(index: number): DestructibleBuilding | undefined {
    if (index < MAX_TABLE_BUILDINGS) return this.buildings[index];
    if (index >= POLY_INDEX) return this.polyTables.get(index - POLY_INDEX)?.buildings[0];
    const t = this.tables[index >>> DISTRICT_INDEX_SHIFT];
    return t?.buildings[index - t.indexBase];
  }

  /** A building's chunks, in id order (from its own table: core, district or its own). */
  chunksOf(b: DestructibleBuilding): Chunk[] {
    const t = this.tableOf(b);
    return t.chunks.slice(b.first - t.base, b.first - t.base + b.count);
  }

  /** Every building whose table is built: the core's, then each built district's, then the built polygon buildings (in the order they were built). */
  *loadedBuildings(): IterableIterator<DestructibleBuilding> {
    for (const t of this.tables) if (t) yield* t.buildings;
    for (const t of this.polyTables.values()) yield* t.buildings;
  }

  /** The polygon buildings whose tables are built, in the order they were built. */
  polyBuilt(): DestructibleBuilding[] {
    return [...this.polyTables.values()].map((t) => t.buildings[0]!);
  }

  /** Where polygon buildings come from now (setPolySource), or null. */
  get polys(): PolySource | null {
    return this.polySource;
  }

  /**
   * Gives (or with null, takes away) the source of Miami's polygon buildings (world/miami/poly-source.ts polySource).
   *
   * With a source: `near` cuts every destructible building its query reaches, `destroy`/`apply` the building of a
   * polygon chunk id, and `ensureBuilding` the one of an index, each telling `onPolyWake` first. Chunk ids kept aside
   * while there was none are applied now (their buildings cut, `onPolyWake` told): returned, as `apply` returns them.
   *
   * Without one: every built polygon table is dropped here, whole or not. A damaged one's fallen ids leave `order` and
   * are kept aside (so a client that walks out of Miami's range and back sees the same holes); its topple is kept. Its
   * collision is the caller's to take out first (Sim.setMiamiPoly does). A server stands them up first (Sim.freeAllPoly),
   * so it keeps nothing aside.
   */
  setPolySource(source: PolySource | null): number[] {
    if (source === this.polySource) return [];
    for (const b of [...this.polyTables.keys()]) this.shelvePoly(b);
    this.polyEmpty.clear();
    this.polySource = source;
    if (!source) return [];
    const kept = [...this.deferred.entries()].sort((p, q) => p[0] - q[0]);
    this.deferred.clear();
    const out: number[] = [];
    for (const [, ids] of kept) out.push(...this.mark(ids));
    return out;
  }

  /** Drops a built polygon table, keeping its fallen ids aside (setPolySource). */
  private shelvePoly(b: number): void {
    const t = this.polyTables.get(b);
    if (!t) return;
    const down = this.order.filter((id) => id >= t.base && id < t.base + t.chunks.length);
    if (down.length) {
      this.deferred.set(b, down);
      let w = 0;
      for (const id of this.order) if (id < t.base || id >= t.base + t.chunks.length) this.order[w++] = id;
      this.order.length = w;
    }
    this.forgetPoly(t);
  }

  /** Takes a polygon table and everything worked out for its building away. */
  private forgetPoly(t: Table): void {
    const b = t.buildings[0]!;
    this.wallSlack.delete(b.index);
    this.wallFeet.delete(b.index);
    this.towerWalls.delete(b.index);
    this.houseSlack.delete(b.index);
    if (this.unders.size) for (const c of t.chunks) this.unders.delete(c.id);
    this.polyTables.delete(b.poly!.b);
  }

  /** Builds polygon building `b`'s table if there is a source and it isn't built, telling `onPolyWake`. */
  private wakePoly(b: number, at?: { x: number; y: number; z: number }): Table | undefined {
    const had = this.polyTables.get(b);
    if (had) return had;
    const source = this.polySource;
    if (!source || !Number.isInteger(b) || b < 0 || b >= source.count || !source.destructible[b] || this.polyEmpty.has(b)) return undefined;
    const t = polyTable(source, b);
    if (!t) {
      this.polyEmpty.add(b);
      return undefined;
    }
    this.polyTables.set(b, t);
    this.polyWakes++;
    this.onPolyWake?.(t.buildings[0]!, at);
    return t;
  }

  /**
   * Drops a polygon building's table (by building index) once it stands whole with no topple: back to its prism in the
   * shared collider part and the massing (Sim.freePolyBuilding does the collision). Returns the building, or null if it
   * isn't built, isn't whole or has toppled (restore it first).
   */
  freePoly(index: number): DestructibleBuilding | null {
    const t = index >= POLY_INDEX ? this.polyTables.get(index - POLY_INDEX) : undefined;
    if (!t || t.alive.includes(0) || this.topples.has(index)) return null;
    this.forgetPoly(t);
    return t.buildings[0]!;
  }

  /** How much is held for polygon buildings (tests and the debug readout): a freed building leaves nothing in any of these. */
  get polyCounts(): { tables: number; chunks: number; deferred: number; empty: number; wallSlack: number; wallFeet: number; towerWalls: number; unders: number; neighbours: number } {
    let chunks = 0;
    let neighbours = 0;
    for (const t of this.polyTables.values()) {
      chunks += t.chunks.length;
      neighbours += t.neighbours.length;
    }
    const mine = (m: Map<number, unknown>): number => {
      let n = 0;
      for (const k of m.keys()) if (k >= POLY_INDEX) n++;
      return n;
    };
    let unders = 0;
    for (const id of this.unders.keys()) if (id >= POLY_SLOT * MAX_TABLE_CHUNKS) unders++;
    return { tables: this.polyTables.size, chunks, deferred: this.deferred.size, empty: this.polyEmpty.size, wallSlack: mine(this.wallSlack), wallFeet: mine(this.wallFeet), towerWalls: mine(this.towerWalls), unders, neighbours };
  }

  /** A district by name. */
  district(name: string): LazyDistrict | undefined {
    return this.districts.find((d) => d.name === name);
  }

  /** Whether a district's table is built. */
  built(name: string): boolean {
    const d = this.district(name);
    return !!d && !!this.tables[d.slot];
  }

  /** Every chunk in a built table (core included): tests and the debug readout. */
  get loadedChunks(): number {
    let n = 0;
    for (const t of this.tables) if (t) n += t.chunks.length;
    for (const t of this.polyTables.values()) n += t.chunks.length;
    return n;
  }

  /**
   * Builds a district's chunk table (its buildings in layout order, fractured exactly as the core's are) and tells
   * `onWake`. Returns its buildings, or null if it was already built (or no such district).
   */
  wake(name: string): DestructibleBuilding[] | null {
    const d = this.district(name);
    if (!d || this.tables[d.slot]) return null;
    const base = d.slot << DISTRICT_ID_SHIFT;
    const indexBase = d.slot << DISTRICT_INDEX_SHIFT;
    const chunks: Chunk[] = [];
    const buildings: DestructibleBuilding[] = [];
    for (const b of d.footprints) {
      const made = walkInBuilding(b, this.layout, base + chunks.length, indexBase + buildings.length);
      chunks.push(...made.chunks);
      buildings.push(made.building);
    }
    this.tables[d.slot] = newTable(d.slot, chunks, buildings);
    this.wakes++;
    this.onWake?.(buildings, d);
    return buildings;
  }

  /** Builds the table (a district's, or a polygon building's) a chunk id or a building index belongs to, if it isn't (its first hit, or a server's word). */
  private ensureSlot(slot: number): void {
    if (slot >= POLY_SLOT) {
      this.wakePoly(slot - POLY_SLOT);
      return;
    }
    if (slot === 0 || this.tables[slot]) return;
    const d = this.districts.find((x) => x.slot === slot);
    if (d) this.wake(d.name);
  }

  /** Builds the district (or the polygon building) of a building index the server named (a rebuild, a topple) if it isn't built. */
  ensureBuilding(index: number): DestructibleBuilding | undefined {
    this.ensureSlot(buildingSlot(index));
    return this.building(index);
  }

  /**
   * Drops a district's table. Only a district standing whole can go (rebuild its damaged buildings first: Sim.freeDistrict
   * does). Returns its buildings (their collision to take out), or null if it wasn't built or isn't whole.
   */
  free(name: string): DestructibleBuilding[] | null {
    const d = this.district(name);
    const t = d && this.tables[d.slot];
    if (!t) return null;
    if (t.alive.includes(0)) return null;
    for (const b of t.buildings) {
      if (this.topples.has(b.index)) return null;
    }
    for (const b of t.buildings) {
      this.houseSlack.delete(b.index);
      this.wallSlack.delete(b.index);
      this.towerWalls.delete(b.index);
    }
    for (const c of t.chunks) this.unders.delete(c.id);
    this.tables[d.slot] = undefined;
    return t.buildings;
  }

  isAlive(id: number): boolean {
    if (id < MAX_TABLE_CHUNKS) return this.tables[0]!.alive[id] === 1;
    const t = this.tableOfId(id);
    return !!t && t.alive[id - t.base] === 1;
  }

  get destroyedCount(): number {
    return this.order.length;
  }

  /** The building a chunk belongs to. */
  buildingOf(id: number): DestructibleBuilding {
    const t = this.tableOfId(id)!;
    return t.buildings[t.owner[id - t.base]!]!;
  }

  /**
   * The mound building `b`'s fallen upper storeys leave (moundOf), or null. A polygon building's is worked out in its
   * frame and given with its centre in the world and the frame's turn (Mound.yaw).
   */
  mound(b: DestructibleBuilding): Mound | null {
    const t = this.topples.get(b.index);
    const tab = this.tableOf(b);
    const at = (id: number): Chunk => tab.rule[id - tab.base]!;
    const dead = (id: number): boolean => !tab.alive[id - tab.base];
    // A toppled block came down somewhere else (its field): it leaves no heap over the footprint.
    return placed(b, moundOf(b, at, t ? (id) => dead(id) && !inBlock(at(id), t.storey) : dead));
  }

  /**
   * The debris field a toppled building's block left along the line it fell, once it has landed (toppleField). A
   * polygon building's lies along its frame's axis: its centre in the world, turned by the frame's yaw (Mound.yaw).
   */
  field(b: DestructibleBuilding): Mound | null {
    const t = this.topples.get(b.index);
    if (!t?.landed) return null;
    const f = toppleField(toppleBlock(b.footprint, b.plan.storeys, t.storey, t.dir), t.stop);
    return placed(b, { x: f.x, y: 0, z: f.z, hx: f.hx, hz: f.hz, h: f.h, spread: f.spread });
  }

  /**
   * Whether chunk `id` lies wholly within mound `m`'s foot (`m` from `mound` or `field` of the chunk's own building): it
   * leaves no rubble of its own there. In the building's frame for a polygon building, as the mound was worked out.
   */
  inMound(id: number, m: Mound): boolean {
    const t = this.tableOfId(id);
    const c = t?.rule[id - t.base];
    if (!c) return false;
    const at = t!.poly ? worldToFrame(t!.poly.frame, m.x, m.z) : m;
    return Math.abs(c.x - at.x) + c.hx <= m.hx + m.spread && Math.abs(c.z - at.z) + c.hz <= m.hz + m.spread;
  }

  /** Whether a chunk went with its building's toppled block (and so lands in the field, not over the footprint). */
  toppled(id: number): boolean {
    if (!this.topples.size) return false;
    const t = this.topples.get(this.buildingOf(id).index);
    return !!t && inBlock(this.chunk(id)!, t.storey);
  }

  /**
   * Sets a topple as the server decided it (the server, once it knows where it lands; a client, from the server). A
   * polygon building's with no source to cut it (a client far from Miami) is kept for when its chunks are applied.
   */
  setTopple(t: Topple, landed = false): void {
    this.ensureSlot(buildingSlot(t.building));
    this.topples.set(t.building, { ...t, landed });
  }

  /** A topple's block has come down: its field stands. Returns whether that changed anything. */
  landTopple(index: number): boolean {
    const t = this.topples.get(index);
    if (!t || t.landed) return false;
    t.landed = true;
    return true;
  }

  /** Buildings whose storey rule started a topple since the last call. */
  takeTopples(): number[] {
    const out = this.freshTopples;
    this.freshTopples = [];
    return out;
  }

  downIn(building: DestructibleBuilding): number {
    const t = this.tableOf(building);
    if (!t) return 0;
    let n = 0;
    for (let i = building.first - t.base, end = i + building.count; i < end; i++) if (!t.alive[i]) n++;
    return n;
  }

  /**
   * Standing chunks whose box comes within `radius` of a point. A query reaching into a lazy district that isn't built
   * builds it first: that's its first hit (a shell landing there with nobody near). With `blast`, an explosion's: its
   * reach into each polygon building is capped by that building's size (POLY_BLAST_SHARE); the core's and the
   * districts' chunks, a car's impact and a topple's landing (no `blast`) take the whole radius.
   */
  near(x: number, y: number, z: number, radius: number, blast = false): number[] {
    for (const d of this.districts) {
      if (!this.tables[d.slot] && districtDistance(d, x, z) <= radius && (!this.districtOpen || this.districtOpen(d))) this.wake(d.name);
    }
    // A polygon building the query reaches that isn't cut yet: this is its first hit.
    const source = this.polySource;
    if (source) {
      for (const b of source.near(x, z, radius)) if (!this.polyTables.has(b) && y - radius <= source.base[b]! + source.top[b]!) this.wakePoly(b, { x, y, z });
    }
    if (this.polyTables.size) {
      const poly = this.nearPoly(x, y, z, radius, blast);
      if (poly.length) return this.nearTables(x, y, z, radius).concat(poly);
    }
    return this.nearTables(x, y, z, radius);
  }

  /** `near` over the built polygon buildings: candidates through each one's frame grid, then the distance to the chunk's own turned box. Sorted by id. */
  private nearPoly(x: number, y: number, z: number, whole: number, blast: boolean): number[] {
    const out: number[] = [];
    for (const t of this.polyTables.values()) {
      const frame = t.poly!.frame;
      const f = t.buildings[0]!.footprint;
      const radius = blast ? Math.min(whole, Math.max(POLY_BLAST_FLOOR, POLY_BLAST_SHARE * Math.min(f.w, f.d))) : whole;
      const r2 = radius * radius;
      const { x: u, z: v } = worldToFrame(frame, x, z);
      const fu = Math.max(0, Math.abs(u - f.x) - f.w / 2);
      const fv = Math.max(0, Math.abs(v - f.z) - f.d / 2);
      if (fu * fu + fv * fv > r2) continue;
      const from = out.length;
      for (let gx = Math.floor((u - radius) / GRID); gx <= Math.floor((u + radius) / GRID); gx++) {
        for (let gz = Math.floor((v - radius) / GRID); gz <= Math.floor((v + radius) / GRID); gz++) {
          const list = t.grid.get(gx * 65536 + gz);
          if (!list) continue;
          for (const id of list) {
            const i = id - t.base;
            if (!t.alive[i]) continue;
            const c = t.chunks[i]!;
            const r = t.rule[i]!;
            const dy = Math.max(0, Math.abs(y - c.y) - c.hy);
            let dx: number;
            let dz: number;
            const cos = t.skew ? t.skew[i * 2]! : NaN;
            if (cos === cos) {
              // In the chunk's own turn (from the frame's): its local +x is the frame's (cos, -sin).
              const sin = t.skew![i * 2 + 1]!;
              const [du, dv] = [u - r.x, v - r.z];
              dx = Math.max(0, Math.abs(du * cos - dv * sin) - c.hx);
              dz = Math.max(0, Math.abs(du * sin + dv * cos) - c.hz);
            } else {
              dx = Math.max(0, Math.abs(u - r.x) - r.hx);
              dz = Math.max(0, Math.abs(v - r.z) - r.hz);
            }
            if (dx * dx + dy * dy + dz * dz <= r2) out.push(id);
          }
        }
      }
      // (A chunk over several grid cells comes up once.)
      if (out.length - from > 1) {
        const mine = [...new Set(out.splice(from))].sort((a, b) => a - b);
        for (const id of mine) out.push(id);
      }
    }
    // Tables are in the order they were built: by id over all of them.
    return this.polyTables.size > 1 ? out.sort((a, b) => a - b) : out;
  }

  /** `near` over the core and the built districts. */
  private nearTables(x: number, y: number, z: number, radius: number): number[] {
    const out = new Set<number>();
    for (const t of this.tables) {
      if (!t) continue;
      for (let gx = Math.floor((x - radius) / GRID); gx <= Math.floor((x + radius) / GRID); gx++) {
        for (let gz = Math.floor((z - radius) / GRID); gz <= Math.floor((z + radius) / GRID); gz++) {
          for (const id of t.grid.get(gx * 65536 + gz) ?? []) {
            const i = id - t.base;
            if (!t.alive[i] || out.has(id)) continue;
            const c = t.chunks[i]!;
            const dx = Math.max(0, Math.abs(x - c.x) - c.hx);
            const dy = Math.max(0, Math.abs(y - c.y) - c.hy);
            const dz = Math.max(0, Math.abs(z - c.z) - c.hz);
            if (dx * dx + dy * dy + dz * dz <= radius * radius) out.add(id);
          }
        }
      }
    }
    return [...out].sort((a, b) => a - b);
  }

  private neighboursOf(id: number): number[] {
    const t = this.tableOfId(id)!;
    let list = t.neighbours[id - t.base];
    if (list) return list;
    // First damage to this building: work out every neighbour list in it at once.
    const b = t.buildings[t.owner[id - t.base]!]!;
    const lo = b.first - t.base;
    const hi = lo + b.count;
    neighbourLists(t.rule, lo, hi, ownDrawn(b) ? HOUSE_TOUCH : TOUCH, t.base, t.neighbours, !!b.poly);
    list = t.neighbours[id - t.base]!;
    return list;
  }

  /** Breaks chunks, then collapses whatever lost its support. Returns every newly destroyed id. */
  destroy(ids: readonly number[]): number[] {
    const fallen = this.mark(ids);
    if (fallen.length === 0) return fallen;
    const buildings = new Set(fallen.map((id) => this.buildingOf(id)));
    const unsupported: number[] = [];
    for (const b of buildings) {
      if (ownDrawn(b)) {
        this.unsupportedHouse(b, unsupported);
        continue;
      }
      const t = this.tableOf(b);
      const supported = new Uint8Array(b.count);
      const queue: number[] = [];
      for (let id = b.first; id < b.first + b.count; id++) {
        const c = t.rule[id - t.base]!;
        if (t.alive[id - t.base] && c.y - c.hy <= TOUCH) {
          supported[id - b.first] = 1;
          queue.push(id);
        }
      }
      // A tower's partitions are light interior walls: they stand while something holds them, but they hold up nothing
      // (its facade carries the floors, so knocking out a storey's walls all round brings down everything above it).
      const light = b.plan.tower;
      while (queue.length) {
        const id = queue.pop()!;
        const c = t.rule[id - t.base]!;
        // (Except the roof bulkhead's walls, which hold up its cap and the lintel over its door.)
        if (light && c.kind === 'partition' && c.y - c.hy < b.plan.storeys.roof - 0.01) continue;
        for (const n of this.neighboursOf(id)) {
          if (t.alive[n - t.base] && !supported[n - b.first]) {
            supported[n - b.first] = 1;
            queue.push(n);
          }
        }
      }
      if (!b.plan.tower) this.hangingWalls(b, supported);
      for (let id = b.first; id < b.first + b.count; id++) if (t.alive[id - t.base] && !supported[id - b.first]) unsupported.push(id);
      if (b.plan.tower) this.failedStoreys(b, supported, unsupported);
    }
    return fallen.concat(this.mark(unsupported));
  }

  /**
   * A low-rise's walls stand on what is under them, not on bare connection: plain connection let one standing corner
   * pillar hold up a ten-metre run of upper wall and parapet beside it (#955). A wall piece may hang beside at most
   * WALL_REACH pieces out from a wall that stands on something (or as far as it did when the building was whole: a
   * lintel over a doorway), and never from what is over it or from a slab or roof beside it. Clears `supported` for the
   * walls that fail; slabs and roofs keep plain connection, and are worked out again without the walls that fell.
   */
  private hangingWalls(b: DestructibleBuilding, supported: Uint8Array): void {
    const t = this.tableOf(b);
    if (!this.wallSlack.has(b.index)) this.wallSlack.set(b.index, this.wallReach(b, () => true));
    const slack = this.wallSlack.get(b.index)!;
    for (let pass = 0; pass < 4; pass++) {
      const reach = this.wallReach(b, (id) => t.alive[id - t.base] === 1 && supported[id - b.first] === 1);
      let dropped = false;
      for (let id = b.first; id < b.first + b.count; id++) {
        const i = id - b.first;
        if (!supported[i] || t.rule[id - t.base]!.kind !== 'wall') continue;
        if (reach[i]! > Math.max(WALL_REACH, slack[i]!)) {
          supported[i] = 0;
          dropped = true;
        }
      }
      if (!dropped) return;
      // Whatever only those walls held up goes with them: connection again from the ground, through what still stands.
      const held = new Uint8Array(b.count);
      const queue: number[] = [];
      for (let id = b.first; id < b.first + b.count; id++) {
        const c = t.rule[id - t.base]!;
        if (supported[id - b.first] && c.y - c.hy <= TOUCH) {
          held[id - b.first] = 1;
          queue.push(id);
        }
      }
      while (queue.length) {
        for (const n of this.neighboursOf(queue.pop()!)) {
          if (supported[n - b.first] && !held[n - b.first]) {
            held[n - b.first] = 1;
            queue.push(n);
          }
        }
      }
      supported.set(held);
    }
  }

  /**
   * How many wall pieces out sideways each of a low-rise's wall pieces is from one standing on something (255: more
   * than 254, or held by nothing). A 0-1 search from the pieces on the ground: standing on a piece costs nothing (a wall
   * on a slab included), beside a wall one; nothing hangs from what's over it, and a wall isn't held from beside by a
   * slab or roof. Non-wall pieces are sources only, at their own connection.
   */
  private wallReach(b: DestructibleBuilding, standing: (id: number) => boolean): Uint8Array {
    const t = this.tableOf(b);
    // A polygon building's floor tiles run out under its walls to the outline (the kit's stop inside them), so every
    // upper wall is "on" its storey's floor: there, only a wall that had no wall under it when whole (an upper prism's
    // first row on the roof below, a setback) stands on a slab; the rest stand on walls, as the kit's do.
    const feet = b.poly ? this.wallFeetOf(b) : null;
    const reach = new Uint8Array(b.count).fill(255);
    const deque: number[] = [];
    for (let id = b.first; id < b.first + b.count; id++) {
      const c = t.rule[id - t.base]!;
      if (standing(id) && (c.kind !== 'wall' || c.y - c.hy <= TOUCH)) {
        reach[id - b.first] = 0;
        deque.push(id);
      }
    }
    // Grounded walls first, then the rest by cost (a small bucket queue: costs only go up by one).
    const buckets: number[][] = [deque];
    for (let cost = 0; cost < buckets.length; cost++) {
      const bucket = buckets[cost] ?? [];
      for (let k = 0; k < bucket.length; k++) {
        const id = bucket[k]!;
        if (reach[id - b.first] !== cost) continue;
        const c = t.rule[id - t.base]!;
        for (const n of this.neighboursOf(id)) {
          const o = t.rule[n - t.base]!;
          if (o.kind !== 'wall' || !standing(n)) continue;
          // On it means over it in plan too: a parapet edge-on to the roof deck inside it doesn't stand on the deck.
          const over = Math.abs(o.x - c.x) < o.hx + c.hx - 0.05 && Math.abs(o.z - c.z) < o.hz + c.hz - 0.05;
          const on = o.y > c.y + c.hy && over;
          if (!on && o.y < c.y - c.hy) continue;
          // Beside a slab or roof holds a wall up not at all.
          if (!on && c.kind !== 'wall') continue;
          if (feet && on && c.kind !== 'wall' && feet[n - b.first]) continue;
          const next = on ? cost : cost + 1;
          if (next >= 255 || next >= reach[n - b.first]!) continue;
          reach[n - b.first] = next;
          (buckets[next] ??= []).push(n);
        }
      }
    }
    return reach;
  }

  /** A polygon building's wall pieces that stand on another wall piece when it is whole (1), by id - first: worked out once. */
  private wallFeetOf(b: DestructibleBuilding): Uint8Array {
    let feet = this.wallFeet.get(b.index);
    if (feet) return feet;
    const t = this.tableOf(b);
    feet = new Uint8Array(b.count);
    for (let id = b.first; id < b.first + b.count; id++) {
      const c = t.rule[id - t.base]!;
      if (c.kind !== 'wall') continue;
      for (const n of this.neighboursOf(id)) {
        const o = t.rule[n - t.base]!;
        if (o.kind !== 'wall' || !(o.y > c.y + c.hy)) continue;
        if (Math.abs(o.x - c.x) < o.hx + c.hx - 0.05 && Math.abs(o.z - c.z) < o.hz + c.hz - 0.05) feet[n - b.first] = 1;
      }
    }
    this.wallFeet.set(b.index, feet);
    return feet;
  }

  /**
   * A tower's storeys hold up what is over them through their facade walls, not by bare connection (one standing column
   * of panels would otherwise hold up forty metres of building). The lowest storey whose standing wall length is under
   * STOREY_HOLD of its intact length fails: its walls and partitions and everything above it come down, onto the slab
   * under it. Three or more storeys coming down at once (STOREY_CRUSH) smash on through everything below to the street.
   * Adds to `out` the still-supported chunks that go.
   */
  private failedStoreys(b: DestructibleBuilding, supported: Uint8Array, out: number[]): void {
    const t = this.tableOf(b);
    const walls = this.storeyWalls(b);
    // A toppled tower's block is gone: only its stump's storeys are left to fail.
    const toppled = this.topples.get(b.index);
    const top = toppled ? toppled.storey - 1 : b.plan.storeys.floors;
    let failed = -1;
    for (let storey = 0; storey <= top && failed < 0; storey++) {
      let standing = 0;
      for (const id of walls.ids[storey]!) if (t.alive[id - t.base] && supported[id - b.first]) standing += this.wallLength(id);
      if (standing < STOREY_HOLD * walls.length[storey]!) failed = storey;
    }
    if (failed < 0) return;
    // Lopsided: the block over it tips toward the weak side instead (once: a toppled tower's stump only drops).
    const dir = toppled ? -1 : this.lopsided(b, walls.ids[failed]!, supported);
    if (dir >= 0) {
      this.topples.set(b.index, { building: b.index, storey: failed, dir: dir as ToppleDir, seed: 0, start: 0, stop: 90, landed: false });
      this.freshTopples.push(b.index);
    }
    const all = dir < 0 && top - failed + 1 >= STOREY_CRUSH;
    for (let id = b.first; id < b.first + b.count; id++) {
      if (!t.alive[id - t.base] || !supported[id - b.first]) continue;
      const c = t.rule[id - t.base]!;
      // A slab is the floor of its storey: the failed storey's own floor stays, on the storey under it.
      const goes = all || c.storey > failed || (c.storey === failed && c.kind !== 'slab');
      if (!goes) continue;
      supported[id - b.first] = 0;
      out.push(id);
    }
  }

  /**
   * Which way a failing storey's block falls (ToppleDir), or -1 to drop straight: toward a side whose walls are all but
   * gone, or away from where the standing walls' centre sits when that is more than TOPPLE_OFFSET of the half-width off.
   */
  private lopsided(b: DestructibleBuilding, walls: readonly number[], supported: Uint8Array): number {
    const t = this.tableOf(b);
    const f = b.footprint;
    // Per side (+x, -x, +z, -z): intact and standing length; and the standing walls' length-weighted centre.
    const whole = [0, 0, 0, 0];
    const up = [0, 0, 0, 0];
    let [sx, sz, sl] = [0, 0, 0];
    for (const id of walls) {
      const c = t.rule[id - t.base]!;
      const len = this.wallLength(id);
      // (A polygon wall's side is its outward normal's, from its fracture: a wall round a courtyard faces in.)
      const side = t.poly ? t.poly.wallSide[id - t.base]! & 3 : c.hx >= c.hz ? (c.z > f.z ? 2 : 3) : c.x > f.x ? 0 : 1;
      whole[side]! += len;
      if (!t.alive[id - t.base] || !supported[id - b.first]) continue;
      up[side]! += len;
      sx += c.x * len;
      sz += c.z * len;
      sl += len;
    }
    const ox = sl ? (sx / sl - f.x) / (f.w / 2) : 0;
    const oz = sl ? (sz / sl - f.z) / (f.d / 2) : 0;
    // How far toward each side the centre sits away from it (the fall's lean).
    const lean = [-ox, ox, -oz, oz];
    let best = -1;
    for (let d = 0; d < 4; d++) {
      if (!whole[d] || up[d]! / whole[d]! > TOPPLE_GONE) continue;
      if (best < 0 || up[d]! / whole[d]! < up[best]! / whole[best]! - 1e-6 || (Math.abs(up[d]! / whole[d]! - up[best]! / whole[best]!) <= 1e-6 && lean[d]! > lean[best]!)) best = d;
    }
    if (best < 0) for (let d = 0; d < 4; d++) if (lean[d]! > TOPPLE_OFFSET && (best < 0 || lean[d]! > lean[best]!)) best = d;
    // It tips over only while the far side still stands to push it over (gone all round, it drops straight).
    const far = best ^ 1;
    if (best < 0 || !whole[far] || up[far]! / whole[far]! < TOPPLE_HOLD) return -1;
    return best;
  }

  /** A wall panel's length along its facade (a polygon wall piece's real length along its wall, from its fracture). */
  private wallLength(id: number): number {
    if (id >= POLY_SLOT * MAX_TABLE_CHUNKS) {
      const t = this.tableOfId(id)!;
      return t.poly!.wallLength[id - t.base]!;
    }
    const c = this.chunk(id)!;
    return 2 * Math.max(c.hx, c.hz);
  }

  /**
   * A tower's load-bearing wall panels per storey (full-height ones: not lintels over doors, not the parapet), worked out once.
   *
   * A polygon tower's wall pieces are all whole rows of a prism, but a prism that starts part-way up a band (a tower on
   * a podium whose roof isn't on a band line) has a first row whose foot is above that band's floor: by the full-height
   * test those don't count, so the band is carried by the prisms that do start at its floor (the podium's top row), and
   * goes when half of those are gone. Where a band has no wall starting at its floor at all (6 of Miami's 1,024 towers
   * have one such band), every wall piece in it counts: otherwise it could never fail by this rule.
   */
  private storeyWalls(b: DestructibleBuilding): { ids: number[][]; length: number[] } {
    let w = this.towerWalls.get(b.index);
    if (w) return w;
    const t = this.tableOf(b);
    const s = b.plan.storeys;
    const ids: number[][] = Array.from({ length: s.floors + 1 }, () => []);
    const length = new Array<number>(s.floors + 1).fill(0);
    for (let id = b.first; id < b.first + b.count; id++) {
      const c = t.rule[id - t.base]!;
      if (c.kind !== 'wall' || c.y - c.hy >= s.roof - 0.05) continue;
      const floor = c.storey === 0 ? 0 : s.ground + (c.storey - 1) * s.floorHeight;
      if (c.y - c.hy > floor + 0.05) continue;
      ids[c.storey]!.push(id);
      length[c.storey]! += this.wallLength(id);
    }
    if (b.poly && length.includes(0)) {
      const bare = length.map((l) => l === 0);
      for (let id = b.first; id < b.first + b.count; id++) {
        const c = t.rule[id - t.base]!;
        if (c.kind !== 'wall' || !bare[c.storey]) continue;
        ids[c.storey]!.push(id);
        length[c.storey]! += this.wallLength(id);
      }
    }
    w = { ids, length };
    this.towerWalls.set(b.index, w);
    return w;
  }

  /**
   * A mansion's standing chunks that lost their support. Its pieces are hand-built and joined every way, so plain
   * connection would let one wing hold up the whole house: here a piece is held by what it stands on (or the ground,
   * or a piece that never falls), and only HOUSE_REACH pieces out sideways from that, never hanging under anything. Knock out the walls
   * of a storey and what's over them comes down, bar the ends that still reach a standing wall.
   */
  private unsupportedHouse(b: DestructibleBuilding, out: number[]): void {
    const t = this.tableOf(b);
    const alive = (id: number): boolean => t.alive[id - t.base] === 1;
    const at = (id: number): Chunk => t.rule[id - t.base]!;
    // How far out each piece reaches when the house is whole: a cantilever (Casa Luma's upper level over the pool)
    // holds on as long as its own support does.
    if (!this.houseSlack.has(b.index)) this.houseSlack.set(b.index, this.houseReach(b, () => true, 254));
    const slack = this.houseSlack.get(b.index)!;
    const reach = this.houseReach(b, alive, HOUSE_REACH, slack);
    // A roof's colliders are strips side by side under one drawn roof: when one goes they all go.
    const heavy = (c: Chunk): boolean => 4 * c.hx * c.hz > HOUSE_HEAVY;
    const queue: number[] = [];
    for (let id = b.first; id < b.first + b.count; id++) if (heavy(at(id)) && (!alive(id) || reach[id - b.first] === 255)) queue.push(id);
    while (queue.length) {
      const c = at(queue.pop()!);
      for (const n of this.neighboursOf(c.id)) {
        const o = at(n);
        if (!alive(n) || reach[n - b.first] === 255 || !heavy(o) || Math.abs(o.y - c.y) > 0.05 || Math.abs(o.hy - c.hy) > 0.05) continue;
        reach[n - b.first] = 255;
        queue.push(n);
      }
    }
    for (let id = b.first; id < b.first + b.count; id++) if (alive(id) && reach[id - b.first] === 255) out.push(id);
  }

  /**
   * How many pieces out sideways each of a mansion's standing pieces is from something it stands on (255: held by
   * nothing), up to `limit` (or the piece's own `slack`, if more). A 0-1 search: standing on a held piece costs nothing,
   * beside it one, and nothing hangs from what's over it.
   */
  private houseReach(b: DestructibleBuilding, standing: (id: number) => boolean, limit: number, slack?: Uint8Array): Uint8Array {
    const t = this.tableOf(b);
    const at = (id: number): Chunk => t.rule[id - t.base]!;
    const reach = new Uint8Array(b.count).fill(255);
    const deque: number[] = [];
    for (let id = b.first; id < b.first + b.count; id++) {
      const c = at(id);
      if (standing(id) && (c.y - c.hy <= TOUCH || c.footed)) {
        reach[id - b.first] = 0;
        deque.push(id);
      }
    }
    let head = 0;
    const front: number[] = [];
    // A big piece (a hip roof drawn as one) stands only on something under at least three of its quarters, and any
    // piece only on at least half of what it stands on when whole (props: what holds it up so far).
    const quarters = new Map<number, number>();
    const props = new Map<number, Set<number>>();
    while (front.length || head < deque.length) {
      const id = front.length ? front.pop()! : deque[head++]!;
      const c = at(id);
      const r = reach[id - b.first]!;
      for (const n of this.neighboursOf(id)) {
        if (!standing(n)) continue;
        const o = at(n);
        // On it: its middle over this one's top. Under it: its middle below this one's foot. Else beside it.
        const on = o.y > c.y + c.hy;
        // Nothing hangs from what's over it (a roof over every wall would otherwise hold them all up).
        if (!on && o.y < c.y - c.hy) continue;
        const heavy = 4 * o.hx * o.hz > HOUSE_HEAVY;
        // Nor is a big piece held up from the side.
        if (heavy && !on) continue;
        // Nor a wall or a pane of glass that had something under it when whole (a sill, the wall below): once that is gone
        // it has only its neighbours beside it, which hold nothing up, so it falls. Slabs cantilever, walls do not (a
        // wall that stood on nothing, like glass hung between columns or over a doorway, keeps its reach).
        if (!on && !heavy && o.kind === 'wall' && !o.footed && this.underCount(n) > 0) continue;
        if (on) {
          // Standing on half of what it stood on when whole, at least: an upper wall whose storey below is gone isn't
          // held up by the edge of a wing's roof slab tucked in under its foot.
          let held = props.get(n);
          if (!held) props.set(n, (held = new Set()));
          held.add(id);
          if (held.size * 2 < this.underCount(n)) continue;
        }
        if (heavy) {
          const q = (quarters.get(n) ?? 0) | (1 << ((c.x > o.x ? 1 : 0) + (c.z > o.z ? 2 : 0)));
          quarters.set(n, q);
          if (((q & 1) + ((q >> 1) & 1) + ((q >> 2) & 1) + ((q >> 3) & 1)) < 3) continue;
        }
        const next = on ? r : r + 1;
        if (next > Math.max(limit, slack?.[n - b.first] ?? 0) || next >= reach[n - b.first]!) continue;
        reach[n - b.first] = next;
        if (on) front.push(n);
        else deque.push(n);
      }
    }
    return reach;
  }

  /** How many pieces a chunk stands on when its building is whole (worked out once). */
  private underCount(id: number): number {
    let n = this.unders.get(id);
    if (n !== undefined) return n;
    const t = this.tableOfId(id)!;
    const o = t.rule[id - t.base]!;
    n = this.neighboursOf(id).filter((k) => {
      const c = t.rule[k - t.base]!;
      return o.y > c.y + c.hy;
    }).length;
    this.unders.set(id, n);
    return n;
  }

  /** Applies destruction the server already resolved (collapse included). Returns ids that were still standing. */
  apply(ids: readonly number[]): number[] {
    return this.mark(ids);
  }

  /**
   * Stands a whole building up again (its rebuild). Its ids leave `order`; `remap` turns a cursor into the old `order`
   * (how far a reader had got) into the same place in the new one. Returns the ids that were down.
   */
  restore(index: number): { ids: number[]; remap: (cursor: number) => number } {
    const b = this.building(index);
    if (!b) {
      // A polygon building that isn't cut here (a client far from Miami): what was kept aside for it is over.
      if (index >= POLY_INDEX) {
        this.deferred.delete(index - POLY_INDEX);
        this.topples.delete(index);
      }
      return { ids: [], remap: (c) => c };
    }
    const t = this.tableOf(b);
    const ids: number[] = [];
    for (let id = b.first; id < b.first + b.count; id++) {
      if (t.alive[id - t.base]) continue;
      t.alive[id - t.base] = 1;
      ids.push(id);
    }
    this.topples.delete(index);
    if (ids.length === 0) return { ids, remap: (c) => c };
    // kept[i]: how many of the first i entries of the old order stay.
    const kept = new Uint32Array(this.order.length + 1);
    let w = 0;
    for (let i = 0; i < this.order.length; i++) {
      const id = this.order[i]!;
      const stays = id < b.first || id >= b.first + b.count;
      kept[i + 1] = kept[i]! + (stays ? 1 : 0);
      if (stays) this.order[w++] = id;
    }
    this.order.length = w;
    return { ids, remap: (cursor) => kept[Math.max(0, Math.min(cursor, kept.length - 1))]! };
  }

  private mark(ids: readonly number[]): number[] {
    const out: number[] = [];
    for (const id of ids) {
      if (id < 0 || !Number.isInteger(id)) continue;
      // A district's chunk (or a polygon building's) the server names, or a blast reaches, while its table isn't built: build it first.
      if (id >= MAX_TABLE_CHUNKS) this.ensureSlot(chunkSlot(id));
      const t = this.tableOfId(id);
      if (!t) {
        // No source to cut a polygon building with (a client far from Miami): kept for when there is one.
        const b = this.polySource ? -1 : polyOfChunk(id);
        if (b >= 0) {
          const kept = this.deferred.get(b);
          if (!kept) this.deferred.set(b, [id]);
          else if (!kept.includes(id)) kept.push(id);
        }
        continue;
      }
      const i = id - t.base;
      if (i >= t.chunks.length || !t.alive[i] || t.chunks[i]!.fixed) continue;
      t.alive[i] = 0;
      this.order.push(id);
      out.push(id);
    }
    return out;
  }
}
