/**
 * #1334: the Miami nightlife table (tools/miami/py/nightlife.py -> assets/miami/nightlife.json). 34 venues of the pinned
 * packet and Codex handoff 2, each with its dated status sources, level, setting, footprint and parody name.
 *
 * The Python rebuild check runs only where python3 has the tool's packages and the Overture places extract is cached
 * (tools/miami/.cache, gitignored): CI has neither, so it is skipped there.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadBuildings, loadLandmarks, loadNightlife, MIAMI_DATA_DIR, MIAMI_ORIGIN, type MiamiNightlifeVenue, type Pt } from './data';

const ROOT = join(MIAMI_DATA_DIR, '../..');
const doc = loadNightlife();
const items = doc.items;
const landmarks = loadLandmarks().items;
const buildings = loadBuildings();
const byId = new Map(buildings.items.map((b) => [b.id, b]));
const nl = (key: string): MiamiNightlifeVenue => {
  const v = items.find((x) => x.key === key);
  if (!v) throw new Error(`no venue ${key}`);
  return v;
};
const world = ([x, z]: Pt): Pt => [x + MIAMI_ORIGIN[0], z + MIAMI_ORIGIN[1]];
function inside(ring: Pt[], [x, z]: Pt): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

// The pinned packet's 10 venues keep their landmarks.json keys.
const PINNED = ['mangos', 'm2', 'twist', 'palace', 'kill-your-idol', 'lost-weekend', 'clevelander-beach-club', 'club-deuce', 'abbey-brewing', 'bodega-south-beach'];
// docs/PLAN.md's Deco table, verbatim; the Clevelander's venue is its pool deck (the ticket's name).
const DECIDED: Record<string, string> = {
  mangos: "Mangle's Tropical Café",
  m2: 'M3',
  twist: 'Twirl',
  palace: 'The Palais',
  'kill-your-idol': 'Kill Your Idle',
  'lost-weekend': 'Lost Weakend',
  'clevelander-beach-club': 'The Brooklyner Pool Deck',
};

describe('Miami nightlife (#1334): the table', () => {
  it('names its sources with their commits, its generator and a packet-local frame', () => {
    expect(doc.meta.generator).toBe('tools/miami/py/nightlife.py');
    expect(doc.meta.sources.pinned).toMatch(/^docs\/miami-recreation\/data\/nightlife-southbeach\.csv @ [0-9a-f]{40}$/);
    expect(doc.meta.sources.additions).toMatch(/handoff-2\/nightlife\/nightlife-southbeach-additions\.csv @ [0-9a-f]{40}/);
    expect(doc.meta.sources.brickell).toMatch(/handoff-2\/nightlife\/nightlife-brickell\.csv @ [0-9a-f]{40}/);
    expect(doc.meta.licence).toMatch(/ODbL/);
    expect(doc.meta.frame).toMatchObject({ origin: 'Ocean Drive and 5th Street' });
    expect(doc.meta.frame).not.toHaveProperty('miamiOrigin'); // a move of Miami changes nothing here
    expect(Buffer.byteLength(readFileSync(join(MIAMI_DATA_DIR, 'nightlife.json')))).toBeLessThan(100_000);
  });

  it('holds all 34 venues: 10 pinned, 8 new South Beach, 16 Brickell/Downtown', () => {
    expect(items).toHaveLength(34);
    expect(items.filter((v) => v.district === 'south-beach')).toHaveLength(18);
    expect(items.filter((v) => v.district !== 'south-beach')).toHaveLength(16);
    for (const k of PINNED) expect(items.map((v) => v.key)).toContain(k);
  });

  it('gives every venue a unique kebab-case key; only the pinned venues reuse their landmark keys', () => {
    const keys = items.map((v) => v.key);
    expect(new Set(keys).size).toBe(keys.length);
    const lmKeys = new Map(landmarks.map((l) => [l.key, l]));
    for (const v of items) {
      expect(v.key, v.key).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      if (PINNED.includes(v.key)) expect(lmKeys.get(v.key)?.kind, v.key).toBe('nightlife');
      else expect(lmKeys.has(v.key), `${v.key} collides with a landmark key`).toBe(false);
    }
  });

  it('fills every field with an allowed value and a dated status source', () => {
    for (const v of items) {
      expect(['south-beach', 'brickell', 'downtown'], v.key).toContain(v.district);
      expect(['open', 'closed', 'unverified'], v.key).toContain(v.status2026);
      expect(['street', 'basement', 'upper-floor', 'rooftop'], v.key).toContain(v.level);
      expect(['indoor', 'outdoor', 'both'], v.key).toContain(v.setting);
      expect(['build', 'street-front-only', 'not-built'], v.key).toContain(v.placement);
      expect(['osm-footprint', 'host-landmark', 'address-point'], v.key).toContain(v.siteSource);
      expect(v.statusEvidenceDate, v.key).toBe('2026-12-10');
      expect(v.statusSources.length, v.key).toBeGreaterThan(0);
      for (const u of v.statusSources) expect(u, v.key).toMatch(/^https:\/\//);
      expect(v.realName && v.realAddress && v.type && v.area && v.statusBasis && v.signageBasis, v.key).toBeTruthy();
      expect(v.floor === null || Number.isInteger(v.floor), v.key).toBe(true);
      expect(v.notes, v.key).toMatch(/re-check/); // status, hours and outdoor operation change (DECO-NL10, PKT-README-14)
    }
  });
});

describe('Miami nightlife (#1334): transcription', () => {
  /** A CSV with quoted fields (no embedded newlines in these files). */
  const readCsv = (rel: string): Record<string, string>[] => {
    const lines = readFileSync(join(ROOT, rel), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
    const split = (line: string): string[] => {
      const out: string[] = [];
      let cur = '';
      let q = false;
      for (let i = 0; i < line.length; i++) {
        const c = line[i]!;
        if (q && c === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (c === '"') q = !q;
        else if (c === ',' && !q) {
          out.push(cur);
          cur = '';
        } else cur += c;
      }
      return [...out, cur];
    };
    const head = split(lines[0]!);
    return lines.slice(1).map((l) => Object.fromEntries(split(l).map((v, i) => [head[i]!, v])));
  };
  const rows = [
    ...readCsv('docs/miami-recreation/data/nightlife-southbeach.csv'),
    ...readCsv('docs/miami-recreation/handoff-2/nightlife/nightlife-southbeach-additions.csv'),
    ...readCsv('docs/miami-recreation/handoff-2/nightlife/nightlife-brickell.csv'),
  ];

  it('copies every venue\'s name, address, 2026 status, type and source from its CSV rows', () => {
    expect(new Set(rows.map((r) => r.name)).size).toBe(34);
    for (const v of items) {
      const mine = rows.filter((r) => r.name === v.realName);
      expect(mine.length, v.key).toBeGreaterThan(0);
      for (const r of mine) {
        expect(v.realAddress, v.key).toBe(r.address!.trim());
        expect(v.status2026, v.key).toBe(r.status_2026!.trim());
        expect(v.type, v.key).toBe(r.type!.trim());
        expect(v.statusSources, v.key).toContain(r.source_url!.trim());
        if (r['indoor/outdoor']) expect(v.setting, v.key).toBe(r['indoor/outdoor'].trim());
      }
    }
  });
});

describe('Miami nightlife (#1334): places', () => {
  it('puts every venue on a real footprint, its site inside it and inside a Miami data area', () => {
    for (const v of items) {
      const b = byId.get(v.buildingId);
      expect(b, v.key).toBeTruthy();
      expect(inside(b!.outline, world(v.site)), `${v.key} site outside ${v.buildingId}`).toBe(true);
      expect(v.locatedBy, v.key).toBeTruthy();
      expect(v.dataArea, `${v.key} is ${v.outsideDataAreaM} m outside the data areas`).toBeTruthy();
    }
  });

  it('shares one footprint between venues at one address, and puts hosted venues in their host hotel', () => {
    expect(nl('floyd').buildingId).toBe(nl('club-space').buildingId);
    expect(nl('the-ground').buildingId).toBe(nl('club-space').buildingId);
    expect(nl('tea-room-east').buildingId).toBe(nl('sugar-east').buildingId);
    expect(nl('giselle').buildingId).toBe(nl('e11even-miami').buildingId);
    expect(nl('kill-your-idol').buildingId).toBe(nl('lost-weekend').buildingId);
    // The Moxy is several OSM footprints: Serena stays on the low front block its place falls in, The Upside (floor 8)
    // takes the complex's nearest footprint tall enough for it (docs/miami/approximations.md, Nightlife venues).
    const [sx, sz] = nl('serena-moxy').site;
    const [ux, uz] = nl('upside-moxy').site;
    expect(Math.hypot(sx - ux, sz - uz)).toBeLessThan(30);
    const lmById = new Map(landmarks.map((l) => [l.key, l]));
    const hosts: Record<string, string> = {
      'rose-bar-delano': 'delano',
      'medium-cool-shelborne': 'shelborne',
      'sugar-east': 'brickell-city-centre-east',
      'tea-room-east': 'brickell-city-centre-east',
      'clevelander-beach-club': 'clevelander',
    };
    for (const [k, host] of Object.entries(hosts)) {
      expect(nl(k).hostLandmark, k).toBe(host);
      expect(nl(k).buildingId, k).toBe(lmById.get(host)!.buildingId);
    }
  });

  it('never puts a floor-numbered venue on a building too low for that floor (2.9 m a storey)', () => {
    for (const v of items.filter((x) => x.floor)) {
      const roof = byId.get(v.buildingId)!.roofM ?? 0;
      expect(roof, `${v.key} floor ${v.floor} on a ${roof} m roof`).toBeGreaterThanOrEqual(2.9 * (v.floor! - 1));
    }
  });
});

describe('Miami nightlife (#1334): status and levels', () => {
  it('never places a closed venue as open, and builds an unverified one as a street front only', () => {
    for (const v of items) {
      if (v.status2026 === 'closed') expect(v.placement, v.key).toBe('not-built');
      if (v.status2026 === 'unverified') expect(v.placement, v.key).toBe('street-front-only');
      if (v.status2026 === 'open') expect(v.placement, v.key).toBe('build');
    }
    expect(nl('blackbird-ordinary').status2026).toBe('closed');
    expect(nl('medium-cool-gale').status2026).toBe('closed');
    expect(nl('better-days').status2026).toBe('unverified');
    expect(items.filter((v) => v.status2026 === 'closed').map((v) => v.key).sort()).toEqual(['blackbird-ordinary', 'medium-cool-gale']);
  });

  it('links the two Medium Cool rows', () => {
    expect(nl('medium-cool-gale').movedTo).toBe('medium-cool-shelborne');
    expect(nl('medium-cool-gale').formerOf).toBe('medium-cool-shelborne');
    expect(nl('medium-cool-shelborne').movedFrom).toBe('medium-cool-gale');
    expect(nl('medium-cool-shelborne').status2026).toBe('open');
  });

  it('keeps the published levels: a street-level pool deck, the floor numbers, podium terraces as upper floors', () => {
    expect(nl('clevelander-beach-club')).toMatchObject({ level: 'street', setting: 'outdoor' });
    const floors: Record<string, [MiamiNightlifeVenue['level'], number]> = {
      'sugar-east': ['rooftop', 40],
      'tea-room-east': ['upper-floor', 40],
      'rosa-sky': ['rooftop', 22],
      'area-31': ['upper-floor', 16],
      'upside-moxy': ['rooftop', 8],
      'serena-moxy': ['upper-floor', 2],
    };
    for (const [k, [level, floor]] of Object.entries(floors)) expect(nl(k), k).toMatchObject({ level, floor });
    expect(nl('jolene-sound-room').level).toBe('basement');
    expect(nl('medium-cool-shelborne').level).toBe('basement');
    expect(nl('giselle').level).toBe('rooftop');
    expect(nl('roof-at-esme').level).toBe('rooftop');
    expect(nl('club-space').roofTerrace).toBe(true);
    expect(items.filter((v) => v.floor !== null)).toHaveLength(6);
  });
});

describe('Miami nightlife (#1334): names', () => {
  const norm = (s: string): string =>
    s
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/\b(the|hotel|south beach|miami)\b/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

  it('uses the decided Deco names verbatim', () => {
    for (const [k, name] of Object.entries(DECIDED)) expect(nl(k).gameName, k).toBe(name);
  });

  it('names every venue, uniquely across landmarks.json and nightlife.json', () => {
    const seen = new Map<string, string>();
    for (const r of [...landmarks.filter((l) => l.gameName && !PINNED.includes(l.key)), ...items]) {
      const n = norm(r.gameName!);
      expect(n, r.key).not.toBe('');
      expect(seen.get(n) ?? r.key, `${r.key} reuses ${seen.get(n)}'s name ${r.gameName}`).toBe(r.key);
      seen.set(n, r.key);
    }
  });

  it("keeps each venue's distinctive real word out of its parody", () => {
    const words: Record<string, RegExp> = {
      'club-deuce': /deuce|mac'?s/i, 'abbey-brewing': /abbey/i, 'bodega-south-beach': /bodega|tequila/i,
      'do-not-sit-on-the-furniture': /furniture/i, swizzle: /swizzle|drinkery/i, 'serena-moxy': /serena|moxy/i,
      'upside-moxy': /upside|moxy/i, 'roof-at-esme': /esm[eé]/i, 'rose-bar-delano': /rose|delano/i,
      'medium-cool-shelborne': /medium cool|shelborne/i, 'medium-cool-gale': /medium cool|\bgale\b/i,
      'e11even-miami': /e11even|eleven/i, 'club-space': /space/i, floyd: /floyd/i, 'the-ground': /ground/i,
      giselle: /giselle/i, 'sugar-east': /sugar|east/i, 'tea-room-east': /tea room|\beast\b/i, 'rosa-sky': /rosa/i,
      'area-31': /area/i, 'kiki-on-the-river': /kiki/i, 'jolene-sound-room': /jolene/i, mode: /\bmode\b/i,
      'the-corner': /corner/i, 'mama-tried': /mama/i, 'blackbird-ordinary': /blackbird/i, 'better-days': /better/i,
    };
    expect(Object.keys(words).length + Object.keys(DECIDED).length).toBe(34);
    for (const v of items) {
      if (DECIDED[v.key]) continue;
      expect(words[v.key], `${v.key} has no distinctive-word check`).toBeTruthy();
      expect(v.gameName, v.key).not.toMatch(words[v.key]!);
      expect(norm(v.gameName), v.key).not.toBe(norm(v.realName));
    }
  });

  it('no new parody, nor any run of words in one, is a real Miami business name (the places hash list)', () => {
    const hashes = new Set((JSON.parse(readFileSync(join(ROOT, 'tools/miami/py/places-name-hashes.json'), 'utf8')) as { hashes: string[] }).hashes);
    const normalise = (s: string): string =>
      s.replace(/&/g, ' and ').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const hash = (s: string): string => createHash('sha256').update(normalise(s), 'utf8').digest('hex').slice(0, 16);
    const probes = (name: string): string[] => {
      const w = normalise(name).split(' ').filter(Boolean);
      const out: string[] = [];
      for (let i = 0; i < w.length; i++) for (let j = i + 1; j <= w.length; j++) out.push(w.slice(i, j).join(' '));
      return out.filter((p) => p.length >= 4);
    };
    const bad = items.filter((v) => !DECIDED[v.key]).flatMap((v) => probes(v.gameName).filter((p) => hashes.has(hash(p))).map((p) => `${v.key}: ${p}`));
    expect(bad).toEqual([]);
  });

  it('keeps the pinned landmark rows consistent: same name, status, appearance and footprint', () => {
    for (const k of PINNED) {
      const l = landmarks.find((x) => x.key === k)!;
      const v = nl(k);
      expect(l.gameName, k).toBe(v.gameName);
      expect(l.gameNamePending, k).toBeNull();
      expect(l.status2026, k).toBe(v.status2026);
      expect(l.appearance, k).toBe('existing');
      expect(l.buildingId, k).toBe(v.buildingId);
      expect(l.siteSource, k).toBe('osm-footprint');
    }
  });
});

describe('Miami nightlife (#1334): rights', () => {
  it('copies no slogan, logo or image: signage notes describe in plain words, no image files ship', () => {
    for (const v of items) {
      if (!v.signageNotes) continue;
      expect(v.signageNotes, v.key).not.toMatch(/["“”]|https?:|\.(png|jpe?g|webp|svg)\b/i);
    }
    const walk = (d: string): string[] =>
      readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [n]));
    expect(walk(MIAMI_DATA_DIR).filter((n) => /\.(png|jpe?g|webp|gif|svg)$/i.test(n))).toEqual([]);
  });

  it('cites no county source', () => {
    const text = readFileSync(join(MIAMI_DATA_DIR, 'nightlife.json'), 'utf8');
    expect(text).not.toMatch(/miamidade\.gov|arcgis\.com|gisweb\.miamidade|county_?folio/i);
  });

  it('is credited in CREDITS.md and the in-game map-data credits', () => {
    expect(readFileSync(join(ROOT, 'CREDITS.md'), 'utf8')).toMatch(/nightlife\.json/);
    expect(readFileSync(join(ROOT, 'tools/assets/src/credits.ts'), 'utf8')).toMatch(/nightlife venues/i);
  });
});

describe('Miami nightlife (#1334): rebuild', () => {
  const py = spawnSync('python3', ['-c', 'import shapely, pyproj, pyarrow'], { encoding: 'utf8' });
  const cached = existsSync(join(ROOT, 'tools/miami/.cache/overture/2026-11-18.0/theme=places'));
  it.skipIf(py.status !== 0 || !cached)('rebuilds to the committed files (python nightlife.py --check)', () => {
    const r = spawnSync('python3', ['tools/miami/py/nightlife.py', '--check'], { cwd: ROOT, encoding: 'utf8' });
    expect(r.stderr + r.stdout).toMatch(/up to date/);
    expect(r.status).toBe(0);
  });
});
