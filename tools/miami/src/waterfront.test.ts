/**
 * Miami's waterfront edges (#1341, tools/miami/py/waterfront.py -> assets/miami/waterfront.json) and their lookup
 * (shared/world/miami/waterfront.ts): the frame check, coverage of the CUSP shoreline by length with no overlaps, the
 * five named points, crest precedence, the Miami River south-bank pilot, Brickell Key's ring, basis and null handling,
 * structures and promenades, rights, the lookup, size.
 *
 * The generator's determinism is checked where it runs: `python3 tools/miami/py/waterfront.py --check` rebuilds the
 * file and fails unless it is byte-identical (run here too when python3 has the tool's packages; CI has none).
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { miamiToLocal } from '../../../packages/shared/src/world/miami/frame';
import { MIAMI_SPOTS } from '../../../packages/shared/src/world/miami/map-points';
import {
  crestYAt,
  edgeAt,
  MIAMI_HARD_EDGES,
  MiamiWaterfrontIndex,
  type MiamiWaterfrontEdge,
  type MiamiWaterfrontTable,
} from '../../../packages/shared/src/world/miami/waterfront';
import { MIAMI_DATA_DIR } from './data';

type Pt = [number, number];
const ROOT = resolve(MIAMI_DATA_DIR, '../..');
const read = <T>(rel: string): T => JSON.parse(readFileSync(join(MIAMI_DATA_DIR, rel), 'utf8')) as T;
const text = readFileSync(join(MIAMI_DATA_DIR, 'waterfront.json'), 'utf8');
const table = JSON.parse(text) as MiamiWaterfrontTable;
interface WaterfrontMeta {
  frame: string;
  packetFrame: { originUtm17n: [number, number] };
  inputs: { path: string; frame: { originE: number; originN: number; crs: string } }[];
  coverage: { cuspRingLengthM: number; artificialM: Record<string, number>; typedM: number };
  sources: { id: string }[];
  structuresOutsideSea: Record<string, number>;
}
interface Segment {
  id: string;
  ref: string;
  scope?: string;
  crest?: number;
  crestBasis: string;
  untrustedCrest?: boolean;
  pts: Pt[];
}
interface H2Feature {
  geometry: { type: string; coordinates: Pt | Pt[] };
  properties: { kind: string; name: string; near_bank_ground_m_navd88?: number };
}
const meta = table.meta as unknown as WaterfrontMeta;
const index = new MiamiWaterfrontIndex(table);
const shore = read<{ meta: { frame: string; packetFrame: { originUtm17n: [number, number] } }; items: { id: string; points: Pt[] }[] }>('shoreline.json');
const seawalls = read<{
  segments: Segment[];
  controls: { edge?: string; crest: number }[];
  crestAudit: { untrustedLowCrestEdges: string[]; reclassifiedNonWall: string[] };
}>('water/seawalls.json');
const landuse = read<{ items: { name?: string; class?: string; outline?: Pt[] }[] }>('landuse.json');
const streets = read<{ items: { name?: string; bridge?: boolean; points: Pt[] }[] }>('streets.json');
const beach = read<{ lines: { kind: string; pts: Pt[] }[] }>('water/beach.json');
const h2 = JSON.parse(readFileSync(join(ROOT, 'docs/miami-recreation/handoff-2/ground/seawalls.geojson'), 'utf8')) as { features: H2Feature[] };
// The data files are packet-local, as the table is (#1644): their points as they are.
const local = (pts: Pt[]): Pt[] => pts;
const len = (pts: readonly (readonly [number, number])[]): number => {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  return s;
};
const HARD = new Set<string>(MIAMI_HARD_EDGES);
const onShore = table.edges.filter((e) => e.shorelineId !== null);
const segById = new Map(seawalls.segments.map((s) => [s.id, s]));
// The Miami sea in packet-local metres (frame.ts MIAMI_SEA less MIAMI_ORIGIN).
const SEA = { x0: -8100, x1: 860, z0: -2200, z1: 3400 };

function centroid(pts: Pt[]): Pt {
  let a = 0, cx = 0, cz = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x0, z0] = pts[i]!;
    const [x1, z1] = pts[(i + 1) % pts.length]!;
    const c = x0 * z1 - x1 * z0;
    a += c;
    cx += (x0 + x1) * c;
    cz += (z0 + z1) * c;
  }
  return [cx / (3 * a), cz / (3 * a)];
}
function area(pts: Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) a += pts[i]![0] * pts[(i + 1) % pts.length]![1] - pts[(i + 1) % pts.length]![0] * pts[i]![1];
  return Math.abs(a / 2);
}
function segDist(px: number, pz: number, a: readonly [number, number], b: readonly [number, number]): [number, number] {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / l2));
  return [Math.hypot(px - (a[0] + t * dx), pz - (a[1] + t * dz)), t];
}
/** Brute-force nearest edge (the lookup's reference). */
function bruteNearest(x: number, z: number): { e: MiamiWaterfrontEdge; d: number } {
  let best = { e: table.edges[0]!, d: Infinity };
  for (const e of table.edges) {
    for (let i = 1; i < e.points.length; i++) {
      const [d] = segDist(x, z, e.points[i - 1]!, e.points[i]!);
      if (d < best.d) best = { e, d };
    }
  }
  return best;
}

// The five named points of AC3, found from the data (never typed in).
const named = (() => {
  const river = MIAMI_SPOTS.miamiRiver;
  const mouth = miamiToLocal(river.x, river.z);
  const circle = landuse.items.find((i) => i.name === 'Miami Circle at Brickell Point' && i.outline)!;
  const bayfront = landuse.items.filter((i) => i.name === 'Bayfront Park' && i.outline).map((i) => local(i.outline!)).sort((a, b) => area(b) - area(a))[0]!;
  const bayEast = bayfront.reduce((m, p) => (p[0] > m[0] ? p : m));
  // Brickell Avenue Bridge: where its line crosses the south bank (the mainland ring south of the river).
  const bridge = local(streets.items.find((s) => s.name === 'Brickell Avenue Bridge' && s.bridge)!.points);
  const south = bridge[0]![1] > bridge[bridge.length - 1]![1] ? bridge : [...bridge].reverse();
  let bridgeBank: Pt | null = null;
  for (let s = 0; s < len(south) && !bridgeBank; s += 0.5) {
    let acc = 0;
    for (let i = 1; i < south.length; i++) {
      const L = Math.hypot(south[i]![0] - south[i - 1]![0], south[i]![1] - south[i - 1]![1]);
      if (acc + L >= s) {
        const t = (s - acc) / L;
        const p: Pt = [south[i - 1]![0] + t * (south[i]![0] - south[i - 1]![0]), south[i - 1]![1] + t * (south[i]![1] - south[i - 1]![1])];
        const hit = index.edgeAt(p[0], p[1], 1.0);
        if (hit && hit.edge.place === 'Miami mainland (Brickell)') bridgeBank = p;
        break;
      }
      acc += L;
    }
  }
  // Lummus beach at 10th Street: the 2023 imaged waterline at the z of Ocean Drive and 10th Street.
  const od = streets.items.filter((s) => s.name === 'Ocean Drive').map((s) => local(s.points));
  let z10 = NaN;
  let bestD = Infinity;
  for (const t of streets.items.filter((s) => s.name === '10th Street').map((s) => local(s.points))) {
    for (const [x, z] of t) for (const o of od) for (let i = 1; i < o.length; i++) {
      const [d] = segDist(x, z, o[i - 1]!, o[i]!);
      if (d < bestD) [bestD, z10] = [d, z];
    }
  }
  const wl = beach.lines.find((l) => l.kind === 'as_imaged_waterline')!.pts;
  let x10 = NaN;
  for (let i = 1; i < wl.length; i++) {
    const [a, b] = [wl[i - 1]!, wl[i]!];
    if ((a[1] - z10) * (b[1] - z10) <= 0 && a[1] !== b[1]) x10 = a[0] + ((z10 - a[1]) / (b[1] - a[1])) * (b[0] - a[0]);
  }
  return {
    'river mouth south quay': { p: [mouth.x, mouth.z] as Pt, r: 15, types: ['seawall', 'bulkhead', 'quay'] },
    'Brickell Avenue bridge south bank': { p: bridgeBank!, r: 3, types: ['seawall', 'bulkhead', 'quay'] },
    'Miami Circle': { p: centroid(local(circle.outline!)), r: 40, types: ['seawall', 'bulkhead', 'quay'] },
    'Bayfront Park seawall': { p: bayEast, r: 10, types: ['seawall', 'bulkhead', 'quay'] },
    'Lummus beach at 10th St': { p: [x10, z10] as Pt, r: 30, types: ['beach'] },
  };
})();

describe('Miami waterfront: frame (PKT-README-2)', () => {
  it('records the packet frame of every Codex GeoJSON it read, equal to the shipped frame', () => {
    const [originE, originN] = shore.meta.packetFrame.originUtm17n;
    const f = { originE, originN };
    expect([meta.frame, shore.meta.frame]).toEqual(['packet-local', 'packet-local']);
    expect(meta.packetFrame.originUtm17n).toEqual([originE, originN]);
    expect(text).not.toContain('"miamiOrigin"'); // packet-local: a move of the frame never touches it (frame.test)
    const inputs = meta.inputs;
    expect(inputs.map((i) => i.path)).toContain('docs/miami-recreation/handoff-2/ground/seawalls.geojson');
    expect(inputs.length).toBe(9);
    for (const i of inputs) {
      expect(i.frame.originE, i.path).toBe(f.originE);
      expect(i.frame.originN, i.path).toBe(f.originN);
      expect(i.frame.crs).toBe('EPSG:26917');
      const raw = JSON.parse(readFileSync(join(ROOT, i.path), 'utf8')) as { metadata: { coordinate_frame: { utm_origin_easting_m: number; utm_origin_northing_m: number } } };
      expect(raw.metadata.coordinate_frame.utm_origin_easting_m, i.path).toBe(f.originE);
      expect(raw.metadata.coordinate_frame.utm_origin_northing_m, i.path).toBe(f.originN);
    }
  });

  const py = spawnSync('python3', ['-c', 'import shapely, pyproj, numpy'], { encoding: 'utf8' });
  it.skipIf(py.status !== 0)('refuses a GeoJSON without a frame, or with another origin (python generator)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wf-'));
    const run = (doc: unknown) => {
      const f = join(dir, 'in.geojson');
      writeFileSync(f, JSON.stringify(doc));
      const code = `import sys, pathlib; sys.path.insert(0, 'tools/miami/py'); import waterfront as w; w.read_geojson(pathlib.Path(${JSON.stringify(f)}))`;
      return spawnSync('python3', ['-c', code], { cwd: ROOT, encoding: 'utf8' });
    };
    const none = run({ type: 'FeatureCollection', features: [] });
    expect(none.status).not.toBe(0);
    expect(none.stderr).toMatch(/no coordinate frame/);
    const moved = run({ type: 'FeatureCollection', metadata: { coordinate_frame: { horizontal_crs: 'EPSG:26917', utm_origin_easting_m: 1, utm_origin_northing_m: 2 } }, features: [] });
    expect(moved.status).not.toBe(0);
    expect(moved.stderr).toMatch(/is not frame\.py's/);
  }, 60_000);

  it.skipIf(py.status !== 0)('rebuilds byte for byte (waterfront.py --check)', () => {
    const r = spawnSync('python3', ['tools/miami/py/waterfront.py', '--check'], { cwd: ROOT, encoding: 'utf8' });
    expect(r.stderr + r.stdout).toMatch(/waterfront\.json is current/);
    expect(r.status).toBe(0);
  }, 180_000);
});

describe('Miami waterfront: every metre typed (SPEC-7-5, PKT-REQ-16)', () => {
  it('covers the CUSP shoreline in the Miami sea by length, within 1%', () => {
    const cov = meta.coverage;
    let total = 0;
    for (const it of shore.items) {
      const p = local(it.points);
      total += len([...p, p[0]!]);
    }
    expect(Math.abs(total - cov.cuspRingLengthM) / total).toBeLessThan(0.001);
    // Only the clip artefacts are left out: the sea's walls, seams between pieces of one record, the tile-clip chords.
    expect(Object.keys(cov.artificialM).sort()).toEqual(['sea-wall', 'seam', 'tile-chord']);
    const artificial = Object.values(cov.artificialM).reduce((a, b) => a + b, 0);
    expect(artificial / total).toBeLessThan(0.13);
    const typed = onShore.reduce((s, e) => s + len(e.points), 0);
    expect(Math.abs(typed - (total - artificial)) / (total - artificial)).toBeLessThan(0.01);
    expect(Math.abs(typed - cov.typedM)).toBeLessThan(1);
    for (const e of table.edges) {
      expect(Math.abs(len(e.points) - e.lengthM), e.id).toBeLessThan(0.05);
      for (const [x, z] of e.points) {
        expect(x >= SEA.x0 - 0.01 && x <= SEA.x1 + 0.01 && z >= SEA.z0 - 0.01 && z <= SEA.z1 + 0.01, e.id).toBe(true);
      }
    }
  });

  it('lays edges along their ring with no overlaps', () => {
    for (const ring of shore.items) {
      const p = local(ring.points);
      const closed = [...p, p[0]!];
      const acc = [0];
      for (let i = 1; i < closed.length; i++) acc.push(acc[i - 1]! + Math.hypot(closed[i]![0] - closed[i - 1]![0], closed[i]![1] - closed[i - 1]![1]));
      const P = acc[acc.length - 1]!;
      const param = ([x, z]: readonly [number, number]): number => {
        let best = [Infinity, 0];
        for (let i = 1; i < closed.length; i++) {
          const [d, t] = segDist(x, z, closed[i - 1]!, closed[i]!);
          if (d < best[0]!) best = [d, acc[i - 1]! + t * (acc[i]! - acc[i - 1]!)];
        }
        expect(best[0], `${ring.id} point off its ring`).toBeLessThan(0.05);
        return best[1]!;
      };
      const iv = onShore
        .filter((e) => e.shorelineId === ring.id)
        .map((e) => {
          const s0 = param(e.points[0]!);
          const s1 = param(e.points[e.points.length - 1]!);
          // Runs forward along the ring: the end sits lengthM after the start (mod the perimeter).
          const fwd = (((s1 - s0) % P) + P) % P;
          expect(Math.min(Math.abs(fwd - e.lengthM), Math.abs(fwd + P - e.lengthM)), e.id).toBeLessThan(0.1);
          return [s0, s0 + e.lengthM] as const;
        })
        .sort((a, b) => a[0] - b[0]);
      for (let i = 1; i < iv.length; i++) expect(iv[i]![0], ring.id).toBeGreaterThanOrEqual(iv[i - 1]![1] - 0.05);
      if (iv.length > 1) expect(iv[iv.length - 1]![1] - P, ring.id).toBeLessThanOrEqual(iv[0]![0] + 0.05);
      expect(iv.reduce((s, [a, b]) => s + b - a, 0), ring.id).toBeLessThanOrEqual(P + 0.1);
    }
  });

  it('keeps every Codex reach: the ones off the CUSP shore are shorelineId null edges', () => {
    const sources = new Set(table.edges.map((e) => e.source));
    // Reaches wholly north of the Miami sea's wall (a few Venetian ones) can't be kept; the rest are.
    const inSea = (pts: Pt[]) => pts.some(([x, z]) => x > SEA.x0 && x < SEA.x1 && z > SEA.z0 && z < SEA.z1);
    const lost = seawalls.segments.filter((s) => inSea(s.pts) && !sources.has(s.id));
    expect(lost.map((s) => s.id)).toEqual([]);
    const inboard = seawalls.segments.filter((s) => s.scope === 'inboard');
    for (const s of inboard) {
      const e = table.edges.find((q) => q.source === s.id)!;
      expect(e.shorelineId, s.id).toBeNull();
    }
  });

  it('types the five named points', () => {
    for (const [name, { p, r, types }] of Object.entries(named)) {
      expect(Number.isFinite(p[0]) && Number.isFinite(p[1]), name).toBe(true);
      const hit = index.edgeAt(p[0], p[1], r);
      expect(hit, name).not.toBeNull();
      expect(types, `${name}: ${hit!.edge.id} ${hit!.edge.type}`).toContain(hit!.edge.type);
      // edgeAt (the one-off) agrees with the index.
      expect(edgeAt(table, p[0], p[1], r)!.edge.id).toBe(hit!.edge.id);
    }
    // The river's hard edges carry a crest; the Atlantic one has none.
    for (const n of ['river mouth south quay', 'Brickell Avenue bridge south bank', 'Miami Circle', 'Bayfront Park seawall'] as const) {
      const e = index.edgeAt(named[n].p[0], named[n].p[1], named[n].r)!.edge;
      expect(e.crestNavd88, n).not.toBeNull();
    }
    expect(index.edgeAt(...named['Lummus beach at 10th St'].p, 30)!.edge.crestNavd88).toBeNull();
  });

  it('never types a river bank as beach, and keeps the Atlantic shore 5th-17th Street beach', () => {
    const river = table.edges.filter((e) => e.area === 'miami-river-north' || e.area === 'miami-river-south');
    expect(river.length).toBeGreaterThan(100);
    for (const e of river) expect(e.type, e.id).not.toBe('beach');
    const atlantic = beach.lines.find((l) => l.kind === 'as_imaged_waterline')!.pts;
    let beachM = 0;
    let otherM = 0;
    for (const [x, z] of atlantic) {
      const hit = index.edgeAt(x, z, 40);
      if (!hit) continue;
      if (hit.edge.type === 'beach') beachM++;
      else otherM++;
    }
    expect(beachM).toBeGreaterThanOrEqual(0.95 * (beachM + otherM));
  });
});

describe('Miami waterfront: crests (H2-26, SPEC-2-5)', () => {
  it('gives every hard edge a crest and every other edge none', () => {
    for (const e of table.edges) {
      if (HARD.has(e.type)) {
        expect(e.crestNavd88, e.id).not.toBeNull();
        expect(['measured', 'estimated', 'dem-ground-control'], e.id).toContain(e.crestBasis);
        expect(e.crestSource, e.id).not.toBeNull();
        expect(e.crestUncertaintyM, e.id).toBeGreaterThan(0);
        expect(e.crestNavd88!, e.id).toBeGreaterThan(0.3);
        expect(e.crestNavd88!, e.id).toBeLessThan(4.5);
      } else {
        expect(e.crestNavd88, e.id).toBeNull();
        expect(e.crestBasis, e.id).toBe('none');
        expect(e.crestSource, e.id).toBeNull();
      }
    }
  });

  it('takes crests in order: edge-top control, cap strips, the reach, then estimates', () => {
    const strips = new Map<string, number[]>();
    for (const c of seawalls.controls) if (c.edge) strips.set(c.edge, [...(strips.get(c.edge) ?? []), c.crest]);
    const untrusted = new Set(seawalls.crestAudit.untrustedLowCrestEdges);
    let fromReach = 0;
    for (const e of table.edges) {
      if (!HARD.has(e.type)) continue;
      const seg = e.typeBasis === 'codex-survey' ? segById.get(e.source ?? '') : undefined;
      if (e.crestSource === 'h2-edge-top-control') continue;
      if (seg && strips.has(seg.ref)) {
        expect(e.crestBasis, e.id).toBe('measured');
        expect(e.crestSource, e.id).toMatch(/^control:/);
        continue;
      }
      if (seg && seg.crest != null && !seg.untrustedCrest && !untrusted.has(seg.ref)) {
        expect(e.crestNavd88, e.id).toBe(seg.crest);
        expect(e.crestBasis, e.id).toBe(seg.crestBasis);
        expect(e.crestSource, e.id).toBe(`seawalls:${seg.id}`);
        fromReach++;
        continue;
      }
      // Nothing measured on it: an estimate, never 'measured'.
      expect(e.crestBasis, e.id).not.toBe('measured');
      if (seg && (seg.untrustedCrest || untrusted.has(seg.ref))) expect(e.notes, e.id).toMatch(/withdrawn/);
    }
    expect(fromReach).toBeGreaterThan(400);
    // Measured only from a measurement.
    for (const e of table.edges.filter((q) => q.crestBasis === 'measured')) {
      expect(e.crestSource, e.id).toMatch(/^(seawalls:|control:|h2-edge-top-control$)/);
      if (e.crestSource!.startsWith('seawalls:')) expect(segById.get(e.crestSource!.slice(9))!.crestBasis).toBe('measured');
    }
  });

  it('uses a near-bank ground control only within 30 m of it', () => {
    const pts = h2.features.filter((f) => f.properties.kind === 'near_bank_ground_control');
    expect(pts).toHaveLength(4);
    for (const e of table.edges.filter((q) => q.crestBasis === 'dem-ground-control')) {
      const name = e.crestSource!.replace('ground-control:', '');
      const f = pts.find((q) => q.properties.name === name)!;
      const [fx, fz] = f.geometry.coordinates as Pt;
      expect(e.crestNavd88).toBe(f.properties.near_bank_ground_m_navd88);
      let d = Infinity;
      for (let i = 1; i < e.points.length; i++) d = Math.min(d, segDist(fx, fz, e.points[i - 1]!, e.points[i]!)[0]);
      expect(d, e.id).toBeLessThanOrEqual(30.01);
      expect(e.crestUncertaintyM).toBe(0.3);
    }
  });

  it('keeps riprap crest-less and the seven reclassified non-walls off the walls', () => {
    for (const e of table.edges.filter((q) => q.type === 'riprap')) expect(e.crestNavd88, e.id).toBeNull();
    const nonwall = seawalls.crestAudit.reclassifiedNonWall;
    expect(nonwall).toHaveLength(7);
    for (const e of table.edges) expect(nonwall, e.id).not.toContain(e.source);
    for (const e of table.edges.filter((q) => (q.source ?? '').endsWith('-nonwall'))) expect(HARD.has(e.type), e.id).toBe(false);
  });

  it('carries the south-bank pilot: 1.081 m NAVD88 measured, p05/p95 in its notes (PKT-REQ-17)', () => {
    const top = h2.features.find((f) => f.properties.kind === 'edge_top_control')!;
    const [[ax, az], [bx, bz]] = top.geometry.coordinates as [Pt, Pt];
    const hit = index.edgeAt((ax + bx) / 2, (az + bz) / 2, 3)!;
    expect(hit).not.toBeNull();
    const e = hit.edge;
    expect(Math.abs(e.crestNavd88! - 1.081)).toBeLessThan(0.01);
    expect(e.crestBasis).toBe('measured');
    expect(e.crestSource).toBe('h2-edge-top-control');
    expect(e.notes).toMatch(/p05 1\.000 \/ p95 1\.102/);
    expect(e.lengthM).toBeLessThanOrEqual(30);
    // The one edge measured that way.
    expect(table.edges.filter((q) => q.crestSource === 'h2-edge-top-control')).toHaveLength(1);
    expect(index.crestYAt(e.id, 0.5)).toBe(e.crestNavd88);
  });

  it("types Brickell Key's whole ring, crests from its measured reaches and 14 controls", () => {
    const ring = shore.items.find((i) => i.id === 'cusp-20261022-28615-1-1')!;
    const p = local(ring.points);
    const P = len([...p, p[0]!]);
    const edges = onShore.filter((e) => e.shorelineId === ring.id);
    expect(edges.every((e) => e.place === 'Brickell Key')).toBe(true);
    expect(Math.abs(edges.reduce((s, e) => s + e.lengthM, 0) - P) / P).toBeLessThan(0.001);
    expect(seawalls.controls).toHaveLength(14);
    const hard = edges.filter((e) => HARD.has(e.type));
    expect(hard.length).toBeGreaterThan(20);
    for (const e of hard) {
      expect(e.crestSource, e.id).toMatch(/^(seawalls:|control:|nearest-control:)/);
      expect(e.crestNavd88!, e.id).toBeGreaterThanOrEqual(0.9);
      expect(e.crestNavd88!, e.id).toBeLessThanOrEqual(1.7);
    }
    expect(edges.some((e) => e.type === 'riprap')).toBe(true);
    // The four 2023 hard-edge traces are noted on the edges they run along.
    for (const name of ['Brickell Key east quayside', 'Brickell Key south quayside', 'Brickell Key northeast quayside', 'Brickell Key west quay south of bridge']) {
      expect(edges.some((e) => (e.notes ?? '').includes(name)), name).toBe(true);
    }
  });
});

describe('Miami waterfront: basis, structures, promenades (H2-4, H2-30, H2-31)', () => {
  it('keeps a basis and confidence on every edge and structure, null for unknown', () => {
    for (const e of table.edges) {
      expect(['seawall', 'bulkhead', 'quay', 'riprap', 'beach', 'natural', 'mangrove', 'breakwater', 'bridge-pier']).toContain(e.type);
      expect(['codex-survey', 'osm-mapped', 'ortho-interpreted', 'estimated']).toContain(e.typeBasis);
      expect(['high', 'med', 'low']).toContain(e.confidence);
      if (e.typeBasis === 'estimated' && e.type !== 'beach') expect(e.confidence, e.id).toBe('low');
      if (e.typeBasis === 'codex-survey') expect(e.source, e.id).not.toBeNull();
    }
    for (const s of table.structures) {
      expect(['pier', 'groyne', 'breakwater', 'dock', 'berth', 'crane-quay', 'marina']).toContain(s.kind);
      expect(['codex-survey', 'osm-mapped', 'ortho-interpreted']).toContain(s.typeBasis);
      expect(Boolean(s.points) !== Boolean(s.outline), s.id).toBe(true);
      if (s.deckNavd88 === null) expect(s.deckBasis, s.id).toBe('open');
      else expect(s.deckBasis, s.id).toBe('estimated');
      if (s.typeBasis === 'osm-mapped') expect(s.osm, s.id).toMatch(/^[wnr]\d+$/);
      if (s.typeBasis === 'ortho-interpreted') expect(s.confidence, s.id).toBe('low');
    }
    expect(new Set(table.structures.map((s) => s.id)).size).toBe(table.structures.length);
    expect(new Set(table.edges.map((e) => e.id)).size).toBe(table.edges.length);
  });

  it('carries the island structures and the PortMiami berths', () => {
    const kinds = (k: string) => table.structures.filter((s) => s.kind === k);
    expect(kinds('berth').length).toBe(20); // 19 port.json berth edges + the handoff-2 north cruise wharf trace
    expect(kinds('crane-quay')).toHaveLength(1);
    expect(kinds('dock').length).toBeGreaterThanOrEqual(1);
    expect(kinds('pier').length).toBeGreaterThan(200);
    expect(kinds('breakwater').length).toBeGreaterThanOrEqual(15);
    const places = new Set(kinds('pier').map((s) => s.place));
    for (const p of ['Fisher Island', 'Watson Island', 'Star Island', 'Dodge Island', 'Virginia Key']) expect(places.has(p), p).toBe(true);
    // Fisher's marina basins from the 2023 imagery are unverified (approximations.md).
    const fisher = table.structures.filter((s) => s.place === 'Fisher Island' && s.typeBasis === 'ortho-interpreted');
    expect(fisher.length).toBeGreaterThanOrEqual(3);
    for (const s of fisher) expect(s.notes, s.id).toMatch(/unverified/);
    // Virginia Key's groynes and Key Biscayne's docks lie outside the Miami sea: counted, not shipped.
    expect(meta.structuresOutsideSea['Virginia Key']).toBeGreaterThan(30);
  });

  it('attaches the baywalk and riverwalk paths, keeping only the published 25 m Riverwalk width', () => {
    const withProm = table.edges.filter((e) => e.promenade);
    expect(withProm.length).toBeGreaterThan(50);
    const osm = new Set(withProm.map((e) => e.promenade!.osm));
    const lines = h2.features.filter((f) => f.properties.kind === 'baywalk' || f.properties.kind === 'riverwalk');
    expect(lines).toHaveLength(10);
    expect(osm.size).toBeGreaterThanOrEqual(6);
    for (const e of withProm) {
      const p = e.promenade!;
      if (p.widthM !== null) {
        expect(p.widthM).toBe(25);
        expect(p.kind).toBe('riverwalk');
        expect(p.widthBasis).toBe('published');
      }
    }
    expect(withProm.some((e) => e.promenade!.widthM === 25)).toBe(true);
  });

  it('ships no county geometry, URL or field name', () => {
    expect(text).not.toMatch(/arcgis\.com|gisweb\.miamidade|miamidade\.gov|county/i);
    expect(text).not.toMatch(/"(source_url|geometry_source_url|origin_status|folio|objectid|globalid)"/i);
    const sources = meta.sources.map((s) => s.id);
    expect(sources).toEqual(expect.arrayContaining(['noaa-cusp', 'noaa-lidar-2021', 'noaa-dem-2021', 'noaa-ortho-2023', 'osm-overture', 'osm-native']));
    const edgeKeys = new Set(table.edges.flatMap((e) => Object.keys(e)));
    expect([...edgeKeys].sort()).toEqual([
      'area', 'capMaterial', 'confidence', 'crestBasis', 'crestNavd88', 'crestSource', 'crestUncertaintyM', 'faceMaterial', 'id',
      'lengthM', 'notes', 'place', 'points', 'promenade', 'railing', 'shorelineId', 'source', 'type', 'typeBasis',
    ]);
  });

  it('stays under 200 KB gzipped', () => {
    expect(gzipSync(text, { level: 9 }).length).toBeLessThan(200 * 1024);
  });
});

describe('Miami waterfront: edgeAt and crestYAt', () => {
  it('finds the nearest edge as a brute-force search does, deterministically', () => {
    for (const { p } of Object.values(named)) {
      const brute = bruteNearest(p[0], p[1]);
      const hit = index.edgeAt(p[0], p[1], 200)!;
      expect(Math.abs(hit.distance - brute.d)).toBeLessThan(1e-9);
      expect(hit.t).toBeGreaterThanOrEqual(0);
      expect(hit.t).toBeLessThanOrEqual(1);
      expect(new MiamiWaterfrontIndex(table).edgeAt(p[0], p[1], 200)!.edge.id).toBe(hit.edge.id);
    }
    // Open water far from any shore: nothing within the radius.
    expect(index.edgeAt(-3600, -1500, 5)).toBeNull();
  });

  it('gives a crest in NAVD88 for walls, null for the rest and for unknown ids', () => {
    const wall = table.edges.find((e) => e.type === 'seawall')!;
    expect(crestYAt(table, wall.id, 0)).toBe(wall.crestNavd88);
    expect(index.crestYAt(wall.id, 2)).toBe(wall.crestNavd88);
    const sand = table.edges.find((e) => e.type === 'beach')!;
    expect(crestYAt(table, sand.id, 0.5)).toBeNull();
    expect(crestYAt(table, 'no-such-edge', 0.5)).toBeNull();
    expect(index.crestYAt(wall.id, Number.NaN)).toBeNull();
  });
});
