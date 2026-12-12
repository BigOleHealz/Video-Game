import { columnView, findSection, sectionData, WHOLE_TABLE, type Inflate, type MiamiColumn, type MiamiTableFile } from './tables';
import { tileAt, tileKey } from './grid';
import { groundOriginTile } from './ground-pack';
import { MIAMI_ORIGIN } from './frame';
import { MIAMI_TREE_SOURCES, MIAMI_TREE_SPECIES } from './street-trees';

/**
 * The shipped street trees and palms (#1445): table `miami/trees`, built by `pnpm assets` from
 * assets/miami/street-trees.json (tools/miami/src/street-trees.ts, the shared miamiTreePoses' output). One columnar
 * table, records grouped by packet-local tile and listed per tile in the meta (as miami/lamps), so a reader takes the
 * tiles near it. The client's Miami view draws them; the server's Miami zone makes the trunks by the carriageways solid.
 * ~30k records.
 */

/** Whether a trunk is solid (u8 enum). */
export const MIAMI_TREE_SOLID = ['no', 'yes'] as const;

export const MIAMI_TREE_COLUMNS: readonly MiamiColumn[] = [
  { name: 'x', type: 'f32' },
  { name: 'z', type: 'f32' },
  { name: 'yaw', type: 'cm16' },
  { name: 'species', type: 'u8' },
  { name: 'height', type: 'cm16' },
  { name: 'lean', type: 'f32' },
  { name: 'leanYaw', type: 'cm16' },
  { name: 'source', type: 'u8' },
  { name: 'solid', type: 'u8' },
];

export interface MiamiTreesMeta {
  readonly columns: readonly MiamiColumn[];
  readonly enums: { readonly species: readonly string[]; readonly source: readonly string[]; readonly solid: readonly string[] };
  /** [tx, tz, records] for every tile with trees (packet-local tile indices), in record order. */
  readonly tiles: readonly (readonly [number, number, number])[];
}

/** Decoded trees in world metres, as flat columns, and each tile's record range by grid.ts tileKey. */
export interface MiamiTreeRecords {
  readonly count: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly yaw: Float32Array;
  /** Index into MIAMI_TREE_SPECIES. */
  readonly species: Uint8Array;
  readonly height: Float32Array;
  readonly lean: Float32Array;
  readonly leanYaw: Float32Array;
  /** Index into MIAMI_TREE_SOURCES. */
  readonly source: Uint8Array;
  /** 1 where the trunk is solid. */
  readonly solid: Uint8Array;
  readonly tiles: ReadonlyMap<number, readonly [number, number]>;
}

function same(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export function treesMeta(file: MiamiTableFile): MiamiTreesMeta {
  const meta = file.meta as unknown as MiamiTreesMeta;
  if (
    !Array.isArray(meta.columns) ||
    !same(meta.columns.map((c) => `${c.name}:${c.type}`), MIAMI_TREE_COLUMNS.map((c) => `${c.name}:${c.type}`)) ||
    !same(meta.enums?.species ?? [], MIAMI_TREE_SPECIES) ||
    !same(meta.enums?.source ?? [], MIAMI_TREE_SOURCES) ||
    !same(meta.enums?.solid ?? [], MIAMI_TREE_SOLID)
  ) {
    throw new Error('Miami trees: the table is not the layout this decoder reads');
  }
  return meta;
}

/** Reads the whole `miami/trees` table into world-frame columns. */
export async function readMiamiTrees(file: MiamiTableFile, inflate: Inflate): Promise<MiamiTreeRecords> {
  const meta = treesMeta(file);
  const n = file.records;
  if (meta.tiles.reduce((s, t) => s + t[2], 0) !== n) throw new Error('Miami trees: the tile list does not add up to the records');
  const col = async (i: number) => {
    const s = findSection(file, WHOLE_TABLE, WHOLE_TABLE, i);
    if (!s) throw new Error(`Miami trees: no column ${i}`);
    return columnView(MIAMI_TREE_COLUMNS[i]!.type, await sectionData(file, s, inflate), n);
  };
  const cols = await Promise.all(MIAMI_TREE_COLUMNS.map((_, i) => col(i)));
  const [lx, lz, yaw, species, height, lean, leanYaw, source, solid] = cols as [Float32Array, Float32Array, ArrayLike<number>, Uint8Array, ArrayLike<number>, Float32Array, ArrayLike<number>, Uint8Array, Uint8Array];
  const x = new Float32Array(n);
  const z = new Float32Array(n);
  const cm = (a: ArrayLike<number>): Float32Array => {
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = a[i]! / 100;
    return out;
  };
  for (let i = 0; i < n; i++) {
    x[i] = lx[i]! + MIAMI_ORIGIN.x;
    z[i] = lz[i]! + MIAMI_ORIGIN.z;
  }
  const o = groundOriginTile();
  const tiles = new Map<number, readonly [number, number]>();
  let at = 0;
  for (const [tx, tz, k] of meta.tiles) {
    tiles.set(tileKey(tx + o.tx, tz + o.tz), [at, at + k]);
    at += k;
  }
  return { count: n, x, z, yaw: cm(yaw), species: Uint8Array.from(species), height: cm(height), lean: Float32Array.from(lean), leanYaw: cm(leanYaw), source: Uint8Array.from(source), solid: Uint8Array.from(solid), tiles };
}

/** Tree records from the plain tree list (tests, and anything without the built table): world metres, tiled. */
export function treeRecordsOf(trees: readonly { x: number; z: number; yaw: number; species: string; height: number; lean: number; leanYaw: number; source: string; solid: boolean }[]): MiamiTreeRecords {
  const order = trees.map((t, i) => ({ t, i, k: tileKeyAt(t.x, t.z) })).sort((a, b) => a.k - b.k || a.i - b.i);
  const n = order.length;
  const r = { count: n, x: new Float32Array(n), z: new Float32Array(n), yaw: new Float32Array(n), species: new Uint8Array(n), height: new Float32Array(n), lean: new Float32Array(n), leanYaw: new Float32Array(n), source: new Uint8Array(n), solid: new Uint8Array(n), tiles: new Map<number, [number, number]>() };
  order.forEach(({ t, k }, i) => {
    r.x[i] = t.x;
    r.z[i] = t.z;
    r.yaw[i] = t.yaw;
    r.species[i] = MIAMI_TREE_SPECIES.indexOf(t.species as never);
    r.height[i] = t.height;
    r.lean[i] = t.lean;
    r.leanYaw[i] = t.leanYaw;
    r.source[i] = MIAMI_TREE_SOURCES.indexOf(t.source as never);
    r.solid[i] = t.solid ? 1 : 0;
    const tile = r.tiles.get(k);
    if (tile) tile[1] = i + 1;
    else r.tiles.set(k, [i, i + 1]);
  });
  return r;
}

function tileKeyAt(x: number, z: number): number {
  const t = tileAt(x, z);
  return tileKey(t.tx, t.tz);
}
