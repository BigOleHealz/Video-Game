import type { StaticBox } from '../casino/geometry';
import type { Chunk, ChunkFixture, ChunkKind } from '../destruction';
import { furnitureExtent, type House, type HousePart } from './houses';

/**
 * Lantern Point's mansions as destructible buildings (owner's rule: mansions are not protected). A house is already a
 * list of solid boxes (`House.parts`: walls, glass, slabs, columns, the roofs' bounding boxes), so its chunks are those
 * boxes: a long wall or a run of glass cut into panels about PANEL wide, a floor slab into TILE squares, and a piece
 * drawn as one shape (an arch, a column, a hip roof: `HousePart.whole`) kept whole. Low pieces on the ground (steps,
 * kerbs, the pool's coping, sills under nothing) never fall: they stay plain colliders (`statics`).
 *
 * A chunk that stands on one of those static pieces is footed: it counts as grounded, like one standing on the ground.
 * Deterministic: the same house always gives the same chunks in the same order, so chunk ids are network ids.
 */

/** Wall and glass runs are cut into panels about this wide (m). */
const PANEL = 2.6;
/** Only runs longer than this are cut. */
const CUT_OVER = 3.2;
/** Slabs: tiles about this big (m). */
const TILE = 3;
/** A piece this thin (m) and at least SLAB_SPAN across both ways is a floor or roof slab. */
const SLAB_THICK = 0.6;
const SLAB_SPAN = 1;
/** A piece on the ground no taller than this (m) never falls. */
const STATIC_TOP = 0.5;
/** A piece whose foot is this close to the ground (m) stands on it (on a lawn's or a terrace's finish). */
const GROUND = 0.35;
/** The middle of a wall safe's door above the floor (m): the client draws it there. */
export const SAFE_HEIGHT = 1.4;
/** How close two boxes come to count as touching (m): the houses are hand-built, with small gaps between pieces. */
export const HOUSE_TOUCH = 0.25;

export interface HouseChunking {
  chunks: Chunk[];
  /** By index into `house.parts`: the chunks a solid part was cut into (empty for a static or non-solid part). */
  parts: number[][];
  /** The solid parts that never fall. */
  statics: StaticBox[];
}

/** A solid part's collision box: glass is drawn thin, its collider at least 12 cm thick (as houseStatics). */
export function partBox(p: HousePart): StaticBox {
  const hx = Math.max(p.w / 2, p.face && !p.face.alongX ? 0.06 : 0);
  const hz = Math.max(p.d / 2, p.face && p.face.alongX ? 0.06 : 0);
  return { x: p.x, y: (p.bottom + p.top) / 2, z: p.z, hx, hy: (p.top - p.bottom) / 2, hz };
}

/** Floor heights of a house's storeys, from its rooms (0 is the ground floor). */
export function houseLevels(house: House): number[] {
  return [...new Set([0, ...house.rooms.map((r) => r.floor ?? 0)])].sort((a, b) => a - b);
}

const near = (a: StaticBox, b: StaticBox, gap: number): boolean => Math.abs(a.x - b.x) <= a.hx + b.hx + gap && Math.abs(a.y - b.y) <= a.hy + b.hy + gap && Math.abs(a.z - b.z) <= a.hz + b.hz + gap;

/** Adds a chunk from its corners; returns its id. */
export type AddChunk = (kind: ChunkKind, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => number;

/**
 * Cuts one solid box into chunks: a floor or roof slab (thin, wide, off the ground) into TILE squares, a wall or a run
 * of glass along its length into PANEL-wide panels, and a piece drawn as one shape (`whole`) kept whole.
 */
export function cutPiece(b: StaticBox, whole: boolean, add: AddChunk): number[] {
  const [x0, x1, y0, y1, z0, z1] = [b.x - b.hx, b.x + b.hx, b.y - b.hy, b.y + b.hy, b.z - b.hz, b.z + b.hz];
  const slab = y1 - y0 <= SLAB_THICK && x1 - x0 >= SLAB_SPAN && z1 - z0 >= SLAB_SPAN && y0 > 0.5;
  const kind: ChunkKind = slab ? 'slab' : 'wall';
  if (whole) return [add(kind, x0, x1, y0, y1, z0, z1)];
  const cuts = (lo: number, hi: number, size: number): number[] => {
    const n = hi - lo > (slab ? TILE * 1.2 : CUT_OVER) ? Math.max(1, Math.round((hi - lo) / size)) : 1;
    return Array.from({ length: n + 1 }, (_, i) => lo + ((hi - lo) * i) / n);
  };
  // A slab in tiles both ways; a wall along its length only.
  const alongX = x1 - x0 >= z1 - z0;
  const xs = slab || alongX ? cuts(x0, x1, slab ? TILE : PANEL) : [x0, x1];
  const zs = slab || !alongX ? cuts(z0, z1, slab ? TILE : PANEL) : [z0, z1];
  const ids: number[] = [];
  for (let i = 0; i + 1 < xs.length; i++) for (let k = 0; k + 1 < zs.length; k++) ids.push(add(kind, xs[i]!, xs[i + 1]!, y0, y1, zs[k]!, zs[k + 1]!));
  return ids;
}

export function houseChunks(house: House, firstId: number): HouseChunking {
  const chunks: Chunk[] = [];
  const statics: StaticBox[] = [];
  const levels = houseLevels(house);
  const storeyOf = (y: number): number => Math.max(0, levels.filter((l) => l <= y + 0.3).length - 1);
  const building = house.buildings[0]!;
  const add = (kind: ChunkKind, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): number => {
    const id = firstId + chunks.length;
    chunks.push({ id, building, x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, hz: (z1 - z0) / 2, kind, storey: storeyOf(y0) });
    return id;
  };
  const parts = house.parts.map((p): number[] => {
    if (!p.solid) return [];
    const b = partBox(p);
    if (p.bottom <= GROUND && p.top <= STATIC_TOP) {
      statics.push(b);
      return [];
    }
    return cutPiece(b, !!p.whole, add);
  });
  // Footed: standing on (or against, low down) a piece that never falls.
  for (const c of chunks) {
    if (c.y - c.hy <= GROUND) {
      if (c.y - c.hy > 0.05) c.footed = true;
      continue;
    }
    if (c.y - c.hy <= STATIC_TOP + HOUSE_TOUCH && statics.some((s) => s.y + s.hy <= c.y - c.hy + HOUSE_TOUCH && near(c, s, HOUSE_TOUCH))) c.footed = true;
  }
  // The safe never falls (owner's rule), nor the wall panel it is set in: it stands alone in the rubble, still a safe.
  const s = house.safe;
  for (const c of chunks) {
    if (c.kind === 'wall' && Math.abs(s.x - c.x) <= c.hx + 0.1 && Math.abs(s.z - c.z) <= c.hz + 0.1 && Math.abs(SAFE_HEIGHT - c.y) <= c.hy) {
      c.fixed = true;
      c.footed = true;
    }
  }
  return { chunks, parts, statics };
}

/**
 * The chunk a drawn box that isn't a collider (trim, a floor's finish, a lamp) goes with: the one it overlaps most,
 * or failing that the nearest within reach; -1 for something on the ground that touches none (it never goes).
 */
export function dressOwner(chunks: readonly Chunk[], box: Box, reach = 0.35): number {
  if (box.y0 <= 0.05 && box.y1 <= 0.3) return -1;
  let best = -1;
  let bestScore = -Infinity;
  for (const c of chunks) {
    const ox = Math.min(box.x1, c.x + c.hx + 0.02) - Math.max(box.x0, c.x - c.hx - 0.02);
    const oy = Math.min(box.y1, c.y + c.hy + 0.02) - Math.max(box.y0, c.y - c.hy - 0.02);
    const oz = Math.min(box.z1, c.z + c.hz + 0.02) - Math.max(box.z0, c.z - c.hz - 0.02);
    if (ox > 0 && oy > 0 && oz > 0) {
      const score = ox * oy * oz + 1;
      if (score > bestScore) {
        bestScore = score;
        best = c.id;
      }
      continue;
    }
    const gap = Math.hypot(Math.max(0, -ox), Math.max(0, -oy), Math.max(0, -oz));
    if (gap <= reach && -gap > bestScore) {
      bestScore = -gap;
      best = c.id;
    }
  }
  return best;
}

/** A box from its corners. */
export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

/**
 * A drawn box cut where the chunks it lies across meet (a floor's finish over several slab tiles, a cornice along a
 * run of wall panels), each piece with its owner (dressOwner), so it goes piece by piece with what it is on.
 */
export function dressPieces(chunks: readonly Chunk[], box: Box): { box: Box; owner: number }[] {
  const m = 0.4;
  const by = chunks.filter((c) => c.x + c.hx > box.x0 - m && c.x - c.hx < box.x1 + m && c.y + c.hy > box.y0 - m && c.y - c.hy < box.y1 + m && c.z + c.hz > box.z0 - m && c.z - c.hz < box.z1 + m);
  const owner = dressOwner(by, box);
  if (owner < 0 || by.length < 2) return [{ box, owner }];
  const seams = (lo: number, hi: number, edges: number[]): number[] => [lo, ...[...new Set(edges.filter((e) => e > lo + 0.05 && e < hi - 0.05).map((e) => Math.round(e * 1000) / 1000))].sort((a, b) => a - b), hi];
  const xs = seams(box.x0, box.x1, by.flatMap((c) => [c.x - c.hx, c.x + c.hx]));
  const zs = seams(box.z0, box.z1, by.flatMap((c) => [c.z - c.hz, c.z + c.hz]));
  if (xs.length === 2 && zs.length === 2) return [{ box, owner }];
  const nx = xs.length - 1;
  const nz = zs.length - 1;
  const owners: number[] = [];
  for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) owners.push(dressOwner(by, { x0: xs[i]!, x1: xs[i + 1]!, y0: box.y0, y1: box.y1, z0: zs[k]!, z1: zs[k + 1]! }));
  // Every chunk edge nearby cuts the grid, so a big slab over many walls makes hundreds of cells: join neighbours with
  // one owner into rectangles (greedy, along z then x), or a floor is drawn as thousands of boxes.
  const used = new Uint8Array(nx * nz);
  const out: { box: Box; owner: number }[] = [];
  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < nz; k++) {
      if (used[i * nz + k]) continue;
      const owner = owners[i * nz + k]!;
      let k1 = k + 1;
      while (k1 < nz && !used[i * nz + k1] && owners[i * nz + k1] === owner) k1++;
      let i1 = i + 1;
      for (; i1 < nx; i1++) {
        let same = true;
        for (let q = k; q < k1 && same; q++) same = !used[i1 * nz + q] && owners[i1 * nz + q] === owner;
        if (!same) break;
      }
      for (let a = i; a < i1; a++) for (let q = k; q < k1; q++) used[a * nz + q] = 1;
      out.push({ box: { x0: xs[i]!, x1: xs[i1]!, y0: box.y0, y1: box.y1, z0: zs[k]!, z1: zs[k1]! }, owner });
    }
  }
  return out;
}

/**
 * The chunk each piece of a house's furniture goes with: on the ground floor the ceiling over it (outdoors nothing,
 * -1); upstairs the slab under it; a lamp hanging from a ceiling the slab over it.
 */
export function houseFurnitureOwners(house: House, chunks: readonly Chunk[]): number[] {
  return house.furniture.map((f) => {
    const { hx, hz } = furnitureExtent(f);
    // A lamp hangs from the ceiling over it (on any floor): the lowest slab just over its top.
    if (!f.solid) {
      const hung = ceilingOwner(chunks, f.x, f.y + f.h, f.z);
      if (hung >= 0) return hung;
    }
    const standing = furnitureOwner(chunks, f.x, f.y, f.z);
    if (standing >= 0) return standing;
    if (!f.solid && f.y >= 0.5) {
      const dressed = dressOwner(chunks, { x0: f.x - hx, x1: f.x + hx, y0: f.y, y1: f.y + f.h + 0.3, z0: f.z - hz, z1: f.z + hz });
      if (dressed >= 0) return dressed;
    }
    // On the ground floor, indoors (or on something there, a vase on a console): buried when the ceiling comes down
    // on it. A console poking out of the heap looks like it was never in the house.
    return f.outdoor ? -1 : ceilingOwner(chunks, f.x, f.y + f.h, f.z, 6);
  });
}

/** A house's solid furniture as fixtures, each going with its chunk (houseFurnitureOwners). */
export function houseFixtures(house: House, chunks: readonly Chunk[]): ChunkFixture[] {
  const building = house.buildings[0]!;
  const owners = houseFurnitureOwners(house, chunks);
  const out: ChunkFixture[] = [];
  house.furniture.forEach((f, i) => {
    if (!f.solid) return;
    const { hx, hz } = furnitureExtent(f);
    out.push({ owner: owners[i]!, building, x: f.x, y: f.y + f.h / 2, z: f.z, hx, hy: f.h / 2, hz });
  });
  return out;
}

/** The ceiling over (x, top, z): the slab whose underside is lowest within `reach` m over `top`, else -1. */
export function ceilingOwner(chunks: readonly Chunk[], x: number, top: number, z: number, reach = 1.6): number {
  let best = -1;
  let bestY = Infinity;
  for (const c of chunks) {
    const under = c.y - c.hy;
    if (c.kind !== 'slab' || under < top - 0.15 || under > top + reach || Math.abs(x - c.x) > c.hx || Math.abs(z - c.z) > c.hz) continue;
    if (under < bestY) {
      bestY = under;
      best = c.id;
    }
  }
  return best;
}

/** The chunk a piece standing at (x, y, z) rests on: the slab (or other chunk) whose top is just under it, else -1. */
export function furnitureOwner(chunks: readonly Chunk[], x: number, y: number, z: number): number {
  if (y < 0.5) return -1;
  let best = -1;
  let bestD = Infinity;
  for (const c of chunks) {
    const top = c.y + c.hy;
    if (top > y + 0.15 || top < y - 0.6) continue;
    const d = Math.max(0, Math.abs(x - c.x) - c.hx) + Math.max(0, Math.abs(z - c.z) - c.hz) + (y - top) * 0.5;
    if (d < bestD) {
      bestD = d;
      best = c.id;
    }
  }
  return bestD < 1.5 ? best : -1;
}
