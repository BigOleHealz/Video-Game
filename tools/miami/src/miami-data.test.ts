/**
 * MI0 checks on the shipping Miami data (docs/MIAMI-ISLAND.md section 6): spot checks against the research
 * packet's controls, traceability of every estimate, appearance kept apart from status, and no county data.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadBuildings, loadLandmarks, MIAMI_DATA_DIR, MIAMI_ORIGIN, type MiamiBuilding, type Pt } from './data';
import { MIAMI_ORIGIN as GAME_ORIGIN } from '../../../packages/shared/src/world/miami/frame';

const buildings = loadBuildings();
const landmarks = loadLandmarks().items;
const byId = new Map(buildings.items.map((b) => [b.id, b]));
const partById = new Map(buildings.parts.map((p) => [p.id, p]));
const lm = (key: string) => {
  const l = landmarks.find((x) => x.key === key);
  if (!l) throw new Error(`no landmark ${key}`);
  return l;
};
const buildingOf = (key: string): MiamiBuilding => {
  const id = lm(key).buildingId;
  const b = id ? byId.get(id) : undefined;
  if (!b) throw new Error(`landmark ${key} has no footprint`);
  return b;
};
/** Packet-local metres (Ocean Drive and 5th Street origin) to world metres. */
const world = ([x, z]: Pt): Pt => [x + MIAMI_ORIGIN[0], z + MIAMI_ORIGIN[1]];
/** The Miami sea in world metres (west, north, east, south): tools/miami/py/frame.py SEA_LOCAL, placed. */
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
const signedArea = (ring: Pt[]): number =>
  ring.reduce((s, [x0, z0], i) => {
    const [x1, z1] = ring[(i + 1) % ring.length]!;
    return s + (x0 * z1 - x1 * z0);
  }, 0) / 2;
const dist = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
}
const edgeDist = (ring: Pt[], p: Pt): number =>
  Math.min(...ring.map((a, i) => distToSegment(p, a, ring[(i + 1) % ring.length]!)));
function inside(ring: Pt[], [x, z]: Pt): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
/** How far a point lies inside a ring (negative: outside). */
const depthInside = (ring: Pt[], p: Pt): number => (inside(ring, p) ? 1 : -1) * edgeDist(ring, p);
/** 0 inside or on the outline, else the distance to its edge. */
const distToOutline = (ring: Pt[], p: Pt): number => (inside(ring, p) ? 0 : edgeDist(ring, p));
/** Gap between two outlines, from their corners (enough for footprints that touch or nearly do). */
const distOutlines = (a: Pt[], b: Pt[]): number =>
  Math.min(...a.map((p) => distToOutline(b, p)), ...b.map((p) => distToOutline(a, p)));

describe('Miami spot checks (packet controls, roofs within 0.5 m)', () => {
  // Roof values the packet measured from the 2021 NOAA LiDAR (or the county model, as a bound), and the roofs we
  // built from OSM outlines and our own LiDAR pass. See the Spot checks table in docs/miami/approximations.md.
  it.each([
    ['clevelander', 20.53],
    ['breakwater', 15.78],
    ['carlyle', 16.07],
    ['panorama-tower', 252.04],
  ])('%s main roof', (key, roof) => {
    expect(Math.abs(buildingOf(key).roofM - roof)).toBeLessThanOrEqual(0.5);
    expect(buildingOf(key).roofSource).toBe('lidar-2021');
  });

  // The handoff-2 height supplements (#1333): the values the hero tickets #1240, #1263 and #1250 build to.
  it.each([
    ['park-central', 'w255394411', 22.23],
    ['delano', 'w263592326', 46.01],
    ['congress', 'w380875534', 12.0],
  ])('%s roof on OSM way %s', (key, osm, roof) => {
    const b = buildingOf(key);
    expect(b.osm).toBe(osm);
    expect(Math.abs(b.roofM - roof)).toBeLessThanOrEqual(0.5);
    expect(b.roofSource).toBe('lidar-2021');
    expect(Math.abs(lm(key).measuredRoofM! - roof)).toBeLessThanOrEqual(0.5);
  });

  it('Miami Tower: the county model roof part (184.10 m) within 0.5 m, under the 190.5 m architectural top', () => {
    const b = buildingOf('miami-tower');
    expect(Math.abs(b.roofM - 184.1)).toBeLessThanOrEqual(0.5);
    expect(b.roofM).toBeLessThanOrEqual(190.5);
  });

  it('Four Seasons: its polygon holds the podium, so the tower is its top roof level (236.735 m)', () => {
    const b = buildingOf('four-seasons');
    expect(b.lidarFlags).toContain('multi-level');
    expect(Math.abs((b.roofTopM ?? 0) - 236.735)).toBeLessThanOrEqual(0.5);
  });

  it('Breakwater sits within 3 m of the packet anchor', () => {
    expect(dist(centroid(buildingOf('breakwater').outline), world([84.3, -589.34]))).toBeLessThanOrEqual(3);
  });

  it('Clevelander: the outline is redrawn from the LiDAR roof plan, as close to the packet anchor as the roof goes', () => {
    // The anchor (a county roof-part centre) sits on the open pool deck: the nearest LiDAR roof point of any
    // height is 4.87 m from it, so no honest outline reaches 3 m (a known spot-check miss). The hand fix moved
    // the west wing about 3 m east onto the roof; OSM's L was 5.19 m away.
    const b = buildingOf('clevelander');
    expect(b.outlineSource).toBe('lidar-2021-hand');
    expect(b.outline.length).toBeLessThanOrEqual(16);
    expect(distToOutline(b.outline, world([98.37, -673.52]))).toBeLessThanOrEqual(5.19);
    expect(Math.abs(b.roofM - 20.53)).toBeLessThanOrEqual(0.5);
    // No more than a sliver over any neighbour's (OSM) footprint.
    for (const n of buildings.items) {
      if (n.id === b.id || dist(centroid(n.outline), centroid(b.outline)) > 80) continue;
      for (const p of b.outline) expect(depthInside(n.outline, p), n.id).toBeLessThanOrEqual(0.5);
      for (const p of n.outline) expect(depthInside(b.outline, p), n.id).toBeLessThanOrEqual(0.5);
    }
  });

  it('gives every tower drawn inside its podium polygon its tower: a LiDAR shaft part or the neighbouring footprint', () => {
    const towers = buildings.items.filter((b) => b.lidarFlags?.includes('tower-in-podium'));
    expect(towers.length).toBe(13);
    let withPart = 0;
    for (const b of towers) {
      const parts = buildings.parts.filter((p) => p.buildingId === b.id && p.roofM !== undefined);
      if (parts.some((p) => Math.abs(p.roofM! - b.roofTopM!) <= 3)) {
        withPart++;
        continue;
      }
      // Otherwise the "tower" is a neighbouring OSM tower whose roof overhangs the shared edge: it touches the
      // podium and its roof is near the podium polygon's top tier (docs/miami/approximations.md).
      expect(b.towerIds?.length, b.id).toBeGreaterThan(0);
      const gaps = b.towerIds!.map((id) => {
        const t = byId.get(id);
        expect(t, id).toBeTruthy();
        expect(distOutlines(t!.outline, b.outline), id).toBeLessThanOrEqual(1.5);
        return Math.abs(t!.roofM - b.roofTopM!);
      });
      expect(Math.min(...gaps), b.id).toBeLessThanOrEqual(Math.max(10, 0.1 * b.roofTopM!));
    }
    expect(withPart).toBe(2); // Freedom Tower (OSM parts) and bk-w435532183 (a LiDAR shaft)
    for (const p of buildings.parts.filter((x) => x.id.startsWith('pt-lidar-'))) {
      expect(p.outlineSource, p.id).toBe('lidar-2021');
      expect(p.roofSource, p.id).toBe('lidar-2021');
      expect(p.outline.length, p.id).toBeLessThanOrEqual(16);
      expect(signedArea(p.outline), p.id).toBeLessThan(0);
      const podium = byId.get(p.buildingId!)!;
      for (const pt of p.outline) expect(depthInside(podium.outline, pt), p.id).toBeGreaterThanOrEqual(-0.05);
    }
  });

  it('Brickell City Centre: three shafts, each an OSM part holding its LiDAR roof sample', () => {
    const expected: Record<string, number> = {
      'brickell-city-centre-rise': 158.28,
      'brickell-city-centre-east': 156.06,
      'brickell-city-centre-reach': 158.36,
    };
    for (const [key, roof] of Object.entries(expected)) {
      const l = lm(key);
      expect(l.measuredRoofM).toBe(roof);
      expect(l.partId, key).toBeTruthy();
      expect(partById.get(l.partId!)?.roofM, key).toBeGreaterThan(150);
    }
    // Reach's OSM part matches its window; Rise (+0.6 m) and EAST (+5 m, a higher rooftop element inside the part)
    // don't, so MI8 builds the shafts to the window values in landmarks.json (listed in the register).
    expect(Math.abs(partById.get(lm('brickell-city-centre-reach').partId!)!.roofM! - 158.36)).toBeLessThanOrEqual(0.5);
  });
});

describe('Miami spot-check register', () => {
  const register = readFileSync(join(MIAMI_DATA_DIR, '../../docs/miami/approximations.md'), 'utf8');
  const table = register.split('## Spot checks')[1]?.split('### Known spot-check misses')[0] ?? '';
  const known = register.split('### Known spot-check misses')[1]?.split('\n## ')[0] ?? '';
  const rows = [...table.matchAll(/^\| ([^|]+?) \|.*\| (yes|\*\*no\*\*) \|/gm)].map((m) => ({ name: m[1]!, pass: m[2] === 'yes' }));

  it('runs every spec spot check (roofs and positions)', () => {
    expect(rows.length).toBeGreaterThanOrEqual(12);
  });

  it('explains every miss under Known spot-check misses, and lists nothing there that passes', () => {
    for (const r of rows) expect(known.includes(`**${r.name}:**`), r.name).toBe(!r.pass);
  });
});

describe('the Miami frame (docs/miami/ARCHITECTURE.md section 3)', () => {
  it('has one origin: the game, this tool, the Python pipeline and every data file agree, so a move misses nothing', () => {
    expect([...MIAMI_ORIGIN]).toEqual([GAME_ORIGIN.x, GAME_ORIGIN.z]);
    const py = readFileSync(join(MIAMI_DATA_DIR, '../../tools/miami/py/frame.py'), 'utf8').match(/^MIAMI_ORIGIN = \((-?[\d.]+), (-?[\d.]+)\)/m);
    expect(py && [Number(py[1]), Number(py[2])]).toEqual([...MIAMI_ORIGIN]);
    // Each data file records the origin its coordinates were written with (tools/miami/py/reframe.py moves them).
    let recorded = 0;
    for (const f of readdirSync(MIAMI_DATA_DIR).filter((n) => n.endsWith('.json'))) {
      const m = readFileSync(join(MIAMI_DATA_DIR, f), 'utf8').slice(0, 4000).match(/"miamiOrigin":\s*\[\s*(-?[\d.]+),\s*(-?[\d.]+)\s*\]/);
      if (!m) continue;
      recorded++;
      expect([Number(m[1]), Number(m[2])], f).toEqual([...MIAMI_ORIGIN]);
    }
    expect(recorded).toBeGreaterThanOrEqual(6);
    // civic.json records it in words (codex_civic.py), and its site controls stand where the frame puts them
    // (regression: a merge of main's newer civic drop left them in the first frame, 12 km away).
    const civic = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'civic.json'), 'utf8')) as { meta: { frame: string }; siteControls: { xz?: [number, number] }[] };
    expect(civic.meta.frame).toContain(`local metres + [${MIAMI_ORIGIN[0]}, ${MIAMI_ORIGIN[1]}]`);
    for (const c of civic.siteControls) {
      if (!c.xz) continue;
      expect(c.xz[1] - MIAMI_ORIGIN[1], JSON.stringify(c.xz)).toBeGreaterThan(-3000);
      expect(c.xz[1] - MIAMI_ORIGIN[1], JSON.stringify(c.xz)).toBeLessThan(3400);
    }
  });
});

describe('Miami buildings', () => {
  it('has the two detail areas and the islands', () => {
    const count = (d: string) => buildings.items.filter((b) => b.district === d).length;
    expect(count('south-beach')).toBeGreaterThan(1500);
    expect(count('brickell') + count('downtown')).toBeGreaterThan(3000);
    expect(count('outer')).toBeGreaterThan(1000);
  });

  it('keeps every footprint in the Miami sea (whole, so edge ones may poke out), counter-clockwise on a north-up map', () => {
    for (const b of buildings.items) {
      expect(b.outline.length, b.id).toBeGreaterThanOrEqual(3);
      expect(signedArea(b.outline), b.id).toBeLessThan(0);
      const [cx, cz] = centroid(b.outline);
      expect(cx > SEA[0] && cx < SEA[2] && cz > SEA[1] && cz < SEA[3], b.id).toBe(true);
      for (const [x, z] of b.outline) expect(x > SEA[0] - 200 && x < SEA[2] + 200 && z > SEA[1] - 200 && z < SEA[3] + 200, b.id).toBe(true);
    }
  });

  it('gives every building a positive height with a source that matches its confidence', () => {
    const confidence: Record<string, string> = {
      'lidar-2021': 'measured',
      published: 'published',
      planned: 'published',
      'osm-height': 'estimated',
      'osm-levels': 'estimated',
      estimate: 'estimated',
    };
    const ids = new Set<string>();
    for (const b of buildings.items) {
      expect(ids.has(b.id), b.id).toBe(false);
      ids.add(b.id);
      expect(b.roofM, b.id).toBeGreaterThan(0);
      expect(b.roofM, b.id).toBeLessThan(400);
      expect(b.roofConfidence, b.id).toBe(confidence[b.roofSource]);
    }
    const measured = buildings.items.filter((b) => b.roofSource === 'lidar-2021').length;
    expect(measured / buildings.items.length).toBeGreaterThan(0.9);
  });

  it('keeps the tower height of every tower drawn inside its podium polygon', () => {
    const towers = buildings.items.filter((b) => b.lidarFlags?.includes('tower-in-podium'));
    expect(towers.length).toBeGreaterThan(0);
    for (const b of towers) expect(b.roofTopM ?? 0, b.id).toBeGreaterThan(b.roofM + 20);
  });

  it('lists every estimated height in the approximations register', () => {
    const register = readFileSync(join(MIAMI_DATA_DIR, '../../docs/miami/approximations.md'), 'utf8');
    const listed = new Set([...register.matchAll(/^\| ([a-z]{2}-[wr]\d+) \|/gm)].map((m) => m[1]));
    const missing = buildings.items.filter((b) => b.roofConfidence === 'estimated' && !listed.has(b.id)).map((b) => b.id);
    expect(missing).toEqual([]);
  });
});

describe('Miami landmarks', () => {
  it('ships each located landmark at its own OSM footprint', () => {
    for (const l of landmarks) {
      if (!l.buildingId) continue;
      expect(l.siteSource, l.key).toBe('osm-footprint');
      const b = byId.get(l.buildingId)!;
      const xs = b.outline.map((p) => p[0]);
      const zs = b.outline.map((p) => p[1]);
      const [x, z] = l.site!;
      expect(x >= Math.min(...xs) && x <= Math.max(...xs) && z >= Math.min(...zs) && z <= Math.max(...zs), l.key).toBe(true);
    }
  });

  it('never lets an omitted landmark claim a standing building', () => {
    for (const b of buildings.items) {
      if (b.landmark) expect(['omit', 'cleared-lot']).not.toContain(lm(b.landmark).appearance);
    }
  });

  it('has unique keys and sets no appearance without a 2026 status', () => {
    expect(new Set(landmarks.map((l) => l.key)).size).toBe(landmarks.length);
    for (const l of landmarks) {
      if (l.appearance) expect(l.status2026, l.key).toBeTruthy();
    }
  });

  it('keeps the skyline choices apart from the facts', () => {
    const facts: Record<string, [string, string]> = {
      'waldorf-astoria': ['under_construction', 'future-complete'],
      baccarat: ['under_construction', 'future-complete'],
      cipriani: ['structurally_topped_out', 'future-complete'],
      'okan-tower': ['under_construction', 'construction'],
      '1428-brickell': ['under_construction', 'construction'],
      'mercedes-benz-places': ['under_construction', 'construction'],
      'brickell-city-centre-north-squared': ['proposed', 'omit'],
      'mandarin-oriental-miami': ['demolished', 'cleared-lot'],
    };
    for (const [key, [status, appearance]] of Object.entries(facts)) {
      expect(lm(key).status2026, key).toContain(status);
      expect(lm(key).appearance, key).toBe(appearance);
    }
  });

  it('uses the decided Deco parody names', () => {
    expect(lm('clevelander').gameName).toBe('The Brooklyner');
    expect(lm('breakwater').gameName).toBe('The Breakwaiter');
    // docs/PLAN.md's Deco table, verbatim (#1333).
    const decided: Record<string, string> = {
      majestic: 'The Majestique', pelican: 'The Pelicano', 'waldorf-towers': 'Wallsdorf Towers', edison: 'The Addison',
      'deco-welcome-center': 'Deco Welcome Center', 'winter-haven': 'Winter Heaven', tiffany: 'The Tiffeny',
      wolfsonian: 'The Wolfsonia', 'park-central': 'Park Centrale', delano: 'The Delayno', congress: 'The Congrats',
    };
    for (const [key, name] of Object.entries(decided)) expect(lm(key).gameName, key).toBe(name);
  });

  describe('South Beach names (every landmark, #1333)', () => {
    const southBeach = landmarks.filter((l) => l.district === 'south-beach');
    // nightlife.json (#1334) joins the table when it lands.
    const nightlifePath = join(MIAMI_DATA_DIR, 'nightlife.json');
    const nightlife: { key: string; gameName?: string | null; hostLandmark?: string }[] = existsSync(nightlifePath)
      ? ((JSON.parse(readFileSync(nightlifePath, 'utf8')) as { items: { key: string; gameName?: string | null }[] }).items ?? [])
      : [];
    const norm = (s: string): string =>
      s
        .normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\b(the|hotel|south beach|miami)\b/g, ' ')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();

    it('gives every row a game name, and a reason wherever the real name is kept', () => {
      for (const l of southBeach) {
        if (l.gameName === null) {
          expect(l.gameNamePending, l.key).toBeTruthy();
          continue;
        }
        if (l.realNameKept) expect(['public', 'residential', 'historic-name', 'street'], l.key).toContain(l.realNameReason);
      }
      for (const l of landmarks.filter((x) => x.origin === 'codex-sb-additions' || x.key === 'miami-beach-post-office')) {
        expect(l.gameName || l.realNameKept, l.key).toBeTruthy();
      }
    });

    it('keeps names unique across landmarks.json and nightlife.json (a venue inside its host hotel may share it)', () => {
      const rows = [...landmarks, ...nightlife].filter((l) => l.gameName);
      const seen = new Map<string, string>();
      for (const l of rows) {
        const prev = seen.get(norm(l.gameName!));
        // The pinned venues are one row in both tables (same key): that is the same venue, not a reuse.
        if (prev && prev !== l.key && l.hostLandmark !== prev) expect(`${l.key} reuses ${prev}'s name ${l.gameName}`).toBe('');
        if (!prev) seen.set(norm(l.gameName!), l.key);
      }
    });

    it("never lets a parody spell its real name (once The, Hotel, South Beach and Miami are dropped) or the brand", () => {
      for (const l of southBeach) {
        if (!l.gameName || l.realNameKept || l.kind === 'public') continue;
        expect(norm(l.gameName), l.key).not.toBe(norm(l.realName));
      }
      const banned: Record<string, RegExp> = {
        crescent: /crescent/i, shelborne: /shelborne/i, sagamore: /sagamore/i, fillmore: /fillmore/i,
        'waldorf-towers': /waldorf/i, tiffany: /tiffany/i, wolfsonian: /wolfsonian/i, edison: /edison/i,
      };
      for (const [key, re] of Object.entries(banned)) expect(lm(key).gameName, key).not.toMatch(re);
      // The new parodies (proposed by #1333, the owner may veto: docs/miami/approximations.md).
      expect(lm('crescent').gameName).toBe('The Cressent');
      expect(lm('shelborne').gameName).toBe('The Shellborne');
      expect(lm('sagamore').gameName).toBe('The Sagamoor');
      expect(lm('fillmore').gameName).toMatch(/^The Fillmoor\b.*Jackie Gleason Theater$/); // the city's theatre keeps its name
      // Wallsdorf is Ocean Drive's: the Brickell Waldorf Astoria's parody (still pending) may not reuse it.
      expect(lm('waldorf-astoria').gameName ?? '').not.toMatch(/wallsdorf/i);
    });
  });
});

describe('Miami data rights', () => {
  it('ships no county-derived fields or county services in assets/miami', () => {
    for (const f of readdirSync(MIAMI_DATA_DIR).filter((n) => statSync(join(MIAMI_DATA_DIR, n)).isFile() && n.endsWith('.json'))) {
      // The Courthouse's landmark id is a public building's name, not a county field.
      const text = readFileSync(join(MIAMI_DATA_DIR, f), 'utf8').replaceAll('miami-dade-county-courthouse', 'courthouse');
      expect(text, f).not.toMatch(/arcgis\.com|gisweb\.miamidade|county_?2d|county_?3d|county2015|county_folio/i);
      // No county record keys or ids in any field name.
      expect(text, f).not.toMatch(/"[^"]*(county|footprint_?id|objectid|ubid|folio|globalid)[^"]*":/i);
    }
  });

  it('takes building geometry and streets only from OpenStreetMap (via Overture) or the NOAA 2021 LiDAR (#1337)', () => {
    for (const f of ['buildings.json', 'streets.json', 'rail.json', 'landuse.json']) {
      const head = readFileSync(join(MIAMI_DATA_DIR, f), 'utf8').slice(0, 4000);
      expect(head, f).toMatch(/OpenStreetMap/);
    }
    // Every building has an OSM id (footprintSource 'osm') or is a LiDAR trace (osm null), nothing else.
    for (const b of buildings.items) {
      if (b.footprintSource === 'lidar-trace') {
        expect(b.osm, b.id).toBeNull();
        expect(b.id, b.id).toMatch(/^ot-lt-[a-z-]+-\d+$/);
        expect(b.roofSource, b.id).toBe('lidar-2021');
      } else {
        expect(b.footprintSource, b.id).toBe('osm');
        expect(b.osm, b.id).toMatch(/^[wr]\d+$/);
      }
    }
    const sources = (buildings.meta as { sources: Record<string, string> }).sources;
    expect(sources.lidarTraces).toMatch(/NOAA OCM dataset 10338.*InPort 76028.*CC0/);
  });
});
