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
/**
 * assets/miami/buildings.json before #1337 (bytes, main at ed8775b, packet-local since #1644): the ticket caps its
 * growth at 0.5 MB.
 */
const SIZE_BEFORE = 3_830_042;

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

const inBox = (box: [number, number, number, number], x: number, z: number): boolean =>
  x >= box[0] && x <= box[2] && z >= box[1] && z <= box[3];
/** Distance from (x, z) to a closed ring's edges. */
function distToRing(ring: Pt[], x: number, z: number): number {
  let d = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    d = Math.min(d, Math.hypot(x - (ax + t * dx), z - (az + t * dz)));
  }
  return d;
}
type Indexed = { b: MiamiBuilding; box: [number, number, number, number] };
/** Buildings by 64 m cell of their bounding box. */
function indexOf(bs: MiamiBuilding[]): Map<string, Indexed[]> {
  const index = new Map<string, Indexed[]>();
  for (const b of bs) {
    const box = bbox(b.outline);
    for (let i = Math.floor(box[0] / 64); i <= Math.floor(box[2] / 64); i++)
      for (let j = Math.floor(box[1] / 64); j <= Math.floor(box[3] / 64); j++) {
        const key = `${i},${j}`;
        index.set(key, [...(index.get(key) ?? []), { b, box }]);
      }
  }
  return index;
}
/** Indexed buildings whose bounding box meets the box. */
function nearby(index: Map<string, Indexed[]>, x0: number, z0: number, x1: number, z1: number): Indexed[] {
  const out = new Set<Indexed>();
  for (let i = Math.floor(x0 / 64); i <= Math.floor(x1 / 64); i++)
    for (let j = Math.floor(z0 / 64); j <= Math.floor(z1 / 64); j++)
      for (const e of index.get(`${i},${j}`) ?? []) if (e.box[0] <= x1 && e.box[2] >= x0 && e.box[1] <= z1 && e.box[3] >= z0) out.add(e);
  return [...out];
}
const shippedIndex = indexOf([...osm, ...beyond.items]);
const traceIndex = indexOf(traces);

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
        expect(Math.abs(x * 100 - Math.round(x * 100)), b.id).toBeLessThan(1e-6); // 0.01 m, like every record
        expect(Math.abs(z * 100 - Math.round(z * 100)), b.id).toBeLessThan(1e-6);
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
      // MI0's flags where they apply (lidar.py), roofTopM only on a multi-level roof, as on the OSM records
      for (const f of b.lidarFlags ?? []) expect(['few-points', 'ground-from-wider-ring', 'multi-level'], b.id).toContain(f);
      if (b.lidarFlags) expect(b.lidarFlags.length, b.id).toBeGreaterThan(0);
      if (b.roofTopM !== undefined) expect(b.lidarFlags, b.id).toContain('multi-level');
      expect([undefined, 'oblique'], b.id).toContain(b.traceShape);
      if (b.extends !== undefined) expect(b.extends, b.id).toMatch(/^[a-z]+-[wr]\d+$/);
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

describe('LiDAR-traced footprints: no county geometry, no overlaps (#1337 AC4, AC6)', () => {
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

  it('overlaps no shipped footprint and no other trace (each is cut by its neighbours; AC6)', () => {
    let worst = 0;
    let worstTrace = 0;
    for (const t of traces) {
      const [x0, z0, x1, z1] = bbox(t.outline);
      const near = nearby(shippedIndex, x0, z0, x1, z1);
      const others = nearby(traceIndex, x0, z0, x1, z1).filter(({ b }) => b !== t);
      // area sampled on a 0.25 m grid: what lies inside the trace and inside a neighbour
      let over = 0;
      let overTrace = 0;
      for (let x = x0 + 0.125; x < x1; x += 0.25) {
        for (let z = z0 + 0.125; z < z1; z += 0.25) {
          if (!insideBuilding(t, x, z)) continue;
          if (near.some(({ b, box }) => inBox(box, x, z) && insideBuilding(b, x, z))) over++;
          if (others.some(({ b, box }) => inBox(box, x, z) && insideBuilding(b, x, z))) overTrace++;
        }
      }
      worst = Math.max(worst, over * 0.0625);
      worstTrace = Math.max(worstTrace, overTrace * 0.0625);
      expect(over * 0.0625, t.id).toBeLessThanOrEqual(0.5); // m²: rounding to 0.01 m along a shared wall
      expect(overTrace * 0.0625, t.id).toBeLessThanOrEqual(0.5);
    }
    expect(worst).toBeLessThanOrEqual(0.5);
    expect(worstTrace).toBeLessThanOrEqual(0.5);
  });
});

describe('LiDAR-traced footprints: squared outlines (#1337 AC1)', () => {
  /** Turn at each vertex of a ring, degrees in [0, 180]. */
  const turns = (ring: Pt[]): number[] =>
    ring.map((p, i) => {
      const a = ring[(i + ring.length - 1) % ring.length]!;
      const c = ring[(i + 1) % ring.length]!;
      const d1 = Math.atan2(p[1] - a[1], p[0] - a[0]);
      const d2 = Math.atan2(c[1] - p[1], c[0] - p[0]);
      return Math.abs((((d2 - d1 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) * (180 / Math.PI));
    });
  /** A corner where the trace meets a neighbour's wall: it was cut by that footprint, so the wall there is its own. */
  const onNeighbour = (t: MiamiBuilding, [x, z]: Pt): boolean => {
    const near = [...nearby(shippedIndex, x - 0.3, z - 0.3, x + 0.3, z + 0.3), ...nearby(traceIndex, x - 0.3, z - 0.3, x + 0.3, z + 0.3)];
    return near.some(({ b }) => b !== t && [b.outline, ...(b.holes ?? [])].some((r) => distToRing(r, x, z) < 0.3));
  };

  it('squares every corner of a trace (90° or straight, within 2°) unless the trace is flagged oblique', () => {
    let checked = 0;
    for (const t of traces) {
      if (t.traceShape === 'oblique') continue;
      for (const ring of [t.outline, ...(t.holes ?? [])]) {
        turns(ring).forEach((a, i) => {
          const off = Math.min(Math.abs(a - 90), a, Math.abs(180 - a));
          if (off <= 2) {
            checked++;
            return;
          }
          expect(onNeighbour(t, ring[i]!), `${t.id} corner ${i} turns ${a.toFixed(1)}°`).toBe(true);
        });
      }
    }
    expect(checked).toBeGreaterThan(3000);
  });

  it('flags few traces oblique (curved or diagonal walls), and only those with an off-axis wall', () => {
    const oblique = traces.filter((t) => t.traceShape === 'oblique');
    expect(oblique.length).toBeGreaterThan(0);
    expect(oblique.length / traces.length).toBeLessThan(0.03);
    const area = (bs: MiamiBuilding[]) => bs.reduce((n, b) => n + b.traceAreaM2!, 0);
    expect(area(oblique) / area(traces)).toBeLessThan(0.25); // Brickell Key's podium decks and a round garage
    for (const t of oblique) {
      const off = turns(t.outline).filter((a) => Math.min(Math.abs(a - 90), a, Math.abs(180 - a)) > 2);
      expect(off.length, t.id).toBeGreaterThan(0);
    }
  });

  it('keeps outlines simple: a rectangle for most small roofs, a sane vertex count for every trace', () => {
    const n = (b: MiamiBuilding) => b.outline.length + (b.holes ?? []).reduce((k, h) => k + h.length, 0);
    for (const t of traces) {
      expect(n(t), t.id).toBeLessThanOrEqual(t.traceShape === 'oblique' ? 130 : 60);
      expect(n(t), t.id).toBeGreaterThanOrEqual(4);
    }
    expect(traces.reduce((k, t) => k + n(t), 0) / traces.length).toBeLessThan(10);
    const small = traces.filter((t) => t.traceAreaM2! < 50);
    expect(small.filter((t) => t.outline.length === 4).length / small.length).toBeGreaterThan(0.6);
  });
});

describe('LiDAR-traced footprints: traces that continue an OSM building (`extends`, #1337 AC6)', () => {
  const osmById = new Map(osm.map((b) => [b.id, b]));
  const gap = (a: MiamiBuilding, b: MiamiBuilding): number => {
    if (a.outline.some(([x, z]) => insideBuilding(b, x, z)) || b.outline.some(([x, z]) => insideBuilding(a, x, z))) return 0;
    let d = Infinity;
    for (const [x, z] of a.outline) d = Math.min(d, distToRing(b.outline, x, z));
    for (const [x, z] of b.outline) d = Math.min(d, distToRing(a.outline, x, z));
    return d;
  };

  it('names an OSM building in buildings.json within 1.5 m whose roof is within 1.5 m of the trace’s', () => {
    const ext = traces.filter((t) => t.extends);
    expect(ext.length).toBeGreaterThan(50);
    for (const t of ext) {
      const b = osmById.get(t.extends!);
      expect(b, `${t.id} extends ${t.extends}`).toBeDefined();
      expect(b!.footprintSource, t.id).toBe('osm');
      expect(gap(t, b!), t.id).toBeLessThanOrEqual(1.5 + 0.01);
      expect(Math.abs(b!.roofM - t.roofM), t.id).toBeLessThanOrEqual(1.5);
    }
  });

  it('leaves no trace without it that touches an OSM building of its own roof height', () => {
    for (const t of traces.filter((x) => !x.extends)) {
      const [x0, z0, x1, z1] = bbox(t.outline);
      for (const { b } of nearby(shippedIndex, x0 - 1.5, z0 - 1.5, x1 + 1.5, z1 + 1.5)) {
        if (b.footprintSource !== 'osm' || !osmById.has(b.id) || Math.abs(b.roofM - t.roofM) > 1.45) continue;
        expect(gap(t, b), `${t.id} beside ${b.id}`).toBeGreaterThan(1.45);
      }
    }
  });
});

describe('LiDAR-traced footprints: determinism (#1337 AC1)', () => {
  it.skipIf(py.status !== 0)('traces a synthetic roof the same way twice, squared to its own orientation (python)', () => {
    // A 30 x 14 m block turned 20° with a 6 x 6 m wing, as 4 random returns a square metre (seeded), 10 m up.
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
    e = np.empty(0)
    pieces = L.trace_component(px, pz, np.full(px.size, 10.0), e, e, first)
    return math.degrees(L.best_angle(first)), pieces
(t, a), (_, b) = once(), once()
ring = [[round(x, 6), round(y, 6)] for x, y in a[0]["poly"].exterior.coords][:-1]
same = len(a) == len(b) and all(p["poly"].equals_exact(q["poly"], 0) for p, q in zip(a, b))
angles = []
for k in range(len(ring)):
    (x0, y0), (x1, y1), (x2, y2) = ring[k - 1], ring[k], ring[(k + 1) % len(ring)]
    d1 = math.atan2(y1 - y0, x1 - x0); d2 = math.atan2(y2 - y1, x2 - x1)
    angles.append(abs(math.degrees((d2 - d1 + math.pi) % (2 * math.pi) - math.pi)))
print(json.dumps({"same": same, "theta": t, "levels": len(a), "kind": a[0]["kind"], "n": len(ring), "angles": angles,
                  "area": Polygon(ring).area}))
`;
    const r = runPy(['-'], script);
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout) as { same: boolean; theta: number; levels: number; kind: string; n: number; angles: number[]; area: number };
    expect(out.same).toBe(true); // byte-identical twice
    expect(Math.abs(out.theta - 20)).toBeLessThan(1); // its own orientation, not the raster's
    expect(out.levels).toBe(1);
    expect(out.kind).toBe('orthogonal');
    expect(out.n).toBeLessThanOrEqual(8);
    for (const a of out.angles) expect(Math.abs(a - 90), String(out.angles)).toBeLessThan(0.01);
    expect(Math.abs(out.area - (30 * 14 + 6 * 6)) / (30 * 14 + 6 * 6)).toBeLessThan(0.08);
  }, 60_000);

  it.skipIf(py.status !== 0)('splits a roof whose decks step by 2.5 m or more into one trace per level (python)', () => {
    // A 40 x 30 m podium: the west 24 m at 14 m, the east 16 m at 9.5 m, with a pitched 6 x 6 m stair house on top.
    const script = `
import sys, json
sys.path.insert(0, 'tools/miami/py')
import numpy as np
import lidar_trace as L
rng = np.random.default_rng(3)
pts = rng.uniform(0, 1, size=(40 * 30 * 6, 2)) * [40, 30]
x, z = pts[:, 0] + 10, pts[:, 1] + 10
y = np.where(pts[:, 0] < 24, 14.0, 9.5) + rng.normal(0, 0.15, x.size)
y += np.where((pts[:, 0] > 4) & (pts[:, 0] < 10) & (pts[:, 1] > 4) & (pts[:, 1] < 10), 2.0 + 0.3 * (pts[:, 0] - 4), 0)
m = np.zeros((60, 70), bool)
m[z.astype(int), x.astype(int)] = True
first = L.outline_of(L.closing(m), 0.5, 0.5)
e = np.empty(0)
pieces = L.trace_component(x, z, y, e, e, first)
print(json.dumps([[round(p["poly"].area), p["kind"], [round(v, 1) for v in p["poly"].bounds]] for p in pieces]))
`;
    const r = runPy(['-'], script);
    expect(r.status, r.stderr).toBe(0);
    const pieces = JSON.parse(r.stdout) as [number, string, number[]][];
    expect(pieces.length).toBe(2); // the stair house stays with its deck
    expect(pieces[0]![2][2]).toBeLessThan(35.5); // the higher (west) deck first, its east wall near x = 34
    expect(pieces[1]![2][0]).toBeGreaterThan(32.5); // the lower deck reaches past it (cut by it later)
    for (const [area, kind] of pieces) {
      expect(kind).not.toBe('oblique');
      expect(area).toBeGreaterThan(300);
    }
  }, 60_000);

  it.skipIf(py.status !== 0)('drops a trace whose cells overlap a shipped footprint by more than 10%, else cuts it (AC6, python)', () => {
    const script = `
import sys, json
sys.path.insert(0, 'tools/miami/py')
from shapely.geometry import box
import lidar_trace as L
osm = [box(0, 0, 20, 20)]
out = {}
for name, b in (("15%", box(17, 0, 37, 10)), ("10%", box(18, 0, 38, 10)), ("5%", box(19, 0, 39, 10)), ("0%", box(25, 0, 45, 10))):
    r = L.against_shipped(b, b.buffer(1, join_style="mitre"), osm)
    out[name] = None if r is None else [[round(g.area, 3), round(g.intersection(osm[0]).area, 6)] for g in r]
print(json.dumps(out))
`;
    const r = runPy(['-'], script);
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout) as Record<string, [number, number][] | null>;
    expect(out['15%']).toBeNull(); // a double of the footprint: dropped
    for (const k of ['10%', '5%', '0%']) {
      expect(out[k], k).not.toBeNull();
      expect(out[k]!.length, k).toBe(1);
      expect(out[k]![0]![1], k).toBe(0); // cut by it: no overlap left
    }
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
