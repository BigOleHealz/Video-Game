/**
 * Checks on the 6c bridge tables in assets/miami/water/bridges.json (tools/miami/py/codex_water_bridges.py):
 * counts against the Codex CSVs, plausible ranges, withheld county data, open fields stay open.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIAMI_DATA_DIR } from './data';

interface Deck { nbi: string; x: number; deckP05: number; deckMedian: number; deckP95: number; soffitNavd88?: number }
interface Span { lowestClearanceAboveMhwM?: number; fullWidthMinM?: number }
interface Use { station: string; mhwNavd88: number }
interface Bridges {
  bridges: { id: string }[];
  interstate: Deck[];
  interstateMarineSoffits: { soffitNavd88: number }[];
  interstateRoadObservations: number;
  venetianFixedSpans: { bridges: Record<string, { spans: Span[] }> };
  rickenbackerWestSpans: { spansShipped: number };
  signatureInventory: { records: unknown[]; finishedClearanceM: number | null; finishedSoffitNavd88: number | null };
  datumCrosswalk: { canonicalMhwNavd88: number; uses: Use[] };
}
const b = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'water', 'bridges.json'), 'utf8')) as Bridges;
const ids = new Set<string>(b.bridges.map((x) => x.id));

describe('interstate deck controls', () => {
  it('has the 18 deck points with ordered percentiles in a plausible range', () => {
    expect(b.interstate).toHaveLength(18);
    for (const d of b.interstate) {
      expect(d.deckP05).toBeLessThanOrEqual(d.deckMedian);
      expect(d.deckMedian).toBeLessThanOrEqual(d.deckP95);
      expect(d.deckMedian).toBeGreaterThan(5);
      expect(d.deckMedian).toBeLessThan(30);
      expect(d.x).toBeLessThan(0); // inside the inherited project box, west of Ocean Drive
    }
    expect(b.interstate.find((d) => d.nbi === '870356')?.deckMedian).toBe(24.677);
  });
  it('keeps the soffit chart rows and no absolute road soffit', () => {
    expect(b.interstateMarineSoffits.map((s) => s.soffitNavd88).sort()).toEqual([22.86, 22.86, 22.92]);
    expect(b.interstate.every((d) => d.soffitNavd88 === undefined)).toBe(true);
    expect(b.interstateRoadObservations).toBe(24);
  });
});

describe('Venetian fixed spans', () => {
  const v = b.venetianFixedSpans.bridges;
  it('has 37 spans on ten bridges joined to existing ids', () => {
    expect(Object.keys(v)).toHaveLength(10);
    expect(Object.values(v).reduce((n, x) => n + x.spans.length, 0)).toBe(37);
    for (const k of Object.keys(v)) expect(ids.has(k)).toBe(true);
  });
  it('shoulder clearances sit in the published 0.22-0.67 m range; none claims a full-width minimum', () => {
    const low = Object.values(v).flatMap((x) => x.spans.map((s) => s.lowestClearanceAboveMhwM)).filter((x) => x !== undefined) as number[];
    expect(low).toHaveLength(31);
    expect(Math.min(...low)).toBeCloseTo(0.224, 3);
    expect(Math.max(...low)).toBeCloseTo(0.671, 3);
    expect(Object.values(v).every((x) => x.spans.every((s) => s.fullWidthMinM === undefined))).toBe(true);
  });
});

describe('Rickenbacker West and Signature Bridge', () => {
  it('withholds the county-drawn Rickenbacker spans', () => {
    expect(b.rickenbackerWestSpans.spansShipped).toBe(0);
    expect(JSON.stringify(b)).not.toMatch(/\bS-(12|29)\b|miamidade\.gov/i);
  });
  it('lists the inventory with the finished clearance open', () => {
    expect(b.signatureInventory.records).toHaveLength(11);
    expect(b.signatureInventory.finishedClearanceM).toBeNull();
    expect(b.signatureInventory.finishedSoffitNavd88).toBeNull();
  });
});

describe('datum crosswalk', () => {
  it('canonical Virginia Key MHW is +0.047 m and 14 uses are listed', () => {
    expect(b.datumCrosswalk.canonicalMhwNavd88).toBe(0.047);
    expect(b.datumCrosswalk.uses).toHaveLength(14);
    const vk = b.datumCrosswalk.uses.filter((u) => u.station === '8723214');
    expect(vk.length).toBe(9);
    expect(vk.every((u) => u.mhwNavd88 === 0.047)).toBe(true);
  });
});
