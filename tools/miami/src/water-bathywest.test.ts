/**
 * Checks on assets/miami/water/bathymetry-west.* (tools/miami/py/codex_water_bathywest.py, Codex 6c bathymetry west
 * extension, #1344): alignment with the inherited 10 m grid, plane decoding, Codex coverage counts (bathymetry-west-coverage
 * CSV: 811 survey-supported, 247 model-only; River Cove 17/116, Hurricane Cove 14/146, River Landing 66/82), the sixteen
 * Hurricane Cove contour controls, and no county data (docs/MIAMI-ISLAND.md section 5).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIAMI_DATA_DIR } from './data';

const WATER = join(MIAMI_DATA_DIR, 'water');
type Pt = [number, number];

interface Marina {
  id: string;
  footprint: Pt[];
  cells: { reviewCells: number; surveyedCells: number; modelOnlyCells: number; nodataCells: number };
  cellsFromFootprint: { reviewCells: number; surveyedCells: number; modelOnlyCells: number };
  surveySupportFraction: number;
  interiorOpen?: boolean;
}
interface West {
  generated: string;
  file: string;
  sha256: string;
  cols: number;
  rows: number;
  cellM: number;
  originLocal: Pt;
  nodata: number;
  planes: { name: string; type: string; offsetBytes: number }[];
  alignment: { adjoins: boolean; overlapCols: number; gapM: number; xPhaseDiffM: number; zPhaseDiffM: number; sameTopZ: boolean; sameRows: boolean };
  stats: { reviewCells: number; surveyCells: number; modelOnlyCells: number; surveyBySourceCode: Record<string, number> };
  marinas: Marina[];
  hurricaneCoveHistoricControls: [number, number, number, number][];
  gaps: string[];
  originWorld?: unknown;
}

const head = JSON.parse(readFileSync(join(WATER, 'bathymetry-west.json'), 'utf8')) as West;
const east = JSON.parse(readFileSync(join(WATER, 'bathymetry.json'), 'utf8')) as { originLocal: Pt; cols: number; rows: number; cellM: number };
const bin = readFileSync(join(WATER, head.file));
const n = head.cols * head.rows;
const i16 = (plane: number): Int16Array => new Int16Array(bin.buffer.slice(bin.byteOffset + head.planes[plane]!.offsetBytes, bin.byteOffset + head.planes[plane]!.offsetBytes + n * 2));
const survey = i16(0);
const model = i16(1);
const code = new Uint8Array(bin.buffer.slice(bin.byteOffset + head.planes[2]!.offsetBytes, bin.byteOffset + head.planes[2]!.offsetBytes + n));

describe('bathymetry-west', () => {
  it('has the declared size and hash', () => {
    expect(bin.length).toBe(n * (2 + 2 + 1 + 2));
    expect(createHash('sha256').update(bin).digest('hex')).toBe(head.sha256);
    expect(head.cellM).toBe(10);
  });

  it('adjoins the inherited grid on the same 10 m lattice without overlap', () => {
    const a = head.alignment;
    expect(a).toMatchObject({ adjoins: true, overlapCols: 0, gapM: 0, xPhaseDiffM: 0, zPhaseDiffM: 0, sameTopZ: true, sameRows: true });
    expect(east.cellM).toBe(10);
    expect(Math.abs((head.originLocal[0]! - east.originLocal[0]!) % 10)).toBe(0);
    expect(Math.abs((head.originLocal[1]! - east.originLocal[1]!) % 10)).toBe(0);
    // the cropped block lies entirely west of the east grid's western edge
    expect(head.originLocal[0]! + head.cols * 10).toBeLessThanOrEqual(east.originLocal[0]!);
    expect(head.originLocal[1]! + head.rows * 10).toBeLessThanOrEqual(east.originLocal[1]! + east.rows * 10);
  });

  it('matches the Codex coverage counts', () => {
    const sv = survey.filter((v) => v !== head.nodata).length;
    const md = model.filter((v) => v !== head.nodata).length;
    expect(sv).toBe(811);
    expect(md).toBe(247);
    expect(head.stats).toMatchObject({ reviewCells: 1058, surveyCells: 811, modelOnlyCells: 247 });
    expect(head.stats.surveyBySourceCode).toEqual({ '1': 638, '2': 172, '5': 1 });
    for (let i = 0; i < n; i++) {
      expect(survey[i] !== head.nodata).toBe(code[i]! > 0); // source code only where there is a survey value
      expect(survey[i] !== head.nodata && model[i] !== head.nodata).toBe(false); // planes are disjoint
    }
  });

  it('keeps depths in a plausible range (NAVD88 m)', () => {
    for (const v of survey) {
      if (v === head.nodata) continue;
      expect(v / 100).toBeGreaterThan(-6.0);
      expect(v / 100).toBeLessThan(-3.0);
    }
    for (const v of model) {
      if (v === head.nodata) continue;
      expect(v / 100).toBeGreaterThan(-4.5);
      expect(v / 100).toBeLessThan(-3.4);
    }
  });

  it('carries the three marina footprints with their survey support', () => {
    const by = Object.fromEntries(head.marinas.map((m) => [m.id, m]));
    expect(Object.keys(by).sort()).toEqual(['hurricane-cove', 'river-cove', 'river-landing']);
    expect(by['river-cove']!.cells).toMatchObject({ reviewCells: 116, surveyedCells: 17, modelOnlyCells: 99 });
    expect(by['hurricane-cove']!.cells).toMatchObject({ reviewCells: 146, surveyedCells: 14, modelOnlyCells: 132 });
    expect(by['river-landing']!.cells).toMatchObject({ reviewCells: 82, surveyedCells: 66, modelOnlyCells: 16 });
    for (const m of head.marinas) {
      expect(m.cellsFromFootprint).toMatchObject({ reviewCells: m.cells.reviewCells, surveyedCells: m.cells.surveyedCells, modelOnlyCells: m.cells.modelOnlyCells });
      expect(m.footprint.length).toBeGreaterThanOrEqual(10);
      expect(m.cells.nodataCells).toBe(0);
    }
    expect(by['river-cove']!.interiorOpen).toBe(true);
    expect(by['hurricane-cove']!.interiorOpen).toBe(true);
    expect(by['river-landing']!.interiorOpen).toBeUndefined();
    expect(head.gaps.length).toBeGreaterThan(0);
  });

  it('has the sixteen Hurricane Cove historic contour controls inside the cove', () => {
    const c = head.hurricaneCoveHistoricControls;
    expect(c).toHaveLength(16);
    for (const [x, z, m, ft] of c) {
      expect(x).toBeGreaterThan(-9560);
      expect(x).toBeLessThan(-9380);
      expect(z).toBeGreaterThan(-1320);
      expect(z).toBeLessThan(-1230);
      expect(ft).toBeLessThanOrEqual(-5);
      expect(ft).toBeGreaterThanOrEqual(-10);
      expect(m).toBeCloseTo(ft * 0.3048 - 0.469, 2);
    }
  });

  it('is packet-local only and county-free', () => {
    expect(head.originWorld).toBeUndefined();
    const text = readFileSync(join(WATER, 'bathymetry-west.json'), 'utf8');
    expect(text).not.toMatch(/miamidade|miami-dade|mdc\.gov|arcgis/i);
    expect(text).not.toMatch(/https?:\/\//);
  });
});
