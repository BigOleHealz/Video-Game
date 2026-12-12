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
import { loadBuildings, MIAMI_DATA_DIR, MIAMI_ORIGIN, type Pt } from './data';

interface Place {
  id: string;
  footprintId: string | null;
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
    frame: Record<string, unknown>;
    rules: { matchM: number; addressM: number; maxPerFootprint: number; towerM: number; frontageM: number; frontageClasses: string[]; licences: string[] };
    counts: {
      total: number;
      matched: number;
      unmatched: number;
      dropped: Record<string, number>;
      notStorefront: Record<string, number>;
      defaultedToService: Record<string, number>;
      perDistrict: Record<string, { places: number; matched: number; shipped: number }>;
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
const probes = (name: string): string[] => {
  const w = normalise(name).split(' ').filter(Boolean);
  return [w.join(' '), ...w, ...w.slice(1).map((b, i) => `${w[i]} ${b}`)].filter((p) => p.length >= 4);
};
const realHits = (name: string): string[] => probes(name).filter((p) => hashes.has(nameHash(p)));

describe('Miami places (#1342): the data', () => {
  it('names its source, release, licence and frame, in packet-local metres', () => {
    expect(doc.meta).toMatchObject({ source: 'Overture Maps Foundation places', release: '2026-11-18.0', licence: 'CDLA-Permissive-2.0', generator: 'tools/miami/py/places.py' });
    expect(doc.meta.licenceUrl).toMatch(/^https:\/\//);
    expect(doc.meta.frame).toMatchObject({ miamiOrigin: [...MIAMI_ORIGIN] });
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
    const keys = ['category', 'confidence', 'floor', 'footprintId', 'gameName', 'id', 'storefront', 'tile', 'x', 'z'];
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

  it('matches at least 85% of South Beach and Brickell/Downtown places to a footprint', () => {
    const d = doc.meta.counts.perDistrict;
    const rate = (...keys: string[]) => keys.reduce((s, k) => s + (d[k]?.matched ?? 0), 0) / keys.reduce((s, k) => s + (d[k]?.places ?? 0), 0);
    expect(rate('south-beach')).toBeGreaterThanOrEqual(0.85);
    expect(rate('brickell', 'downtown', 'brickell-downtown')).toBeGreaterThanOrEqual(0.85);
    for (const k of Object.keys(d)) expect(rate(k), k).toBeGreaterThan(0);
  });

  it('puts every matched place on a real footprint, at most 12 a footprint, near it, filed under its owner tile', () => {
    const per = new Map<string, number>();
    const originTile = [Math.floor(MIAMI_ORIGIN[0] / 256), Math.floor(MIAMI_ORIGIN[1] / 256)];
    for (const p of places) {
      if (!p.footprintId) continue;
      const b = byId.get(p.footprintId);
      expect(b, p.footprintId).toBeDefined();
      per.set(p.footprintId, (per.get(p.footprintId) ?? 0) + 1);
      const [cx, cz] = b!.cell as [number, number];
      expect(p.tile).toEqual([(cx >> 2) - originTile[0]!, (cz >> 2) - originTile[1]!]);
      const local = b!.outline.map(([x, z]) => [x - MIAMI_ORIGIN[0], z - MIAMI_ORIGIN[1]] as Pt);
      expect(ringGap([p.x, p.z], local), p.id).toBeLessThanOrEqual(doc.meta.rules.addressM + 0.01);
    }
    expect(Math.max(...per.values())).toBeLessThanOrEqual(doc.meta.rules.maxPerFootprint);
    expect(doc.meta.counts.dropped.overflow).toBeGreaterThan(0);
  });

  it('maps every place to one of the storefront types (only uncategorised places fall back to service)', () => {
    for (const p of places) expect(MIAMI_STOREFRONTS).toContain(p.storefront);
    for (const p of places) expect(MIAMI_PLACE_FLOORS).toContain(p.floor);
    expect(Object.keys(doc.meta.counts.defaultedToService)).toEqual(['(none)']);
    const kinds = new Set(places.map((p) => p.storefront));
    for (const k of ['cafe', 'restaurant', 'bar', 'club', 'bank', 'hotel-lobby', 'office', 'fashion', 'beach-shop']) expect(kinds).toContain(k);
  });

  it('puts only hotels and offices upstairs, and only in towers', () => {
    for (const p of places.filter((q) => q.floor === 'upper')) {
      expect(['hotel-lobby', 'office']).toContain(p.storefront);
      const b = byId.get(p.footprintId!)!;
      expect(Math.max(b.roofM, b.roofTopM ?? 0)).toBeGreaterThanOrEqual(doc.meta.rules.towerM);
    }
  });

  it('never puts a ground-floor storefront on a footprint without street frontage', () => {
    const streets = (JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'streets.json'), 'utf8')) as { items: { class?: string; widthM?: number; points: Pt[] }[] }).items;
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
      for (const v of outline) for (const s of grid.get(`${Math.floor(v[0] / cell)},${Math.floor(v[1] / cell)}`) ?? []) if (segDist(v, s.a, s.b) <= s.reach + 0.05) return true;
      // An outline edge can pass a street between its corners: sample the edges every 4 m.
      for (let i = 0; i < outline.length; i++) {
        const a = outline[i]!;
        const b = outline[(i + 1) % outline.length]!;
        const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4);
        for (let j = 1; j < n; j++) {
          const v: Pt = [a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n];
          for (const s of grid.get(`${Math.floor(v[0] / cell)},${Math.floor(v[1] / cell)}`) ?? []) if (segDist(v, s.a, s.b) <= s.reach + 0.05) return true;
        }
      }
      return false;
    };
    const ground = new Set(places.filter((p) => p.floor === 'ground').map((p) => p.footprintId!));
    expect(ground.size).toBeGreaterThan(1000);
    const without = [...ground].filter((id) => !faces(byId.get(id)!.outline));
    // The Python side buffers the street polygon (shapely), this samples the outline every 4 m: allow the odd
    // footprint whose only contact is a corner sliver between samples.
    expect(without.length / ground.size).toBeLessThan(0.002);
    for (const p of places) if (!p.footprintId) expect(p.floor).toBe('unknown');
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
    expect(probes('Sand Dollar & Royal Palm')).toEqual(['sand dollar and royal palm', 'sand', 'dollar', 'royal', 'palm', 'sand dollar', 'dollar and', 'and royal', 'royal palm']);
  });

  it('has a real-name list to check against', () => {
    expect(hashes.size).toBeGreaterThan(10_000);
    for (const h of [...hashes].slice(0, 50)) expect(h).toMatch(/^[0-9a-f]{16}$/);
  });

  it('no game name, nor any word or word pair in one, is a real business or brand name', () => {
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
