import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { columnView, findSection, MIAMI_TABLE_IDS, readMiamiTable, readStrings, sectionData, STRINGS_COLUMN, WHOLE_TABLE, type Inflate, type MiamiColumn } from '../../../../packages/shared/src/world/miami/tables';
import { decodeGroundTile } from '../../../../packages/shared/src/world/miami/ground-pack';
import { MiamiGroundStore } from '../../../../packages/shared/src/world/miami/ground-store';
import { MiamiPlaces, MiamiPlacesTable, placesMeta, placesTileKey } from '../../../../packages/shared/src/world/miami/places';
import { tileAt, tileKey } from '../../../../packages/shared/src/world/miami/grid';
import { readMiamiTrees } from '../../../../packages/shared/src/world/miami/trees-table';
import { MIAMI_TREE_SPECIES } from '../../../../packages/shared/src/world/miami/street-trees';
import { readMiamiLamps } from '../../../../packages/shared/src/world/miami/lamps-table';
import { MIAMI_LAMP_TINTS, MIAMI_LAMP_TYPES } from '../../../../packages/shared/src/world/miami/street-lights';
import { MIAMI_ORIGIN, miamiToWorld } from '../../../../packages/shared/src/world/miami/frame';
import { EXTRA_SHIPPED_DATA } from '../../../miami/src/data-hash';
import { encodeColumns, sourcesSha256, writeMiamiTable } from './container';
import { MIAMI_TABLES } from './registry';
import { buildMiamiTables } from './build';

const repo = resolve(import.meta.dirname, '../../../..');
const inflate: Inflate = async (b) => new Uint8Array(inflateRawSync(b));
const built = new Map(MIAMI_TABLES.map((s) => [s.id, readMiamiTable(writeMiamiTable(s.build(repo)))]));

describe('Miami tables (#1551)', () => {
  it('registers every id the game may ask for, and only those', () => {
    expect(MIAMI_TABLES.map((s) => s.id).sort()).toEqual([...MIAMI_TABLE_IDS].sort());
  });

  it('miami/ground round-trips: every tile decodes to exactly what the generator wrote', async () => {
    const index = JSON.parse(readFileSync(join(repo, 'assets/miami/ground/ground.json'), 'utf8')) as { meta: { samplesPerSide: number; scale: number }; tiles: { tx: number; tz: number; offset: number; bytes: number }[] };
    const bin = readFileSync(join(repo, 'assets/miami/ground/ground.bin'));
    const file = built.get('miami/ground')!;
    expect(file.records).toBe(index.tiles.length);
    expect(file.meta).toEqual({ tileM: 256, stepM: 4, samplesPerSide: 65, scale: 0.05 });
    for (const t of index.tiles) {
      const s = findSection(file, t.tx, t.tz)!;
      const want = decodeGroundTile(inflateRawSync(bin.subarray(t.offset, t.offset + t.bytes)), index.meta);
      expect(decodeGroundTile(await sectionData(file, s, inflate), file.meta as never)).toEqual(want);
    }
  });

  it('miami/bathymetry round-trips to the source grid, int16 centimetres exact', async () => {
    const bin = readFileSync(join(repo, 'assets/miami/water/bathymetry.bin'));
    const file = built.get('miami/bathymetry')!;
    const data = await sectionData(file, findSection(file, WHOLE_TABLE, WHOLE_TABLE)!, inflate);
    expect(Buffer.from(data).equals(bin)).toBe(true);
    expect(file.meta).not.toHaveProperty('sources');
    expect(file.meta).not.toHaveProperty('originWorld');
  });

  it('ships only the registry fields: no notes, sources or provenance in any meta', () => {
    for (const s of MIAMI_TABLES) expect(Object.keys(built.get(s.id)!.meta).sort()).toEqual([...s.shipped].sort());
  });

  it('records the sources SHA-256 in the header', () => {
    for (const s of MIAMI_TABLES) expect(built.get(s.id)!.sourceSha256).toBe(sourcesSha256(s.sources.map((f) => readFileSync(join(repo, f)))));
  });

  it('every table source is in the Miami data hash, so a data change reloads clients (F10)', () => {
    for (const s of MIAMI_TABLES) for (const f of s.sources) expect(EXTRA_SHIPPED_DATA.some((d) => f === d || f.startsWith(`${d}/`)), f).toBe(true);
  });

  it('columnar tables round-trip (floats within 1 mm, heights within 0.5 cm, enums, strings, polylines)', async () => {
    const rows = [
      { x: 1234.5678, h: 12.345, kind: 'seawall', name: 'Venetian', line: [[0, 0], [10.25, -3.5]] },
      { x: -8100.001, h: -3.004, kind: 'pier', name: 'Venetian', line: [] },
      { x: 0, h: 0, kind: 'seawall', name: 'Café Ñ', line: [[1, 2], [3, 4], [5, 6]] },
    ];
    const columns: MiamiColumn[] = [ { name: 'x', type: 'f32' }, { name: 'h', type: 'cm16' }, { name: 'kind', type: 'u8' }, { name: 'name', type: 'str' }, { name: 'line', type: 'line' } ];
    const enums = { kind: ['seawall', 'pier'] };
    const { sections, strings } = encodeColumns(rows, columns, (r, c) => (r as Record<string, unknown>)[c.name], enums);
    expect(strings).toEqual(['Venetian', 'Café Ñ']);
    const file = readMiamiTable(writeMiamiTable({ schemaVersion: 3, records: rows.length, sourceSha256: '0'.repeat(64), meta: { columns, enums }, sections }));
    expect(file.schemaVersion).toBe(3);
    const col = async (i: number) => columnView(columns[i]!.type, await sectionData(file, findSection(file, WHOLE_TABLE, WHOLE_TABLE, i)!, inflate), rows.length);
    const x = (await col(0)) as Float32Array;
    const h = (await col(1)) as Int16Array;
    const kind = (await col(2)) as Uint8Array;
    const name = (await col(3)) as Uint32Array;
    const line = (await col(4)) as { offsets: Uint32Array; points: Float32Array };
    const table = readStrings(await sectionData(file, findSection(file, WHOLE_TABLE, WHOLE_TABLE, STRINGS_COLUMN)!, inflate));
    rows.forEach((r, i) => {
      expect(Math.abs(x[i]! - r.x)).toBeLessThan(0.001);
      expect(Math.abs(h[i]! / 100 - r.h)).toBeLessThanOrEqual(0.005);
      expect(enums.kind[kind[i]!]).toBe(r.kind);
      expect(table[name[i]!]).toBe(r.name);
      const pts = [...line.points.subarray(line.offsets[i]! * 2, line.offsets[i + 1]! * 2)];
      expect(pts).toEqual(r.line.flat());
    });
  });

  it('refuses a value its column can\'t hold', () => {
    expect(() => encodeColumns([{ k: 'x' }], [{ name: 'k', type: 'u8' }], (r) => (r as { k: string }).k, { k: ['y'] })).toThrow(/enum/);
    expect(() => encodeColumns([{ h: 400 }], [{ name: 'h', type: 'cm16' }], (r) => (r as { h: number }).h)).toThrow(/int16/);
    expect(() => readMiamiTable(new Uint8Array(64))).toThrow(/magic/);
  });

  it('builds content-hashed files once and reads them from the cache after', () => {
    const out = mkdtempSync(join(tmpdir(), 'miami-tables-'));
    try {
      const cache = {};
      const logs: string[] = [];
      const first = buildMiamiTables(repo, out, cache, (s) => logs.push(s));
      expect(Object.keys(first).sort()).toEqual([...MIAMI_TABLE_IDS].sort());
      for (const e of Object.values(first)) {
        expect(e.file).toMatch(/^miami\/[a-z-]+\.[0-9a-f]{10}\.bin$/);
        expect(readFileSync(join(out, e.file)).byteLength).toBe(e.bytes);
      }
      expect(logs).toHaveLength(MIAMI_TABLES.length);
      expect(buildMiamiTables(repo, out, cache, (s) => logs.push(s))).toEqual(first);
      expect(logs).toHaveLength(MIAMI_TABLES.length);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });

  it('the ground store decodes a tile only while someone wants it, once for every holder', async () => {
    const store = new MiamiGroundStore(built.get('miami/ground')!, inflate);
    const keys = [...store.keys()].slice(0, 3);
    const a = {};
    const b = {};
    await Promise.all([store.want(a, keys), store.want(b, keys.slice(0, 2))]);
    expect(store.size).toBe(3);
    expect(store.decoded).toBe(3);
    expect(store.ready(keys)).toBe(true);
    store.release(a);
    expect(store.size).toBe(2);
    expect([...store.field.tiles.keys()].sort()).toEqual(keys.slice(0, 2).sort());
    store.release(b);
    expect(store.size).toBe(0);
    // Open water: no section, nothing to wait for.
    await store.want(a, [123456789]);
    expect(store.size).toBe(0);
  });

  it('miami/lamps round-trips every lamp into world metres, each in the tile its range says (#1440)', async () => {
    const src = (JSON.parse(readFileSync(join(repo, 'assets/miami/street-lights.json'), 'utf8')) as { lamps: number[][] }).lamps;
    const file = built.get('miami/lamps')!;
    expect(file.records).toBe(src.length);
    const r = await readMiamiLamps(file, inflate);
    expect(r.count).toBe(src.length);
    // Every source row is in the table once, by position (the table is reordered by tile).
    const key = (x: number, z: number) => `${Math.round(x * 100)},${Math.round(z * 100)}`;
    const want = new Map(src.map((row) => [key(row[0]! + MIAMI_ORIGIN.x, row[1]! + MIAMI_ORIGIN.z), row]));
    let found = 0;
    for (const [k, [a, b]] of r.tiles) {
      for (let i = a; i < b; i++) {
        const t = tileAt(r.x[i]!, r.z[i]!);
        expect(tileKey(t.tx, t.tz)).toBe(k);
        const row = want.get(key(r.x[i]!, r.z[i]!));
        if (!row) continue;
        found++;
        expect([MIAMI_LAMP_TYPES[r.type[i]!], MIAMI_LAMP_TINTS[r.tint[i]!], r.mapped[i]]).toEqual([MIAMI_LAMP_TYPES[row[3]!], MIAMI_LAMP_TINTS[row[4]!], row[6]]);
        expect(Math.abs(r.yaw[i]! - row[2]!)).toBeLessThan(1e-3);
      }
    }
    expect(found).toBe(src.length);
  });

  it('miami/trees round-trips every tree into world metres, each in the tile its range says (#1445)', async () => {
    const src = (JSON.parse(readFileSync(join(repo, 'assets/miami/street-trees.json'), 'utf8')) as { trees: number[][] }).trees;
    const file = built.get('miami/trees')!;
    expect(file.records).toBe(src.length);
    const r = await readMiamiTrees(file, inflate);
    expect(r.count).toBe(src.length);
    const key = (x: number, z: number) => `${Math.round(x * 100)},${Math.round(z * 100)}`;
    const want = new Map(src.map((row) => [key(row[0]! + MIAMI_ORIGIN.x, row[1]! + MIAMI_ORIGIN.z), row]));
    let found = 0;
    for (const [k, [a, b]] of r.tiles) {
      for (let i = a; i < b; i++) {
        const t = tileAt(r.x[i]!, r.z[i]!);
        expect(tileKey(t.tx, t.tz)).toBe(k);
        const row = want.get(key(r.x[i]!, r.z[i]!));
        if (!row) continue;
        found++;
        expect([MIAMI_TREE_SPECIES[r.species[i]!], r.source[i], r.solid[i]]).toEqual([MIAMI_TREE_SPECIES[row[3]!], row[7], row[8]]);
        expect(Math.abs(r.height[i]! - row[4]!)).toBeLessThan(0.006);
        expect(Math.abs(r.yaw[i]! - row[2]!)).toBeLessThan(0.006);
        expect(Math.abs(r.lean[i]! - row[5]!)).toBeLessThan(1e-4);
      }
    }
    expect(found).toBe(src.length);
  });

  it('miami/places round-trips every tile, and the lookup answers by footprint (#1342)', async () => {
    type Src = { buildingId: string | null; x: number; z: number; storefront: string; floor: string; gameName: string; tile: [number, number] };
    const src = (JSON.parse(readFileSync(join(repo, 'assets/miami/places.json'), 'utf8')) as { places: Src[] }).places;
    const file = built.get('miami/places')!;
    const meta = placesMeta(file);
    expect(file.records).toBe(src.length);
    expect(meta.tiles.reduce((s, t) => s + t[2], 0)).toBe(src.length);
    const table = await MiamiPlacesTable.read(file, inflate);
    expect([...table.tileKeys()].length).toBe(meta.tiles.length);
    const lookup = new MiamiPlaces();
    for (const [tx, tz] of meta.tiles) {
      const got = table.tile(placesTileKey(tx, tz));
      const want = src.filter((p) => p.tile[0] === tx && p.tile[1] === tz);
      expect(got.length).toBe(want.length);
      got.forEach((p, i) => {
        const w = want[i]!;
        expect([p.buildingId, p.storefront, p.floor, p.gameName]).toEqual([w.buildingId, w.storefront, w.floor, w.gameName]);
        expect(Math.abs(p.x - w.x)).toBeLessThan(0.001);
        expect(Math.abs(p.z - w.z)).toBeLessThan(0.001);
      });
      lookup.addTile(placesTileKey(tx, tz), got);
    }
    expect(table.tile(placesTileKey(9999, 9999))).toEqual([]);
    // A packet-local tile index plus the origin's tile is the world tile the footprint's owner point (packet-local in
    // buildings.json, placed through the frame) is in.
    const b = (JSON.parse(readFileSync(join(repo, 'assets/miami/buildings.json'), 'utf8')) as { items: { id: string; owner: [number, number] }[] }).items;
    const owner = new Map(b.map((x) => [x.id, x.owner]));
    for (const p of src.slice(0, 200).filter((q) => q.buildingId)) {
      const [x, z] = owner.get(p.buildingId!)!;
      const o = miamiToWorld(x, z);
      const t = tileAt(o.x, o.z);
      expect(placesTileKey(p.tile[0], p.tile[1])).toBe(tileKey(t.tx, t.tz));
    }
    // Five footprints: Ocean Drive, Washington Avenue, Lincoln Road, Mary Brickell Village and Brickell Avenue.
    const five: [string, string][] = [
      ['sb-w301712972', 'restaurant'], // Ocean Drive at 12th Street: Hotel Vector's tower, a restaurant at street level
      ['sp-w436122991', 'service'], // Washington Avenue south of 5th
      ['sb-w589648563', 'restaurant'], // Lincoln Road mall
      ['bk-w1178752231', 'restaurant'], // Mary Brickell Village
      ['bk-w301824363', 'restaurant'], // Brickell Avenue
    ];
    for (const [id, type] of five) {
      const want = src.filter((p) => p.buildingId === id);
      expect(want.length, id).toBeGreaterThan(2);
      expect(lookup.placesForFootprint(id).map((p) => p.gameName)).toEqual(want.map((p) => p.gameName));
      expect(lookup.groundFloorType(id), id).toBe(type);
    }
    expect(lookup.placesForFootprint('sb-w301712972').find((p) => p.storefront === 'hotel-lobby')?.gameName).toBe('Hotel Vector');
    expect(lookup.groundFloorType('no-such-footprint')).toBeNull();
    // Dropping a tile forgets its footprints.
    const t = src.find((p) => p.buildingId === 'bk-w301824363')!.tile;
    lookup.dropTile(placesTileKey(t[0], t[1]));
    expect(lookup.placesForFootprint('bk-w301824363')).toEqual([]);
    expect(lookup.tileCount).toBe(meta.tiles.length - 1);
  });
});
