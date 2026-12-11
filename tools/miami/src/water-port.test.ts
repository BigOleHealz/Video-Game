/**
 * Checks on the 6c PortMiami extras in assets/miami/water/port.json (tools/miami/py/codex_water_port.py, #1347 and
 * the tunnel portal crests for #1343): counts match the Codex 6c CSVs, plausible ranges, open values stay absent and
 * no county data ships (docs/MIAMI-ISLAND.md section 5).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIAMI_DATA_DIR } from './data';

const raw = readFileSync(join(MIAMI_DATA_DIR, 'water', 'port.json'), 'utf8');
type Patch = [unknown, unknown, number, number, number, number, number, number];
interface Sector { id: string; capNavd88: number; capAboveGradeM: number; flankingGradeNavd88: number; capAboveRampAtFaceM: number; rampAtFaceNavd88: number; supportRoofNavd88: number; uncertaintyM: number }
interface Berth { berth: number; stations: (number | string)[][]; stationsKept: number; capP50Navd88: number; capP50FromStations: number; uncertaintyM: number; physicalCapOpen: boolean; cap?: string }
interface Crane { id: string; wharf: string }
interface Port {
  tunnelPortals: { sectors: Sector[]; patches: Patch[]; gaps: string[] };
  berthCaps: { berths: Berth[]; gaps: unknown[] };
  craneRails: { cranes: Crane[]; rails: { candidates: string[]; x: number }[] };
  terminalG: { observed: { sentinel2: { date: string }[]; measures: Record<string, string> } };
  sourceFamilies: string[];
}
const port = JSON.parse(raw) as Port;

describe('tunnel portals', () => {
  const t = port.tunnelPortals;
  it('has the four cap sectors with consistent reliefs', () => {
    expect(t.sectors).toHaveLength(4);
    expect(t.sectors.map((s) => s.id).sort()).toEqual([
      '6c-port-portal-dodge-northeast', '6c-port-portal-dodge-southwest',
      '6c-port-portal-watson-northeast', '6c-port-portal-watson-southwest']);
    for (const s of t.sectors) {
      expect(s.capNavd88).toBeGreaterThan(25);
      expect(s.capNavd88).toBeLessThan(27);
      expect(s.capAboveGradeM).toBeCloseTo(s.capNavd88 - s.flankingGradeNavd88, 1);
      expect(s.capAboveRampAtFaceM).toBeCloseTo(s.capNavd88 - s.rampAtFaceNavd88, 1);
      expect(s.rampAtFaceNavd88).toBeLessThan(0);
      expect(s.supportRoofNavd88).toBeGreaterThan(12);
      expect(s.supportRoofNavd88).toBeLessThan(15);
      expect(s.uncertaintyM).toBe(0.35);
    }
  });
  it('keeps the header underside open and drops the county-backed height limit', () => {
    for (const s of t.sectors) {
      expect(s).not.toHaveProperty('headerUndersideNavd88');
      expect(s).not.toHaveProperty('vehicleLimitM');
    }
    expect(t.gaps.join(' ')).toMatch(/header underside/);
    expect(raw).not.toMatch(/4\.572/);
  });
  it('has the 18 surface patches in local metres', () => {
    expect(t.patches).toHaveLength(18);
    for (const [, , cls, x, z, p05, p50, p95] of t.patches) {
      expect([2, 6]).toContain(cls);
      expect(x).toBeLessThan(-4000);
      expect(Math.abs(z)).toBeLessThan(1300);
      expect(p05).toBeLessThanOrEqual(p50);
      expect(p50).toBeLessThanOrEqual(p95);
    }
  });
});

describe('berth caps', () => {
  const b = port.berthCaps;
  it('has 58 stations over berths 4-6 and 24 kept', () => {
    expect(b.berths.map((x) => x.berth)).toEqual([4, 5, 6, 8, 9, 10]);
    expect(b.berths.reduce((n, x) => n + x.stations.length, 0)).toBe(58);
    const kept = b.berths.reduce((n, x) => n + x.stationsKept, 0);
    expect(kept).toBe(24);
  });
  it('medians come from the kept stations and sit near the 2021 apron', () => {
    for (const x of b.berths.filter((y) => y.stationsKept > 0)) {
      expect(x.capP50Navd88).toBe(x.capP50FromStations);
      expect(x.capP50Navd88).toBeGreaterThan(1.5);
      expect(x.capP50Navd88).toBeLessThan(2.1);
      expect(x.uncertaintyM).toBe(0.35);
      for (const s of x.stations.filter((q) => q[8] === 'historical-cap-area') as number[][]) {
        expect(s[7]).toBeGreaterThanOrEqual(1.2);
        expect(s[7]! - s[5]!).toBeLessThanOrEqual(0.35 + 1e-9);
        expect(s[4]).toBeGreaterThanOrEqual(6);
      }
    }
  });
  it('leaves the physical cap open everywhere', () => {
    for (const x of b.berths) {
      expect(x.physicalCapOpen).toBe(true);
      expect(x).not.toHaveProperty('physicalCapDec2026Navd88');
    }
    for (const n of [8, 9, 10]) expect(b.berths.find((x) => x.berth === n)?.cap).toBe('none');
    expect(b.gaps.length).toBeGreaterThan(2);
  });
});

describe('crane rails', () => {
  const c = port.craneRails;
  it('has 13 operating ids and three W6 rail positions', () => {
    expect(c.cranes).toHaveLength(13);
    expect(c.rails).toHaveLength(3);
    expect(c.cranes.filter((x) => x.wharf === 'W6').map((x) => x.id)).toEqual(['C4', 'C5', 'C6']);
    for (const r of c.rails) expect(r.candidates).toEqual(['C4', 'C5', 'C6']);
    expect(c.rails.map((r) => r.x)).toEqual([-3172, -3088, -3023]);
  });
  it('does not ship the county map order', () => {
    expect(raw).not.toMatch(/rail_?rank|mapWharf|mapRail/i);
    for (const x of c.cranes) expect(Object.keys(x).sort()).toEqual(Object.keys(x).sort().filter((k) => ['id', 'wharf', 'status', 'checked'].includes(k)));
  });
});

describe('Terminal G state', () => {
  const g = port.terminalG.observed;
  it('records dated scenes and unknown measures without invented numbers', () => {
    expect(g.sentinel2.map((s) => s.date)).toEqual(['2026-10-21', '2026-12-05', '2026-12-07', '2026-12-10']);
    expect(g.measures.terminalFloors).toBe('unknown');
    expect(g.measures.topHeight).toBe('unknown');
    expect(port.sourceFamilies).toContain('copernicus-sentinel2');
  });
});

describe('county data', () => {
  it('port.json holds no county host or marker', () => {
    expect(raw).not.toMatch(/miamidade|miami-dade\.gov|arcgis/i);
  });
});
