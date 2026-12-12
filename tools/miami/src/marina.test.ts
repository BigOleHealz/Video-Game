/**
 * Miami Beach Marina's pier lines (#1510, tools/miami/py/marina.py -> packages/shared/src/world/miami/marina-data.ts):
 * tied to the OSM items shipped in assets/miami/landuse.json, and its sources checked for county data.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MARINA_OUTLINE, MARINA_PIER_LINES, MIAMARINA_OUTLINE, MIAMARINA_PIERS, RIVER_PIERS, RIVER_YARDS } from '../../../packages/shared/src/world/miami/marina-data';

const ROOT = join(__dirname, '../../..');
const SHARED = join(ROOT, 'packages/shared/src/world/miami');

describe('Miami Beach Marina data (#1510)', () => {
  it('takes its pier lines and outline from OSM as shipped (landuse.json), packet-local, within a centimetre', () => {
    const data = JSON.parse(readFileSync(join(ROOT, 'assets/miami/landuse.json'), 'utf8')) as { meta: { frame: 'packet-local' | { miamiOrigin: [number, number] } }; items: { osm?: string; outline?: [number, number][]; points?: [number, number][] }[] };
    // Packet-local since #1644; older copies were world with the origin in meta.
    const [ox, oz] = data.meta.frame === 'packet-local' ? [0, 0] : data.meta.frame.miamiOrigin;
    const byOsm = new Map(data.items.map((i) => [i.osm, i.outline ?? i.points]));
    expect(MARINA_PIER_LINES.length).toBeGreaterThanOrEqual(25);
    for (const [osm, pts] of [...MARINA_PIER_LINES, ['w76684742', MARINA_OUTLINE] as const]) {
      const src = byOsm.get(osm)!;
      expect(src, osm).toBeTruthy();
      expect(pts.length).toBe(src.length);
      pts.forEach((p, i) => {
        expect(Math.abs(p[0] - (src[i]![0] - ox))).toBeLessThan(0.01);
        expect(Math.abs(p[1] - (src[i]![1] - oz))).toBeLessThan(0.01);
      });
    }
  });

  it("takes Miamarina's and the river's piers, outline and boatyards from OSM as shipped (#1511), within a centimetre", () => {
    const data = JSON.parse(readFileSync(join(ROOT, 'assets/miami/landuse.json'), 'utf8')) as { meta: { frame: 'packet-local' | { miamiOrigin: [number, number] } }; items: { osm?: string; outline?: [number, number][]; points?: [number, number][] }[] };
    const [ox, oz] = data.meta.frame === 'packet-local' ? [0, 0] : data.meta.frame.miamiOrigin;
    const byOsm = new Map(data.items.map((i) => [i.osm, i.outline ?? i.points]));
    const all = [...MIAMARINA_PIERS.map(([osm, , pts]) => [osm, pts] as const), ...RIVER_PIERS, ...RIVER_YARDS, ['w160029012', MIAMARINA_OUTLINE] as const];
    expect(all.length).toBeGreaterThanOrEqual(20);
    for (const [osm, pts] of all) {
      const src = byOsm.get(osm)!;
      expect(src, osm).toBeTruthy();
      expect(pts.length).toBe(src.length);
      pts.forEach((p, i) => {
        expect(Math.abs(p[0] - (src[i]![0] - ox))).toBeLessThan(0.01);
        expect(Math.abs(p[1] - (src[i]![1] - oz))).toBeLessThan(0.01);
      });
    }
  });

  it('ships no county data: its sources are the OSM pier lines and outline only', () => {
    const src = readFileSync(join(SHARED, 'marina-data.ts'), 'utf8') + readFileSync(join(SHARED, 'marina.ts'), 'utf8') + readFileSync(join(SHARED, 'harbour.ts'), 'utf8');
    expect(src).not.toMatch(/county|miamidade|mdc-|folio/i);
    // The county marina inventory point (marinas.json's estimated point) is not used for any position.
    expect(src).not.toMatch(/-865\.65|423\.09/);
    // Nor marinas.json's Miamarina and river points (#1511).
    expect(src).not.toMatch(/-5301\.66|-409\.36|-7419\b|-288\b/);
  });
});
