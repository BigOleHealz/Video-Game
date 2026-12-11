/**
 * Checks on the 6c water/ground controls (tools/miami/py/codex_water_ground.py): seawall crest audit, Brickell Key
 * permit stations, Fisher/X44 status, X44 ramp bed stations and the ramp grade-break audit. Counts follow the Codex
 * source files; no county data ships (docs/MIAMI-ISLAND.md section 5).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIAMI_DATA_DIR } from './data';

const WATER = join(MIAMI_DATA_DIR, 'water');
const raw = (n: string) => readFileSync(join(WATER, n), 'utf8');
const read = (n: string) => JSON.parse(raw(n));

describe('seawall crest audit', () => {
  const sea = read('seawalls.json');
  const a = sea.crestAudit;
  it('covers the 990 audited reaches with three dispositions', () => {
    expect(a.total).toBe(990);
    expect(Object.keys(a.edges)).toHaveLength(990);
    expect(Object.keys(a.dispositions).sort()).toEqual(['non-wall', 'remeasured', 'unresolved']);
    expect(a.dispositions['non-wall']).toBe(7);
    expect(a.dispositions.remeasured).toBe(161);
    expect(a.dispositions.unresolved).toBe(822);
  });
  it('flags the 23 unresolved low crests and the 7 reclassified alignments', () => {
    expect(a.belowPoint60).toEqual({ 'non-wall': 7, remeasured: 10, unresolved: 23 });
    expect(a.untrustedLowCrestEdges).toHaveLength(23);
    expect(a.reclassifiedNonWall).toHaveLength(7);
    const untrusted = sea.segments.filter((s: { untrustedCrest?: boolean }) => s.untrustedCrest);
    expect(untrusted.length).toBeGreaterThanOrEqual(1);
    for (const s of untrusted) expect(s.audit).toBe('unresolved');
    const nonWall = sea.segments.filter((s: { audit?: string }) => s.audit === 'non-wall');
    expect(nonWall).toHaveLength(7);
    for (const s of nonWall) expect(s.crest).toBeUndefined();
  });
  it('every edge row has a known disposition and plausible crest values', () => {
    for (const [, e] of Object.entries(a.edges) as [string, (string | number | null)[]][]) {
      expect(['non-wall', 'remeasured', 'unresolved']).toContain(e[0]);
      for (const v of [e[3], e[4]]) if (typeof v === 'number') expect(Math.abs(v)).toBeLessThan(5);
    }
  });
  it('Brickell Key permit stations: 50 rows, +6.0 ft kept as a proposed level', () => {
    const p = sea.brickellKeyPermit;
    expect(p.stations).toHaveLength(50);
    expect(p.proposedCapM).toBeCloseTo(1.829, 3);
    expect(p.proposedCapBasis).toMatch(/not an as-built/);
    for (const s of p.stations) expect(s[4]).toBeLessThan(5);
  });
  it('Fisher +1.8288 m stays a construction level', () => {
    const f = sea.controlStatus.rows.find((r: { control: string }) => r.control === 'reconstruction_cap_elevation');
    expect(f.valueM).toBeCloseTo(1.8288, 4);
    expect(f.kind).toBe('published_construction_level');
    expect(f.asBuilt).toBeUndefined();
    // the county permit rows (design toe, replacement-scope slips) are dropped
    expect(sea.controlStatus.rows).toHaveLength(3);
  });
});

describe('X44 bed stations', () => {
  const x = read('marinas.json').x44Approach.bedStations;
  it('ships the sampled stations with returns and a 0.2 m allowance', () => {
    expect(x.stations.length + x.emptyStations).toBe(104);
    expect(x.verticalAllowanceM).toBe(0.2);
    const at3 = x.stations.filter((s: number[]) => s[1] === 3 && s[4] !== 2);
    expect(at3.map((s: number[]) => s[7]).sort((p: number, q: number) => p - q)).toEqual([-0.304, -0.298]);
    for (const s of x.stations) {
      expect(s[6]).toBeLessThanOrEqual(s[7]);
      expect(s[7]).toBeLessThanOrEqual(s[8]);
    }
  });
});

describe('ramp grade-break audit', () => {
  const g = read('grade-breaks.json');
  it('summarises the 60 records and adds one new line', () => {
    const r = g.rampAudit;
    expect(r.total).toBe(60);
    expect(r.records).toHaveLength(60);
    expect(r.dispositions).toEqual({
      historical_profile_only_broad_or_variable: 6,
      historical_profile_only_no_discrete_location: 50,
      local_fit_withheld: 3,
      localized_2021_pavement_grade_change: 1,
    });
    expect(r.newLines).toHaveLength(1);
    const line = g.lines.find((l: { id: string }) => l.id === r.newLines[0]);
    expect(line.pavement).toBeCloseTo(9.089, 3);
    expect(line.landwardGradePct).toBeCloseTo(5.238, 3);
    expect(line.deckwardGradePct).toBeCloseTo(2.344, 3);
    expect(line.longitudinalAllowanceM).toBe(3.2);
    expect(line.verticalUncertaintyM).toBe(0.15);
    expect(r.stations.byLine[line.id]).toHaveLength(156);
  });
  it('does not ship the 9,360 station rows', () => {
    expect(raw('grade-breaks.json').length).toBeLessThan(120_000);
  });
});

describe('no county data', () => {
  it('no county markers in the new tables', () => {
    for (const n of ['seawalls.json', 'marinas.json', 'grade-breaks.json']) {
      expect(raw(n)).not.toMatch(/miamidade|miami-dade\.gov|arcgis|legistar/i);
    }
  });
});
