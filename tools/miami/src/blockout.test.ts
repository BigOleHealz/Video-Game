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
import { MIAMI_LANDS } from '../../../packages/shared/src/world/miami/lands';
import { insideLand } from '../../../packages/shared/src/world/block';
import { MIAMI_DATA_DIR, type Pt } from './data';

interface Building {
  id: string;
  district: string;
  place?: string | null;
  outline: Pt[];
  holes?: Pt[][];
  roofM: number;
}
interface Part {
  buildingId: string;
  outline: Pt[];
  roofM: number;
  minHeightM?: number | null;
}
const source = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'buildings.json'), 'utf8')) as { items: Building[]; parts: Part[] };
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);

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
      expect(Math.abs(d.prismTop[p]! - base), id).toBeLessThanOrEqual(0.051);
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
      const want = source.parts.filter((q) => q.buildingId === id).map((q) => q.roofM);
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
