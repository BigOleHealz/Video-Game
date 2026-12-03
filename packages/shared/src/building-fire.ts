import { TICK_HZ } from './constants';
import type { Chunk, Destruction } from './destruction';

/**
 * Fire in the destructible buildings (docs/DESTRUCTION.md, "Fire spreading through buildings"). A building's chunks are
 * grouped into fire cells, one per storey per FIRE_CELL square of its footprint (about a room). Worked out from the
 * chunks alone, so the server and every client agree on the cells without sending them.
 */

/** A fire cell's side, m. */
export const FIRE_CELL = 6;
/** How far (m) a cell's box may reach past its grid square (a wall on the line between two). */
const CLIP = 0.5;
/** Fire jumps between buildings whose cells come within this far of each other (m). */
export const FIRE_JUMP = 8;
/** A lit cell is catching for this long (ticks), its heat rising to full. */
export const FIRE_CATCH_TICKS = 12 * TICK_HZ;
/** ...fully alight until this long after it was lit... */
export const FIRE_FULL_TICKS = 75 * TICK_HZ;
/** ...and dies away to nothing by this long after it was lit: then it is burnt out. */
export const FIRE_OUT_TICKS = 110 * TICK_HZ;
/** A cell this hot or hotter sets anyone in it alight. */
export const FIRE_IGNITE_HEAT = 0.5;

export interface FireCell {
  /** Index into the cells list: the network id. */
  id: number;
  /** The building's index among the destructible buildings. */
  building: number;
  storey: number;
  /** The union of its chunks' boxes. */
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
  /** Its chunks' ids, ascending. */
  chunks: number[];
}

/** Every fire cell of the destructible buildings, building by building, then storey, then grid square. */
export function fireCells(d: Pick<Destruction, 'buildings' | 'chunks'>): FireCell[] {
  const out: FireCell[] = [];
  for (const b of d.buildings) {
    const f = b.footprint;
    const ox = f.x - f.w / 2;
    const oz = f.z - f.d / 2;
    const groups = new Map<number, Chunk[]>();
    for (let id = b.first; id < b.first + b.count; id++) {
      const c = d.chunks[id]!;
      const gx = Math.max(0, Math.floor((c.x - ox) / FIRE_CELL));
      const gz = Math.max(0, Math.floor((c.z - oz) / FIRE_CELL));
      const key = c.storey * 1_000_000 + gx * 1000 + gz;
      const list = groups.get(key);
      if (list) list.push(c);
      else groups.set(key, [c]);
    }
    for (const key of [...groups.keys()].sort((a, b) => a - b)) {
      const list = groups.get(key)!;
      const cell: FireCell = { id: out.length, building: b.index, storey: list[0]!.storey, x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity, chunks: [] };
      for (const c of list) {
        cell.x0 = Math.min(cell.x0, c.x - c.hx);
        cell.x1 = Math.max(cell.x1, c.x + c.hx);
        cell.y0 = Math.min(cell.y0, c.y - c.hy);
        cell.y1 = Math.max(cell.y1, c.y + c.hy);
        cell.z0 = Math.min(cell.z0, c.z - c.hz);
        cell.z1 = Math.max(cell.z1, c.z + c.hz);
        cell.chunks.push(c.id);
      }
      cell.chunks.sort((a, b) => a - b);
      // A long piece (a mansion's roof drawn whole) reaches past its square: the cell is its square, near enough.
      const gx = Math.floor(key / 1000) % 1000;
      const gz = key % 1000;
      cell.x0 = Math.max(cell.x0, ox + gx * FIRE_CELL - CLIP);
      cell.x1 = Math.min(cell.x1, ox + (gx + 1) * FIRE_CELL + CLIP);
      cell.z0 = Math.max(cell.z0, oz + gz * FIRE_CELL - CLIP);
      cell.z1 = Math.min(cell.z1, oz + (gz + 1) * FIRE_CELL + CLIP);
      out.push(cell);
    }
  }
  return out;
}

/** How hot (0..1) a cell lit at `lit` is at `tick`: rising, full, dying away. 0 before it was lit and once burnt out. */
export function cellHeat(lit: number, tick: number): number {
  const age = tick - lit;
  if (age < 0 || age >= FIRE_OUT_TICKS) return 0;
  if (age < FIRE_CATCH_TICKS) return 0.15 + 0.85 * (age / FIRE_CATCH_TICKS);
  if (age < FIRE_FULL_TICKS) return 1;
  return 1 - (age - FIRE_FULL_TICKS) / (FIRE_OUT_TICKS - FIRE_FULL_TICKS);
}

/** Gap (m) between two cells' boxes in plan, and whether their heights overlap. */
export function cellGap(a: FireCell, b: FireCell): number {
  const dx = Math.max(0, a.x0 - b.x1, b.x0 - a.x1);
  const dz = Math.max(0, a.z0 - b.z1, b.z0 - a.z1);
  return Math.hypot(dx, dz);
}

const TOUCH = 0.6;

/** How a fire reaches a neighbouring cell. */
export const FireLink = { Up: 0, Side: 1, Down: 2, Jump: 3 } as const;
export type FireLink = (typeof FireLink)[keyof typeof FireLink];

export interface FireNeighbour {
  cell: number;
  link: FireLink;
  /** For a jump: the gap, m. */
  gap: number;
}

/**
 * Fire cells and which touch which. Neighbour lists are worked out per building the first time one of its cells is
 * asked for (most buildings never burn).
 */
export class FireCells {
  readonly cells: FireCell[];
  /** Each building's cells, [first, end). */
  private readonly ranges: [number, number][] = [];
  private readonly links: (FireNeighbour[] | undefined)[] = [];
  private readonly grid = new Map<number, number[]>();
  /** Each chunk's cell. */
  private readonly ofChunk: Int32Array;

  constructor(readonly destruction: Pick<Destruction, 'buildings' | 'chunks'>) {
    this.cells = fireCells(destruction);
    this.ofChunk = new Int32Array(destruction.chunks.length).fill(-1);
    for (const b of destruction.buildings) this.ranges[b.index] = [0, 0];
    for (const c of this.cells) {
      const r = this.ranges[c.building]!;
      if (r[1] === 0) r[0] = c.id;
      r[1] = c.id + 1;
      for (const id of c.chunks) this.ofChunk[id] = c.id;
      for (let gx = Math.floor(c.x0 / FIRE_CELL); gx <= Math.floor(c.x1 / FIRE_CELL); gx++) {
        for (let gz = Math.floor(c.z0 / FIRE_CELL); gz <= Math.floor(c.z1 / FIRE_CELL); gz++) {
          const key = gx * 65536 + gz;
          const list = this.grid.get(key);
          if (list) list.push(c.id);
          else this.grid.set(key, [c.id]);
        }
      }
    }
  }

  /** The cell a chunk belongs to. */
  cellOf(chunk: number): number {
    return this.ofChunk[chunk] ?? -1;
  }

  /** A building's cells' ids. */
  inBuilding(index: number): number[] {
    const r = this.ranges[index];
    if (!r) return [];
    const out: number[] = [];
    for (let i = r[0]; i < r[1]; i++) out.push(i);
    return out;
  }

  /** Cells whose box is within `reach` of a point (ids ascending). */
  near(x: number, y: number, z: number, reach: number): number[] {
    const out = new Set<number>();
    for (let gx = Math.floor((x - reach) / FIRE_CELL); gx <= Math.floor((x + reach) / FIRE_CELL); gx++) {
      for (let gz = Math.floor((z - reach) / FIRE_CELL); gz <= Math.floor((z + reach) / FIRE_CELL); gz++) {
        for (const id of this.grid.get(gx * 65536 + gz) ?? []) {
          const c = this.cells[id]!;
          const dx = Math.max(0, c.x0 - x, x - c.x1);
          const dy = Math.max(0, c.y0 - y, y - c.y1);
          const dz = Math.max(0, c.z0 - z, z - c.z1);
          if (dx * dx + dy * dy + dz * dz <= reach * reach) out.add(id);
        }
      }
    }
    return [...out].sort((a, b) => a - b);
  }

  /** The cell nearest a point within `reach` (-1: none). */
  nearest(x: number, y: number, z: number, reach: number): number {
    let best = -1;
    let bestD = Infinity;
    for (const id of this.near(x, y, z, reach)) {
      const c = this.cells[id]!;
      const d = Math.hypot(Math.max(0, c.x0 - x, x - c.x1), Math.max(0, c.y0 - y, y - c.y1), Math.max(0, c.z0 - z, z - c.z1));
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    return best;
  }

  /** Whether a point is inside a cell's box (with `slack` m to spare). */
  inside(id: number, x: number, y: number, z: number, slack = 0): boolean {
    const c = this.cells[id]!;
    return x >= c.x0 - slack && x <= c.x1 + slack && y >= c.y0 - slack && y <= c.y1 + slack && z >= c.z0 - slack && z <= c.z1 + slack;
  }

  /** The cells a fire in `id` can spread to. */
  neighbours(id: number): FireNeighbour[] {
    const have = this.links[id];
    if (have) return have;
    const b = this.cells[id]!.building;
    const [first, end] = this.ranges[b]!;
    for (let i = first; i < end; i++) this.links[i] = [];
    for (let i = first; i < end; i++) {
      const a = this.cells[i]!;
      // Its own building: touching boxes, up, down or beside.
      for (let k = i + 1; k < end; k++) {
        const o = this.cells[k]!;
        if (cellGap(a, o) > TOUCH || Math.max(a.y0, o.y0) > Math.min(a.y1, o.y1) + TOUCH) continue;
        const up: FireLink = o.storey > a.storey ? FireLink.Up : o.storey < a.storey ? FireLink.Down : FireLink.Side;
        const down: FireLink = up === FireLink.Up ? FireLink.Down : up === FireLink.Down ? FireLink.Up : FireLink.Side;
        this.links[i]!.push({ cell: k, link: up, gap: 0 });
        this.links[k]!.push({ cell: i, link: down, gap: 0 });
      }
      // Other buildings' cells close by at a height that overlaps: one way here (theirs get the way back when worked out).
      for (const k of this.near((a.x0 + a.x1) / 2, (a.y0 + a.y1) / 2, (a.z0 + a.z1) / 2, Math.hypot(a.x1 - a.x0, a.y1 - a.y0, a.z1 - a.z0) / 2 + FIRE_JUMP)) {
        const o = this.cells[k]!;
        if (o.building === b) continue;
        const gap = cellGap(a, o);
        if (gap > FIRE_JUMP || Math.max(a.y0, o.y0) > Math.min(a.y1, o.y1)) continue;
        this.links[i]!.push({ cell: k, link: FireLink.Jump, gap });
      }
    }
    return this.links[id]!;
  }
}
