import { columnView, findSection, sectionData, WHOLE_TABLE, type Inflate, type MiamiColumn, type MiamiTableFile } from './tables';
import { tileAt, tileKey } from './grid';
import { groundOriginTile } from './ground-pack';
import { MIAMI_ORIGIN } from './frame';
import { MIAMI_LAMP_TINTS, MIAMI_LAMP_TYPES } from './street-lights';

/**
 * The shipped street lights (#1440): table `miami/lamps`, built by `pnpm assets` from assets/miami/street-lights.json
 * (tools/miami/src/street-lights.ts, the shared miamiLampPoses' output). One columnar table, records grouped by
 * packet-local tile and listed per tile in the meta (like miami/places), so a reader takes the tiles near it. The
 * client's Miami view draws them; the server's Miami zone makes their posts solid. ~14k records, ~200 KB.
 */

/** Whether a lamp is one of the mapped OpenStreetMap lamps (u8 enum). */
export const MIAMI_LAMP_SOURCES = ['default', 'mapped'] as const;

export const MIAMI_LAMP_COLUMNS: readonly MiamiColumn[] = [
  { name: 'x', type: 'f32' },
  { name: 'z', type: 'f32' },
  { name: 'yaw', type: 'f32' },
  { name: 'type', type: 'u8' },
  { name: 'tint', type: 'u8' },
  { name: 'span', type: 'f32' },
  { name: 'source', type: 'u8' },
];

export interface MiamiLampsMeta {
  readonly columns: readonly MiamiColumn[];
  readonly enums: { readonly type: readonly string[]; readonly tint: readonly string[]; readonly source: readonly string[] };
  /** [tx, tz, records] for every tile with lamps (packet-local tile indices), in record order. */
  readonly tiles: readonly (readonly [number, number, number])[];
}

/** Decoded lamps in world metres, as flat columns, and each tile's record range by grid.ts tileKey. */
export interface MiamiLampRecords {
  readonly count: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly yaw: Float32Array;
  /** Index into MIAMI_LAMP_TYPES. */
  readonly type: Uint8Array;
  /** Index into MIAMI_LAMP_TINTS. */
  readonly tint: Uint8Array;
  readonly span: Float32Array;
  readonly mapped: Uint8Array;
  readonly tiles: ReadonlyMap<number, readonly [number, number]>;
}

function same(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

export function lampsMeta(file: MiamiTableFile): MiamiLampsMeta {
  const meta = file.meta as unknown as MiamiLampsMeta;
  if (
    !Array.isArray(meta.columns) ||
    !same(meta.columns.map((c) => `${c.name}:${c.type}`), MIAMI_LAMP_COLUMNS.map((c) => `${c.name}:${c.type}`)) ||
    !same(meta.enums?.type ?? [], MIAMI_LAMP_TYPES) ||
    !same(meta.enums?.tint ?? [], MIAMI_LAMP_TINTS) ||
    !same(meta.enums?.source ?? [], MIAMI_LAMP_SOURCES)
  ) {
    throw new Error('Miami lamps: the table is not the layout this decoder reads');
  }
  return meta;
}

/** Reads the whole `miami/lamps` table into world-frame columns. */
export async function readMiamiLamps(file: MiamiTableFile, inflate: Inflate): Promise<MiamiLampRecords> {
  const meta = lampsMeta(file);
  const n = file.records;
  if (meta.tiles.reduce((s, t) => s + t[2], 0) !== n) throw new Error('Miami lamps: the tile list does not add up to the records');
  const col = async (i: number) => {
    const s = findSection(file, WHOLE_TABLE, WHOLE_TABLE, i);
    if (!s) throw new Error(`Miami lamps: no column ${i}`);
    return columnView(MIAMI_LAMP_COLUMNS[i]!.type, await sectionData(file, s, inflate), n);
  };
  const [lx, lz, yaw, type, tint, span, source] = (await Promise.all(MIAMI_LAMP_COLUMNS.map((_, i) => col(i)))) as [Float32Array, Float32Array, Float32Array, Uint8Array, Uint8Array, Float32Array, Uint8Array];
  const x = new Float32Array(n);
  const z = new Float32Array(n);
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
  return { count: n, x, z, yaw: Float32Array.from(yaw), type: Uint8Array.from(type), tint: Uint8Array.from(tint), span: Float32Array.from(span), mapped: Uint8Array.from(source), tiles };
}

/** Lamp records from the plain lamp list (tests, and anything without the built table): world metres, tiled. */
export function lampRecordsOf(lamps: readonly { x: number; z: number; yaw: number; type: string; tint: string; span: number; mapped: boolean }[]): MiamiLampRecords {
  const order = lamps.map((l, i) => ({ l, i, k: tileKeyAt(l.x, l.z) })).sort((a, b) => a.k - b.k || a.i - b.i);
  const n = order.length;
  const r = { count: n, x: new Float32Array(n), z: new Float32Array(n), yaw: new Float32Array(n), type: new Uint8Array(n), tint: new Uint8Array(n), span: new Float32Array(n), mapped: new Uint8Array(n), tiles: new Map<number, [number, number]>() };
  order.forEach(({ l, k }, i) => {
    r.x[i] = l.x;
    r.z[i] = l.z;
    r.yaw[i] = l.yaw;
    r.type[i] = MIAMI_LAMP_TYPES.indexOf(l.type as never);
    r.tint[i] = MIAMI_LAMP_TINTS.indexOf(l.tint as never);
    r.span[i] = l.span;
    r.mapped[i] = l.mapped ? 1 : 0;
    const t = r.tiles.get(k);
    if (t) t[1] = i + 1;
    else r.tiles.set(k, [i, i + 1]);
  });
  return r;
}

function tileKeyAt(x: number, z: number): number {
  const t = tileAt(x, z);
  return tileKey(t.tx, t.tz);
}
