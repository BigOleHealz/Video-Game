import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WHOLE_TABLE, type MiamiTableId } from '../../../../packages/shared/src/world/miami/tables';
import { MIAMI_PLACE_COLUMNS, MIAMI_PLACE_FLOORS, MIAMI_STOREFRONTS } from '../../../../packages/shared/src/world/miami/places';
import { MIAMI_LAMP_COLUMNS, MIAMI_LAMP_SOURCES } from '../../../../packages/shared/src/world/miami/lamps-table';
import { MIAMI_LAMP_TINTS, MIAMI_LAMP_TYPES } from '../../../../packages/shared/src/world/miami/street-lights';
import { MIAMI_TREE_COLUMNS, MIAMI_TREE_SOLID } from '../../../../packages/shared/src/world/miami/trees-table';
import { MIAMI_TREE_SOURCES, MIAMI_TREE_SPECIES } from '../../../../packages/shared/src/world/miami/street-trees';
import { tileAt } from '../../../../packages/shared/src/world/miami/grid';
import { groundOriginTile } from '../../../../packages/shared/src/world/miami/ground-pack';
import { MIAMI_ORIGIN } from '../../../../packages/shared/src/world/miami/frame';
import { encodeColumns, sourcesSha256, type TableIn } from './container';

/**
 * Miami's data tables (#1551; docs/miami/ARCHITECTURE.md section 2 "Data tables", the how-to in tools/miami/README.md):
 * one entry a table. `pnpm assets` builds each into `dist-assets/miami/<name>.<hash>.bin` (the MIAT container,
 * shared/world/miami/tables.ts) with the manifest id `miami/<name>`; the server and the client's Miami chunk read it by
 * that id only, lazily.
 *
 * To add a table: list its id in MIAMI_TABLE_IDS (tables.ts), add an entry here (its source files under the repo, a
 * schema version, and `build`, which reads the sources and returns the container's contents), add a round-trip case to
 * tables.test.ts, and add its sources to tools/miami/src/data-hash.ts EXTRA_SHIPPED_DATA (a test checks). Ship only
 * what the game reads: research-only fields (notes, photo lists, source URLs, provenance) stay in assets/miami/ and
 * docs/, so `build` names the fields it keeps (`shipped`), never the ones it drops. Coordinates go in packet-local
 * metres, tiles in packet-local tile indices, so a whole-tile move of MIAMI_ORIGIN changes no table.
 *
 * Users to come (each registers here when its runtime wiring lands): the DEM ground (#1338, here), bathymetry (#1344,
 * here), crossings (#1339), street furniture (#1340), waterfront/seawalls and the port (#1341), places and civic
 * landmarks (#1342), islands (#1336), nightlife (#1334), the road graph (#1450).
 */
export interface MiamiTableSpec {
  readonly id: MiamiTableId;
  /** Repo-relative source files: the cache key and the header's source SHA-256. */
  readonly sources: readonly string[];
  /** Bump when the encoding of this table changes (readers check it). */
  readonly schemaVersion: number;
  /** Meta fields kept from the source's index or header (everything else stays offline). */
  readonly shipped: readonly string[];
  build(repo: string): TableIn;
}

const read = (repo: string, f: string): Buffer => readFileSync(join(repo, f));
const json = (repo: string, f: string): Record<string, unknown> => JSON.parse(read(repo, f).toString('utf8')) as Record<string, unknown>;
function pick(o: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    if (!(k in o)) throw new Error(`Miami table source lacks the shipped field ${k}`);
    out[k] = o[k];
  }
  return out;
}

interface PlacesSource {
  meta: Record<string, unknown>;
  places: { buildingId: string | null; x: number; z: number; storefront: string; floor: string; gameName: string; tile: [number, number] }[];
}

interface GroundIndex {
  meta: Record<string, unknown> & { bytes: number; samplesPerSide: number };
  tiles: { tx: number; tz: number; offset: number; bytes: number }[];
}

export const MIAMI_TABLES: readonly MiamiTableSpec[] = [
  {
    // The NOAA 2021 4 m bare-earth DEMs (#1338, tools/miami/py/ground.py): one section a 256 m tile, packet-local tile
    // indices, each the generator's raw-deflate blob of 65 x 65 zigzag-varint residuals (decoded by ground-pack.ts).
    id: 'miami/ground',
    sources: ['assets/miami/ground/ground.json', 'assets/miami/ground/ground.bin'],
    schemaVersion: 1,
    shipped: ['tileM', 'stepM', 'samplesPerSide', 'scale'],
    build(repo) {
      const index = json(repo, this.sources[0]!) as unknown as GroundIndex;
      const bin = read(repo, this.sources[1]!);
      if (bin.byteLength !== index.meta.bytes) throw new Error(`ground.bin is ${bin.byteLength} bytes, ground.json says ${index.meta.bytes}`);
      return {
        schemaVersion: this.schemaVersion,
        records: index.tiles.length,
        sourceSha256: sourcesSha256(this.sources.map((f) => read(repo, f))),
        meta: pick(index.meta, this.shipped),
        sections: index.tiles.map((t) => ({ tx: t.tx, tz: t.tz, column: 0, bytes: bin.subarray(t.offset, t.offset + t.bytes), deflated: true })),
      };
    },
  },
  {
    // The bay's bed (#1344, Codex 7c via tools/miami/py/codex_water.py): one 10 m grid of int16 centimetres NAVD88
    // (nodata = land), row 0 the northern edge, deflated here. Packet-local origin only (the world one stays offline).
    id: 'miami/bathymetry',
    sources: ['assets/miami/water/bathymetry.json', 'assets/miami/water/bathymetry.bin'],
    schemaVersion: 1,
    shipped: ['cellM', 'cols', 'rows', 'nodata', 'originLocal', 'format'],
    build(repo) {
      const index = json(repo, this.sources[0]!) as Record<string, unknown> & { cols: number; rows: number };
      const bin = read(repo, this.sources[1]!);
      if (bin.byteLength !== index.cols * index.rows * 2) throw new Error(`bathymetry.bin is ${bin.byteLength} bytes, not ${index.cols} x ${index.rows} int16`);
      return {
        schemaVersion: this.schemaVersion,
        records: index.cols * index.rows,
        sourceSha256: sourcesSha256(this.sources.map((f) => read(repo, f))),
        meta: pick(index, this.shipped),
        sections: [{ tx: WHOLE_TABLE, tz: WHOLE_TABLE, column: 0, bytes: new Uint8Array(bin.buffer, bin.byteOffset, bin.byteLength), deflate: true }],
      };
    },
  },
  {
    // Miami's businesses (#1342, tools/miami/py/places.py): one table, records grouped by packet-local tile (the owner
    // tile of each place's footprint, its `tile` column) and listed per tile in the meta, so a reader can hand out one
    // tile at a time. One table rather than sections per tile: 11k small records split 393 ways cost more in section
    // entries and lost deflate context than the whole table weighs. Ships the footprint, position, storefront type,
    // floor and parody name; the Overture category, confidence and place id stay in assets/miami/places.json.
    id: 'miami/places',
    sources: ['assets/miami/places.json'],
    schemaVersion: 1,
    shipped: ['release', 'columns', 'enums', 'tiles'],
    build(repo) {
      const src = json(repo, this.sources[0]!) as unknown as PlacesSource;
      const order = src.places.map((p, i) => ({ p, i })).sort((a, b) => a.p.tile[0] - b.p.tile[0] || a.p.tile[1] - b.p.tile[1] || a.i - b.i).map(({ p }) => p);
      const tiles: [number, number, number][] = [];
      for (const p of order) {
        const last = tiles[tiles.length - 1];
        if (last && last[0] === p.tile[0] && last[1] === p.tile[1]) last[2]++;
        else tiles.push([p.tile[0], p.tile[1], 1]);
      }
      const enums = { storefront: [...MIAMI_STOREFRONTS], floor: [...MIAMI_PLACE_FLOORS] };
      const get = (r: unknown, c: { name: string }): unknown => {
        const p = r as PlacesSource['places'][number];
        return c.name === 'footprint' ? (p.buildingId ?? '') : c.name === 'name' ? p.gameName : p[c.name as 'x' | 'z' | 'storefront' | 'floor'];
      };
      return {
        schemaVersion: this.schemaVersion,
        records: order.length,
        sourceSha256: sourcesSha256(this.sources.map((f) => read(repo, f))),
        meta: { ...pick(src.meta, ['release']), columns: MIAMI_PLACE_COLUMNS, enums, tiles },
        sections: encodeColumns(order, MIAMI_PLACE_COLUMNS, get, enums).sections,
      };
    },
  },
  {
    // Miami's street lights (#1440, tools/miami/src/street-lights.ts: the shared miamiLampPoses run offline): one table,
    // records grouped by packet-local tile (listed in the meta, like miami/places) so a reader takes the tiles near it.
    // Ships position, yaw, type, tint, a string's span and whether the lamp is a mapped one.
    id: 'miami/lamps',
    sources: ['assets/miami/street-lights.json'],
    schemaVersion: 1,
    shipped: ['columns', 'enums', 'tiles'],
    build(repo) {
      const src = json(repo, this.sources[0]!) as unknown as { lamps: [number, number, number, number, number, number, number][] };
      // Packet-local tiles: the world tile minus the one holding MIAMI_ORIGIN (every Miami table, ARCHITECTURE.md section 2).
      const o = groundOriginTile();
      const tileOf = (r: readonly number[]): [number, number] => {
        const t = tileAt(r[0]! + MIAMI_ORIGIN.x, r[1]! + MIAMI_ORIGIN.z);
        return [t.tx - o.tx, t.tz - o.tz];
      };
      const order = src.lamps.map((r, i) => ({ r, i, t: tileOf(r) })).sort((a, b) => a.t[0] - b.t[0] || a.t[1] - b.t[1] || a.i - b.i);
      const tiles: [number, number, number][] = [];
      for (const { t } of order) {
        const last = tiles[tiles.length - 1];
        if (last && last[0] === t[0] && last[1] === t[1]) last[2]++;
        else tiles.push([t[0], t[1], 1]);
      }
      const enums = { type: [...MIAMI_LAMP_TYPES], tint: [...MIAMI_LAMP_TINTS], source: [...MIAMI_LAMP_SOURCES] };
      const at = { x: 0, z: 1, yaw: 2, span: 5 } as const;
      const get = (o: unknown, c: { name: string }): unknown => {
        const r = (o as { r: number[] }).r;
        if (c.name === 'type') return MIAMI_LAMP_TYPES[r[3]!];
        if (c.name === 'tint') return MIAMI_LAMP_TINTS[r[4]!];
        if (c.name === 'source') return MIAMI_LAMP_SOURCES[r[6]!];
        return r[at[c.name as keyof typeof at]];
      };
      return {
        schemaVersion: this.schemaVersion,
        records: order.length,
        sourceSha256: sourcesSha256(this.sources.map((f) => read(repo, f))),
        meta: { columns: MIAMI_LAMP_COLUMNS, enums, tiles },
        sections: encodeColumns(order, MIAMI_LAMP_COLUMNS, get, enums).sections,
      };
    },
  },
  {
    // Miami's street trees and palms (#1445, tools/miami/src/street-trees.ts: the shared miamiTreePoses run offline): one
    // table, records grouped by packet-local tile (listed in the meta, as miami/lamps). Ships position, turn, species,
    // height, lean, where it came from and whether its trunk is solid.
    id: 'miami/trees',
    sources: ['assets/miami/street-trees.json'],
    schemaVersion: 1,
    shipped: ['columns', 'enums', 'tiles'],
    build(repo) {
      const src = json(repo, this.sources[0]!) as unknown as { trees: number[][] };
      const o = groundOriginTile();
      const tileOf = (r: readonly number[]): [number, number] => {
        const t = tileAt(r[0]! + MIAMI_ORIGIN.x, r[1]! + MIAMI_ORIGIN.z);
        return [t.tx - o.tx, t.tz - o.tz];
      };
      const order = src.trees.map((r, i) => ({ r, i, t: tileOf(r) })).sort((a, b) => a.t[0] - b.t[0] || a.t[1] - b.t[1] || a.i - b.i);
      const tiles: [number, number, number][] = [];
      for (const { t } of order) {
        const last = tiles[tiles.length - 1];
        if (last && last[0] === t[0] && last[1] === t[1]) last[2]++;
        else tiles.push([t[0], t[1], 1]);
      }
      const enums = { species: [...MIAMI_TREE_SPECIES], source: [...MIAMI_TREE_SOURCES], solid: [...MIAMI_TREE_SOLID] };
      const at = { x: 0, z: 1, yaw: 2, height: 4, lean: 5, leanYaw: 6 } as const;
      const get = (o: unknown, c: { name: string }): unknown => {
        const r = (o as { r: number[] }).r;
        if (c.name === 'species') return MIAMI_TREE_SPECIES[r[3]!];
        if (c.name === 'source') return MIAMI_TREE_SOURCES[r[7]!];
        if (c.name === 'solid') return MIAMI_TREE_SOLID[r[8]!];
        return r[at[c.name as keyof typeof at]];
      };
      return {
        schemaVersion: this.schemaVersion,
        records: order.length,
        sourceSha256: sourcesSha256(this.sources.map((f) => read(repo, f))),
        meta: { columns: MIAMI_TREE_COLUMNS, enums, tiles },
        sections: encodeColumns(order, MIAMI_TREE_COLUMNS, get, enums).sections,
      };
    },
  },
];
