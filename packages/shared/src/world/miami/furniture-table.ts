import { columnView, findSection, sectionData, WHOLE_TABLE, type Inflate, type MiamiColumn, type MiamiTableFile } from './tables';
import { miamiCellKey, miamiCellOf, tileAt, tileKey } from './grid';
import { groundOriginTile } from './ground-pack';
import { MIAMI_ORIGIN } from './frame';
import { MIAMI_FURNITURE_KINDS, type MiamiFurnitureKind } from './street-furniture';

/**
 * The shipped street furniture (#1442): table `miami/furniture`, built by `pnpm assets` from
 * assets/miami/street-furniture-poses.json (tools/miami/src/street-furniture.ts, the shared miamiFurniturePoses' output).
 * One columnar table, records grouped by packet-local tile and listed per tile in the meta (like miami/places and the
 * street lights), so a reader takes the tiles near it. The client's Miami view draws them (miami/furniture-view.ts);
 * the server's Miami zone makes the solid ones colliders (furniture-physics.ts). ~40k records.
 */

/** Whether an item is one of the mapped stops (or a mapped stop's bench) (u8 enum). */
export const MIAMI_FURNITURE_SOURCES = ['default', 'mapped'] as const;
/** Colour variants (u8 enum: the index is the variant, MIAMI_NEWS_COLOURS for newspaper boxes). */
export const MIAMI_FURNITURE_VARIANTS = ['0', '1', '2', '3', '4', '5', '6', '7'] as const;

export const MIAMI_FURNITURE_COLUMNS: readonly MiamiColumn[] = [
  { name: 'x', type: 'f32' },
  { name: 'z', type: 'f32' },
  { name: 'yaw', type: 'f32' },
  { name: 'kind', type: 'u8' },
  { name: 'variant', type: 'u8' },
  { name: 'source', type: 'u8' },
];

export interface MiamiFurnitureMeta {
  readonly columns: readonly MiamiColumn[];
  readonly enums: { readonly kind: readonly string[]; readonly variant: readonly string[]; readonly source: readonly string[] };
  /** [tx, tz, records] for every tile with items (packet-local tile indices), in record order. */
  readonly tiles: readonly (readonly [number, number, number])[];
}

/**
 * Decoded items in world metres, as flat columns, sorted by 64 m cell within each tile, with each tile's and each
 * cell's record range (grid.ts tileKey and miamiCellKey).
 */
export interface MiamiFurnitureRecords {
  readonly count: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly yaw: Float32Array;
  /** Index into MIAMI_FURNITURE_KINDS. */
  readonly kind: Uint8Array;
  readonly variant: Uint8Array;
  readonly mapped: Uint8Array;
  readonly tiles: ReadonlyMap<number, readonly [number, number]>;
  readonly cells: ReadonlyMap<number, readonly [number, number]>;
}

function same(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export function furnitureMeta(file: MiamiTableFile): MiamiFurnitureMeta {
  const meta = file.meta as unknown as MiamiFurnitureMeta;
  if (
    !Array.isArray(meta.columns) ||
    !same(meta.columns.map((c) => `${c.name}:${c.type}`), MIAMI_FURNITURE_COLUMNS.map((c) => `${c.name}:${c.type}`)) ||
    !same(meta.enums?.kind ?? [], MIAMI_FURNITURE_KINDS) ||
    !same(meta.enums?.variant ?? [], MIAMI_FURNITURE_VARIANTS) ||
    !same(meta.enums?.source ?? [], MIAMI_FURNITURE_SOURCES)
  ) {
    throw new Error('Miami furniture: the table is not the layout this decoder reads');
  }
  return meta;
}

/** Sorts world-frame columns by tile, then cell, then record, and files the tile and cell ranges. */
function tiled(cols: { x: Float32Array; z: Float32Array; yaw: Float32Array; kind: Uint8Array; variant: Uint8Array; mapped: Uint8Array }): MiamiFurnitureRecords {
  const n = cols.x.length;
  const keyOf = new Float64Array(n);
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const c = miamiCellOf(cols.x[i]!, cols.z[i]!);
    const t = tileAt(cols.x[i]!, cols.z[i]!);
    // Tile first, then cell: a tile's cells come together.
    keyOf[i] = tileKey(t.tx, t.tz) * 2 ** 20 + ((c.cz & 3) * 4 + (c.cx & 3));
    order[i] = i;
  }
  order.sort((a, b) => keyOf[a]! - keyOf[b]! || a - b);
  const r = { count: n, x: new Float32Array(n), z: new Float32Array(n), yaw: new Float32Array(n), kind: new Uint8Array(n), variant: new Uint8Array(n), mapped: new Uint8Array(n), tiles: new Map<number, [number, number]>(), cells: new Map<number, [number, number]>() };
  for (let k = 0; k < n; k++) {
    const i = order[k]!;
    r.x[k] = cols.x[i]!;
    r.z[k] = cols.z[i]!;
    r.yaw[k] = cols.yaw[i]!;
    r.kind[k] = cols.kind[i]!;
    r.variant[k] = cols.variant[i]!;
    r.mapped[k] = cols.mapped[i]!;
    const t = tileAt(r.x[k]!, r.z[k]!);
    const tk = tileKey(t.tx, t.tz);
    const tr = r.tiles.get(tk);
    if (tr) tr[1] = k + 1;
    else r.tiles.set(tk, [k, k + 1]);
    const c = miamiCellOf(r.x[k]!, r.z[k]!);
    const ck = miamiCellKey(c.cx, c.cz);
    const cr = r.cells.get(ck);
    if (cr) cr[1] = k + 1;
    else r.cells.set(ck, [k, k + 1]);
  }
  return r;
}

/** Reads the whole `miami/furniture` table into world-frame columns. */
export async function readMiamiFurniture(file: MiamiTableFile, inflate: Inflate): Promise<MiamiFurnitureRecords> {
  const meta = furnitureMeta(file);
  const n = file.records;
  if (meta.tiles.reduce((s, t) => s + t[2], 0) !== n) throw new Error('Miami furniture: the tile list does not add up to the records');
  const col = async (i: number) => {
    const s = findSection(file, WHOLE_TABLE, WHOLE_TABLE, i);
    if (!s) throw new Error(`Miami furniture: no column ${i}`);
    return columnView(MIAMI_FURNITURE_COLUMNS[i]!.type, await sectionData(file, s, inflate), n);
  };
  const [lx, lz, yaw, kind, variant, source] = (await Promise.all(MIAMI_FURNITURE_COLUMNS.map((_, i) => col(i)))) as [Float32Array, Float32Array, Float32Array, Uint8Array, Uint8Array, Uint8Array];
  const x = new Float32Array(n);
  const z = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = lx[i]! + MIAMI_ORIGIN.x;
    z[i] = lz[i]! + MIAMI_ORIGIN.z;
  }
  // The meta's tile list is checked against the records' own (a stale or hand-edited table fails here, not later).
  const o = groundOriginTile();
  const out = tiled({ x, z, yaw: Float32Array.from(yaw), kind: Uint8Array.from(kind), variant: Uint8Array.from(variant), mapped: Uint8Array.from(source) });
  for (const [tx, tz, k] of meta.tiles) {
    const range = out.tiles.get(tileKey(tx + o.tx, tz + o.tz));
    if (!range || range[1] - range[0] !== k) throw new Error(`Miami furniture: tile ${tx},${tz} does not hold its ${k} records`);
  }
  return out;
}

/** Furniture records from the plain item list (tests, and anything without the built table): world metres. */
export function furnitureRecordsOf(items: readonly { x: number; z: number; yaw: number; kind: MiamiFurnitureKind; variant: number; mapped: boolean }[]): MiamiFurnitureRecords {
  const n = items.length;
  const cols = { x: new Float32Array(n), z: new Float32Array(n), yaw: new Float32Array(n), kind: new Uint8Array(n), variant: new Uint8Array(n), mapped: new Uint8Array(n) };
  items.forEach((it, i) => {
    cols.x[i] = it.x;
    cols.z[i] = it.z;
    cols.yaw[i] = it.yaw;
    cols.kind[i] = MIAMI_FURNITURE_KINDS.indexOf(it.kind);
    cols.variant[i] = it.variant;
    cols.mapped[i] = it.mapped ? 1 : 0;
  });
  return tiled(cols);
}
