/**
 * #1337: building footprints traced from the NOAA 2021 LiDAR where OpenStreetMap has none, on the islands inside the
 * Miami sea (tools/miami/py/lidar_trace.py -> `footprintSource: 'lidar-trace'` records in assets/miami/buildings.json).
 *
 * The full re-trace (`python3 tools/miami/py/lidar_trace.py --check`, byte-identical output from the cached tiles) runs
 * only where python3 has the tool's packages and lidar.py's tile cache is present (~4 min; CI has neither). The rest
 * reads the committed data.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { decodeBlockout } from '../../../packages/shared/src/world/miami/blockout';
import {
  loadBuildings,
  loadBuildingsBeyond,
  loadIslands,
  MIAMI_DATA_DIR,
  MIAMI_ORIGIN,
  type MiamiBuilding,
  type MiamiLidarTraceMeta,
  type Pt,
} from './data';

const ROOT = join(MIAMI_DATA_DIR, '../..');
const PACKET = join(ROOT, 'docs/miami-recreation/data/islands');
/** The Miami sea in packet-local metres (frame.py SEA_LOCAL). */
const SEA = { x0: -8100, z0: -2200, x1: 860, z1: 3400 };
/** assets/miami/buildings.json before #1337 (bytes, main at 4733a84): the ticket caps its growth at 0.5 MB. */
const SIZE_BEFORE = 3_923_396;

const buildings = loadBuildings();
const beyond = loadBuildingsBeyond();
const traces = buildings.items.filter((b) => b.footprintSource === 'lidar-trace');
const osm = buildings.items.filter((b) => b.footprintSource !== 'lidar-trace');
const meta = (buildings.meta as { lidarTraces: MiamiLidarTraceMeta }).lidarTraces;
const inSea = loadIslands().items.filter((i) => i.beyondSea !== true).map((i) => i.id as string);

const local = ([x, z]: Pt): Pt => [x - MIAMI_ORIGIN[0], z - MIAMI_ORIGIN[1]];
const signedArea = (ring: Pt[]): number =>
  ring.reduce((s, [x0, z0], i) => {
    const [x1, z1] = ring[(i + 1) % ring.length]!;
    return s + (x0 * z1 - x1 * z0);
  }, 0) / 2;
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
function insideRing(ring: Pt[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
const insideBuilding = (b: MiamiBuilding, x: number, z: number): boolean =>
  insideRing(b.outline, x, z) && !(b.holes ?? []).some((h) => insideRing(h, x, z));
const bbox = (ring: Pt[]): [number, number, number, number] => {
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const [x, z] of ring) {
    x0 = Math.min(x0, x);
    z0 = Math.min(z0, z);
    x1 = Math.max(x1, x);
    z1 = Math.max(z1, z);
  }
  return [x0, z0, x1, z1];
};

/** Vertices of `polys` hashed on a 0.1 m grid: a polygon shares a vertex with a ring when one lies within `tol`. */
function vertexIndex(polys: Pt[][]): Map<string, [number, number, number][]> {
  const grid = new Map<string, [number, number, number][]>();
  polys.forEach((ring, k) => {
    for (const [x, z] of ring) {
      const key = `${Math.round(x * 10)},${Math.round(z * 10)}`;
      const list = grid.get(key);
      if (list) list.push([k, x, z]);
      else grid.set(key, [[k, x, z]]);
    }
  });
  return grid;
}
/** The most vertices `ring` shares (within `tol` metres) with any one polygon of the index. */
function mostShared(ring: Pt[], grid: Map<string, [number, number, number][]>, tol = 0.05): number {
  const per = new Map<number, number>();
  for (const [x, z] of ring) {
    const seen = new Set<number>();
    const gx = Math.round(x * 10);
    const gz = Math.round(z * 10);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (const [k, cx, cz] of grid.get(`${gx + dx},${gz + dz}`) ?? []) {
          if (!seen.has(k) && Math.hypot(cx - x, cz - z) <= tol) {
            seen.add(k);
            per.set(k, (per.get(k) ?? 0) + 1);
          }
        }
      }
    }
  }
  return Math.max(0, ...per.values());
}

const py = spawnSync('python3', ['-c', 'import shapely, numpy, rasterio, laspy'], { encoding: 'utf8' });
const tileCache = join(ROOT, 'tools/miami/.cache/lidar/full');
const runPy = (args: string[], input?: string) => spawnSync('python3', args, { cwd: ROOT, encoding: 'utf8', input });

describe('LiDAR-traced footprints: records (#1337 AC2, AC10)', () => {
  it('traces the islands inside the Miami sea only, several hundred footprints', () => {
    expect(traces.length).toBeGreaterThan(400);
    expect(new Set(traces.map((b) => b.island))).toEqual(new Set(inSea.filter((i) => meta.islands[i]!.traced > 0)));
    expect(Object.keys(meta.islands).sort()).toEqual([...inSea].sort());
    expect(inSea).not.toContain('key-biscayne');
    for (const b of beyond.items) expect(b.footprintSource, b.id).toBe('osm');
  });

  it('gives every trace the record fields: id, osm null, source, island, outline, measured 2021 roof, ground, area, points', () => {
    for (const b of traces) {
      const m = b.id.match(/^ot-lt-([a-z-]+)-(\d+)$/);
      expect(m, b.id).not.toBeNull();
      expect(m![1], b.id).toBe(b.island);
      expect(b.osm, b.id).toBeNull();
      expect(b.district, b.id).toBe(b.island === 'brickell-key' ? 'brickell' : 'outer');
      expect(inSea, b.id).toContain(b.island);
      expect(b.outline.length, b.id).toBeGreaterThanOrEqual(3);
      expect(signedArea(b.outline), b.id).toBeLessThan(0); // outer rings wind like the OSM records
      const [cx, cz] = local(centroid(b.outline));
      expect(cx > SEA.x0 && cx < SEA.x1 && cz > SEA.z0 && cz < SEA.z1, b.id).toBe(true);
      for (const [x, z] of [...b.outline, ...(b.holes ?? []).flat()]) {
        expect(Math.abs(x * 10 - Math.round(x * 10)), b.id).toBeLessThan(1e-6); // 0.1 m: a 1 m raster's precision
        expect(Math.abs(z * 10 - Math.round(z * 10)), b.id).toBeLessThan(1e-6);
      }
      expect(b.roofSource, b.id).toBe('lidar-2021');
      expect(b.roofConfidence, b.id).toBe('measured');
      expect(b.roofM, b.id).toBeGreaterThanOrEqual(2.5);
      expect(b.roofM, b.id).toBeLessThan(150);
      expect(typeof b.groundNavd88, b.id).toBe('number');
      expect(b.groundNavd88, b.id).not.toBe(0);
      const area = -signedArea(b.outline) - (b.holes ?? []).reduce((s, h) => s + Math.abs(signedArea(h)), 0);
      expect(b.traceAreaM2, b.id).toBeGreaterThanOrEqual(20);
      expect(Math.abs(b.traceAreaM2! - area), b.id).toBeLessThanOrEqual(1);
      expect(Number.isInteger(b.traceClass6Points) && b.traceClass6Points! > 0, b.id).toBe(true);
      expect(b.owner, b.id).toBeDefined();
      expect(b.cell, b.id).toBeDefined();
      expect(b.lidarFlags, b.id).toBeUndefined();
      expect(b.landmark, b.id).toBeUndefined();
    }
    for (const b of osm) {
      expect(b.footprintSource, b.id).toBe('osm');
      expect(b.osm, b.id).toMatch(/^[wr]\d+$/);
    }
  });

  it('numbers each island 1..n in centroid order (north to south, then west to east), after the OSM records', () => {
    const first = buildings.items.findIndex((b) => b.footprintSource === 'lidar-trace');
    expect(buildings.items.slice(first).every((b) => b.footprintSource === 'lidar-trace')).toBe(true);
    const by = new Map<string, MiamiBuilding[]>();
    for (const b of traces) by.set(b.island!, [...(by.get(b.island!) ?? []), b]);
    for (const [isl, bs] of by) {
      expect(bs.map((b) => b.id), isl).toEqual(bs.map((_, i) => `ot-lt-${isl}-${i + 1}`));
      for (let i = 1; i < bs.length; i++) {
        const [, za] = centroid(bs[i - 1]!.outline);
        const [, zb] = centroid(bs[i]!.outline);
        expect(zb, bs[i]!.id).toBeGreaterThanOrEqual(za - 0.1); // ordered before rounding to 0.1 m
      }
    }
  });

  it('stays out of the blockout and the places table (no game change until the island build tickets place them)', () => {
    const ids = new Set(decodeBlockout(MIAMI_BLOCKOUT_DATA).ids);
    for (const b of traces) expect(ids.has(b.id), b.id).toBe(false);
    const places = readFileSync(join(MIAMI_DATA_DIR, 'places.json'), 'utf8');
    expect(places).not.toMatch(/"buildingId":"ot-lt-/);
  });

  it('grows buildings.json by under 0.5 MB', () => {
    expect(statSync(join(MIAMI_DATA_DIR, 'buildings.json')).size - SIZE_BEFORE).toBeLessThan(500_000);
  });
});

describe('LiDAR-traced footprints: coverage (#1337 AC3)', () => {
  it('covers at least 90% of every island’s 2021 class-6 roof area with OSM footprints and traces', () => {
    const counted = new Map<string, number>();
    for (const b of traces) counted.set(b.island!, (counted.get(b.island!) ?? 0) + 1);
    for (const [isl, s] of Object.entries(meta.islands)) {
      expect(s.traced, isl).toBe(counted.get(isl) ?? 0);
      expect(s.osm, isl).toBe(osm.filter((b) => b.island === isl).length);
      expect(s.tracedAreaM2, isl).toBe(traces.filter((b) => b.island === isl).reduce((n, b) => n + b.traceAreaM2!, 0));
      if (s.roofAreaM2 === 0) {
        expect(isl).toBe('monument-island'); // the Flagler Memorial's base: no 2021 class-6 roof
        continue;
      }
      expect(s.coverage, isl).not.toBeNull();
      expect(s.coverage!, isl).toBeGreaterThanOrEqual(0.9);
      expect(s.coverage!, isl).toBeGreaterThanOrEqual(s.coverageOsm!);
    }
    // the islands #1335 handed over below 90% are traced up
    for (const isl of ['fisher-island', 'portmiami', 'brickell-key', 'virginia-key', 'watson-causeway', 'belle-isle']) {
      expect(meta.islands[isl]!.coverageOsm!, isl).toBeLessThan(0.9);
      expect(meta.islands[isl]!.traced, isl).toBeGreaterThan(10);
    }
  });

  it('records the method in meta and the per-island block in the register', () => {
    expect(meta.source).toMatch(/NOAA OCM dataset 10338.*InPort 76028.*CC0 1\.0/);
    expect(meta.method).toMatchObject({ cellM: 1, minAboveGroundM: 2.5, footprintBufferM: 1, minAreaM2: 20, douglasPeuckerM: 0.5, squareDeg: 10, maxShippedOverlap: 0.1 });
    const register = readFileSync(join(ROOT, 'docs/miami/approximations.md'), 'utf8');
    const block = register.split('<!-- lidar_trace.py: begin')[1]?.split('<!-- lidar_trace.py: end -->')[0] ?? '';
    expect(block).toMatch(/### LiDAR-traced footprints/);
    for (const isl of inSea) expect(block, isl).toMatch(new RegExp(`^\\| ${isl} \\| \\d+ \\| \\d+ \\|`, 'm'));
    expect(block).toMatch(/Merged neighbours/);
    expect(block).toMatch(/Roofs under trees/);
    expect(block).toMatch(/2021 state/);
    expect(block).toMatch(/Key Biscayne and southern Virginia Key/);
    expect(block).toMatch(/#### Fisher Island massing/);
    expect(block).toMatch(/Mandarin Oriental/);
  });
});

describe('LiDAR-traced footprints: no county geometry, no doubles (#1337 AC4, AC6)', () => {
  const county = JSON.parse(readFileSync(join(PACKET, 'island-buildings.geojson'), 'utf8')) as {
    features: { geometry: { type: string; coordinates: unknown } }[];
  };
  const rings: Pt[][] = [];
  for (const f of county.features) {
    const polys = (f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [f.geometry.coordinates]) as Pt[][][];
    for (const p of polys) for (const r of p) rings.push(r);
  }
  const grid = vertexIndex(rings);

  it('shares no 3 vertices (within 0.05 m) of any trace with a county polygon', () => {
    expect(rings.length).toBeGreaterThan(5000);
    // the check itself: a ring copied from the county layer is caught
    expect(mostShared(rings[100]!.slice(0, 4), grid)).toBeGreaterThanOrEqual(3);
    let worst = 0;
    for (const b of traces) {
      for (const ring of [b.outline, ...(b.holes ?? [])]) {
        const n = mostShared(ring.map(local), grid);
        worst = Math.max(worst, n);
        expect(n, b.id).toBeLessThan(3);
      }
    }
    expect(worst).toBeLessThan(3);
  });

  it('carries no county ids, values or field names in a trace or its meta (the rights tests read every file too)', () => {
    const text = JSON.stringify([traces, meta]);
    expect(text).not.toMatch(/county|uniqueid|objectid|folio|footprint_?id|arcgis|gisweb\.miamidade|BuildingFootprint/i);
  });

  it('drops a trace overlapping shipped footprints by more than 10% of its area', () => {
    const shipped = [...osm, ...beyond.items].map((b) => ({ b, box: bbox(b.outline) }));
    const CELL = 64;
    const index = new Map<string, number[]>();
    shipped.forEach(({ box: [x0, z0, x1, z1] }, k) => {
      for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
        for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
          const key = `${i},${j}`;
          index.set(key, [...(index.get(key) ?? []), k]);
        }
    });
    let worst = 0;
    for (const t of traces) {
      const [x0, z0, x1, z1] = bbox(t.outline);
      const near = new Set<number>();
      for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
        for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) for (const k of index.get(`${i},${j}`) ?? []) near.add(k);
      const cands = [...near].map((k) => shipped[k]!).filter(({ box }) => box[0] <= x1 && box[2] >= x0 && box[1] <= z1 && box[3] >= z0);
      // area sampled on a 0.25 m grid
      let inside = 0;
      let over = 0;
      for (let x = x0 + 0.125; x < x1; x += 0.25) {
        for (let z = z0 + 0.125; z < z1; z += 0.25) {
          if (!insideBuilding(t, x, z)) continue;
          inside++;
          if (cands.some(({ b, box }) => x >= box[0] && x <= box[2] && z >= box[1] && z <= box[3] && insideBuilding(b, x, z))) over++;
        }
      }
      const share = inside ? over / inside : 0;
      worst = Math.max(worst, share);
      expect(share, t.id).toBeLessThanOrEqual(0.1);
    }
    expect(worst).toBeLessThan(0.1);
  });
});

describe('LiDAR-traced footprints: determinism (#1337 AC1)', () => {
  it.skipIf(py.status !== 0)('traces a synthetic roof the same way twice, squared to its own orientation (python)', () => {
    // A 30 x 14 m block turned 20° with a 6 x 6 m wing, as 4 random returns a square metre (seeded).
    const script = `
import sys, json, math
sys.path.insert(0, 'tools/miami/py')
import numpy as np
from shapely.geometry import Polygon
import lidar_trace as L
def once():
    rng = np.random.default_rng(7)
    th = math.radians(20)
    pts = rng.uniform(-30, 30, size=(14400, 2))
    u = pts[:, 0] * math.cos(th) + pts[:, 1] * math.sin(th)
    v = -pts[:, 0] * math.sin(th) + pts[:, 1] * math.cos(th)
    keep = ((np.abs(u) <= 15) & (np.abs(v) <= 7)) | ((u >= 5) & (u <= 11) & (v >= 7) & (v <= 13))
    px, pz = pts[keep, 0] + 30, pts[keep, 1] + 30
    m = np.zeros((60, 60), bool)
    m[pz.astype(int), px.astype(int)] = True
    m = L.opening(L.closing(m))
    first = L.outline_of(m, 0.5, 0.5)
    theta = L.best_angle(first)
    p = L.retrace(px, pz, theta, first) or L.shape(first, theta)
    return math.degrees(theta), [[round(x, 6), round(y, 6)] for x, y in p.exterior.coords]
(t, a), (_, b) = once(), once()
ring = a[:-1]
angles = []
for k in range(len(ring)):
    (x0, y0), (x1, y1), (x2, y2) = ring[k - 1], ring[k], ring[(k + 1) % len(ring)]
    d1 = math.atan2(y1 - y0, x1 - x0); d2 = math.atan2(y2 - y1, x2 - x1)
    angles.append(abs(math.degrees((d2 - d1 + math.pi) % (2 * math.pi) - math.pi)))
print(json.dumps({"same": a == b, "theta": t, "n": len(ring), "angles": angles, "area": Polygon(ring).area}))
`;
    const r = runPy(['-'], script);
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout) as { same: boolean; theta: number; n: number; angles: number[]; area: number };
    expect(out.same).toBe(true); // byte-identical twice
    expect(Math.abs(out.theta - 20)).toBeLessThan(1); // its own orientation, not the raster's
    expect(out.n).toBeLessThanOrEqual(12);
    expect(out.angles.filter((a) => Math.abs(a - 90) < 0.01).length, String(out.angles)).toBeGreaterThanOrEqual(6);
    expect(Math.abs(out.area - (30 * 14 + 6 * 6)) / (30 * 14 + 6 * 6)).toBeLessThan(0.08);
  }, 60_000);

  it.skipIf(py.status !== 0 || !existsSync(tileCache))(
    're-traces byte-identical output from the cached tiles (lidar_trace.py --check)',
    () => {
      const r = runPy(['tools/miami/py/lidar_trace.py', '--check']);
      expect(r.stderr + r.stdout).toMatch(/current/);
      expect(r.status).toBe(0);
    },
    900_000,
  );
});
