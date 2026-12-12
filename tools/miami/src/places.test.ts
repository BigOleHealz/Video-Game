/**
 * Miami's businesses (#1342, tools/miami/py/places.py): the licence filter, the key whitelist, footprint matching, the
 * storefront map, the frontage rule and the check that no real business or brand name ships.
 *
 * The generator's determinism is checked where it runs: `python3 tools/miami/py/places.py --check` rebuilds both files
 * from the cached Overture extract and fails unless they are byte-identical (CI has no Overture cache). Here the name
 * comparison (normalise + hash) is pinned to the Python one by fixed cases.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { readMiamiTable, readStrings, sectionData, STRINGS_COLUMN, type Inflate } from '../../../packages/shared/src/world/miami/tables';
import { MIAMI_PLACE_FLOORS, MIAMI_STOREFRONTS } from '../../../packages/shared/src/world/miami/places';
import { writeMiamiTable } from '../../assets/src/miami/container';
import { MIAMI_TABLES } from '../../assets/src/miami/registry';
import { inflateRawSync } from 'node:zlib';
import { loadBuildings, MIAMI_DATA_DIR, MIAMI_ORIGIN, readPlaced, type Pt } from './data';

interface Place {
  id: string;
  buildingId: string | null;
  x: number;
  z: number;
  storefront: string;
  category: string;
  gameName: string;
  confidence: number;
  floor: string;
  tile: [number, number];
}
interface PlacesDoc {
  meta: {
    source: string;
    release: string;
    licence: string;
    licenceUrl: string;
    extracted: string;
    generator: string;
    frame: string;
    packetFrame: Record<string, unknown>;
    rules: { matchM: number; addressM: number; maxPerFootprint: number; towerM: number; frontageM: number; frontageClasses: string[]; licences: string[] };
    counts: {
      total: number;
      matched: number;
      unmatched: number;
      dropped: Record<string, number>;
      notStorefront: Record<string, number>;
      defaultedToService: Record<string, number>;
      serviceByRoot: Record<string, number>;
      perDistrict: Record<string, { places: number; matched: number; shipped: number; shippedMatched: number }>;
    };
  };
  places: Place[];
}

const repo = resolve(MIAMI_DATA_DIR, '../..');
const doc = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'places.json'), 'utf8')) as PlacesDoc;
const places = doc.places;
const hashes = new Set((JSON.parse(readFileSync(join(repo, 'tools/miami/py/places-name-hashes.json'), 'utf8')) as { hashes: string[] }).hashes);
const buildings = loadBuildings();
const byId = new Map(buildings.items.map((b) => [b.id, b]));

/** parody.normalise / name_hash / probes, mirrored (the fixed cases below pin them to the Python). */
const normalise = (s: string): string =>
  s
    .replace(/&/g, ' and ')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const nameHash = (s: string): string => createHash('sha256').update(normalise(s), 'utf8').digest('hex').slice(0, 16);
/** Every run of consecutive words of a name (parody.probes). */
const probes = (name: string): string[] => {
  const w = normalise(name).split(' ').filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < w.length; i++) for (let j = i + 1; j <= w.length; j++) out.push(w.slice(i, j).join(' '));
  return out.filter((p) => p.length >= 4);
};
const PROBES_FROM_PYTHON = ['sand', 'sand dollar', 'sand dollar and', 'sand dollar and royal', 'sand dollar and royal palm', 'dollar', 'dollar and', 'dollar and royal', 'dollar and royal palm', 'and royal', 'and royal palm', 'royal', 'royal palm', 'palm'];
const realHits = (name: string): string[] => probes(name).filter((p) => hashes.has(nameHash(p)));

describe('Miami places (#1342): the data', () => {
  it('names its source, release, licence and frame, in packet-local metres', () => {
    expect(doc.meta).toMatchObject({ source: 'Overture Maps Foundation places', release: '2026-11-18.0', licence: 'CDLA-Permissive-2.0', generator: 'tools/miami/py/places.py' });
    expect(doc.meta.licenceUrl).toMatch(/^https:\/\//);
    // Packet-local: the frame names the packet origin and no world origin, so a move of Miami changes nothing here.
    expect(doc.meta.frame).toBe('packet-local');
    expect(doc.meta.packetFrame).toMatchObject({ origin: 'Ocean Drive and 5th Street' });
    expect(doc.meta.packetFrame).not.toHaveProperty('miamiOrigin');
    expect(doc.meta.counts.total).toBe(places.length);
    expect(doc.meta.counts.matched + doc.meta.counts.unmatched).toBe(places.length);
    expect(places.length).toBeGreaterThan(5000);
  });

  it('uses only CDLA-Permissive-2.0 and CC0 places and drops closed ones, counting both', () => {
    expect(doc.meta.rules.licences.sort()).toEqual(['CC0-1.0', 'CDLA-Permissive-2.0']);
    expect(doc.meta.counts.dropped.licence).toBeGreaterThan(0);
    expect(doc.meta.counts.dropped.closed).toBeGreaterThan(0);
  });

  it('stores no name, brand, address, phone, website or Overture id: only the whitelisted keys', () => {
    const keys = ['buildingId', 'category', 'confidence', 'floor', 'gameName', 'id', 'storefront', 'tile', 'x', 'z'];
    const ids = new Set<string>();
    for (const p of places) {
      expect(Object.keys(p).sort()).toEqual(keys);
      expect(p.id).toMatch(/^pl-[0-9a-f]{10}$/);
      ids.add(p.id);
      expect(p.confidence).toBeGreaterThanOrEqual(0);
      expect(p.confidence).toBeLessThanOrEqual(1);
      expect(p.category).toMatch(/^[a-z0-9_]+$/);
    }
    expect(ids.size).toBe(places.length);
  });

  it('matches at least 85% of South Beach and Brickell/Downtown places to a footprint, before and after the cap', () => {
    const d = doc.meta.counts.perDistrict;
    const sum = (keys: string[], f: 'places' | 'matched' | 'shipped' | 'shippedMatched') => keys.reduce((s, k) => s + (d[k]?.[f] ?? 0), 0);
    // Every place Overture lists, matched or not (the cap then drops matched ones: law firms stacked in towers).
    const listed = (...keys: string[]) => sum(keys, 'matched') / sum(keys, 'places');
    // The places that ship.
    const shipped = (...keys: string[]) => sum(keys, 'shippedMatched') / sum(keys, 'shipped');
    for (const area of [['south-beach'], ['brickell', 'downtown']]) {
      expect(listed(...area), area.join('+')).toBeGreaterThanOrEqual(0.85);
      expect(shipped(...area), area.join('+')).toBeGreaterThanOrEqual(0.85);
    }
    for (const k of ['south-beach', 'brickell', 'downtown']) expect(listed(k), k).toBeGreaterThanOrEqual(0.85);
    expect(sum(Object.keys(d), 'shipped')).toBe(places.length);
  });

  it('puts every matched place on a real footprint, at most 12 a footprint, near it, filed under its owner tile', () => {
    const per = new Map<string, number>();
    const originTile = [Math.floor(MIAMI_ORIGIN[0] / 256), Math.floor(MIAMI_ORIGIN[1] / 256)];
    for (const p of places) {
      if (!p.buildingId) continue;
      const b = byId.get(p.buildingId);
      expect(b, p.buildingId).toBeDefined();
      per.set(p.buildingId, (per.get(p.buildingId) ?? 0) + 1);
      const [cx, cz] = b!.cell as [number, number];
      expect(p.tile).toEqual([(cx >> 2) - originTile[0]!, (cz >> 2) - originTile[1]!]);
      const local = b!.outline.map(([x, z]) => [x - MIAMI_ORIGIN[0], z - MIAMI_ORIGIN[1]] as Pt);
      expect(ringGap([p.x, p.z], local), p.id).toBeLessThanOrEqual(doc.meta.rules.addressM + 0.01);
    }
    expect(Math.max(...per.values())).toBeLessThanOrEqual(doc.meta.rules.maxPerFootprint);
    expect(doc.meta.counts.dropped.overflow).toBeGreaterThan(0);
  });

  it('maps every place to one of the storefront types and lists the broad mappings to service', () => {
    for (const p of places) expect(MIAMI_STOREFRONTS).toContain(p.storefront);
    for (const p of places) expect(MIAMI_PLACE_FLOORS).toContain(p.floor);
    // Only places with no category at all reach the default; categories that reach `service` through their top-level
    // group (clinics, hardware, malls...) are listed by name.
    expect(Object.keys(doc.meta.counts.defaultedToService)).toEqual(['(none)']);
    expect(Object.keys(doc.meta.counts.serviceByRoot).length).toBeGreaterThan(10);
    expect(doc.meta.counts.serviceByRoot).toHaveProperty('hardware_home_and_garden_store');
    const kinds = new Set(places.map((p) => p.storefront));
    for (const k of ['cafe', 'restaurant', 'bar', 'club', 'bank', 'hotel-lobby', 'office', 'fashion', 'beach-shop']) expect(kinds).toContain(k);
  });

  it('puts only hotels and offices upstairs, and only in towers', () => {
    for (const p of places.filter((q) => q.floor === 'upper')) {
      expect(['hotel-lobby', 'office']).toContain(p.storefront);
      const b = byId.get(p.buildingId!)!;
      expect(Math.max(b.roofM, b.roofTopM ?? 0)).toBeGreaterThanOrEqual(doc.meta.rules.towerM);
    }
  });

  it('never puts a ground-floor storefront on a footprint without street frontage', () => {
    const streets = (readPlaced('streets.json') as { items: { class?: string; widthM?: number; points: Pt[] }[] }).items;
    const classes = new Set(doc.meta.rules.frontageClasses);
    const cell = 64;
    const grid = new Map<string, { a: Pt; b: Pt; reach: number }[]>();
    for (const s of streets) {
      if (!s.class || !classes.has(s.class)) continue;
      const reach = (s.widthM ?? 8) / 2 + doc.meta.rules.frontageM;
      for (let i = 1; i < s.points.length; i++) {
        const a = s.points[i - 1]!;
        const b = s.points[i]!;
        const seg = { a, b, reach };
        for (let gx = Math.floor((Math.min(a[0], b[0]) - reach) / cell); gx <= Math.floor((Math.max(a[0], b[0]) + reach) / cell); gx++)
          for (let gz = Math.floor((Math.min(a[1], b[1]) - reach) / cell); gz <= Math.floor((Math.max(a[1], b[1]) + reach) / cell); gz++) {
            const k = `${gx},${gz}`;
            let list = grid.get(k);
            if (!list) grid.set(k, (list = []));
            list.push(seg);
          }
      }
    }
    const faces = (outline: Pt[]): boolean => {
      for (let i = 0; i < outline.length; i++) {
        const a = outline[i]!;
        const b = outline[(i + 1) % outline.length]!;
        const seen = new Set<{ a: Pt; b: Pt; reach: number }>();
        for (let gx = Math.floor(Math.min(a[0], b[0]) / cell); gx <= Math.floor(Math.max(a[0], b[0]) / cell); gx++)
          for (let gz = Math.floor(Math.min(a[1], b[1]) / cell); gz <= Math.floor(Math.max(a[1], b[1]) / cell); gz++)
            for (const st of grid.get(`${gx},${gz}`) ?? []) {
              if (seen.has(st)) continue;
              seen.add(st);
              if (segSegDist(a, b, st.a, st.b) <= st.reach + 0.01) return true;
            }
      }
      return false;
    };
    const ground = new Set(places.filter((p) => p.floor === 'ground').map((p) => p.buildingId!));
    expect(ground.size).toBeGreaterThan(1000);
    // Exact segment distances; the Python buffers each street with flat end caps, which only ever reaches less far.
    const outlines = (id: string) => [byId.get(id)!.outline, ...(byId.get(id)!.holes ?? [])];
    const without = [...ground, ...places.filter((p) => p.floor === 'upper').map((p) => p.buildingId!)].filter((id) => !outlines(id).some(faces));
    expect(without).toEqual([]);
    for (const p of places) if (!p.buildingId) expect(p.floor).toBe('unknown');
  });
});

describe('Miami places (#1342): no real business or brand name ships', () => {
  it('compares names the way parody.py does (fixed cases from the Python)', () => {
    const cases: [string, string, string][] = [
      ["Mangle's Tropical Café", 'mangle s tropical cafe', '9981d3b866c723db'],
      ['  Café Ñandú & Co. ', 'cafe nandu and co', '527fd9e1ed3a1b6d'],
      ['The Brooklyner', 'the brooklyner', 'faac81b84b08a99c'],
      ['Sand Dollar & Royal Palm', 'sand dollar and royal palm', '7f51a36f07836927'],
      ['Galería Heron', 'galeria heron', '66a5ecf1ed9f6778'],
      ['Ü-Bahn  #9', 'u bahn 9', 'dd74c86e7a6af878'],
      ["L'Atelier—Miami", 'l atelier miami', 'ede30715a91ac194'],
      ['ﬁsh Ｆａｃｅ', 'fish face', '8b548a674494420b'],
    ];
    for (const [s, n, h] of cases) {
      expect(normalise(s)).toBe(n);
      expect(nameHash(s)).toBe(h);
    }
    expect(probes('Sand Dollar & Royal Palm')).toEqual(PROBES_FROM_PYTHON);
  });

  it('has a real-name list to check against', () => {
    expect(hashes.size).toBeGreaterThan(10_000);
    for (const h of [...hashes].slice(0, 50)) expect(h).toMatch(/^[0-9a-f]{16}$/);
  });

  it('no game name, nor any run of words in one, is a real business or brand name (with or without "the")', () => {
    const bad = places.filter((p) => realHits(p.gameName).length).map((p) => `${p.gameName}: ${realHits(p.gameName).join(', ')}`);
    expect(bad).toEqual([]);
  });

  it('no string value in places.json is a real business or brand name', () => {
    const values: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === 'string') values.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(doc);
    expect(values.filter((s) => normalise(s).length >= 4 && hashes.has(nameHash(s)))).toEqual([]);
  });

  it('the shipped table (miami/places) carries no real name either', async () => {
    const spec = MIAMI_TABLES.find((s) => s.id === 'miami/places')!;
    const file = readMiamiTable(writeMiamiTable(spec.build(repo)));
    const inflate: Inflate = async (b) => new Uint8Array(inflateRawSync(b));
    const strings: string[] = [];
    for (const s of file.sections.filter((x) => x.column === STRINGS_COLUMN)) strings.push(...readStrings(await sectionData(file, s, inflate)));
    expect(strings.length).toBeGreaterThan(places.length / 2);
    const names = new Set(places.map((p) => p.gameName));
    const bad = strings.filter((s) => (names.has(s) ? realHits(s).length > 0 : normalise(s).length >= 4 && hashes.has(nameHash(s))));
    expect(bad).toEqual([]);
    expect(JSON.stringify(file.meta)).not.toMatch(/category|confidence|"id"/);
  });
});

function segSegDist(a: Pt, b: Pt, c: Pt, d: Pt): number {
  const cross = (o: Pt, p: Pt, q: Pt) => (p[0] - o[0]) * (q[1] - o[1]) - (p[1] - o[1]) * (q[0] - o[0]);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.min(segDist(a, c, d), segDist(b, c, d), segDist(c, a, b), segDist(d, a, b));
}

function segDist([px, pz]: Pt, [ax, az]: Pt, [bx, bz]: Pt): number {
  const dx = bx - ax;
  const dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

/** Distance from a point to a footprint's outline, 0 inside it. */
function ringGap(p: Pt, ring: Pt[]): number {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > p[1] !== zj > p[1] && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) inside = !inside;
  }
  if (inside) return 0;
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) best = Math.min(best, segDist(p, ring[i]!, ring[(i + 1) % ring.length]!));
  return best;
}
