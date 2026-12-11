/**
 * MI3: the blockout data (packages/shared/src/world/miami/blockout-data.ts, written by py/blockout.py) against the
 * shipped buildings and streets it comes from: the right buildings are in (the four districts and the mainland and
 * Miami Beach outer ones whose centroid is on the built lands; none on the bay's islands waiting for their research),
 * each outline within 0.1 m of its source vertex for vertex, heights as built, and every street point on the lands.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { decodeBlockout, prismRings } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_HERO_IDS } from '../../../packages/shared/src/world/miami/heroes';
import { MIAMI_LANDS } from '../../../packages/shared/src/world/miami/lands';
import { insideLand } from '../../../packages/shared/src/world/block';
import { MIAMI_DATA_DIR, MIAMI_ORIGIN, type Pt } from './data';

/** Packet-local metres (Ocean Drive and 5th Street origin) to world metres. */
const world = ([x, z]: readonly [number, number]): Pt => [x + MIAMI_ORIGIN[0], z + MIAMI_ORIGIN[1]];

interface Building {
  id: string;
  district: string;
  place?: string | null;
  outline: Pt[];
  holes?: Pt[][];
  roofM: number;
  destructible?: boolean;
}
interface Part {
  buildingId: string;
  outline: Pt[];
  roofM: number;
  minHeightM?: number | null;
}
const source = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'buildings.json'), 'utf8')) as { items: Building[]; parts: Part[] };
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
/** Landmarks' LiDAR roof windows (py/blockout.py builds the prism a window names to it): building id -> [part id or null (the tallest prism), roof]. */
const windows = new Map<string, [string | null, number][]>();
for (const m of (JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'landmarks.json'), 'utf8')) as { items: { buildingId: string | null; partId?: string; measuredRoofM: number | null }[] }).items) {
  if (m.buildingId && m.measuredRoofM !== null) (windows.get(m.buildingId) ?? windows.set(m.buildingId, []).get(m.buildingId)!).push([m.partId ?? null, m.measuredRoofM]);
}

const BUILT = ['Miami Beach', 'Miami Beach sand', 'Miami Beach north of Collins Canal', 'Downtown Miami', 'Spring Garden', 'Brickell', 'Brickell Key'];
const lands = MIAMI_LANDS.filter((l) => BUILT.includes(l.name));
const BLOCKED = ['venetian-islands', 'palm-island', 'hibiscus-island', 'star-island', 'fisher-island', 'dodge-island', 'virginia-key', 'watson-island'];

/** A polygon's area centroid (as shapely's). */
function centroid(ring: readonly Pt[]): Pt {
  let [a, cx, cz] = [0, 0, 0];
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i]!;
    const [x1, z1] = ring[(i + 1) % ring.length]!;
    const c = x0 * z1 - x1 * z0;
    a += c;
    cx += (x0 + x1) * c;
    cz += (z0 + z1) * c;
  }
  return [cx / (3 * a), cz / (3 * a)];
}

describe("Miami's blockout data (MI3) against its sources", () => {
  const byId = new Map(source.items.map((b) => [b.id, b]));
  const index = new Map(d.ids.map((id, i) => [id, i]));

  it('holds the four districts and the mainland and Miami Beach outer buildings on the built lands, and none on the bay islands', () => {
    const wanted = source.items.filter((b) => (['south-beach', 'south-pointe', 'brickell', 'downtown'].includes(b.district) || (b.district === 'outer' && [undefined, null, 'mainland', 'miami-beach'].includes(b.place))) && !BLOCKED.includes(b.place ?? ''));
    const on = wanted.filter((b) => {
      const [x, z] = centroid(b.outline);
      return lands.some((l) => insideLand(l, x, z));
    });
    // A centroid within a few centimetres of a land's edge can fall either way between shapely and this test.
    expect(Math.abs(on.length - d.ids.length)).toBeLessThanOrEqual(2);
    expect(d.ids.length).toBeGreaterThan(7500);
    for (const id of d.ids) {
      const b = byId.get(id)!;
      expect(b, id).toBeDefined();
      expect(BLOCKED.includes(b.place ?? ''), id).toBe(false);
    }
    expect(new Set(d.ids).size).toBe(d.ids.length);
  });

  it("ships each building's destructible flag as buildings.json has it: every building but the heroes (#1574)", () => {
    for (const b of source.items) expect(b.destructible, b.id).toBe(!MIAMI_HERO_IDS.has(b.id));
    d.ids.forEach((id, i) => expect(d.destructible[i] === 1, id).toBe(byId.get(id)!.destructible));
  });

  it("reads grid.py's hero ids from heroes.ts: the same set the stamps used", () => {
    const text = readFileSync(new URL('../../../packages/shared/src/world/miami/heroes.ts', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
    const listed = (/MIAMI_HERO_IDS[^=]*=\s*new Set(?:<[^>]*>)?\(\s*(\[[\s\S]*?\])?\s*\)/.exec(text)?.[1] ?? '').match(/'[^']*'|"[^"]*"/g) ?? [];
    expect(new Set(listed.map((q) => q.slice(1, -1)))).toEqual(new Set(MIAMI_HERO_IDS));
  });

  it('keeps every outline within 0.1 m of its source, vertex for vertex, and builds each to its roof', () => {
    let checked = 0;
    for (const [id, b] of index) {
      const src = byId.get(id)!;
      const p = d.buildingPrism[b]!;
      const rings = prismRings(d, p);
      const want = [src.outline, ...(src.holes ?? [])];
      expect(rings.length, id).toBe(want.length);
      rings.forEach((ring, k) => {
        // Quantising can merge two source vertices under 0.1 m apart: every kept vertex matches one in order.
        let j = 0;
        for (const [x, z] of ring) {
          while (j < want[k]!.length && Math.hypot(want[k]![j]![0] - x, want[k]![j]![1] - z) > 0.1) j++;
          expect(j < want[k]!.length, `${id} ring ${k}`).toBe(true);
        }
        expect(ring.length).toBeGreaterThanOrEqual(want[k]!.length - 2);
      });
      const parts = source.parts.filter((q) => q.buildingId === id);
      const base = Math.min(src.roofM, ...parts.map((q) => q.roofM));
      // A building without parts built to its landmark's roof window (the tallest prism is the base).
      const window = parts.length ? undefined : windows.get(id)?.find(([part]) => part === null)?.[1];
      expect(Math.abs(d.prismTop[p]! - (window ?? base)), id).toBeLessThanOrEqual(0.051);
      expect(d.prismBottom[p]).toBe(0);
      checked++;
    }
    expect(checked).toBe(d.ids.length);
  });

  it('draws a building with parts as its base up to the lowest part, and each part above it to its roof', () => {
    const withParts = d.ids.filter((id) => source.parts.some((q) => q.buildingId === id));
    expect(withParts.length).toBeGreaterThan(20);
    for (const id of withParts) {
      const b = index.get(id)!;
      const tops = Array.from({ length: d.buildingPrism[b + 1]! - d.buildingPrism[b]! - 1 }, (_, k) => d.prismTop[d.buildingPrism[b]! + 1 + k]!);
      const want = [...source.parts.filter((q) => q.buildingId === id).map((q) => q.roofM), ...(windows.get(id) ?? []).map(([, roof]) => roof)];
      for (const t of tops) expect(want.some((w) => Math.abs(w - t) <= 0.051), id).toBe(true);
    }
  });

  it('runs every street and lays every park on the built lands only (no causeways, bridges or bay islands)', () => {
    const onLand = (x: number, z: number) => lands.some((l) => insideLand(l, x, z));
    let off = 0;
    for (let i = 0; i < d.streetXz.length; i += 2) if (!onLand(d.streetXz[i]!, d.streetXz[i + 1]!)) off++;
    // Clipped at the coast: a point on the edge itself can round 5 cm out.
    expect(off / (d.streetXz.length / 2)).toBeLessThan(0.02);
    for (let s = 0; s < d.streetKind.length; s++) expect(d.streetWidth[s]).toBeGreaterThan(1);
    let useOff = 0;
    for (let i = 0; i < d.useXz.length; i += 2) if (!onLand(d.useXz[i]!, d.useXz[i + 1]!)) useOff++;
    expect(useOff / (d.useXz.length / 2)).toBeLessThan(0.05);
    expect(d.streetKind.length).toBeGreaterThan(8000);
    expect(d.useKind.length).toBeGreaterThan(400);
  });
});

/**
 * The spec's spot checks (docs/MIAMI-ISLAND.md section 6) on the massing as built, the prisms the game draws and
 * collides with: roofs within 0.5 m of the LiDAR value (Miami Tower's county roof part and architectural top bound
 * it), and the packet's anchor within 3 m of the built footprint. The Clevelander's anchor is a listed miss (it sits on
 * the open pool deck, about 5 m from any roof: docs/miami/approximations.md, Known spot-check misses).
 */
describe("Miami's blockout massing against the spec's spot checks (MI3)", () => {
  const marks = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'landmarks.json'), 'utf8')) as { items: { key: string; buildingId: string | null; site: Pt | null; shafts?: { key: string; site: Pt; measuredRoofM: number }[] }[] };
  const mark = (key: string) => marks.items.find((m) => m.key === key)!;
  const index = new Map(d.ids.map((id, i) => [id, i]));
  const inRing = (ring: readonly Pt[], [x, z]: Pt) => {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, zi] = ring[i]!;
      const [xj, zj] = ring[j]!;
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
    return c;
  };
  const edge = (ring: readonly Pt[], [x, z]: Pt) =>
    Math.min(
      ...ring.map(([ax, az], i) => {
        const [bx, bz] = ring[(i + 1) % ring.length]!;
        const [dx, dz] = [bx - ax, bz - az];
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
        return Math.hypot(x - ax - t * dx, z - az - t * dz);
      }),
    );
  /** A building's prisms: [bottom, top, outer ring]. */
  const prisms = (id: string) => {
    const b = index.get(id);
    expect(b, id).toBeDefined();
    return Array.from({ length: d.buildingPrism[b! + 1]! - d.buildingPrism[b!]! }, (_, k) => {
      const p = d.buildingPrism[b!]! + k;
      return { bottom: d.prismBottom[p]!, top: d.prismTop[p]!, ring: prismRings(d, p)[0]! as Pt[] };
    });
  };
  /** What a ray straight down at (x, z) meets first: the top of the highest prism over the point. */
  const roofAt = (id: string, at: Pt) => Math.max(0, ...prisms(id).filter((p) => inRing(p.ring, at)).map((p) => p.top));
  /** How far a point is from the building's built footprint (0 inside it). */
  const offFootprint = (id: string, at: Pt) => Math.min(...prisms(id).map((p) => (inRing(p.ring, at) ? 0 : edge(p.ring, at))));
  const top = (id: string) => Math.max(...prisms(id).map((p) => p.top));

  it.each([
    ['clevelander', 20.53, [98.37, -673.52], 5.19],
    ['breakwater', 15.78, [84.3, -589.34], 3],
    ['carlyle', 16.07, null, 3],
    ['panorama-tower', 252.04, null, 3],
    ['four-seasons', 236.735, null, 3],
  ] as const)('%s: roof within 0.5 m of %s m, anchor on the footprint', (key, roof, anchor, within) => {
    const m = mark(key);
    expect(Math.abs(top(m.buildingId!) - roof), key).toBeLessThanOrEqual(0.5);
    // (Anchors are the packet's, in its local frame; a landmark's own site is already the world's.)
    const at = (anchor ? world(anchor) : m.site) as Pt;
    expect(offFootprint(m.buildingId!, at), key).toBeLessThanOrEqual(within);
  });

  it('Breakwater: the built footprint is centred within 3 m of the anchor, and the roof over it is the main roof', () => {
    const id = mark('breakwater').buildingId!;
    expect(dist(centroid(prisms(id)[0]!.ring), world([84.3, -589.34]))).toBeLessThanOrEqual(3);
    expect(Math.abs(roofAt(id, world([84.3, -589.34])) - 15.78)).toBeLessThanOrEqual(0.5);
  });

  it('Miami Tower: roof part within 0.5 m of 184.10 m and under the 190.5 m top; anchor within 3 m of the footprint', () => {
    const id = mark('miami-tower').buildingId!;
    expect(Math.abs(top(id) - 184.1)).toBeLessThanOrEqual(0.5);
    expect(top(id)).toBeLessThanOrEqual(190.5);
    expect(offFootprint(id, world([-5959.72, 313.2]))).toBeLessThanOrEqual(3);
  });

  it('Brickell City Centre: three shafts, each roof within 0.5 m of its LiDAR window at its own roof sample', () => {
    const bcc = mark('brickell-city-centre');
    expect(bcc.shafts?.length).toBe(3);
    const id = mark('brickell-city-centre-rise').buildingId!;
    for (const s of bcc.shafts!) {
      expect(Math.abs(roofAt(id, s.site) - s.measuredRoofM), s.key).toBeLessThanOrEqual(0.5);
    }
  });
});

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
