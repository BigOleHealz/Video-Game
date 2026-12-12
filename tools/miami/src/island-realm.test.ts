/**
 * #1336: the islands' land, streets, public realm, waterfront controls and planting density
 * (tools/miami/py/island_realm.py -> assets/miami/islands.json, island-streets.json, island-features.json,
 * island-landmarks.json, vegetation-density.json; all packet-local).
 *
 * The Python rebuild check runs only where python3 has the tool's packages (CI has none): `python3
 * tools/miami/py/island_realm.py --check` fails on a stale file or register block.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  loadIslandFeatures,
  loadIslandLandmarks,
  loadIslands,
  loadIslandStreets,
  loadVegetationDensity,
  MIAMI_DATA_DIR,
  MIAMI_ISLAND_IDS,
  MIAMI_ORIGIN,
  type MiamiIsland,
  type MiamiIslandStreet,
  type Pt,
} from './data';

const ROOT = join(MIAMI_DATA_DIR, '../..');
const PACKET = join(ROOT, 'docs/miami-recreation/data/islands');
const H2 = join(ROOT, 'docs/miami-recreation/handoff-2/islands');
const CUSP_SHA256 = 'e2616eef95dc0f9250d97ec32918fb8d166cf538070b8467a7fec3800accf96d';
/** The Miami sea in packet-local metres (frame.py SEA_LOCAL). */
const SEA = { x0: -8100, z0: -2200, x1: 860, z1: 3400 };
const FOOT = new Set(['footway', 'path', 'steps', 'cycleway', 'pedestrian', 'track', 'bridleway', 'corridor', 'sidewalk', 'crossing']);
const NEW_FILES = ['islands.json', 'island-streets.json', 'island-features.json', 'island-landmarks.json', 'vegetation-density.json'];

const islands = loadIslands();
const isl = new Map(islands.items.map((i) => [i.id, i]));
const island = (id: string): MiamiIsland => {
  const i = isl.get(id as MiamiIsland['id']);
  if (!i) throw new Error(`no island ${id}`);
  return i;
};
const streetsDoc = loadIslandStreets();
const features = loadIslandFeatures();
const landmarks = loadIslandLandmarks();
const veg = loadVegetationDensity();

interface Street {
  id: string;
  osm: string;
  class: string;
  name?: string;
  oneway?: string;
  widthM: number;
  widthSource?: string;
  clipped?: boolean;
  connectors: [number, number][];
  points: Pt[];
}
const streets = (JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'streets.json'), 'utf8')) as { items: Street[] }).items;
const streetById = new Map(streets.map((s) => [s.id, s]));
const islandOf = new Map<string, string>();
for (const it of streetsDoc.items) if (it.street) islandOf.set(it.street, it.island);
const local = ([x, z]: Pt): Pt => [x - MIAMI_ORIGIN[0], z - MIAMI_ORIGIN[1]];

function readGeo(path: string): { metadata?: { coordinate_frame?: Record<string, unknown> }; features: { id?: string; geometry: { type: string; coordinates: unknown }; properties: Record<string, unknown> }[] } {
  return JSON.parse(readFileSync(path, 'utf8'));
}
const boundaries = readGeo(join(PACKET, 'island-boundaries.geojson'));
const sourceRings = new Map(boundaries.features.map((f) => [f.id!, f.geometry.coordinates as Pt[][]]));

function shoelace(r: Pt[]): number {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j]![0] * r[i]![1] - r[i]![0] * r[j]![1];
  return s / 2;
}
function inside(ring: Pt[], [x, z]: Pt): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
const open = (r: Pt[]): Pt[] => (r.length > 1 && r[0]![0] === r.at(-1)![0] && r[0]![1] === r.at(-1)![1] ? r.slice(0, -1) : r);
const key = ([x, z]: Pt): string => `${x.toFixed(2)},${z.toFixed(2)}`;
const segDist = ([px, pz]: Pt, [ax, az]: Pt, [bx, bz]: Pt): number => {
  const dx = bx - ax;
  const dz = bz - az;
  const t = dx || dz ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz))) : 0;
  return Math.hypot(px - ax - t * dx, pz - az - t * dz);
};

/**
 * The narrowest water opening of a ring near a point: the closest pair of shore vertices within `radius` of it that are
 * far apart along the shore (a mouth, a cut), in metres.
 */
function mouthWidth(ring: Pt[], near: Pt, radius: number): number {
  const along: number[] = [0];
  for (let i = 1; i < ring.length; i++) along.push(along[i - 1]! + Math.hypot(ring[i]![0] - ring[i - 1]![0], ring[i]![1] - ring[i - 1]![1]));
  const total = along.at(-1)! + Math.hypot(ring[0]![0] - ring.at(-1)![0], ring[0]![1] - ring.at(-1)![1]);
  const idx = ring.map((p, i) => [p, i] as const).filter(([p]) => Math.hypot(p[0] - near[0], p[1] - near[1]) <= radius);
  let best = Infinity;
  for (const [a, i] of idx) {
    for (const [b, j] of idx) {
      if (j <= i) continue;
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const path = Math.min(along[j]! - along[i]!, total - (along[j]! - along[i]!));
      if (d > 2 && path > 4 * d && d < best) best = d;
    }
  }
  return best;
}

describe('#1336 frame', () => {
  it('every research GeoJSON the generator reads declares the packet frame, and the generator refuses one without it', () => {
    const files = [
      join(PACKET, 'island-boundaries.geojson'),
      join(PACKET, 'island-landmarks-waterfront.geojson'),
      join(PACKET, 'island-public-realm.geojson'),
      ...['venetian-islands/features.geojson', 'star-palm-hibiscus/features.geojson', 'watson-island/features-v2.geojson',
        'brickell-key/features-v2.geojson', 'dodge-island-portmiami/features.geojson', 'fisher-island/features.geojson',
        'virginia-key/features.geojson', 'key-biscayne/features.geojson'].map((f) => join(H2, f)),
    ];
    for (const f of files) {
      const fr = readGeo(f).metadata?.coordinate_frame;
      expect(fr?.utm_origin_easting_m, f).toBe(587042.3982486561);
      expect(fr?.utm_origin_northing_m, f).toBe(2851015.7623790684);
    }
    const py = readFileSync(join(ROOT, 'tools/miami/py/island_realm.py'), 'utf8');
    expect(py).toContain('frame.read_packet_collection(ISL / "island-boundaries.geojson")');
    expect(py).toContain('frame.read_packet_collection(H2 / rel)');
    expect(py).toContain('frame.read_packet_collection(ISL / "island-landmarks-waterfront.geojson")');
    expect(py).toContain('frame.read_packet_collection(ISL / "island-public-realm.geojson")');
  });

  it('every new file is packet-local (no recorded world origin for reframe.py to move)', () => {
    for (const f of NEW_FILES) {
      const doc = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, f), 'utf8')) as { meta: { frame: { coords: string } } };
      expect(doc.meta.frame.coords, f).toMatch(/^packet-local/);
      expect(JSON.stringify(doc.meta), f).not.toContain('miamiOrigin');
    }
  });
});

describe('#1336 islands.json', () => {
  it('has the 17 packet islands, each from its CUSP record, with the archive hash checked', () => {
    expect(islands.items.map((i) => i.id).sort()).toEqual([...MIAMI_ISLAND_IDS].sort());
    expect(islands.meta.sourceArchiveSha256).toBe(CUSP_SHA256);
    expect((boundaries as unknown as { metadata: { source_archive_sha256: string } }).metadata.source_archive_sha256).toBe(CUSP_SHA256);
    for (const f of boundaries.features) {
      const i = island(f.id!);
      expect(i.sourceShpRecord).toBe(f.properties.source_shp_record);
      expect(i.sourceRings.map((r) => r[0])).toEqual((f.geometry.coordinates as Pt[][]).map(() => i.sourceShpRecord));
    }
  });

  it('keeps every hole and every vertex of the source rings (nothing simplified), wound like every Miami file', () => {
    for (const i of islands.items) {
      const src = sourceRings.get(i.id)!;
      expect(i.holes.length, i.id).toBe(src.length - 1);
      expect(shoelace(i.outline), i.id).toBeLessThan(0);
      for (const h of i.holes) expect(shoelace(h), i.id).toBeGreaterThan(0);
      const rings = [i.outline, ...i.holes];
      for (let k = 0; k < src.length; k++) {
        const s = open(src[k]!);
        expect(rings[k]!.length, `${i.id} ring ${k}`).toBe(s.length);
        const ours = new Set(rings[k]!.map(key));
        let miss = 0;
        for (const p of s) if (!ours.has(key([Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]))) miss++;
        expect(miss, `${i.id} ring ${k}`).toBe(0);
      }
    }
  });

  it('keeps the cuts and marina mouths open: each opening within 1 m of the source, both Fisher marina mouths included', () => {
    const at = (id: string): Pt => landmarks.items.find((l) => l.id === id)!.site;
    const cases: [string, Pt, number][] = [
      ['fisher-island', at('fisher-main-marina'), 260],
      ['fisher-island', at('fisher-mansion-marina'), 260],
      ['virginia-key', at('virginia-marine-stadium'), 260],
      ['key-biscayne', at('key-crandon-marina'), 260],
      ['key-biscayne', at('key-no-name-harbor'), 260],
    ];
    for (const [id, near, radius] of cases) {
      const ours = mouthWidth(island(id).outline, near, radius);
      const src = mouthWidth(open(sourceRings.get(id)![0]!), near, radius);
      expect(Number.isFinite(src), `${id} has an opening near ${near}`).toBe(true);
      expect(Math.abs(ours - src), `${id} opening near ${near}`).toBeLessThan(1);
    }
  });

  it('carries the packet DEM summary and the sea position (Key Biscayne beyond, Virginia Key across the wall)', () => {
    const csv = readFileSync(join(PACKET, 'island-terrain-summary.csv'), 'utf8').trim().split('\n');
    const head = csv[0]!.split(',');
    for (const line of csv.slice(1)) {
      const r = Object.fromEntries(line.split(',').map((v, k) => [head[k], v]));
      const g = island(r.island_id!).groundNavd88;
      expect([g.p05, g.p50, g.p95, g.p99]).toEqual([+r.p05_m_navd88!, +r.p50_m_navd88!, +r.p95_m_navd88!, +r.p99_m_navd88!]);
    }
    expect(island('key-biscayne').beyondSea).toBe(true);
    expect(island('virginia-key').beyondSea).toBe('partial');
    // A partial island is also cut at the wall, with a boolean flag per piece that adds up to the island.
    for (const i of islands.items.filter((x) => x.beyondSea === 'partial')) {
      const parts = i.seaParts!;
      expect(new Set(parts.map((q) => q.beyondSea)), i.id).toEqual(new Set([false, true]));
      expect(Math.abs(parts.reduce((s, q) => s + q.areaM2, 0) - i.areaM2), i.id).toBeLessThan(5);
      for (const q of parts) {
        const inSea = q.outline.every(([x, z]) => x >= SEA.x0 - 0.01 && x <= SEA.x1 + 0.01 && z >= SEA.z0 - 0.01 && z <= SEA.z1 + 0.01);
        expect(inSea, `${i.id} piece`).toBe(!q.beyondSea);
      }
    }
    for (const i of islands.items.filter((x) => x.beyondSea !== 'partial')) expect(i.seaParts, i.id).toBeUndefined();
    for (const i of islands.items) {
      const inSea = i.outline.every(([x, z]) => x >= SEA.x0 && x <= SEA.x1 && z >= SEA.z0 && z <= SEA.z1);
      if (i.beyondSea === false) expect(inSea, i.id).toBe(true);
      else expect(inSea, i.id).toBe(false);
    }
  });

  it('marks island access: Fisher ferry-only, Monument by boat, every other island by bridge', () => {
    for (const i of islands.items) {
      const want = i.id === 'fisher-island' ? 'ferry-only' : i.id === 'monument-island' ? 'boat-only' : 'bridge';
      expect(i.access, i.id).toBe(want);
    }
  });
});

describe('#1336 island streets', () => {
  const added = streetsDoc.items.filter((i) => i.points);

  it('names only streets.json segments or OSM ways, each filed under a packet island', () => {
    const ids = new Set<string>(MIAMI_ISLAND_IDS);
    for (const it of streetsDoc.items) {
      expect(ids.has(it.island), JSON.stringify(it).slice(0, 80)).toBe(true);
      if (it.street) expect(streetById.has(it.street), it.street).toBe(true);
      else expect(it.osm, it.id).toMatch(/^w\d+$/);
    }
    const natives = added.filter((i) => i.source === 'osm-extract-2026-12-10');
    expect(natives.length).toBeGreaterThan(1500);
    for (const n of natives) expect(n.id).toBe(`osm-${n.osm}`);
    for (const c of added.filter((i) => i.source !== 'osm-extract-2026-12-10')) {
      expect(c.source, c.id).toBe('overture-2026-11-18.0');
      expect(c.beyondSea, c.id).toBe(true);
      // A continuation is the part of a clipped island street past the sea wall: every vertex is on or beyond it.
      expect(c.points!.every(([x, z]) => x <= SEA.x0 + 0.05 || x >= SEA.x1 - 0.05 || z <= SEA.z0 + 0.05 || z >= SEA.z1 - 0.05), c.id).toBe(true);
    }
  });

  it('takes widths from OSM only: width tag, lanes x 3.3 m, or the class default, and every street says which', () => {
    const ok = new Set(['osm-width', 'osm-lanes', 'class-default']);
    const defaults = (JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'streets.json'), 'utf8')) as {
      meta: { classDefaultsM: Record<string, { twoWay: number; oneWay: number }> };
    }).meta.classDefaultsM;
    const classDefault = (cls: string, oneway: boolean): number => {
      const d = cls.endsWith('_link') ? defaults['*_link']! : (defaults[cls] ?? defaults.unknown!);
      return oneway ? d.oneWay : d.twoWay;
    };
    for (const it of streetsDoc.items) {
      expect(ok.has(it.widthSource!), it.street ?? it.id).toBe(true);
      if (it.street) {
        const s = streetById.get(it.street)!;
        expect(it.widthSource, it.street).toBe(s.widthSource ?? 'class-default');
        continue;
      }
      if (it.widthSource === 'osm-lanes') expect(it.widthM, it.id).toBeCloseTo(it.lanes! * 3.3, 5);
      else if (it.widthSource === 'class-default') expect(it.widthM, it.id).toBe(classDefault(it.class!, !!it.oneway));
    }
    expect(JSON.stringify(streetsDoc.items)).not.toMatch(/county|pavement|edge_of/i);
  });

  it('carries OSM access: Fisher Island Drive and Star Island Drive are private', () => {
    const named = (name: string): MiamiIslandStreet[] =>
      streetsDoc.items.filter((i) => (i.street ? streetById.get(i.street)!.name : i.name) === name);
    for (const name of ['Fisher Island Drive', 'Star Island Drive']) {
      const s = named(name);
      expect(s.length, name).toBeGreaterThan(0);
      expect(s.every((i) => i.access === 'private'), name).toBe(true);
    }
    for (const it of streetsDoc.items) if (it.access) expect(['private', 'destination', 'customers', 'no']).toContain(it.access);
  });

  // The drivable graph of streets.json: segments meet at shared Overture connectors.
  const drive = streets.filter((s) => !FOOT.has(s.class));
  const at = new Map<number, Street[]>();
  for (const s of drive) for (const [c] of s.connectors) (at.get(c) ?? at.set(c, []).get(c)!).push(s);
  const pointAt = (s: Street, f: number): Pt => {
    const len: number[] = [0];
    for (let i = 1; i < s.points.length; i++) len.push(len[i - 1]! + Math.hypot(s.points[i]![0] - s.points[i - 1]![0], s.points[i]![1] - s.points[i - 1]![1]));
    const want = f * len.at(-1)!;
    let i = 1;
    while (i < len.length - 1 && len[i]! < want) i++;
    const t = (want - len[i - 1]!) / (len[i]! - len[i - 1]! || 1);
    const a = s.points[i - 1]!;
    const b = s.points[i]!;
    return local([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
  };
  /** Connectors where a street of island `a` meets a street of island (or 'other') `b`, as packet-local points. */
  const meets = (a: string, b: string): Pt[] => {
    const out: Pt[] = [];
    for (const [, list] of at) {
      const sa = list.filter((s) => islandOf.get(s.id) === a);
      const sb = list.filter((s) => (b === 'other' ? islandOf.get(s.id) !== a : islandOf.get(s.id) === b));
      if (sa.length && sb.length) {
        const s = sa[0]!;
        const c = s.connectors.find(([ci]) => at.get(ci) === list)!;
        out.push(pointAt(s, c[1]));
      }
    }
    return out;
  };
  const componentOf = (ids: Set<string>): Map<string, number> => {
    const comp = new Map<string, number>();
    let n = 0;
    for (const s of drive) {
      if (!ids.has(islandOf.get(s.id) ?? '') || comp.has(s.id)) continue;
      const stack = [s];
      comp.set(s.id, n);
      while (stack.length) {
        const cur = stack.pop()!;
        for (const [c] of cur.connectors) {
          for (const nb of at.get(c) ?? []) {
            if (!comp.has(nb.id) && ids.has(islandOf.get(nb.id) ?? '')) {
              comp.set(nb.id, n);
              stack.push(nb);
            }
          }
        }
      }
      n++;
    }
    return comp;
  };

  it('connectivity: MacArthur joins Palm, and Palm joins Hibiscus, entering Hibiscus from the south', () => {
    expect(meets('palm-island', 'watson-causeway').length).toBeGreaterThan(0);
    const ph = meets('hibiscus-island', 'palm-island');
    expect(ph.length).toBeGreaterThan(0);
    const z = island('hibiscus-island').outline.map((p) => p[1]);
    const mid = (Math.min(...z) + Math.max(...z)) / 2;
    for (const p of ph) expect(p[1], 'the Palm-Hibiscus junction is on Hibiscus south half (z grows south)').toBeGreaterThan(mid);
    expect(meets('hibiscus-island', 'other').every((p) => ph.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 1))).toBe(true);
  });

  it('connectivity: Star is reached only by its own bridge from the MacArthur, never from Palm or Hibiscus', () => {
    expect(meets('star-island', 'watson-causeway').length).toBeGreaterThan(0);
    expect(meets('star-island', 'palm-island')).toEqual([]);
    expect(meets('star-island', 'hibiscus-island')).toEqual([]);
    const others = meets('star-island', 'other');
    const mac = meets('star-island', 'watson-causeway');
    expect(others.length).toBe(mac.length);
  });

  it('connectivity: Fisher Island has no road link (the ferry gap to Terminal Island stays open water)', () => {
    expect(meets('fisher-island', 'other')).toEqual([]);
    const comp = componentOf(new Set(['fisher-island']));
    expect(new Set(comp.values()).size).toBe(1);
    const fisher = island('fisher-island').outline;
    const terminal = island('terminal-island').outline;
    for (const s of streets) {
      const pts = s.points.map(local);
      const onF = pts.some((p) => inside(fisher, p));
      const onT = pts.some((p) => inside(terminal, p));
      expect(onF && onT, `${s.id} spans Fisher and Terminal Island`).toBe(false);
    }
    for (const it of added) expect(it.island === 'fisher-island' || it.island === 'terminal-island', it.id).toBe(false);
  });

  it('connectivity: every other island in the sea reaches the mainland network by road', () => {
    // From the biggest drivable component (the mainland and Miami Beach), every island with streets is reached.
    const comp = new Map<string, number>();
    let n = 0;
    const sizes: number[] = [];
    for (const s of drive) {
      if (comp.has(s.id)) continue;
      const stack = [s];
      comp.set(s.id, n);
      let size = 0;
      while (stack.length) {
        const cur = stack.pop()!;
        size++;
        for (const [c] of cur.connectors) for (const nb of at.get(c) ?? []) if (!comp.has(nb.id)) { comp.set(nb.id, n); stack.push(nb); }
      }
      sizes.push(size);
      n++;
    }
    const main = sizes.indexOf(Math.max(...sizes));
    // (Virginia Key and Key Biscayne run past the sea wall: their test below joins the ways beyond it.)
    for (const i of islands.items) {
      const mine = drive.filter((s) => islandOf.get(s.id) === i.id);
      if (i.id === 'fisher-island' || i.beyondSea !== false || !mine.length) continue;
      const share = mine.filter((s) => comp.get(s.id) === main).length / mine.length;
      expect(share, i.id).toBeGreaterThan(0.97);
    }
  });

  it('the ways south of the sea join up: Key Biscayne and southern Virginia Key reach the clipped Rickenbacker', () => {
    const drv = added.filter((i) => !FOOT.has(i.class!));
    const parent = drv.map((_, k) => k);
    const find = (a: number): number => (parent[a] === a ? a : (parent[a] = find(parent[a]!)));
    for (let a = 0; a < drv.length; a++) {
      for (const end of [drv[a]!.points![0]!, drv[a]!.points!.at(-1)!]) {
        for (let b = 0; b < drv.length; b++) {
          if (a === b) continue;
          const p = drv[b]!.points!;
          for (let k = 1; k < p.length; k++) if (segDist(end, p[k - 1]!, p[k]!) <= 0.5) { parent[find(a)] = find(b); break; }
        }
      }
    }
    const kb = drv.map((d, k) => [d, k] as const).filter(([d]) => d.island === 'key-biscayne');
    const sizes = new Map<number, number>();
    for (const [, k] of kb) sizes.set(find(k), (sizes.get(find(k)) ?? 0) + 1);
    const big = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0]![0];
    expect(sizes.get(big)! / kb.length).toBeGreaterThan(0.99);
    // That component runs to the sea wall, where streets.json's clipped Rickenbacker Causeway ends.
    const wallEnds = streets.filter((s) => s.clipped && s.name === 'Rickenbacker Causeway').flatMap((s) => [s.points[0]!, s.points.at(-1)!].map(local)).filter((p) => Math.abs(p[1] - SEA.z1) < 0.01);
    expect(wallEnds.length).toBeGreaterThan(0);
    const reaches = drv.some((d, k) => find(k) === big && wallEnds.some((e) => d.points!.some((p, j) => j > 0 && segDist(e, d.points![j - 1]!, p) <= 1)));
    expect(reaches).toBe(true);
  });
});

describe('#1336 public realm, controls and vegetation', () => {
  it('ships OSM public realm only (no county marina points, parks or paths)', () => {
    const kinds = new Set(['park', 'golf_course', 'garden', 'theme_park', 'marina', 'pier', 'dock', 'breakwater', 'groyne', 'ferry_terminal', 'beach', 'boatyard', 'grass', 'pitch', 'recreation_ground', 'playground', 'stadium', 'protected_area']);
    const landuse = new Set((JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'landuse.json'), 'utf8')) as { items: { id: string }[] }).items.map((i) => i.id));
    for (const f of features.items) {
      expect(f.osm, f.id).toMatch(/^[wnr]\d+$/);
      expect(kinds.has(f.kind), f.kind).toBe(true);
      if (f.landuse) for (const id of f.landuse) expect(landuse.has(id), id).toBe(true);
      else expect(f.point ?? f.points ?? f.outline ?? f.parts ?? f.lines, f.id).toBeTruthy();
    }
    // One record per OSM element and kind; a landuse.json reference names pieces of that same element and class.
    const lu = new Map((JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'landuse.json'), 'utf8')) as { items: { id: string; osm: string; class: string }[] }).items.map((i) => [i.id, i]));
    expect(new Set(features.items.map((f) => f.id)).size).toBe(features.items.length);
    for (const f of features.items) {
      for (const id of f.landuse ?? []) {
        expect(lu.get(id)!.osm, f.id).toBe(f.osm);
        expect(lu.get(id)!.class, f.id).toBe(f.kind);
      }
    }
    expect(features.items.find((f) => f.id === 'golf_course-r1625893')?.landuse?.length).toBe(2);
    // Past the sea wall (no landuse.json there) the parks come with their own geometry.
    for (const name of ['Crandon Park', 'Bill Baggs Cape Florida State Park', 'Crandon Park Golf Course', 'Historic Virginia Key Beach Park']) {
      const f = features.items.find((x) => x.name === name);
      expect(f, name).toBeTruthy();
      expect(f!.source, name).toBe('overture-2026-11-18.0');
      expect(f!.outline ?? f!.parts, name).toBeTruthy();
    }
    const text = NEW_FILES.map((n) => readFileSync(join(MIAMI_DATA_DIR, n), 'utf8')).join('\n');
    expect(text).not.toMatch(/marinas-\d+|parks-\d+|paths-\d+|source_objectid|wet_slips|Marina_gdb|MunicipalParkBoundary|PavedPath/);
    expect(features.items.some((f) => f.kind === 'golf_course' && f.island === 'fisher-island')).toBe(true);
    expect(features.items.some((f) => f.kind === 'ferry_terminal' && f.island === 'fisher-island')).toBe(true);
  });

  it('ships the 34 waterfront and landmark controls with their stated uncertainty and sea position', () => {
    const csv = readFileSync(join(PACKET, 'island-landmark-index.csv'), 'utf8').trim().split('\n').slice(1);
    expect(landmarks.items.map((l) => l.id)).toEqual(csv.map((l) => l.split(',')[0]));
    const lm = (id: string) => landmarks.items.find((l) => l.id === id)!;
    expect(lm('venetian-toll').positionUncertaintyM).toBe(35);
    for (const id of ['cape-florida-light', 'key-crandon-marina', 'key-crandon-tennis', 'key-crandon-golf', 'key-no-name-harbor', 'virginia-marine-stadium'])
      expect(lm(id).beyondSea, id).toBe(true);
    for (const l of landmarks.items) {
      expect(['noaa-ortho-2023', 'usda-naip', 'osm', 'published', 'lidar-2021']).toContain(l.source);
      if (l.source === 'noaa-ortho-2023') expect(l.imageryYear).toBe(2023);
      for (const u of l.sourceUrls) expect(u).not.toMatch(/arcgis\.com|gisweb\.miamidade/i);
      expect(l.notes).not.toMatch(/county/i);
    }
    // Two height controls, never merged.
    expect([lm('cape-florida-light').heightPublishedM, lm('cape-florida-light').heightLidarM]).toEqual([28.96, 30.833]);
    expect(lm('flagler-memorial').heightPublishedM).toBe(29.57);
    expect(lm('flagler-memorial').heightLidarM).toBeUndefined();
    // Flagler's packet site was a county footprint centre: re-sited on the OSM footprint, within its uncertainty.
    expect(lm('flagler-memorial').source).toBe('osm');
    expect(lm('flagler-memorial').siteShiftM!).toBeLessThan(lm('flagler-memorial').positionUncertaintyM);
    // Belle Isle's control cited the county park layer: re-sited inside OSM's Belle Isle Park.
    expect(lm('belle-park-reference').source).toBe('osm');
    expect(features.items.find((f) => f.osm === lm('belle-park-reference').osm)?.name).toBe('Belle Isle Park');
  });

  it('ships vegetation as a 0..1 density per world 64 m cell and trees only as a count per cell', () => {
    expect(veg.items.length).toBeGreaterThan(1000);
    for (const c of veg.items) {
      const [wx, wz] = [c.center[0] + MIAMI_ORIGIN[0], c.center[1] + MIAMI_ORIGIN[1]];
      expect(((wx % 64) + 64) % 64, 'centre of a world cell').toBeCloseTo(32, 5);
      expect(((wz % 64) + 64) % 64, 'centre of a world cell').toBeCloseTo(32, 5);
      if (c.density !== undefined) {
        expect(c.density).toBeGreaterThanOrEqual(0);
        expect(c.density).toBeLessThanOrEqual(1);
      }
      expect(Object.keys(c).every((k) => ['center', 'island', 'density', 'pixels', 'inventoryTrees'].includes(k)), JSON.stringify(c)).toBe(true);
    }
    const realm = readGeo(join(PACKET, 'island-public-realm.geojson'));
    const trees = realm.features.filter((f) => f.properties.kind === 'trees').length;
    expect(veg.items.reduce((s, c) => s + (c.inventoryTrees ?? 0), 0)).toBe(trees);
    const text = readFileSync(join(MIAMI_DATA_DIR, 'vegetation-density.json'), 'utf8');
    expect(text).not.toMatch(/scientific|species"|dbh|Thrinax|"point"|inventory_date/i);
  });

  it('the register carries the placement diff for every island before any island build starts', () => {
    const reg = readFileSync(join(ROOT, 'docs/miami/approximations.md'), 'utf8');
    const block = reg.slice(reg.indexOf('<!-- island_realm.py: begin'), reg.indexOf('<!-- island_realm.py: end -->'));
    expect(block).toContain('Placement diff');
    for (const id of MIAMI_ISLAND_IDS) expect(block, id).toContain(`| ${id} |`);
    expect(block).not.toContain('**differs**');
  });

  it('python3 island_realm.py --check (skipped where the tool packages are missing)', () => {
    const probe = spawnSync('python3', ['-c', 'import shapely, rasterio, pyarrow'], { encoding: 'utf8' });
    if (probe.status !== 0) return;
    const r = spawnSync('python3', ['island_realm.py', '--check'], { cwd: join(ROOT, 'tools/miami/py'), encoding: 'utf8', timeout: 120_000 });
    expect(r.status, r.stderr + r.stdout).toBe(0);
  }, 150_000);
});
