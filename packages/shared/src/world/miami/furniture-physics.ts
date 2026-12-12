import { miamiCellOf, tileKey, tileOfCell } from './grid';
import { miamiGroundY, MIAMI_GROUND_FIELD, type MiamiGroundField } from './ground';
import type { ZoneMesh, ZoneMeshHost } from './blockout-physics';
import type { MiamiFurnitureRecords } from './furniture-table';
import { boxDistance2, TileResidency, type TileBox } from './residency';
import { MIAMI_FURNITURE_KINDS, MIAMI_FURNITURE_SPECS, type MiamiFurnitureSolid } from './street-furniture';

/**
 * Real Miami's solid street furniture as colliders (#1442 AC6): bus shelters (their glass back, ad panel and roof:
 * boxes, so you can walk in and sit), hydrants, bus-stop sign posts, pay stations and parking meters (upright
 * six-sided prisms standing in for cylinders). Benches, bins, newspaper boxes and bike racks are walk-through (a
 * flagged approximation). One static triangle mesh a 64 m cell (Physics.addZoneMesh: one fixed collider a cell, under
 * a key of its own, negative so it never meets a building part's), standing on Miami's ground, made from the same
 * `miami/furniture` records the client draws. The room's Miami zone adds them a cell at a time once it wakes, nearest
 * the players first, in the 256 m tiles within reach of them (residency.ts), and frees the tiles nobody is near (trim)
 * and everything at sleep (Physics.freeZone); the client's prediction world does the same round its player. Same
 * pattern as BlockoutColliders (blockout-physics.ts).
 */

/** Sides of the prism that stands in for a cylinder. */
const PRISM_SIDES = 6;
/** Triangles a solid makes: a prism's sides and top cap (no bottom: it stands on the ground), a box's twelve. */
export function solidTriangles(s: MiamiFurnitureSolid): number {
  return s.type === 'cylinder' ? PRISM_SIDES * 2 + (PRISM_SIDES - 2) : s.boxes.length * 12;
}

/** The physics key of a 64 m cell's furniture mesh (negative: building parts' keys are positive). */
export const furnitureCellKey = (cx: number, cz: number): number => -(tileKey(cx, cz) + 1);

interface SolidCell {
  key: number;
  tile: number;
  /** Its solid items (record indices). */
  items: number[];
  triangles: number;
  box: TileBox;
}

interface SolidCells {
  cells: readonly SolidCell[];
  tiles: ReadonlyMap<number, readonly SolidCell[]>;
  boxes: ReadonlyMap<number, TileBox>;
  solids: number;
}

/** Each kind's solid, by MIAMI_FURNITURE_KINDS index. */
const SOLIDS = MIAMI_FURNITURE_KINDS.map((k) => MIAMI_FURNITURE_SPECS[k].solid);
const REACH = MIAMI_FURNITURE_KINDS.map((k) => Math.hypot(MIAMI_FURNITURE_SPECS[k].halfX, MIAMI_FURNITURE_SPECS[k].halfZ));

const CELLS = new WeakMap<MiamiFurnitureRecords, SolidCells>();

/** The records' solid items grouped by cell and tile, and each tile's box (once per records: rooms and wakes share it). */
function cellsOf(r: MiamiFurnitureRecords): SolidCells {
  const known = CELLS.get(r);
  if (known) return known;
  const byKey = new Map<number, SolidCell>();
  const tiles = new Map<number, SolidCell[]>();
  const boxes = new Map<number, TileBox>();
  let solids = 0;
  for (let i = 0; i < r.count; i++) {
    const solid = SOLIDS[r.kind[i]!];
    if (!solid) continue;
    const x = r.x[i]!;
    const z = r.z[i]!;
    const { cx, cz } = miamiCellOf(x, z);
    const key = furnitureCellKey(cx, cz);
    let cell = byKey.get(key);
    if (!cell) {
      const t = tileOfCell(cx, cz);
      const tile = tileKey(t.tx, t.tz);
      cell = { key, tile, items: [], triangles: 0, box: { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity } };
      byKey.set(key, cell);
      (tiles.get(tile) ?? tiles.set(tile, []).get(tile)!).push(cell);
    }
    const reach = REACH[r.kind[i]!]!;
    cell.items.push(i);
    cell.triangles += solidTriangles(solid);
    cell.box.west = Math.min(cell.box.west, x - reach);
    cell.box.east = Math.max(cell.box.east, x + reach);
    cell.box.north = Math.min(cell.box.north, z - reach);
    cell.box.south = Math.max(cell.box.south, z + reach);
    solids++;
  }
  for (const [tile, list] of tiles) {
    const box = { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity };
    for (const c of list) {
      box.west = Math.min(box.west, c.box.west);
      box.east = Math.max(box.east, c.box.east);
      box.north = Math.min(box.north, c.box.north);
      box.south = Math.max(box.south, c.box.south);
    }
    boxes.set(tile, box);
  }
  const out = { cells: [...byKey.values()], tiles, boxes, solids };
  CELLS.set(r, out);
  return out;
}

/**
 * One cell's mesh: every solid item in it, placed and turned, standing on the ground, in coordinates relative to the
 * cell's first item (Rapier's precision near the world's far corners).
 */
export function furnitureCellMesh(r: MiamiFurnitureRecords, key: number, items: readonly number[], field: MiamiGroundField | null = MIAMI_GROUND_FIELD): ZoneMesh {
  const pos: number[] = [];
  const idx: number[] = [];
  const ox = items.length ? r.x[items[0]!]! : 0;
  const oz = items.length ? r.z[items[0]!]! : 0;
  for (const i of items) {
    const solid = SOLIDS[r.kind[i]!];
    if (!solid) continue;
    const x = r.x[i]!;
    const z = r.z[i]!;
    const y = miamiGroundY(x, z, field);
    // rotation.y by yaw: local (lx, lz) to world (lx cos + lz sin, -lx sin + lz cos).
    const c = Math.cos(r.yaw[i]!);
    const s = Math.sin(r.yaw[i]!);
    const put = (lx: number, ly: number, lz: number): number => {
      pos.push(x - ox + lx * c + lz * s, y + ly, z - oz - lx * s + lz * c);
      return pos.length / 3 - 1;
    };
    if (solid.type === 'cylinder') {
      const base = pos.length / 3;
      for (let k = 0; k < PRISM_SIDES; k++) {
        const a = (k / PRISM_SIDES) * Math.PI * 2;
        put(Math.cos(a) * solid.radius, 0, Math.sin(a) * solid.radius);
        put(Math.cos(a) * solid.radius, solid.height, Math.sin(a) * solid.radius);
      }
      for (let k = 0; k < PRISM_SIDES; k++) {
        const a0 = base + k * 2;
        const a1 = base + ((k + 1) % PRISM_SIDES) * 2;
        idx.push(a0, a0 + 1, a1, a1, a0 + 1, a1 + 1);
      }
      for (let k = 1; k < PRISM_SIDES - 1; k++) idx.push(base + 1, base + (k + 1) * 2 + 1, base + k * 2 + 1);
    } else {
      for (const [bx, by, bz, hx, hy, hz] of solid.boxes) {
        const v: number[] = [];
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) v.push(put(bx + sx * hx, by + sy * hy, bz + sz * hz));
        // Corners by (sx, sy, sz) bits: x 4, y 2, z 1.
        const faces = [
          [0, 1, 3, 2],
          [4, 6, 7, 5],
          [0, 4, 5, 1],
          [2, 3, 7, 6],
          [0, 2, 6, 4],
          [1, 5, 7, 3],
        ];
        for (const [a, b, cc, d] of faces) idx.push(v[a!]!, v[b!]!, v[cc!]!, v[a!]!, v[cc!]!, v[d!]!);
      }
    }
  }
  return { key, x: ox, z: oz, vertices: Float32Array.from(pos), indices: Uint32Array.from(idx) };
}

/**
 * Adds Miami's solid furniture to an open zone a cell at a time, nearest to the given points first, in the tiles within
 * a reach of them, and frees the tiles that fall out of a wider reach (trim). A tick's work is a fixed count of
 * triangles, never the clock; cells within `now` m of a point are added at once (up to `cap`). Holds no colliders: the
 * physics world does, and its freeZone frees them; when the zone is opened again this starts over (zoneEpoch). Owned
 * by the room's Miami zone (server) or the world session (client prediction).
 */
export class FurnitureColliders {
  private readonly cells: readonly SolidCell[];
  private readonly tiles: ReadonlyMap<number, readonly SolidCell[]>;
  private readonly residency: TileResidency;
  /** Every solid item it can make. */
  readonly solidCount: number;
  /** The zone opening the residency describes (Physics.zoneEpoch). */
  private epoch = 0;
  /** Cells of loaded tiles not added yet. */
  private readonly waiting: SolidCell[] = [];
  private scratch = new Float64Array(0);

  /** `field`: Miami's ground heights (ground.ts; groundFieldOf the layout's lands), which the items stand on. */
  constructor(
    private readonly r: MiamiFurnitureRecords,
    private readonly field: MiamiGroundField | null = MIAMI_GROUND_FIELD,
  ) {
    const c = cellsOf(r);
    this.cells = c.cells;
    this.tiles = c.tiles;
    this.solidCount = c.solids;
    this.residency = new TileResidency(c.boxes);
  }

  /** How many cells (physics meshes) it makes in all. */
  get cellCount(): number {
    return this.cells.length;
  }

  /** Tiles whose furniture is loaded (or loading), and how many have any. */
  get tileCounts(): { loaded: number; total: number } {
    return { loaded: this.residency.count, total: this.residency.size };
  }

  /** Whether a tile's furniture is loaded (or loading). */
  tileLoaded(key: number): boolean {
    return this.residency.has(key);
  }

  /** The solid cells of a tile (tests). */
  cellsOfTile(tile: number): readonly { key: number; items: readonly number[] }[] {
    return this.tiles.get(tile) ?? [];
  }

  private sync(physics: ZoneMeshHost): boolean {
    const epoch = physics.zoneEpoch('miami');
    if (epoch !== this.epoch) {
      this.epoch = epoch;
      this.residency.clear();
      this.waiting.length = 0;
    }
    return epoch !== 0;
  }

  /** Whether every cell of the loaded tiles is in. */
  done(physics: ZoneMeshHost): boolean {
    this.sync(physics);
    return this.waiting.length === 0;
  }

  /**
   * Takes the tiles within `reach` m of a point, then adds their missing cells, nearest to `points` first, until
   * `budget` triangles are spent (a cell that would overrun it waits for the next call, unless it's the call's first),
   * and every missing cell within `now` m of a point, up to `cap` triangles in all. Returns the triangles.
   */
  build(physics: ZoneMeshHost, points: Iterable<{ x: number; z: number }>, budget: number, now = 0, reach = Infinity, cap = Infinity): number {
    if (!this.sync(physics) || !physics.zoneOpen('miami')) return 0;
    const at = [...points];
    for (const tile of this.residency.want(at, Math.max(reach, now))) {
      this.residency.add(tile);
      for (const c of this.tiles.get(tile)!) this.waiting.push(c);
    }
    const waiting = this.waiting;
    const n = waiting.length;
    if (!n) return 0;
    const d = this.scratch.length >= n ? this.scratch : (this.scratch = new Float64Array(n));
    for (let i = 0; i < n; i++) {
      let best = Infinity;
      for (let k = 0; k < at.length; k++) best = Math.min(best, boxDistance2(waiting[i]!.box, at[k]!.x, at[k]!.z));
      d[i] = at.length ? best : 0;
    }
    const now2 = now * now;
    let spent = 0;
    let taken = 0;
    for (;;) {
      let k = -1;
      for (let i = 0; i < n; i++) if (d[i]! < Infinity && (k < 0 || d[i]! < d[k]!)) k = i;
      if (k < 0) break;
      const cell = waiting[k]!;
      if (d[k]! >= now2 ? spent + cell.triangles > budget && (spent > 0 || budget <= 0) : spent >= cap) break;
      d[k] = Infinity;
      taken++;
      if (physics.addZoneMesh('miami', furnitureCellMesh(this.r, cell.key, cell.items, this.field))) spent += cell.triangles;
    }
    if (taken) {
      let kept = 0;
      for (let i = 0; i < n; i++) if (d[i]! < Infinity) waiting[kept++] = waiting[i]!;
      waiting.length = kept;
    }
    return spent;
  }

  /** Frees the loaded tiles whose box is farther than `reach` m from every point, at most `tiles` of them. */
  trim(physics: ZoneMeshHost, points: Iterable<{ x: number; z: number }>, reach: number, tiles = Infinity): number {
    if (!this.sync(physics) || !this.residency.count) return 0;
    let freed = 0;
    for (const tile of this.residency.drop(points, reach)) {
      if (freed >= tiles) break;
      this.residency.remove(tile);
      for (const c of this.tiles.get(tile)!) physics.removeZoneMesh('miami', c.key);
      if (this.waiting.length) {
        let kept = 0;
        for (const c of this.waiting) if (c.tile !== tile) this.waiting[kept++] = c;
        this.waiting.length = kept;
      }
      freed++;
    }
    return freed;
  }
}
