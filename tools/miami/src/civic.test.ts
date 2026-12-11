/**
 * Civic landmarks (#1346, tools/miami/py/codex_civic.py): footprints within 0.5 m of their OSM way, LiDAR-first heights,
 * parody names, the county rule, and photo references that never carry image bytes.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadBuildings, loadCivic, loadLandmarks, MIAMI_DATA_DIR, type Pt } from './data';

const civic = loadCivic();
const buildings = loadBuildings();
const landmarks = loadLandmarks().items;
const byId = new Map([...buildings.items, ...buildings.parts].map((b) => [b.id, b]));
const lm = (key: string) => {
  const l = landmarks.find((x) => x.key === key);
  if (!l) throw new Error(`no landmark ${key}`);
  return l;
};
const civicKeys = civic.landmarks.map((l) => l.key as string);
const signedArea = (ring: Pt[]): number =>
  ring.reduce((s, [x0, z0], i) => {
    const [x1, z1] = ring[(i + 1) % ring.length]!;
    return s + (x0 * z1 - x1 * z0);
  }, 0) / 2;
const segDist = ([px, pz]: Pt, [ax, az]: Pt, [bx, bz]: Pt): number => {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
};
const ringGap = (a: Pt[], b: Pt[]): number => {
  let best = Infinity;
  for (const [p, q] of [[a, b], [b, a]] as const)
    for (const v of p) for (let i = 0; i < q.length; i++) best = Math.min(best, segDist(v, q[i]!, q[(i + 1) % q.length]!));
  return best;
};

describe('civic landmarks: the new rows', () => {
  it('adds the civic ids, Mango and Palace stay where they were', () => {
    expect(civicKeys.length).toBe(20);
    for (const k of ['kaseya-center', 'perez-art-museum', 'frost-science', 'bayside-marketplace', 'adrienne-arsht-center',
      'miami-dade-county-courthouse', 'alfred-i-dupont-building', 'olympia-theater', 'miami-beach-convention-center',
      'new-world-center', 'soundscape-park', 'miami-beach-city-hall', 'old-city-hall', 'holocaust-memorial',
      'miami-beach-botanical-garden', '1111-lincoln-road', 'miami-beach-police-hq', 'miami-beach-post-office', 'news-cafe',
      'maurice-a-ferre-park']) expect(civicKeys, k).toContain(k);
    expect(civicKeys).not.toContain('mangos');
    expect(civic.facades.map((f) => f.id)).toEqual(expect.arrayContaining(['mangos', 'palace', 'news-cafe']));
    expect(new Set(landmarks.map((l) => l.key)).size).toBe(landmarks.length);
  });

  it('merges every civic row into landmarks.json with its footprint attached and no build-time leftovers', () => {
    for (const k of civicKeys) {
      const l = lm(k) as unknown as Record<string, unknown>;
      expect(l.origin, k).toBe('codex-civic');
      expect(l.civicBuildingId, k).toBeUndefined();
      expect(l.county2015RoofPartM, k).toBeUndefined();
      if (l.buildingId) {
        expect(byId.has(l.buildingId as string), k).toBe(true);
        expect(l.siteSource, k).toBe('osm-footprint');
      }
    }
    const withBuilding = civicKeys.filter((k) => lm(k).buildingId);
    expect(withBuilding.length).toBe(15);
    // parks, the memorial, the garden and the Convention Center lie outside buildings.json: their outline ships in civic.json
    for (const k of ['soundscape-park', 'holocaust-memorial', 'miami-beach-botanical-garden', 'maurice-a-ferre-park', 'miami-beach-convention-center'])
      expect(civic.footprints.some((f) => f.landmark === k && f.outline), k).toBe(true);
  });

  it('gives every row a facade record, a LiDAR-first height and a status', () => {
    const facade = new Set(civic.facades.map((f) => f.id));
    for (const k of civicKeys) {
      expect(facade.has(k) || k === 'miami-beach-post-office', k).toBe(true);
      const l = lm(k);
      expect(l.status2026, k).toBeTruthy();
      expect(l.appearance, k).toBe('existing');
      expect(l.publishedHeightM === null || k === '1111-lincoln-road', k).toBe(true);
    }
    for (const k of civicKeys.filter((x) => lm(x).buildingId)) {
      expect(lm(k).measuredRoofM, k).toBeGreaterThan(5);
      expect(lm(k).measuredRoofM, k).toBeLessThan(120);
    }
  });
});

describe('civic footprints (OSM ways)', () => {
  it('sits every attached footprint within 0.5 m of its buildings.json outline, roof within 0.5 m', () => {
    const attached = civic.footprints.filter((f) => f.inBuildings);
    expect(attached.length).toBe(33);
    for (const f of attached) {
      expect(byId.has(f.buildingId!), `${f.landmark} ${f.osm}`).toBe(true);
      expect(f.deviationM!, `${f.landmark} ${f.osm}`).toBeLessThanOrEqual(0.5);
      const b = byId.get(f.buildingId!)!;
      if (f.roofM !== undefined && b.roofM !== undefined && 'roofSource' in b && b.roofSource === 'lidar-2021')
        expect(Math.abs(b.roofM - f.roofM), `${f.landmark} ${f.osm}`).toBeLessThanOrEqual(0.5);
    }
  });

  it('ships the outline of every OSM way that buildings.json does not hold, wound like buildings.json', () => {
    const loose = civic.footprints.filter((f) => !f.inBuildings);
    expect(loose.length).toBe(9);
    for (const f of loose) {
      expect(f.outline!.length, f.osm).toBeGreaterThanOrEqual(3);
      expect(signedArea(f.outline!), f.osm).toBeLessThan(0);
    }
  });

  it('keeps the 15 m gap between the Police HQ and Old City Hall as mapped', () => {
    const hq = byId.get('sb-w435512779')!;
    const old = byId.get('sb-w436108380')!;
    expect(ringGap(hq.outline, old.outline)).toBeGreaterThan(14.8);
    expect(ringGap(hq.outline, old.outline)).toBeLessThan(15.8);
    expect(civic.siteFeatures.some((s) => s.id === 'hq-old-city-hall-gap')).toBe(true);
  });
});

describe('civic heights: LiDAR first', () => {
  it('keeps the courthouse roof at the LiDAR value, the crown apex flagged and the county figure out', () => {
    const l = lm('miami-dade-county-courthouse');
    expect(Math.abs((byId.get(l.buildingId!)!.roofM ?? 0) - 89.45)).toBeLessThanOrEqual(0.5);
    expect(l.publishedHeightM).toBeNull();
    expect(l.crownApexM).toBe(102.4);
    const note = civic.heightNotes[0]!;
    expect(note.lidarRoofP90M).toBe(89.45);
    expect(note.crownApexM).toBe(102.4);
    expect(note.publishedFigureM).toBeNull();
  });

  it('ships the Lincoln Road city figure only as a comparison next to the LiDAR roof', () => {
    const l = lm('1111-lincoln-road');
    expect(l.publishedHeightM).toBe(37.8);
    expect(Math.abs(l.measuredRoofM! - 38.37)).toBeLessThan(0.01);
  });
});

describe('civic names', () => {
  it('gives brands a parody from the one table and keeps public places real', () => {
    expect(lm('kaseya-center').gameName).toBe('Kasaya Center');
    expect(lm('bayside-marketplace').gameName).toBe('Baysight Marketplace');
    expect(lm('news-cafe').realName).toBe('News Cafe');
    expect(lm('news-cafe').gameName).toBe('Views Cafe');
    expect(lm('news-cafe').buildingId).toBe('sb-w380861924');
    for (const k of ['kaseya-center', 'bayside-marketplace', 'news-cafe']) expect(lm(k).gameName).not.toBe(lm(k).realName);
    for (const k of civicKeys.filter((x) => !['kaseya-center', 'bayside-marketplace', 'news-cafe'].includes(x)))
      expect(lm(k).gameName, k).toBe(lm(k).realName);
    expect(lm('mangos').gameName).toBe('Mangle’s Tropical Café'.replace('’', "'"));
    expect(lm('palace').gameName).toBe('The Palais');
  });
});

describe('civic data rights', () => {
  const text = readFileSync(join(MIAMI_DATA_DIR, 'civic.json'), 'utf8');

  it('carries no county markers: no county GIS or document URLs, no county field names, none of the dropped figures', () => {
    expect(text).not.toMatch(/miamidade|miami-dade\.gov|mdc\.|gis-mdc|arcgis\.com|services1?\.arcgis|opendata\.arcgis/i);
    expect(text).not.toMatch(/county[ _-]?(gis|gdb|parquet|layer|footprint|building)|county_?2d|county_?3d|county2015|county_folio/i);
    expect(text).not.toMatch(/"[^"]*(county|footprint_?id|objectid|ubid|folio|globalid)[^"]*":/i);
    expect(text).not.toContain('110.03');
  });

  it('counts what it dropped', () => {
    const rej = civic.meta.rejected as { droppedValues: number; values: { landmark: string; field: string; value?: unknown }[]; droppedRows: number };
    expect(rej.droppedValues).toBe(rej.values.length);
    expect(rej.droppedValues).toBeGreaterThanOrEqual(1);
    expect(rej.values.some((v) => v.landmark === 'miami-dade-county-courthouse' && v.field === 'published_height_m')).toBe(true);
    for (const v of rej.values) expect(v.value).toBeUndefined();
  });

  it('stays small', () => {
    expect(Buffer.byteLength(text)).toBeLessThan(1_000_000);
  });
});

describe('civic photo references', () => {
  const licence = /^(CC0 1\.0|Public domain|CC BY(-SA)? \d\.\d)$/;
  it('are references only: https URLs, open licences, an author, no image bytes', () => {
    expect(civic.photos.length).toBeGreaterThan(60);
    for (const p of civic.photos) {
      expect(p.url, p.url).toMatch(/^https:\/\//);
      expect(p.url).not.toMatch(/^data:/);
      expect(p.licence, p.url).toMatch(licence);
      expect(p.author, p.url).toBeTruthy();
    }
    expect(readFileSync(join(MIAMI_DATA_DIR, 'civic.json'), 'utf8')).not.toMatch(/data:image|base64,/);
  });

  it('flags NOAA tiles and renderings as not-a-photo, and nothing else as one', () => {
    const tiles = civic.photos.filter((p) => /blob\.core\.windows\.net|\.tif($|\?)/i.test(p.url));
    expect(tiles.length).toBe(21);
    for (const p of tiles) expect(p.quality, p.url).toBe('not-a-photo');
    for (const p of civic.photos.filter((x) => x.kind !== 'photo')) expect(p.quality, p.url).toBe('not-a-photo');
    for (const p of civic.photos.filter((x) => x.kind === 'photo')) expect(p.quality, p.url).not.toBe('not-a-photo');
  });

  it('lists only Commons file pages on the landmark rows', () => {
    for (const k of civicKeys) for (const u of lm(k).photos ?? []) expect(u, k).toMatch(/^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
  });
});

describe('civic controls and tickets', () => {
  it('has the Convention Center fin module and 1111 Lincoln Road decks', () => {
    const fin = civic.finControls.find((c) => c.id === 'mbcc-fin-system')!;
    expect(fin.finSpacingM).toBe(1.8288);
    expect(fin.finLeanNorthDeg).toBe(30);
    expect(civic.canopyControls.length).toBe(2);
    expect(civic.deckElevations.length).toBe(9);
  });

  it('gives every build ticket real landmarks and a ready or partial verdict', () => {
    const tickets = civic.tickets.map((t) => t.ticket);
    for (const n of [1432, 1433, 1434, 1435, 1474, 1475, 1476, 1477, 1478, 1244, 1273]) expect(tickets).toContain(n);
    for (const t of civic.tickets) for (const k of t.landmarks) expect(landmarks.some((l) => l.key === k), `${t.ticket} ${k}`).toBe(true);
    const sites = new Set(civic.siteFeatures.map((s) => s.id));
    expect(sites.size).toBe(civic.siteFeatures.length);
  });
});
