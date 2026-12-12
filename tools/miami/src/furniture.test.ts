/**
 * Miami's street furniture table (#1340, tools/miami/py/furniture.py -> assets/miami/street-furniture.json) and its
 * lookup (shared/world/miami/furniture.ts): point counts and positions, street-id matching, the lookup and class
 * coverage, the Ocean Drive design controls, basis and null handling, and rights.
 *
 * The generator's determinism and the CSV positions are checked where it runs: `python3 tools/miami/py/furniture.py
 * --check` rebuilds the file from the Codex CSV and fails unless it is byte-identical (CI has no Codex refs). Here a few
 * CSV positions are pinned as fixed cases.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  furnitureFor,
  MiamiFurnitureIndex,
  type MiamiRange,
  type MiamiStreetFurnitureTable,
} from '../../../packages/shared/src/world/miami/furniture';
import { MIAMI_DATA_DIR, MIAMI_ORIGIN } from './data';

interface StreetItem {
  id: string;
  name?: string;
  class: string;
  points: [number, number][];
}

const table = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'street-furniture.json'), 'utf8')) as MiamiStreetFurnitureTable;
const streets = (JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'streets.json'), 'utf8')) as { items: StreetItem[] }).items;
const byId = new Map(streets.map((s) => [s.id, s]));
const index = new MiamiFurnitureIndex(table);
const POSITIONS_SHA256 = '8eeab9ce8492ba993c23191e6b43e46e21e9a466d7c7bf085eac606cb2381550';
const section = (id: string) => table.sections.find((s) => s.id === id)!;
// Packet-local points of a street (streets.json is in world metres).
const local = (s: StreetItem): [number, number][] => s.points.map(([x, z]) => [x - MIAMI_ORIGIN[0], z - MIAMI_ORIGIN[1]]);

function segDist(px: number, pz: number, [ax, az]: [number, number], [bx, bz]: [number, number]): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}
function distTo(s: StreetItem, x: number, z: number): number {
  const p = local(s);
  let best = Infinity;
  for (let i = 1; i < p.length; i++) best = Math.min(best, segDist(x, z, p[i - 1]!, p[i]!));
  return best;
}

describe('Miami street furniture: mapped points', () => {
  it('has the 114 bus stops and shelters and the 22 lamps', () => {
    const count = (k: string) => table.points.filter((p) => p.kind === k).length;
    expect(count('bus-stop')).toBe(77);
    expect(count('bus-shelter')).toBe(37);
    expect(count('street-lamp')).toBe(22);
    expect(new Set(table.points.map((p) => p.id)).size).toBe(136);
  });

  it('keeps the CSV positions (packet-local, unmoved by any default)', () => {
    // Fixed cases from handoff-2 ground/street-furniture.csv (x_m, z_m are packet-local).
    const csv: Record<string, [number, number]> = {
      'osm-node-5613530551': [-5540.62, 137.91],
      'osm-node-1039625483': [-5881.5, 1024.85],
      'osm-node-1039625557': [-6050.44, -1002.46],
    };
    for (const [id, [x, z]] of Object.entries(csv)) {
      const p = table.points.find((q) => q.id === id)!;
      expect(Math.abs(p.x - x), id).toBeLessThan(0.1);
      expect(Math.abs(p.z - z), id).toBeLessThan(0.1);
    }
    // Every position: the sorted "id,x,z" lines hash the same as the CSV's sorted "record_id,x_m,z_m" lines for its 136
    // bus stop and lamp rows (furniture.py --check re-checks against the CSV itself). A moved point fails here.
    const lines = table.points.map((p) => `${p.id},${p.x},${p.z}`).sort().join('\n');
    expect(createHash('sha256').update(lines).digest('hex')).toBe(POSITIONS_SHA256);
    for (const p of table.points) {
      // Inside the Miami sea (packet-local x -8100..860, z -2200..3400).
      expect(p.x, p.id).toBeGreaterThanOrEqual(-8100);
      expect(p.x, p.id).toBeLessThanOrEqual(860);
      expect(p.z, p.id).toBeGreaterThanOrEqual(-2200);
      expect(p.z, p.id).toBeLessThanOrEqual(3400);
      expect(p.osm, p.id).toMatch(/^n\d+$/);
      expect(p.id, p.id).toBe(`osm-node-${p.osm.slice(1)}`);
      expect(p.basis).toBe('published');
    }
  });

  it('ties each point to a real street within 15 m, on a side of it', () => {
    let tied = 0;
    for (const p of table.points) {
      if (p.streetId === null) {
        expect(p.side, p.id).toBeNull();
        continue;
      }
      tied++;
      const s = byId.get(p.streetId);
      expect(s, p.id).toBeDefined();
      expect(distTo(s!, p.x, p.z), p.id).toBeLessThanOrEqual(15.01);
      expect(['left', 'right']).toContain(p.side);
    }
    expect(tied).toBeGreaterThanOrEqual(130);
  });
});

describe('Miami street furniture: sections', () => {
  it('has the 15 typologies, each on at least one real street id', () => {
    expect(table.sections.map((s) => s.id)).toEqual(Array.from({ length: 15 }, (_, i) => `streetscape-${String(i + 1).padStart(2, '0')}`));
    for (const s of table.sections) {
      expect(s.streetIds.length, s.id).toBeGreaterThan(0);
      for (const id of s.streetIds) expect(byId.has(id), `${s.id} ${id}`).toBe(true);
    }
  });

  it('matches streets by name where the typology names one', () => {
    const named: Record<string, string[]> = {
      'streetscape-01': ['Ocean Drive'], 'streetscape-02': ['Ocean Drive'], 'streetscape-03': ['Collins Avenue'],
      'streetscape-04': ['Washington Avenue'], 'streetscape-05': ['Española Way', 'Espanola Way'], 'streetscape-06': ['Lincoln Road'],
      'streetscape-08': ['West Avenue'], 'streetscape-09': ['Brickell Avenue'], 'streetscape-10': ['South Miami Avenue'],
      'streetscape-11': ['Brickell Bay Drive'], 'streetscape-13': ['Biscayne Boulevard'], 'streetscape-15': ['Northeast 11th Street'],
    };
    for (const [id, names] of Object.entries(named)) {
      for (const sid of section(id).streetIds) expect(names, `${id} ${sid}`).toContain(byId.get(sid)!.name);
    }
    // The paths (Beachwalk, Brickell Key's edge walk, the Riverwalk) are paths.
    for (const id of ['streetscape-07', 'streetscape-12', 'streetscape-14']) {
      for (const sid of section(id).streetIds) expect(['footway', 'cycleway', 'path', 'pedestrian', 'steps'], `${id} ${sid}`).toContain(byId.get(sid)!.class);
    }
  });

  it('keeps each section in its own place (a same-named park or street elsewhere is not matched)', () => {
    // Packet-local boxes the midpoints must fall in: [xmin, xmax, zmin, zmax]. South Beach is x > -1300, Brickell and
    // Downtown x < -5000; Brickell Key is east of x -5600 and south of the river (z > 550).
    const boxes: Record<string, [number, number, number, number]> = {
      'streetscape-07': [-200, 600, -1600, 400],
      'streetscape-12': [-5600, -5000, 550, 1300],
      'streetscape-14': [-6400, -5500, 300, 700],
    };
    for (const s of table.sections) {
      const box = boxes[s.id] ?? (s.district === 'south-beach' ? [-1300, 600, -2300, 400] : [-8100, -5000, -2300, 3400]);
      for (const sid of s.streetIds) {
        const p = local(byId.get(sid)!);
        const [x, z] = p[Math.floor(p.length / 2)]!;
        expect(x >= box[0] && x <= box[1] && z >= box[2] && z <= box[3], `${s.id} ${sid} at ${x.toFixed(0)},${z.toFixed(0)}`).toBe(true);
      }
    }
  });

  it('keeps every typology an estimate with open lamp surveys, and never a 0 for unknown', () => {
    const ranges: (MiamiRange | null)[] = [];
    for (const s of table.sections) {
      expect(s.basis, s.id).toBe('estimated');
      expect(['high', 'med', 'low']).toContain(s.confidence);
      expect(s.lampHeightM, s.id).toBeNull();
      expect(s.lampSpacingM, s.id).toBeNull();
      ranges.push(s.palmSpacingM, s.sidewalkWidthM);
    }
    for (const d of Object.values(table.classDefaults)) {
      expect(d.basis).toBe('estimate');
      ranges.push(d.lampSpacingM, d.lampHeightM, d.palmSpacingM, d.sidewalkWidthM);
      if (d.shelterEveryM !== null) expect(d.shelterEveryM).toBeGreaterThan(0);
    }
    for (const r of ranges) {
      if (r === null) continue;
      expect(r).toHaveLength(2);
      expect(r[0]).toBeGreaterThan(0);
      expect(r[1]).toBeGreaterThanOrEqual(r[0]);
    }
  });
});

describe('Miami street furniture: Ocean Drive design controls', () => {
  it('lists the four published controls', () => {
    expect(table.designControls.map((c) => [c.id, c.quantity, c.valueM])).toEqual([
      ['ocean-drive-2021-ped-clear', 'pedestrian-clear', 1.8288],
      ['ocean-drive-2021-cafe', 'cafe-band', 2.5908],
      ['ocean-drive-2021-east', 'east-sidewalk', 3.2004],
      ['ocean-drive-2025-lighting', 'lighting', null],
    ]);
    for (const c of table.designControls) expect(c.basis).toBe('published');
  });

  it('wins over the estimated ranges on Ocean Drive', () => {
    const west = section('streetscape-01');
    expect(west.pedestrianClearM).toBe(1.8288);
    expect(west.cafeBandM).toBe(2.5908);
    expect(west.sidewalkWidthM).toEqual([4.4196, 4.4196]);
    expect(west.sidewalkBasis).toBe('derived');
    const east = section('streetscape-02');
    expect(east.sidewalkWidthM).toEqual([3.2004, 3.2004]);
    expect(east.sidewalkBasis).toBe('published');
    expect(west.controls).toContain('ocean-drive-2025-lighting');
    // Elsewhere the estimate stands.
    expect(section('streetscape-03').sidewalkBasis).toBe('estimated');
  });
});

describe('Miami street furniture: furnitureFor', () => {
  // Ocean Drive between 8th and 9th Street: the Ocean Drive item crossing the z midway between the two junctions.
  const oceanDrive = streets.filter((s) => s.name === 'Ocean Drive' && s.class !== 'footway');
  const junctionZ = (name: string): number => {
    let best: [number, number] = [Infinity, 0];
    for (const c of streets.filter((s) => s.name === name)) {
      for (const [x, z] of local(c)) for (const o of oceanDrive) {
        const d = distTo(o, x, z);
        if (d < best[0]) best = [d, z];
      }
    }
    expect(best[0], name).toBeLessThan(40);
    return best[1];
  };
  const midZ = (junctionZ('8th Street') + junctionZ('9th Street')) / 2;
  const between = oceanDrive.find((s) => {
    const zs = local(s).map((p) => p[1]);
    return Math.min(...zs) <= midZ && Math.max(...zs) >= midZ;
  })!;

  it('gives Ocean Drive between 8th and 9th its west and east sidewalks', () => {
    expect(between).toBeDefined();
    const west = furnitureFor(table, between, 'west');
    expect(west.source === 'section' && west.section.id).toBe('streetscape-01');
    const east = index.furnitureFor(between, 'east');
    expect(east.source === 'section' && east.section.id).toBe('streetscape-02');
    // No side: the first section.
    const any = index.furnitureFor(between);
    expect(any.source === 'section' && any.section.id).toBe('streetscape-01');
  });

  it('falls back to the class default on an unmapped street', () => {
    const mapped = new Set(table.sections.flatMap((s) => s.streetIds));
    // An unmapped residential street in Brickell (packet-local x -6400..-5800, z 700..2000).
    const brickell = streets.find((s) => s.class === 'residential' && !mapped.has(s.id) && local(s).every(([x, z]) => x > -6400 && x < -5800 && z > 700 && z < 2000))!;
    expect(brickell).toBeDefined();
    const r = index.furnitureFor(brickell);
    expect(r.source).toBe('class');
    expect(r.source === 'class' && r.defaults).toBe(table.classDefaults['residential']);
    // A side with no section on a mapped street takes the class default too (Ocean Drive has no north side).
    expect(index.furnitureFor(between, 'north').source).toBe('class');
    // A class the table doesn't know takes `unknown`'s.
    const odd = index.furnitureFor({ id: 'nowhere', class: 'raceway' });
    expect(odd.source === 'class' && odd.streetClass).toBe('unknown');
  });

  it('has a default for every streets.json class', () => {
    for (const c of new Set(streets.map((s) => s.class))) expect(table.classDefaults[c], c).toBeDefined();
  });
});

describe('Miami street furniture: rights', () => {
  it('ships only OSM positions, published dimensions and estimates, with photos as text', () => {
    const text = readFileSync(join(MIAMI_DATA_DIR, 'street-furniture.json'), 'utf8');
    expect(text).not.toMatch(/arcgis\.com|gisweb\.miamidade|miamidade\.gov|county/i);
    const sources = (table.meta['sources'] as { id: string; licence: string }[]).map((s) => s.id);
    expect(sources).toEqual(expect.arrayContaining(['osm', 'miami-beach-ocean-drive-2021', 'miami-beach-ocean-drive-2025']));
    for (const s of table.sections) if (s.photoRef !== null) expect(s.photoRef).toMatch(/^https:\/\//);
    // Only the keys the schema names (no stray research columns such as notes).
    const keys = new Set(table.sections.flatMap((s) => Object.keys(s)));
    expect(keys.has('notes')).toBe(false);
    const pointKeys = new Set(table.points.flatMap((p) => Object.keys(p)));
    expect([...pointKeys].sort()).toEqual(['basis', 'confidence', 'district', 'id', 'kind', 'osm', 'side', 'streetId', 'x', 'z']);
  });
});
