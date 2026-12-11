import { CELL_SIZE, cellOf, type CellId } from '../cells';

/**
 * Miami's one spatial partition (docs/miami/ARCHITECTURE.md section 4, F1 #1569): every system that asks where a Miami
 * building or position lives asks here, and nowhere else turns a Miami position into a cell, tile or district (a test
 * greps for it).
 *
 * - cell: the world's 64 m streaming cell (cells.ts cellOf, CELL_SIZE).
 * - tile: four by four cells, 256 m: (cx >> 2, cz >> 2). Collider parts, the massing's draws, later residency.
 * - square: 2^n tiles a side, for the meshes merged wider than a tile (the flat ground and streets, the far proxy).
 * - district: a named set of tiles (never a polygon or a box) with a slot (MI2's `slot << 16 | local` ids) and a lazy
 *   chunk name, shipped with the blockout (`cells` and `districts` in blockout-data.ts; assets/miami/tiles/index.json
 *   holds the same for tools and readers).
 *
 * A building's cell comes from its owner point (its area centroid, or a point inside it), worked out once offline
 * (tools/miami/py/grid.py) and shipped: no runtime code recomputes ownership. Pure: no state.
 */

/** The Miami cell (m): the world's streaming cell. */
export const MIAMI_CELL = CELL_SIZE;
/** Cells a tile a side. */
export const TILE_CELLS = 4;
/** The Miami tile (m). */
export const MIAMI_TILE = MIAMI_CELL * TILE_CELLS;

/** A tile's column and row. */
export interface TileId {
  tx: number;
  tz: number;
}

/** The cell holding a point (cells.ts, repeated here so Miami code imports its grid from one place). */
export const miamiCellOf = (x: number, z: number): CellId => cellOf(x, z);

/** The tile a cell is in. */
export const tileOfCell = (cx: number, cz: number): TileId => ({ tx: cx >> 2, tz: cz >> 2 });

/** The tile holding a point. */
export function tileAt(x: number, z: number): TileId {
  const { cx, cz } = cellOf(x, z);
  return tileOfCell(cx, cz);
}

/** A tile's key from its column and row (both well inside ±2^15). Cells key the same way (miamiCellKey). */
export const tileKey = (tx: number, tz: number): number => (tx + 32768) * 65536 + (tz + 32768);
export const tileOf = (key: number): TileId => ({ tx: Math.floor(key / 65536) - 32768, tz: (key % 65536) - 32768 });
/** A cell's key (the same encoding as tileKey). */
export const miamiCellKey = (cx: number, cz: number): number => tileKey(cx, cz);

/** A cell's place in its tile, 0..15 ((cz & 3) * 4 + (cx & 3)): how the blockout ships it (blockout.ts). */
export const cellPlace = (cx: number, cz: number): number => (cz & 3) * TILE_CELLS + (cx & 3);
/** The cell at a place (cellPlace) in a tile. */
export const cellInTile = (tx: number, tz: number, place: number): CellId => ({ cx: tx * TILE_CELLS + (place & 3), cz: tz * TILE_CELLS + (place >> 2) });

/** A tile's centre (m). */
export function tileCentre(key: number): { x: number; z: number } {
  const { tx, tz } = tileOf(key);
  return { x: (tx + 0.5) * MIAMI_TILE, z: (tz + 0.5) * MIAMI_TILE };
}

/**
 * The column (of an x) or row (of a z) of the square `tiles` tiles a side (a power of two) holding that coordinate: a
 * square is whole tiles, so its edges are tile edges. Square (sx, sz) spans sx * size .. (sx + 1) * size (squareSize).
 */
export function squareIndex(v: number, tiles: number): number {
  const shift = Math.log2(tiles);
  if (!Number.isInteger(shift) || shift < 0) throw new Error(`a square is a power of two tiles, not ${tiles}`);
  return Math.floor(v / MIAMI_CELL) >> 2 >> shift;
}

/** A square's side (m). */
export const squareSize = (tiles: number): number => tiles * MIAMI_TILE;

/** A district (data: shipped with the blockout). */
export interface MiamiDistrict {
  readonly id: string;
  /** Its id slot (1 up; 0 is the core city's in MI2's destruction ids). */
  readonly slot: number;
  /** Its lazy chunk's name. */
  readonly chunk: string;
}

/**
 * The grid's canonical districts, by slot (docs/miami/ARCHITECTURE.md section 4). The blockout ships the same table
 * (`districts`) and `assets/miami/tiles/index.json` holds it; this copy is the eager one, for what must know a
 * district's slot before the blockout (a lazy chunk) is loaded: MI2's kit destruction ids (destruction.ts districtsOf).
 * Tests hold all three equal (shared grid.test.ts against the decoded blockout, tools/miami grid.test.ts against
 * tiles/index.json). `islands` and `crossings` own no tiles yet: their slots are reserved so nothing renumbers.
 */
export const MIAMI_DISTRICTS: readonly MiamiDistrict[] = [
  { id: 'south-beach', slot: 1, chunk: 'miami-south-beach' },
  { id: 'brickell', slot: 2, chunk: 'miami-brickell' },
  { id: 'downtown', slot: 3, chunk: 'miami-downtown' },
  { id: 'islands', slot: 4, chunk: 'miami-islands' },
  { id: 'crossings', slot: 5, chunk: 'miami-crossings' },
];
/** A canonical district's slot by its id (undefined: not one of Miami's). */
export const MIAMI_DISTRICT_SLOTS: Readonly<Record<string, number>> = Object.fromEntries(MIAMI_DISTRICTS.map((d) => [d.id, d.slot]));
/** The highest slot Miami's districts hold: a district of any other name takes the next free one above. */
export const MIAMI_DISTRICT_SLOT_MAX = Math.max(...MIAMI_DISTRICTS.map((d) => d.slot));
/** Whether a district name is one of Miami's canonical districts. */
export const isMiamiDistrict = (name: string): boolean => Object.hasOwn(MIAMI_DISTRICT_SLOTS, name);

/** The districts from their shipped form (`id:slot:chunk`, comma-separated, in slot order). */
export function parseDistricts(s: string): MiamiDistrict[] {
  return s.split(',').map((d) => {
    const [id, slot, chunk] = d.split(':');
    if (!id || !slot || !chunk) throw new Error(`Miami district "${d}"`);
    return { id, slot: Number(slot), chunk };
  });
}

/** What districtOfTile reads: the decoded blockout has it (blockout.ts). */
export interface TileDistricts {
  readonly districts: readonly MiamiDistrict[];
  /** Each non-empty tile's district (index into districts), by tileKey. */
  readonly tileDistrict: ReadonlyMap<number, number>;
}

/** A tile's district, or null for a tile no Miami building is owned in. */
export function districtOfTile(g: TileDistricts, tx: number, tz: number): MiamiDistrict | null {
  const i = g.tileDistrict.get(tileKey(tx, tz));
  return i === undefined ? null : g.districts[i]!;
}
