/**
 * Checks on assets/miami/water (tools/miami/py/codex_water.py, Codex lane C: #1343 seawalls and grade breaks, #1344
 * bathymetry, #1347 PortMiami): grid header sanity, depths at the Codex holdout cells, crest coverage and basis rules,
 * and no county data (docs/MIAMI-ISLAND.md section 5).
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIAMI_DATA_DIR } from './data';

const WATER = join(MIAMI_DATA_DIR, 'water');
const read = <T>(name: string): T => JSON.parse(readFileSync(join(WATER, name), 'utf8')) as T;

type Pt = [number, number];

interface BathyHeader {
  generated: string;
  file: string;
  sha256: string;
  cols: number;
  rows: number;
  cellM: number;
  originLocal: Pt;
  frame: string;
  nodata: number;
  datum: string;
  tidal: { mhwNavd88: number; mslNavd88: number; mllwNavd88: number };
  quantisation: { stepM: number; maxErrorM: number };
  stats: { waterCells: number; aboveMhwCells: number; above1mCells: number; waterAreaKm2: number };
  accuracy: { all: { n: number; biasM: number; medianAbsErrorM: number; maxAbsErrorM: number; over1m: number } };
  holdoutOutliers: [number, number, number, number][];
}

interface Segment {
  id: string;
  area: string;
  type: string;
  pts: Pt[];
  crest?: number;
  crestBasis: 'measured' | 'estimated' | 'open';
  uncertaintyM?: number;
  confidence?: string;
  scope?: string;
}

interface Seawalls {
  counts: Record<string, number>;
  segments: Segment[];
  coverage: Record<string, { hardM: number; measuredPct: number; estimatedPct: number; openPct: number }>;
  codexCoverage: { areas: Record<string, { anyCrestPct: number; hardM: number }> };
}

const header = read<BathyHeader>('bathymetry.json');
const bin = readFileSync(join(WATER, header.file));
const grid = new Int16Array(bin.buffer, bin.byteOffset, bin.byteLength / 2);

/** Containing-cell elevation (m NAVD88) at packet-local (x, z), or null on land / outside. */
function elevationAt(x: number, z: number): number | null {
  const c = Math.floor((x - header.originLocal[0]) / header.cellM);
  const r = Math.floor((z - header.originLocal[1]) / header.cellM);
  if (c < 0 || r < 0 || c >= header.cols || r >= header.rows) return null;
  const v = grid[r * header.cols + c]!;
  return v === header.nodata ? null : v / 100;
}

const len = (p: Pt[]) => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i]![0], q[1] - p[i]![1]), 0);

describe('Miami bathymetry grid (#1344)', () => {
  it('header matches the binary', () => {
    expect(bin.byteLength).toBe(header.cols * header.rows * 2);
    expect(createHash('sha256').update(bin).digest('hex')).toBe(header.sha256);
    expect(header.cellM).toBe(10);
    expect(header.nodata).toBe(-32768);
    expect(header.datum).toMatch(/NAVD88/);
    // Packet-local only (#1644): no world origin, so a move of the frame changes nothing here.
    expect(header.frame).toBe('packet-local');
    expect(header).not.toHaveProperty('originWorld');
    // The source grid's north-west corner is local (-8600, -2700); any crop moves it by whole cells.
    expect((header.originLocal[0] + 8600) % 10).toBe(0);
    expect((header.originLocal[1] + 2700) % 10).toBe(0);
    expect(header.quantisation.maxErrorM).toBeLessThanOrEqual(0.005);
    expect(header.generated).toMatch(/codex_water\.py/);
  });

  it('keeps every water cell and the REPORT counts (344,980 water, 1,377 above MHW, 294 above +1 m)', () => {
    let water = 0;
    let aboveMhw = 0;
    let above1 = 0;
    for (const v of grid) {
      if (v === header.nodata) continue;
      water++;
      if (v / 100 > header.tidal.mhwNavd88) aboveMhw++;
      if (v / 100 > 1) above1++;
    }
    expect(water).toBe(344980);
    expect(header.stats.waterCells).toBe(344980);
    // 1 cm rounding could move a cell across a threshold; the 5c masks match the float grid exactly (checked in the tool).
    expect(Math.abs(aboveMhw - 1377)).toBeLessThanOrEqual(10);
    expect(Math.abs(above1 - 294)).toBeLessThanOrEqual(10);
    expect(header.tidal).toMatchObject({ mllwNavd88: -0.614, mslNavd88: -0.272, mhwNavd88: 0.047 });
  });

  it('carries the holdout accuracy disclosure (median 0.25 m, bias -0.23 m, 100 over 1 m)', () => {
    const a = header.accuracy.all;
    expect(a.n).toBe(2472);
    expect(a.medianAbsErrorM).toBeCloseTo(0.253, 3);
    expect(a.biasM).toBeCloseTo(-0.226, 3);
    expect(a.over1m).toBe(100);
    expect(header.holdoutOutliers).toHaveLength(100);
  });

  it.each([
    // [x, z, grid m NAVD88] from handoff-5c bathymetry-holdout-over-1m-v3.csv (containing-cell values)
    [-926.33, 1155.54, -0.05], // Government Cut, rank 1
    [260.86, 1487.25, -9.89], // harbor approach, rank 2
  ])('samples the containing cell at (%f, %f)', (x, z, want) => {
    expect(elevationAt(x, z)).toBeCloseTo(want, 2);
  });

  it('agrees with the grid value at every listed outlier, which is over 1 m from its sounding', () => {
    for (const [x, z, observed, gridValue] of header.holdoutOutliers) {
      const e = elevationAt(x, z);
      expect(e, `${x},${z}`).not.toBeNull();
      expect(Math.abs(e! - gridValue)).toBeLessThanOrEqual(0.011);
      expect(Math.abs(gridValue - observed)).toBeGreaterThan(0.99);
    }
  });

  it('is land at Ocean Drive & 5th and deep in Government Cut', () => {
    expect(elevationAt(0, 0)).toBeNull();
    const cut = elevationAt(-400, 1000);
    expect(cut).not.toBeNull();
    expect(cut!).toBeLessThan(-8);
  });
});

describe('Miami seawall crests (#1343)', () => {
  const sea = read<Seawalls>('seawalls.json');

  it('never presents an estimate as measured', () => {
    const ids = new Set<string>();
    for (const s of sea.segments) {
      expect(ids.has(s.id), s.id).toBe(false);
      ids.add(s.id);
      expect(s.pts.length, s.id).toBeGreaterThanOrEqual(2);
      if (s.crestBasis === 'open') {
        expect(s.crest, s.id).toBeUndefined();
        continue;
      }
      expect(s.crest, s.id).toBeTypeOf('number');
      expect(s.uncertaintyM, s.id).toBeTypeOf('number');
      if (s.crestBasis === 'measured') expect(s.uncertaintyM!, s.id).toBeLessThanOrEqual(0.2);
      else expect(s.uncertaintyM!, s.id).toBeGreaterThan(0.2);
    }
    expect(sea.counts.measured! + sea.counts.estimated! + sea.counts.open!).toBe(sea.segments.length);
  });

  it('reports coverage that matches the segments and the Codex v4 coverage table', () => {
    const t = sea.coverage.total!;
    let hard = 0;
    for (const s of sea.segments) if (['vertical_seawall', 'bulkhead', 'quay'].includes(s.type)) hard += len(s.pts);
    expect(Math.abs(hard - t.hardM)).toBeLessThan(1);
    expect(t.measuredPct + t.estimatedPct + t.openPct).toBeCloseTo(100, 0);
    // Codex: 52.97% of 23.3 km of charted hard wall has any crest (measured or estimated).
    const codex = sea.codexCoverage.areas.total!;
    expect(codex.anyCrestPct).toBeCloseTo(52.97, 1);
    expect(Math.abs(t.measuredPct + t.estimatedPct - codex.anyCrestPct)).toBeLessThan(1.5);
    expect(Math.abs(t.hardM - codex.hardM) / codex.hardM).toBeLessThan(0.01);
    expect(t.measuredPct).toBeGreaterThan(25);
  });

  it('applies the 6c cap traces over their parent intervals', () => {
    const traces = sea.segments.filter((s) => s.scope === 'trace');
    expect(traces.length).toBe(152);
    for (const s of traces) expect(s.crestBasis).toBe('measured');
    expect(sea.segments.filter((s) => s.scope === 'inboard')).toHaveLength(9);
  });
});

describe('Miami ground, bridges, marinas and port', () => {
  it('beach profiles and the Ocean Drive kerb', () => {
    const b = read<{ profiles: { id: string; ground: (number | null)[]; step?: number }[]; kerb: { medianOffset2023M: number } }>('beach.json');
    expect(b.profiles).toHaveLength(51);
    for (const p of b.profiles) expect(p.step, p.id).toBe(2);
    expect(b.kerb.medianOffset2023M).toBeCloseTo(5.5, 1);
  });

  it('bridges: MacArthur lanes 4 (west) and 3 (east), soffit = MHW clearance + local MHW', () => {
    type Bridge = { id: string; clearanceM?: number; soffitNavd88?: number; localMhwNavd88?: number; lanes?: { eastbound?: number; westbound?: number } };
    const { bridges } = read<{ bridges: Bridge[] }>('bridges.json');
    const by = new Map(bridges.map((b) => [b.id, b]));
    expect(by.get('macarthur-causeway-west-icw')!.lanes).toMatchObject({ eastbound: 4, westbound: 4 });
    expect(by.get('macarthur-causeway-east-miami-beach-channel')!.lanes).toMatchObject({ eastbound: 3, westbound: 3 });
    for (const b of bridges) {
      if (b.clearanceM === undefined || b.soffitNavd88 === undefined) continue;
      expect(Math.abs(b.clearanceM + b.localMhwNavd88! - b.soffitNavd88), b.id).toBeLessThanOrEqual(0.002);
    }
  });

  it('marinas: positions or an explicit missing flag', () => {
    const m = read<{ marinas: { id: string; x?: number; z?: number; position?: string }[]; missingPosition: string[] }>('marinas.json');
    for (const r of m.marinas) {
      if (r.x === undefined) expect(m.missingPosition, r.id).toContain(r.id);
      else expect(r.z, r.id).toBeTypeOf('number');
    }
    expect(m.marinas.find((r) => r.id === 'miamarina-bayside')).toMatchObject({ slips: 125 });
  });

  it('PortMiami: Terminal G stage and the cargo yard count', () => {
    const p = read<{ terminalG: { assetStatus: string; stage?: string }; cargoYard: { groups: unknown[]; distinctGroups: number } }>('port.json');
    expect(p.terminalG.assetStatus).toBe('under_construction');
    expect(p.terminalG.stage).toMatch(/steel/i);
    expect(p.cargoYard.distinctGroups).toBe(9);
    expect(p.cargoYard.groups).toHaveLength(9);
  });
});

describe('Miami water data rights', () => {
  // codex_sources.COUNTY_MARKERS, the one rule for county sources.
  const COUNTY =
    /(miamidade|miami-dade\.gov|mdc\.|gis-mdc|arcgis\.com|services1?\.arcgis|opendata\.arcgis|county[ _-]?(gis|gdb|parquet|layer|footprint|building))/i;
  const files = readdirSync(WATER).filter((f) => f.endsWith('.json'));

  it.each(files)('%s has no county markers', (f) => {
    expect(readFileSync(join(WATER, f), 'utf8')).not.toMatch(COUNTY);
  });

  it('every source family a file names is listed with a licence', () => {
    const src = read<{ families: Record<string, { licence: string; files: string[] }> }>('sources.json');
    for (const f of files.filter((x) => x !== 'sources.json')) {
      const fams = read<{ sourceFamilies?: string[] }>(f).sourceFamilies ?? [];
      expect(fams.length, f).toBeGreaterThan(0);
      for (const fam of fams) {
        expect(src.families[fam], `${f}: ${fam}`).toBeDefined();
        expect(src.families[fam]!.licence).toBeTruthy();
        expect(src.families[fam]!.files).toContain(f);
      }
    }
  });

  it('estimates are in the approximations register', () => {
    const reg = readFileSync(join(MIAMI_DATA_DIR, '../../docs/miami/approximations.md'), 'utf8');
    expect(reg).toMatch(/codex-water:begin[\s\S]*Seawall crests[\s\S]*codex-water:end/);
  });
});
