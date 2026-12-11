import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { miamiToWorld, tileAt, tileKey } from '@game/shared';
import { readMiamiTable, type MiamiTableEntry, type MiamiTableId } from '@game/shared/miami-tables';
import { writeMiamiTable } from '../../../../tools/assets/src/miami/container';
import { MIAMI_TABLES } from '../../../../tools/assets/src/miami/registry';
import { MiamiTablesClient, type MiamiTableLookup } from './miami-tables';

const repo = resolve(import.meta.dirname, '../../../..');
const bytes = new Map(MIAMI_TABLES.map((s) => [s.id, writeMiamiTable(s.build(repo))]));
const lookup: MiamiTableLookup = (id: MiamiTableId) => {
  const b = bytes.get(id);
  if (!b) return null;
  const f = readMiamiTable(b);
  const entry: MiamiTableEntry = { file: `miami/${id}.bin`, bytes: b.length, records: f.records, schemaVersion: f.schemaVersion, sourceSha256: f.sourceSha256 };
  return { url: `/game-assets/${entry.file}#${id}`, entry };
};

function client() {
  const urls: string[] = [];
  const c = new MiamiTablesClient(
    lookup,
    async (url) => {
      urls.push(url);
      const id = url.split('#')[1] as MiamiTableId;
      return { ok: true, arrayBuffer: async () => bytes.get(id)!.slice().buffer };
    },
    async (b) => new Uint8Array(inflateRawSync(b)),
  );
  return { c, urls };
}

const settle = () => new Promise((r) => setTimeout(r, 20));

describe("Miami's data tables on the client (#1551)", () => {
  it('fetches a table by manifest id once, from game-assets/', async () => {
    const { c, urls } = client();
    const [a, b] = await Promise.all([c.load('miami/ground'), c.load('miami/ground')]);
    expect(a).toBe(b);
    expect(urls).toEqual(['/game-assets/miami/miami/ground.bin#miami/ground']);
    expect(c.counts.fetched).toEqual(['miami/ground']);
  });

  it('holds the ground tiles round the camera and drops everything on dispose', async () => {
    const { c } = client();
    const at = miamiToWorld(80, -335);
    c.update(at.x, at.z);
    await c.groundStore();
    c.update(at.x, at.z);
    await settle();
    const t = tileAt(at.x, at.z);
    expect(c.groundField?.tiles.has(tileKey(t.tx, t.tz))).toBe(true);
    expect(c.counts.groundTiles).toBeGreaterThan(4);
    c.dispose();
    expect(c.groundField).toBeNull();
    expect(c.counts).toEqual({ fetched: [], groundTiles: 0 });
  });

  it('ignores a fetch that lands after dispose', async () => {
    const { c } = client();
    const p = c.load('miami/bathymetry');
    c.dispose();
    await expect(p).rejects.toThrow(/dropped/);
  });

  it('reads nothing from a build without the table', async () => {
    const c = new MiamiTablesClient(() => null, () => Promise.reject(new Error('no fetch')));
    await expect(c.load('miami/ground')).rejects.toThrow(/manifest/);
    expect(await c.groundStore()).toBeNull();
  });
});
