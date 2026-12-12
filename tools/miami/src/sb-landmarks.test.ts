/**
 * #1333: the 28 South Beach landmark additions of Codex handoff 2 and their footprints (tools/miami/py/codex_sb_landmarks.py
 * -> assets/miami/sb-landmarks.json, merged into landmarks.json). The spot checks and the name table are extended in
 * miami-data.test.ts.
 *
 * The Python frame check runs where python3 has the tool's packages (CI has none): it is skipped there.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadBuildings, loadLandmarks, loadSbLandmarks, MIAMI_DATA_DIR, MIAMI_ORIGIN, type MiamiLandmark, type Pt } from './data';

const ROOT = join(MIAMI_DATA_DIR, '../..');
const buildings = loadBuildings();
const byId = new Map(buildings.items.map((b) => [b.id, b]));
const landmarks = loadLandmarks().items;
const sb = loadSbLandmarks();
const lm = (key: string): MiamiLandmark => {
  const l = landmarks.find((x) => x.key === key);
  if (!l) throw new Error(`no landmark ${key}`);
  return l;
};
const local = ([x, z]: Pt): Pt => [x - MIAMI_ORIGIN[0], z - MIAMI_ORIGIN[1]];
const frameSrc = readFileSync(join(ROOT, 'tools/miami/py/frame.py'), 'utf8');
const ORIGIN_E = Number(frameSrc.match(/^ORIGIN_E = ([\d.]+)/m)![1]);
const ORIGIN_N = Number(frameSrc.match(/^ORIGIN_N = ([\d.]+)/m)![1]);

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
const area = (ring: Pt[]): number =>
  Math.abs(ring.reduce((s, [x0, z0], i) => s + (x0 * ring[(i + 1) % ring.length]![1] - ring[(i + 1) % ring.length]![0] * z0), 0) / 2);
function inside(ring: Pt[], [x, z]: Pt): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
}
const distToRing = (ring: Pt[], p: Pt): number =>
  inside(ring, p) ? 0 : Math.min(...ring.map((a, i) => distToSegment(p, a, ring[(i + 1) % ring.length]!)));

/** The ticket's 28 additions (keys as in the handoff's landmark-facades-v3.csv) and its 3 height supplements. */
const LIFEGUARDS = ['5th', '6th', '8th', '10th', '12th', '13th', '14th', '15th', 'lincoln', '17th'].map((s) => `lifeguard-${s}`);
const ADDITIONS = [
  'crescent', 'waldorf-towers', 'edison', 'netherland', 'shelborne', 'sagamore', 'wolfsonian', 'lincoln-theatre',
  'fillmore', 'espanola-way', 'hispaniola', 'majestic', 'pelican', 'tiffany', 'winter-haven', 'deco-welcome-center',
  'miami-beach-post-office', 'ocean-rescue-hq', ...LIFEGUARDS,
];
const SUPPLEMENTS: Record<string, [string, number]> = {
  'park-central': ['sb-w255394411', 22.23],
  delano: ['sb-w263592326', 46.01],
  congress: ['sb-w380875534', 12.0],
};
/** The 16 OSM outlines of landmark-footprints.geojson: landmark -> our footprint id. */
const FOOTPRINTS: Record<string, string> = {
  'park-central': 'sb-w255394411', delano: 'sb-w263592326', congress: 'sb-w380875534', crescent: 'sb-w380861934',
  'waldorf-towers': 'sb-w380861939', edison: 'sb-w380875540', shelborne: 'sb-w917311823', sagamore: 'sb-w263592328',
  wolfsonian: 'sb-w449002308', 'lincoln-theatre': 'sb-w120105957', hispaniola: 'sb-w435740177', majestic: 'sb-w255394287',
  pelican: 'sb-w380861917', tiffany: 'sb-w435578344', 'winter-haven': 'sb-w380861954', 'deco-welcome-center': 'sb-w380875536',
};
const KINDS = ['hotel', 'residential', 'museum', 'theatre', 'public', 'street', 'lifeguard-station'];

describe('South Beach additions: the packet frame (#1333 AC2)', () => {
  it("records the frame.py origin the footprint packet was checked against", () => {
    expect(sb.meta.packetFrame.utmOriginE).toBe(ORIGIN_E);
    expect(sb.meta.packetFrame.utmOriginN).toBe(ORIGIN_N);
    expect(ORIGIN_E).toBe(587042.3982486561);
    expect(ORIGIN_N).toBe(2851015.7623790684);
  });

  it('is packet-local (a MIAMI_ORIGIN move never touches it): no recorded world origin, sites inside South Beach', () => {
    const text = readFileSync(join(MIAMI_DATA_DIR, 'sb-landmarks.json'), 'utf8');
    expect(text).not.toMatch(/"miamiOrigin"/);
    for (const r of sb.rows) {
      const [x, z] = r.site!;
      expect(x > -1300 && x < 900 && z > -2400 && z < 100, r.key).toBe(true);
    }
    expect(readFileSync(join(ROOT, 'tools/miami/py/reframe.py'), 'utf8')).not.toMatch(/sb-landmarks\.json/);
  });

  const py = spawnSync('python3', ['-c', 'import shapely, pyproj'], { encoding: 'utf8' });
  it.skipIf(py.status !== 0)('refuses a footprint packet without a frame, without its origin or with another one (python ingest)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sb-'));
    const run = (doc: unknown) => {
      const f = join(dir, 'landmark-footprints.geojson');
      writeFileSync(f, JSON.stringify(doc));
      return spawnSync('python3', ['-c', `import sys; sys.path.insert(0, 'tools/miami/py'); import codex_sb_landmarks as m; print(len(m.read_footprints_file(${JSON.stringify(f)})))`], {
        cwd: ROOT,
        encoding: 'utf8',
      });
    };
    const feature = {
      type: 'Feature',
      properties: { landmark_id: 'crescent', footprint_id: 'w380861934', height_m: 14.95 },
      geometry: { type: 'Polygon', coordinates: [[[0, 0], [10, 0], [10, 10], [0, 0]]] },
    };
    const frame = (e: number, n: number) => ({ horizontal_crs: 'EPSG:26917', utm_origin_easting_m: e, utm_origin_northing_m: n });
    const ok = run({ type: 'FeatureCollection', metadata: { coordinate_frame: frame(ORIGIN_E, ORIGIN_N) }, features: [feature] });
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout.trim()).toBe('1');
    const none = run({ type: 'FeatureCollection', features: [feature] });
    expect(none.status).not.toBe(0);
    expect(none.stderr).toMatch(/no coordinate frame/);
    const bare = run({ type: 'FeatureCollection', metadata: { coordinate_frame: { horizontal_crs: 'EPSG:26917' } }, features: [feature] });
    expect(bare.status).not.toBe(0);
    expect(bare.stderr).toMatch(/no utm_origin_easting_m/);
    const moved = run({ type: 'FeatureCollection', metadata: { coordinate_frame: frame(ORIGIN_E, ORIGIN_N + 12288) }, features: [feature] });
    expect(moved.status).not.toBe(0);
    expect(moved.stderr).toMatch(/is not frame\.py's/);
  }, 60_000);
});

describe('South Beach additions: rows (#1333 AC1)', () => {
  it('has the 28 additions once each, with unique keys, and the 3 supplements without new rows', () => {
    expect(new Set(landmarks.map((l) => l.key)).size).toBe(landmarks.length);
    for (const k of [...ADDITIONS, ...Object.keys(SUPPLEMENTS)]) expect(landmarks.filter((l) => l.key === k).length, k).toBe(1);
    expect(sb.rows.map((r) => r.key).sort()).toEqual([...ADDITIONS].sort());
    expect(sb.supplements.map((s) => s.key).sort()).toEqual(Object.keys(SUPPLEMENTS).sort());
    // 27 new rows: the Post Office was already a civic row (#1346), which this ticket fills.
    expect(landmarks.filter((l) => l.origin === 'codex-sb-additions').length).toBe(27);
    expect(lm('miami-beach-post-office').origin).toBe('codex-civic');
  });

  it('fills every addition from its CSV row', () => {
    for (const k of ADDITIONS) {
      const l = lm(k);
      expect(KINDS, k).toContain(l.kind);
      expect(l.district, k).toBe('south-beach');
      expect(l.realName, k).toBeTruthy();
      expect(l.realAddress, k).toBeTruthy();
      expect(l.style, k).toBeTruthy();
      expect(l.features, k).toBeTruthy();
      expect(l.sources.length, k).toBeGreaterThan(0);
      if (l.yearBuilt != null) expect(l.yearBuilt, k).toBeLessThanOrEqual(2026);
    }
    expect(lm('netherland').yearBuilt).toBe(1935);
    expect(lm('shelborne').yearBuilt).toBe(1940);
    expect(lm('crescent').colors).toBe('#F1E8D4 #87B7B0');
    for (const k of LIFEGUARDS) expect(lm(k).kind).toBe('lifeguard-station');
    expect(lm('espanola-way').kind).toBe('street');
  });
});

describe('South Beach additions: footprints (#1333 AC3, AC4, AC12)', () => {
  it('puts each of the 16 packet outlines on the same OSM way in buildings.json, unmoved and unscaled', () => {
    expect(sb.footprints.length).toBe(16);
    for (const f of sb.footprints) {
      expect(f.buildingId, f.key).toBe(FOOTPRINTS[f.key]);
      const b = byId.get(f.buildingId)!;
      expect(b.osm, f.key).toBe(f.osm);
      const c = local(centroid(b.outline));
      expect(Math.hypot(c[0] - f.packetCentroid[0], c[1] - f.packetCentroid[1]), f.key).toBeLessThanOrEqual(0.5);
      expect(Math.abs(area(b.outline) - f.packetAreaM2) / f.packetAreaM2, f.key).toBeLessThan(0.01);
    }
  });

  it("ships each footprint addition at its footprint's centroid, sourced 'osm-footprint'", () => {
    for (const [k, id] of Object.entries(FOOTPRINTS)) {
      const l = lm(k);
      expect(l.buildingId, k).toBe(id);
      expect(l.siteSource, k).toBe('osm-footprint');
      const c = centroid(byId.get(id)!.outline);
      expect(Math.hypot(l.site![0] - c[0], l.site![1] - c[1]), k).toBeLessThanOrEqual(0.5);
    }
  });

  it('matches Netherland, the Fillmore and the Post Office to OSM footprints by the place at their address', () => {
    const expected: Record<string, string> = {
      netherland: 'sb-w380861921',
      fillmore: 'sb-w590186837',
      'miami-beach-post-office': 'sb-w316984493',
    };
    for (const [k, id] of Object.entries(expected)) {
      expect(lm(k).buildingId, k).toBe(id);
      expect(lm(k).siteSource, k).toBe('osm-footprint');
      const check = sb.checks.find((c) => c.key === k)!;
      expect(check.placeToFootprintM, k).toBeLessThanOrEqual(2);
      expect(check.handoff3, k).toBe(id.slice(3)); // Codex's newer row names the same way
      expect(byId.get(id)!.landmark, k).toBe(k);
    }
  });

  it('keeps the Ocean Rescue HQ a point off every footprint (its roof is not in OSM), and lists it', () => {
    const l = lm('ocean-rescue-hq');
    expect(l.buildingId).toBeNull();
    expect(['lidar-roof-sample', 'address-point']).toContain(l.siteSource);
    for (const b of buildings.items) if (b.district === 'south-beach') expect(inside(b.outline, l.site!), b.id).toBe(false);
    // Next to the Welcome Center, whose footprint both 1001 Ocean Drive places fall in.
    expect(distToRing(byId.get('sb-w380875536')!.outline, l.site!)).toBeLessThan(15);
    const register = readFileSync(join(ROOT, 'docs/miami/approximations.md'), 'utf8');
    expect(register).toMatch(/\*\*Ocean Rescue HQ:\*\*/);
  });

  it('lists the Española Way ensemble: the OSM footprints on both sides of the pedestrian block, Washington to Drexel', () => {
    const l = lm('espanola-way');
    expect(l.buildingId).toBeNull();
    expect(l.buildingIds!.length).toBeGreaterThanOrEqual(4);
    const streets = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'streets.json'), 'utf8')) as {
      items: { name?: string; class: string; points: Pt[] }[];
    };
    const ped = streets.items.filter((s) => s.name === 'Española Way' && s.class === 'pedestrian');
    expect(ped.length).toBe(1);
    const [a, b] = [ped[0]!.points[0]!, ped[0]!.points.at(-1)!];
    const sides = new Set<number>();
    for (const id of l.buildingIds!) {
      const ring = byId.get(id)!.outline;
      expect(Math.min(...ring.map((p) => distToSegment(p, a, b))), id).toBeLessThanOrEqual(8);
      const c = centroid(ring);
      sides.add(Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])));
    }
    expect(sides.size).toBe(2);
  });

  it('confirms Kill Your Idol and Lost Weekend on one footprint by address, east of Washington Avenue (AC12)', () => {
    for (const k of ['kill-your-idol', 'lost-weekend']) {
      expect(lm(k).buildingId, k).toBe('sb-w381111127');
      const check = sb.checks.find((c) => c.key === k)!;
      expect(check.buildingId, k).toBe('sb-w381111127');
      expect(check.placeToFootprintM, k).toBeLessThanOrEqual(2);
    }
    const streets = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'streets.json'), 'utf8')) as {
      items: { name?: string; class: string; points: Pt[] }[];
    };
    const ped = streets.items.find((s) => s.name === 'Española Way' && s.class === 'pedestrian')!;
    const washingtonX = Math.max(...ped.points.map((p) => p[0]));
    expect(centroid(byId.get('sb-w381111127')!.outline)[0]).toBeGreaterThan(washingtonX);
  });
});

describe('South Beach additions: heights re-checked by our pipeline (#1333 AC5)', () => {
  it('takes every footprint addition\'s roof from our own LiDAR, within 0.5 m of the packet', () => {
    for (const k of ADDITIONS) {
      const l = lm(k);
      if (!l.buildingId) continue;
      const b = byId.get(l.buildingId)!;
      expect(b.roofSource, k).toBe('lidar-2021');
      expect(l.measuredRoofM, k).toBe(b.roofM);
      expect(l.measuredRoofYear, k).toBe(2021);
      if (l.packetRoofM !== undefined) expect(Math.abs(l.packetRoofM - b.roofM), k).toBeLessThanOrEqual(0.5);
    }
    for (const [k, [id, roof]] of Object.entries(SUPPLEMENTS)) {
      expect(lm(k).measuredRoofM, k).toBe(byId.get(id)!.roofM);
      expect(Math.abs(lm(k).measuredRoofM! - roof), k).toBeLessThanOrEqual(0.5);
    }
    for (const k of LIFEGUARDS) expect(lm(k).measuredRoofM, k).toBeNull();
  });
});

describe('South Beach additions: lifeguard stations are points (#1333 AC4, AC8)', () => {
  it('ships each station as a point with an uncertainty, never a footprint, with the copyright design note', () => {
    for (const k of LIFEGUARDS) {
      const l = lm(k);
      expect(l.buildingId, k).toBeNull();
      expect(l.buildingIds, k).toBeUndefined();
      expect(['osm-node', 'osm-way', 'beach-access-estimate'], k).toContain(l.siteSource);
      expect(l.positionUncertaintyM, k).toBeGreaterThan(0);
      expect(l.positionUncertaintyM, k).toBeLessThanOrEqual(15);
      expect(l.designNote, k).toBe('own design (the real towers are recent artworks under copyright)');
      if (l.siteSource === 'osm-way') {
        // The OSM stand is a marker, not a footprint: a few square metres, the point at its centre.
        const m = byId.get(l.markerBuildingId!)!;
        expect(area(m.outline), k).toBeLessThan(40);
        expect(m.landmark, k).toBeUndefined();
        const c = centroid(m.outline);
        expect(Math.hypot(l.site![0] - c[0], l.site![1] - c[1]), k).toBeLessThan(0.5);
      }
    }
    // South to north along the beach, as the stations are numbered.
    const zs = LIFEGUARDS.map((k) => lm(k).site![1]);
    expect([...zs].sort((a, b) => b - a)).toEqual(zs);
    // Ten distinct stands.
    expect(new Set(LIFEGUARDS.map((k) => lm(k).markerBuildingId ?? k)).size).toBe(10);
  });
});

describe('South Beach additions: rights (#1333)', () => {
  it('ships no county value and keeps only clean sources', () => {
    const text = readFileSync(join(MIAMI_DATA_DIR, 'sb-landmarks.json'), 'utf8');
    expect(text).not.toMatch(/miamidade|arcgis\.com|county_?2d|county_?3d|county2015|county_folio/i);
    expect(text).not.toMatch(/"[^"]*(county|footprint_?id|objectid|ubid|folio|globalid)[^"]*":/i);
    expect(String(sb.meta.sources && (sb.meta.sources as Record<string, string>).footprints)).toMatch(/OpenStreetMap/);
    for (const k of ADDITIONS) {
      for (const u of lm(k).sources) expect(u, k).not.toMatch(/Category:[a-z%0-9_]+$/); // generic view-type labels dropped
      for (const u of lm(k).photos ?? []) expect(u, k).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
    }
  });

  it('credits the landmark footprint links as part of the OSM database', () => {
    const section = readFileSync(join(ROOT, 'CREDITS.md'), 'utf8').split('## Miami map data (assets/miami)')[1] ?? '';
    const osm = section.split('\n- ').find((b) => b.includes('© OpenStreetMap contributors')) ?? '';
    expect(osm).toMatch(/footprint links in landmarks\.json/);
    expect(osm).toMatch(/sb-landmarks\.json/);
    const inGame = readFileSync(join(ROOT, 'packages/client/src/credits-data.json'), 'utf8');
    expect(inGame).toMatch(/landmark footprint links and positions/);
    expect(existsSync(join(MIAMI_DATA_DIR, 'sb-landmarks.json'))).toBe(true);
  });
});
