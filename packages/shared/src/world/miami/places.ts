import { columnView, findSection, readStrings, sectionData, STRINGS_COLUMN, WHOLE_TABLE, type Inflate, type MiamiColumn, type MiamiTableFile } from './tables';
import { tileKey } from './grid';
import { groundOriginTile } from './ground-pack';

/**
 * Miami's businesses (#1342): every Overture place matched to the footprint it occupies, as a storefront type, a
 * generated parody name and a floor. Built offline by tools/miami/py/places.py into assets/miami/places.json, shipped by
 * `pnpm assets` as the table `miami/places` (tools/assets/src/miami/registry.ts): one columnar table with its records
 * grouped by packet-local tile (the owner tile of each place's footprint), so a reader builds only the tiles near it. Pure and deterministic; no real business or brand
 * name is in the data (a test hashes every shipped name against the real ones).
 *
 * Readers: the kit's ground floors and signs (#1348, #1356), pedestrian errands (MI6), the nightlife cross-check.
 */

/** Storefront types, in the table's enum order (the ticket's list; places_map.py maps Overture's categories to them). */
export const MIAMI_STOREFRONTS = [
  'cafe', 'restaurant', 'fast-food', 'bar', 'club', 'grocery', 'convenience', 'pharmacy', 'fashion', 'jewelry',
  'souvenir', 'beach-shop', 'bank', 'salon', 'gym', 'hotel-lobby', 'gallery', 'office', 'service', 'vacant',
] as const;
export type MiamiStorefront = (typeof MIAMI_STOREFRONTS)[number];

/**
 * Where in its building a place is: `ground` faces a street, `upper` is a hotel or office up a tower, `unknown` has no
 * footprint or a footprint with no street frontage (never drawn as a shopfront).
 */
export const MIAMI_PLACE_FLOORS = ['ground', 'upper', 'unknown'] as const;
export type MiamiPlaceFloor = (typeof MIAMI_PLACE_FLOORS)[number];

/** The table's columns, in section order (the registry writes these, readers check them against the meta). */
export const MIAMI_PLACE_COLUMNS: readonly MiamiColumn[] = [
  { name: 'footprint', type: 'str' },
  { name: 'x', type: 'f32' },
  { name: 'z', type: 'f32' },
  { name: 'storefront', type: 'u8' },
  { name: 'floor', type: 'u8' },
  { name: 'name', type: 'str' },
];

export interface MiamiPlace {
  /** The id of the building footprint it occupies (the blockout's and buildings.json's), or null. */
  readonly buildingId: string | null;
  /** Packet-local metres (x east, z south of Ocean Drive and 5th Street); world = this + MIAMI_ORIGIN. */
  readonly x: number;
  readonly z: number;
  readonly storefront: MiamiStorefront;
  readonly floor: MiamiPlaceFloor;
  /** The parody name the game shows. */
  readonly gameName: string;
}

/** The table's shipped meta (registry `shipped`). */
export interface MiamiPlacesMeta {
  readonly release: string;
  readonly columns: readonly MiamiColumn[];
  readonly enums: { readonly storefront: readonly string[]; readonly floor: readonly string[] };
  /** [tx, tz, records] for every tile that has places (packet-local tile indices). */
  readonly tiles: readonly (readonly [number, number, number])[];
}

/** The grid.ts tile key of a packet-local tile (every Miami table files tiles the same way: ground-pack.ts). */
export function placesTileKey(tx: number, tz: number): number {
  const o = groundOriginTile();
  return tileKey(tx + o.tx, tz + o.tz);
}

/** Checks a loaded table is the one this decoder reads. */
export function placesMeta(file: MiamiTableFile): MiamiPlacesMeta {
  const meta = file.meta as unknown as MiamiPlacesMeta;
  const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i]);
  if (
    !Array.isArray(meta.columns) ||
    !same(meta.columns.map((c) => `${c.name}:${c.type}`), MIAMI_PLACE_COLUMNS.map((c) => `${c.name}:${c.type}`)) ||
    !same(meta.enums?.storefront ?? [], MIAMI_STOREFRONTS) ||
    !same(meta.enums?.floor ?? [], MIAMI_PLACE_FLOORS)
  ) {
    throw new Error('Miami places: the table is not the layout this decoder reads');
  }
  return meta;
}

/**
 * A decoded `miami/places` table: its columns, viewed once, and the record range of each tile. A tile's places are built
 * only when asked for, so a reader holding a few tiles makes a few hundred objects, not eleven thousand.
 */
export class MiamiPlacesTable {
  private readonly ranges = new Map<number, readonly [number, number]>();

  private constructor(
    private readonly cols: { fp: Uint32Array; x: Float32Array; z: Float32Array; store: Uint8Array; floor: Uint8Array; name: Uint32Array },
    private readonly strings: readonly string[],
    meta: MiamiPlacesMeta,
  ) {
    let at = 0;
    for (const [tx, tz, n] of meta.tiles) {
      this.ranges.set(placesTileKey(tx, tz), [at, at + n]);
      at += n;
    }
  }

  /** Reads the table's columns (records are stored grouped by tile, in the meta's tile order). */
  static async read(file: MiamiTableFile, inflate: Inflate): Promise<MiamiPlacesTable> {
    const meta = placesMeta(file);
    const n = file.records;
    if (meta.tiles.reduce((s, t) => s + t[2], 0) !== n) throw new Error('Miami places: the tile list does not add up to the records');
    const col = async (i: number) => {
      const s = findSection(file, WHOLE_TABLE, WHOLE_TABLE, i);
      if (!s) throw new Error(`Miami places: no column ${i}`);
      return columnView(MIAMI_PLACE_COLUMNS[i]!.type, await sectionData(file, s, inflate), n);
    };
    const strSection = findSection(file, WHOLE_TABLE, WHOLE_TABLE, STRINGS_COLUMN);
    const strings = strSection ? readStrings(await sectionData(file, strSection, inflate)) : [];
    const [fp, x, z, store, floor, name] = (await Promise.all(MIAMI_PLACE_COLUMNS.map((_, i) => col(i)))) as [Uint32Array, Float32Array, Float32Array, Uint8Array, Uint8Array, Uint32Array];
    return new MiamiPlacesTable({ fp, x, z, store, floor, name }, strings, meta);
  }

  /** The grid.ts keys of the tiles that have places. */
  tileKeys(): IterableIterator<number> {
    return this.ranges.keys();
  }

  /** One tile's places by its grid.ts key (in the table's order: by footprint, most confident first). */
  tile(key: number): MiamiPlace[] {
    const r = this.ranges.get(key);
    if (!r) return [];
    const { fp, x, z, store, floor, name } = this.cols;
    const out: MiamiPlace[] = [];
    for (let i = r[0]; i < r[1]; i++) {
      const footprint = this.strings[fp[i]!] ?? '';
      out.push({
        buildingId: footprint === '' ? null : footprint,
        x: x[i]!,
        z: z[i]!,
        storefront: MIAMI_STOREFRONTS[store[i]!]!,
        floor: MIAMI_PLACE_FLOORS[floor[i]!]!,
        gameName: this.strings[name[i]!]!,
      });
    }
    return out;
  }
}

/**
 * The places of the tiles a reader holds, by footprint. Owned by whoever loads the tiles (a zone or a view), so it
 * comes and goes with them; nothing here is module state.
 */
export class MiamiPlaces {
  private readonly tiles = new Map<number, readonly MiamiPlace[]>();
  private readonly byFootprint = new Map<string, MiamiPlace[]>();

  /** Adds a decoded tile (replacing it if held). */
  addTile(key: number, places: readonly MiamiPlace[]): void {
    this.dropTile(key);
    this.tiles.set(key, places);
    for (const p of places) {
      if (p.buildingId === null) continue;
      let list = this.byFootprint.get(p.buildingId);
      if (!list) this.byFootprint.set(p.buildingId, (list = []));
      list.push(p);
    }
  }

  /** Forgets a tile's places (only its own: a footprint's places are all filed in its owner tile, but don't rely on it). */
  dropTile(key: number): void {
    const held = this.tiles.get(key);
    if (!held) return;
    this.tiles.delete(key);
    const gone = new Set(held);
    for (const p of held) {
      if (p.buildingId === null) continue;
      const left = (this.byFootprint.get(p.buildingId) ?? []).filter((q) => !gone.has(q));
      if (left.length) this.byFootprint.set(p.buildingId, left);
      else this.byFootprint.delete(p.buildingId);
    }
  }

  get tileCount(): number {
    return this.tiles.size;
  }

  /** Every place in a footprint, most confident first (a footprint's places are all in its owner tile). */
  placesForFootprint(id: string): readonly MiamiPlace[] {
    return this.byFootprint.get(id) ?? [];
  }

  /**
   * What a footprint's street front is: its most confident ground-floor place; else, for a tower whose places are all
   * upstairs, the lobby of the first of them (a hotel's or an office block's); else null (homes, no data, or a building
   * with no street frontage: its places are all `unknown`).
   */
  groundFloorType(id: string): MiamiStorefront | null {
    const list = this.placesForFootprint(id);
    return list.find((p) => p.floor === 'ground')?.storefront ?? list.find((p) => p.floor === 'upper')?.storefront ?? null;
  }
}
