import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, landBounds, MIAMI_LANDS, type MiamiBlockout } from '@game/shared';
import { bakeMap, bakeMiami, drawMiamiBlockout, MIAMI_MAP_PX, type BakedMap } from './map-bake';

/** A canvas that only counts what's drawn on it: enough for the bakes, with no DOM. */
function fakeCanvas(): { width: number; height: number; strokes: number; fills: number; getContext: () => unknown } {
  const c = { width: 0, height: 0, strokes: 0, fills: 0, getContext: () => ctx };
  const ctx: unknown = new Proxy({}, {
    get: (_t, k) => {
      if (k === 'createImageData') return (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) });
      if (k === 'stroke') return () => void c.strokes++;
      if (k === 'fill') return () => void c.fills++;
      return () => undefined;
    },
    set: () => true,
  });
  return c;
}

const had = (globalThis as { document?: unknown }).document;
beforeAll(() => {
  (globalThis as { document?: unknown }).document = { createElement: () => fakeCanvas() };
});
afterAll(() => {
  (globalThis as { document?: unknown }).document = had;
});

/** The world box an image covers. */
const box = (b: BakedMap) => ({ west: b.x0, north: b.z0, east: b.x0 + b.canvas.width / b.scale, south: b.z0 + b.canvas.height / b.scale });
const overlaps = (a: ReturnType<typeof box>, b: { west: number; east: number; north: number; south: number }) => a.west < b.east && b.west < a.east && a.north < b.south && b.north < a.south;

describe("real Miami's map image (docs/MIAMI-ISLAND.md section 8, MI3)", () => {
  const miami = landBounds([...MIAMI_LANDS]);

  it('is never drawn on the city map or its islands\' images (they would stretch over 10 km)', () => {
    const baked = bakeMap(CITY_WITH_BASE, 2);
    for (const b of [baked, ...baked.tiles]) expect(overlaps(box(b), miami)).toBe(false);
  });

  it('gets one image of its own, phone-sized, over every Miami land', () => {
    const t = bakeMiami(CITY_WITH_BASE)!;
    expect(t.canvas.width).toBeLessThanOrEqual(MIAMI_MAP_PX);
    expect(t.canvas.height).toBeLessThanOrEqual(MIAMI_MAP_PX);
    expect(Math.max(t.canvas.width, t.canvas.height)).toBe(MIAMI_MAP_PX);
    const b = box(t);
    expect(b.west <= miami.west && b.east >= miami.east && b.north <= miami.north && b.south >= miami.south).toBe(true);
    // One fill per land: Miami's lands and no other.
    expect((t.canvas as unknown as { fills: number }).fills).toBe(MIAMI_LANDS.length);
  });

  it('is left out of a layout without Miami', () => {
    expect(bakeMiami({ lands: CITY_WITH_BASE.lands.filter((l) => !l.zone) })).toBeNull();
  });

  it('draws the main and side streets from the lazy blockout, not its walks or lanes', () => {
    const t = bakeMiami(CITY_WITH_BASE)!;
    const c = t.canvas as unknown as { strokes: number; fills: number };
    const [strokes, fills] = [c.strokes, c.fills];
    // Four streets: a main road, a side street, a service lane (too narrow) and a paved walk.
    const d: Pick<MiamiBlockout, 'streetKind' | 'streetWidth' | 'streetStart' | 'streetXz' | 'useKind' | 'useRing' | 'useRingStart' | 'useXz'> = {
      streetKind: Uint8Array.from([0, 0, 0, 1]),
      streetWidth: Float32Array.from([13, 7, 4, 3]),
      streetStart: Uint32Array.from([0, 2, 4, 6, 8]),
      streetXz: Float64Array.from([4300, 3000, 4400, 3000, 4300, 3100, 4400, 3100, 4300, 3200, 4400, 3200, 4300, 3300, 4400, 3300]),
      useKind: Uint8Array.from([0]),
      useRing: Uint32Array.from([0, 1]),
      useRingStart: Uint32Array.from([0, 3]),
      useXz: Float64Array.from([4300, 3000, 4400, 3000, 4400, 3100]),
    };
    drawMiamiBlockout(t, d);
    expect(c.strokes - strokes).toBe(2);
    expect(c.fills - fills).toBe(1);
  });
});

describe("the client's first download", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const shared = resolve(here, '../../shared/src');

  /** Every module main.ts pulls in by static import (type-only imports and dynamic import() left out, as the bundler does). */
  function staticGraph(entry: string): Set<string> {
    const seen = new Set<string>();
    const todo = [entry];
    const find = (from: string, spec: string): string | null => {
      if (spec === '@game/shared') return resolve(shared, 'index.ts');
      if (spec.startsWith('@game/shared/')) return `package:${spec}`;
      if (!spec.startsWith('.')) return null;
      const base = resolve(dirname(from), spec.replace(/\?.*$/, '').replace(/\.js$/, ''));
      for (const f of [base, `${base}.ts`, resolve(base, 'index.ts')]) if (/\.ts$/.test(f) && existsSync(f)) return f;
      return null;
    };
    while (todo.length) {
      const f = todo.pop()!;
      if (seen.has(f)) continue;
      seen.add(f);
      if (f.startsWith('package:')) continue;
      const src = readFileSync(f, 'utf8');
      const re = /(?:^|[\n;])\s*(?:import|export)\s+(type\s+)?(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/g;
      for (let m = re.exec(src); m; m = re.exec(src)) {
        if (m[1]) continue;
        const to = find(f, m[2]!);
        if (to) todo.push(to);
      }
    }
    return seen;
  }

  it("doesn't import Miami's blockout data or its coast rings (the lazy Miami chunks load them)", () => {
    const graph = staticGraph(resolve(here, 'main.ts'));
    // The walk reached the map and the shared index.
    expect(graph.has(resolve(here, 'map-ui.ts'))).toBe(true);
    expect(graph.has(resolve(shared, 'world/miami/lands.ts'))).toBe(true);
    expect([...graph].filter((f) => f.includes('miami-blockout') || f.endsWith('blockout-data.ts') || f.includes('miami-coast') || f.endsWith('coast-data.ts'))).toEqual([]);
    expect(graph.has(resolve(here, 'miami/coast.ts'))).toBe(false);
    expect(graph.has(resolve(here, 'miami/miami-view.ts'))).toBe(false);
  });
});
