/**
 * MI5 hero facade records (assets/miami/facades/<key>.json, docs/miami/facades.md): each one passes checkFacade against
 * its real footprint in buildings.json (roof within 0.5 m, edges, bays, colours), and the set of records is exactly
 * MIAMI_HEROES. Until the hotel records land the folder may be empty, but any record present must match a hero.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkFacade, type FacadeRecord } from '../../../packages/shared/src/world/miami/deco-facade';
import { MIAMI_HEROES } from '../../../packages/shared/src/world/miami/heroes';
import { loadBuildings, MIAMI_DATA_DIR } from './data';

const DIR = join(MIAMI_DATA_DIR, 'facades');
const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.json')) : [];
const records = files.map((f) => ({ file: f, record: JSON.parse(readFileSync(join(DIR, f), 'utf8')) as FacadeRecord }));

describe('Miami hero facade records (MI5)', () => {
  it('names each file after its record, and every record is a hero on its own footprint', () => {
    const heroes = new Map(MIAMI_HEROES.map((h) => [h.key, h]));
    for (const { file, record } of records) {
      expect(file).toBe(`${record.key}.json`);
      expect(heroes.get(record.key)?.buildingId, `${record.key} is not in MIAMI_HEROES (or has another footprint)`).toBe(record.buildingId);
    }
  });

  it('builds each record to its footprint (checkFacade, roof within 0.5 m)', () => {
    if (!records.length) return;
    const byId = new Map(loadBuildings().items.map((b) => [b.id, b]));
    for (const { record } of records) {
      const b = byId.get(record.buildingId);
      expect(b, `${record.key}: footprint ${record.buildingId} is not in buildings.json`).toBeDefined();
      expect(checkFacade(record, b!.outline, b!.roofM, 0.5)).toEqual([]);
    }
  });

  it('keeps one record per hero, and the set is MIAMI_HEROES once complete', () => {
    // The hotel records land one landmark at a time (one builder each), so a partial set (or an empty folder) passes;
    // a stranger or a second record for a hero fails above or here.
    const keys = records.map((r) => r.record.key);
    const ids = records.map((r) => r.record.buildingId);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(ids).size).toBe(ids.length);
    expect(keys.every((k) => MIAMI_HEROES.some((h) => h.key === k))).toBe(true);
    if (keys.length >= MIAMI_HEROES.length) expect([...keys].sort()).toEqual(MIAMI_HEROES.map((h) => h.key).sort());
  });
});
