/**
 * #1335: island buildings (tools/miami/py/islands.py, beyond.py, footprint_source.py). Island tags, the buildings south
 * of the Miami sea, the packet frame, the footprint source switch and the register block.
 *
 * The Python checks run where python3 has the tool's packages (CI has none): `python3 tools/miami/py/islands.py
 * --check` fails on a stale tag or register block.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  loadBuildings,
  loadBuildingsBeyond,
  loadLandmarks,
  MIAMI_DATA_DIR,
  MIAMI_ISLAND_IDS,
  MIAMI_ORIGIN,
  type MiamiBuilding,
  type Pt,
} from './data';

const ROOT = join(MIAMI_DATA_DIR, '../..');
const buildings = loadBuildings();
const beyond = loadBuildingsBeyond();
const all = [...buildings.items, ...beyond.items];
const H2 = join(ROOT, 'docs/miami-recreation/handoff-2/islands');
const PACKET = join(ROOT, 'docs/miami-recreation/data/islands');
const COLLECTIONS = [
  'venetian-islands/features.geojson',
  'star-palm-hibiscus/features.geojson',
  'watson-island/features-v2.geojson',
  'brickell-key/features-v2.geojson',
  'dodge-island-portmiami/features.geojson',
  'fisher-island/features.geojson',
  'virginia-key/features.geojson',
  'key-biscayne/features.geojson',
];
interface Feature {
  id?: string;
  geometry: { type: string; coordinates: Pt[][] };
  properties: Record<string, unknown> & { kind?: string; island_id?: string; geometry_source_url?: string; height_m?: number };
}
interface Collection {
  metadata?: { coordinate_frame?: { utm_origin_easting_m?: number; utm_origin_northing_m?: number } };
  features: Feature[];
}
const collection = (rel: string): Collection => JSON.parse(readFileSync(join(H2, rel), 'utf8')) as Collection;
const osmOfUrl = (u: string): string => {
  const [kind, num] = u.replace(/\/$/, '').split('/').slice(-2);
  return ({ way: 'w', relation: 'r', node: 'n' } as Record<string, string>)[kind!]! + num;
};
const packetBuildings = new Map<string, Feature>();
for (const rel of COLLECTIONS) {
  for (const f of collection(rel).features) {
    if (f.properties.kind === 'building') packetBuildings.set(osmOfUrl(f.properties.geometry_source_url!), f);
  }
}
const frameSrc = readFileSync(join(ROOT, 'tools/miami/py/frame.py'), 'utf8');
const ORIGIN_E = Number(frameSrc.match(/^ORIGIN_E = ([\d.]+)/m)![1]);
const ORIGIN_N = Number(frameSrc.match(/^ORIGIN_N = ([\d.]+)/m)![1]);
/** Packet-local metres to world metres, and back (the data's own frame, never a world literal). */
const world = ([x, z]: Pt): Pt => [x + MIAMI_ORIGIN[0], z + MIAMI_ORIGIN[1]];
const local = ([x, z]: Pt): Pt => [x - MIAMI_ORIGIN[0], z - MIAMI_ORIGIN[1]];
/** frame.py SEA_LOCAL, placed (west, north, east, south). */
const SEA = [...world([-8100, -2200]), ...world([860, 3400])] as const;

function centroid(ring: Pt[]): Pt {
  let a = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i]!;
    const [x1, z1] = ring[(i + 1) % ring.length]!;
    const k = x0 * z1 - x1 * z0;
    a += k;
    cx += (x0 + x1) * k;
    cz += (z0 + z1) * k;
  }
  return [cx / (3 * a), cz / (3 * a)];
}
const inSea = ([x, z]: Pt): boolean => x > SEA[0] && x < SEA[2] && z > SEA[1] && z < SEA[3];
const signedArea = (ring: Pt[]): number =>
  ring.reduce((s, [x0, z0], i) => {
    const [x1, z1] = ring[(i + 1) % ring.length]!;
    return s + (x0 * z1 - x1 * z0);
  }, 0) / 2;

const py = spawnSync('python3', ['-c', 'import shapely, pyproj, numpy'], { encoding: 'utf8' });
const runPy = (args: string[]) => spawnSync('python3', args, { cwd: ROOT, encoding: 'utf8' });

describe('island data: the packet frame (#1335 AC1)', () => {
  it("reads only collections in frame.py's frame: every island collection declares its UTM origin", () => {
    for (const rel of [...COLLECTIONS.map((c) => join(H2, c)), join(PACKET, 'island-boundaries.geojson')]) {
      const fr = (JSON.parse(readFileSync(rel, 'utf8')) as Collection).metadata?.coordinate_frame;
      expect(fr?.utm_origin_easting_m, rel).toBe(ORIGIN_E);
      expect(fr?.utm_origin_northing_m, rel).toBe(ORIGIN_N);
    }
  });

  it('uses z = ORIGIN_N - N: the packet controls surveyed in UTM land on their local positions', () => {
    // landmark-height-controls.csv carries both the survey E/N (EPSG:6346) and the packet-local x/z of each control.
    const rows = readFileSync(join(PACKET, 'landmark-height-controls.csv'), 'utf8').trim().split('\n');
    const head = rows[0]!.split(',');
    const col = (n: string) => head.indexOf(n);
    expect(rows.length).toBeGreaterThan(1);
    for (const r of rows.slice(1)) {
      const c = r.split(',');
      expect(Number(c[col('x_m')]), c[0]).toBeCloseTo(Number(c[col('survey_easting_epsg6346')]) - ORIGIN_E, 1);
      expect(Number(c[col('z_m')]), c[0]).toBeCloseTo(ORIGIN_N - Number(c[col('survey_northing_epsg6346')]), 1);
    }
    expect(ORIGIN_N).toBe(2851015.7623790684);
  });

  it('places the Breakwater control (local [84.30, -589.34]) within 3 m of our footprint', () => {
    const key = loadLandmarks().items.find((l) => l.key === 'breakwater')!.buildingId;
    const b = buildings.items.find((x) => x.id === key)!;
    const [x, z] = local(centroid(b.outline));
    expect(Math.hypot(x - 84.3, z + 589.34)).toBeLessThan(3);
  });

  it('agrees with the native OSM extract: the same ways, projected by Codex and by us, within 0.5 m', () => {
    let n = 0;
    for (const b of beyond.items) {
      const f = b.osm ? packetBuildings.get(b.osm) : undefined;
      if (!f || b.outlineSource || b.id.match(/-\d+$/)) continue;
      const ours = local(centroid(b.outline));
      const theirs = centroid(f.geometry.coordinates[0]!.slice(0, -1));
      expect(Math.hypot(ours[0] - theirs[0], ours[1] - theirs[1]), b.id).toBeLessThan(0.5);
      n++;
    }
    expect(n).toBeGreaterThan(1000);
  });

  it.skipIf(py.status !== 0)('refuses a collection without a frame, without its origin, or with another one (python ingest)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'isl-'));
    const run = (doc: unknown) => {
      const f = join(dir, 'in.geojson');
      writeFileSync(f, JSON.stringify(doc));
      return runPy(['-c', `import sys; sys.path.insert(0, 'tools/miami/py'); import frame; frame.read_packet_collection(${JSON.stringify(f)})`]);
    };
    const none = run({ type: 'FeatureCollection', features: [] });
    expect(none.status).not.toBe(0);
    expect(none.stderr).toMatch(/no coordinate frame/);
    const bare = run({ type: 'FeatureCollection', metadata: { coordinate_frame: { horizontal_crs: 'EPSG:26917' } }, features: [] });
    expect(bare.status).not.toBe(0);
    expect(bare.stderr).toMatch(/no utm_origin_easting_m/);
    const moved = run({ type: 'FeatureCollection', metadata: { coordinate_frame: { horizontal_crs: 'EPSG:26917', utm_origin_easting_m: ORIGIN_E, utm_origin_northing_m: ORIGIN_N + 1 } }, features: [] });
    expect(moved.status).not.toBe(0);
    expect(moved.stderr).toMatch(/is not frame\.py's/);
  }, 60_000);
});

describe('island buildings: one copy, tagged by island (#1335 AC2-AC4)', () => {
  it('has unique building ids and unique OSM ids across buildings.json and buildings-beyond.json', () => {
    expect(new Set(all.map((b) => b.id)).size).toBe(all.length);
    // A multipolygon split into pieces shares its OSM id within one file (`-1`, `-2` ids), never across the two.
    // (#1337's LiDAR traces have no OSM id.)
    const shipped = new Set(buildings.items.flatMap((b) => (b.osm ? [b.osm] : [])));
    for (const b of beyond.items) expect(b.osm !== null && shipped.has(b.osm), b.id).toBe(false);
    const pieces = (items: MiamiBuilding[]) => {
      const seen = new Map<string, number>();
      for (const b of items) if (b.osm) seen.set(b.osm, (seen.get(b.osm) ?? 0) + 1);
      return [...seen].filter(([, n]) => n > 1).map(([o]) => o);
    };
    for (const o of [...pieces(buildings.items), ...pieces(beyond.items)]) {
      const ids = all.filter((b) => b.osm === o).map((b) => b.id);
      expect(ids.filter((id) => !/-\d+$/.test(id)).length, o).toBe(1);
    }
  });

  it("keeps Brickell Key's 24 once each, district brickell, island brickell-key", () => {
    const bk = collection('brickell-key/features-v2.geojson').features.filter((f) => f.properties.kind === 'building');
    expect(bk).toHaveLength(24);
    for (const f of bk) {
      const o = osmOfUrl(f.properties.geometry_source_url!);
      const hits = all.filter((b) => b.osm === o);
      expect(hits, o).toHaveLength(1);
      expect(hits[0]!.district, o).toBe('brickell');
      expect(hits[0]!.island, o).toBe('brickell-key');
    }
  });

  it('includes OSM building relations (multipolygons), not only closed ways', () => {
    // Mar-Azul Condominium on Key Biscayne is OSM relation 7430012: the native extract has no relations.
    const rel = beyond.items.find((b) => b.osm === 'r7430012');
    expect(rel?.island).toBe('key-biscayne');
    expect(beyond.items.filter((b) => b.osm?.startsWith('r')).length).toBeGreaterThanOrEqual(10);
    expect(buildings.items.some((b) => b.osm?.startsWith('r') && b.island)).toBe(true);
  });

  it('tags every island building with one of the 17 island ids, and keeps district and place', () => {
    const ids = new Set<string>(MIAMI_ISLAND_IDS);
    expect(ids.size).toBe(17);
    const summary = readFileSync(join(PACKET, 'island-terrain-summary.csv'), 'utf8').trim().split('\n').slice(1).map((r) => r.split(',')[0]);
    expect(new Set(summary)).toEqual(ids);
    const group: Record<string, string[]> = {
      'venetian-islands': ['biscayne-island', 'san-marco', 'san-marino', 'di-lido', 'rivo-alto', 'belle-isle'],
      'star-island': ['star-island'],
      'palm-island': ['palm-island'],
      'hibiscus-island': ['hibiscus-island'],
      'fisher-island': ['fisher-island', 'terminal-island'],
      'dodge-island': ['portmiami'],
      'virginia-key': ['virginia-key'],
      'watson-island': ['watson-causeway'],
      'key-biscayne': ['key-biscayne'],
    };
    let tagged = 0;
    for (const b of all) {
      if (b.island) {
        tagged++;
        expect(ids.has(b.island), b.id).toBe(true);
      }
      if (b.place && group[b.place]) {
        expect(group[b.place], b.id).toContain(b.island);
        expect(b.district, b.id).toBe('outer');
      }
    }
    expect(tagged).toBeGreaterThan(3000);
    // Our point-in-outline tag agrees with the packet's island_id for the same OSM way.
    let same = 0;
    let both = 0;
    for (const b of all) {
      const f = b.osm ? packetBuildings.get(b.osm) : undefined;
      if (!f || !b.island) continue;
      both++;
      if (f.properties.island_id === b.island) same++;
    }
    expect(both).toBeGreaterThan(3000);
    expect(same / both).toBeGreaterThan(0.99);
  });
});

describe('buildings beyond the Miami sea (#1335 AC10)', () => {
  it('holds Key Biscayne and southern Virginia Key, each footprint centred outside the sea, under 1 MB', () => {
    expect(statSync(join(MIAMI_DATA_DIR, 'buildings-beyond.json')).size).toBeLessThan(1_000_000);
    expect(beyond.items.length).toBeGreaterThan(1700);
    for (const b of beyond.items) {
      expect(b.beyondSea, b.id).toBe(true);
      expect(['key-biscayne', 'virginia-key'], b.id).toContain(b.island);
      expect(inSea(centroid(b.outline)), b.id).toBe(false);
      expect(signedArea(b.outline), b.id).toBeLessThan(0);
      expect(b.owner, b.id).toBeDefined();
    }
    for (const b of buildings.items) expect(b.beyondSea, b.id).toBeUndefined();
    expect(beyond.items.filter((b) => b.island === 'key-biscayne').length).toBeGreaterThan(1700);
    const meta = beyond.meta as { frame: { miamiOrigin: number[] } };
    expect(meta.frame.miamiOrigin).toEqual([...MIAMI_ORIGIN]);
  });

  it('lists the file in reframe.py, so a move of MIAMI_ORIGIN moves it', () => {
    const reframe = readFileSync(join(ROOT, 'tools/miami/py/reframe.py'), 'utf8');
    expect(reframe).toMatch(/frame\.OUT \/ "buildings-beyond\.json": RINGS \+ \("owner",\)/);
    expect(reframe).toMatch(/CELL_FILES = \{[^}]*buildings-beyond\.json/);
  });
});

describe('island heights: sourced, dated, never a zero for a gap (#1335 AC5, AC6, AC13)', () => {
  const confidence: Record<string, string> = {
    'lidar-2021': 'measured',
    published: 'published',
    planned: 'published',
    'osm-height': 'estimated',
    'osm-levels': 'estimated',
    estimate: 'estimated',
  };

  it('gives every beyond-sea building a LiDAR-first height with its source, confidence and ground', () => {
    for (const b of beyond.items) {
      expect(b.roofM, b.id).toBeGreaterThan(0);
      expect(b.roofM, b.id).toBeLessThan(200);
      expect(b.roofConfidence, b.id).toBe(confidence[b.roofSource]);
      expect('groundNavd88' in b, b.id).toBe(true);
    }
    const lidar = beyond.items.filter((b) => b.roofSource === 'lidar-2021').length;
    expect(lidar / beyond.items.length).toBeGreaterThan(0.9);
  });

  it('keeps every basis: a missing value is null, never 0 or an empty string', () => {
    for (const b of all) {
      expect(typeof b.roofSource === 'string' && b.roofSource.length > 0, b.id).toBe(true);
      expect(typeof b.roofConfidence === 'string' && b.roofConfidence.length > 0, b.id).toBe(true);
      if (b.groundNavd88 !== undefined && b.groundNavd88 !== null) expect(b.groundNavd88, b.id).not.toBe(0);
      if (b.roofSource !== 'lidar-2021') expect(b.lidarFlags, b.id).toBeUndefined();
    }
    for (const b of beyond.items) expect(b.groundNavd88 === null || typeof b.groundNavd88 === 'number', b.id).toBe(true);
  });

  it('takes no 2021 roof for a footprint built after it, and dates its status (Terminal AA)', () => {
    const dated = all.filter((b) => b.status2026);
    expect(dated.map((b) => b.id).sort()).toEqual(['ot-w1302246409', 'ot-w1302246410']);
    for (const b of dated) {
      expect(b.roofSource, b.id).not.toBe('lidar-2021');
      expect(b.statusEvidenceDate, b.id).toMatch(/^20(2[2-6])/);
      expect(b.statusSources?.length, b.id).toBeGreaterThan(0);
      expect(b.island, b.id).toBe('portmiami');
    }
  });

  it('lists every estimated island height, the post-2021 list and the per-island tables in the register', () => {
    const register = readFileSync(join(ROOT, 'docs/miami/approximations.md'), 'utf8');
    const block = register.split('<!-- islands.py: begin')[1]?.split('<!-- islands.py: end -->')[0] ?? '';
    expect(block).not.toBe('');
    const listed = new Set([...register.matchAll(/^\| ([a-z]{2}-[wr]\d+(?:-\d+)?) \|/gm)].map((m) => m[1]));
    const missing = all.filter((b) => b.roofConfidence === 'estimated' && !listed.has(b.id)).map((b) => b.id);
    expect(missing).toEqual([]);
    const coverage = block.split('#### Coverage per island')[1]!.split('####')[0]!;
    for (const id of MIAMI_ISLAND_IDS) expect(coverage, id).toMatch(new RegExp(`^\\| ${id} \\|`, 'm'));
    expect(block).toMatch(/handed to #1337/);
    expect(block).toMatch(/#### Changed after the 2021 LiDAR/);
    expect(block).toMatch(/#### Placement checks/);
    for (const n of [1, 2, 3, 4, 5]) expect(block, `check ${n}`).toMatch(new RegExp(`^\\| ${n} \\| [^|]+ \\| (pass|\\*\\*fail\\*\\*|pending #\\d+)`, 'm'));
    expect(block).toMatch(/#### Miami lands outside the research coverage/);
  });

  it.skipIf(py.status !== 0)('stamps and reports as committed (islands.py --check)', () => {
    const r = runPy(['tools/miami/py/islands.py', '--check']);
    expect(r.stderr + r.stdout).toMatch(/current/);
    expect(r.status).toBe(0);
  }, 180_000);
});

describe('the footprint source switch (#1335 AC12, SPEC-5-15)', () => {
  it('ships only OpenStreetMap footprints (and #1337 LiDAR traces): the provenance of both files says osm, with no clearance', () => {
    for (const doc of [buildings, beyond]) {
      const meta = doc.meta as { footprints?: { source: string; clearance?: string }; sources: { footprints: string } };
      expect(meta.footprints).toEqual({ source: 'osm' });
      expect(meta.sources.footprints).toMatch(/OpenStreetMap/);
      expect(meta.sources.footprints).not.toMatch(/county/i);
      for (const b of doc.items) {
        if (doc === buildings && b.footprintSource === 'lidar-trace') {
          expect(b.osm, b.id).toBeNull();
          continue;
        }
        expect(b.footprintSource, b.id).toBe('osm');
        expect(b.osm, b.id).toMatch(/^[wr]\d+$/);
        expect([undefined, 'lidar-2021-hand', 'osm-native-2026-12-10'], b.id).toContain(b.outlineSource);
      }
    }
  });

  it.skipIf(py.status !== 0)('refuses --footprints county without --county-clearance (beyond.py and build.py)', () => {
    for (const script of ['beyond.py', 'build.py']) {
      const r = runPy([`tools/miami/py/${script}`, '--footprints', 'county']);
      expect(r.status, script).not.toBe(0);
      expect(r.stderr, script).toMatch(/refusing to run without --county-clearance/);
    }
    const ok = runPy(['-c', "import sys; sys.path.insert(0, 'tools/miami/py'); import footprint_source as f; s, _ = f.parse(['--footprints', 'county', '--county-clearance', 'LTR-1']); print(s.meta())"]);
    expect(ok.stdout).toMatch(/'source': 'county', 'clearance': 'LTR-1'/);
  }, 60_000);
});
