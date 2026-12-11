/**
 * F1 (#1569, docs/miami/ARCHITECTURE.md section 4): the shipped grid data against itself and the game's grid.ts.
 * - Every building in buildings.json has an owner point inside its footprint (holes out) and the cell holding it
 *   (py/grid.py stamps both).
 * - The blockout ships each building's cell as buildings.json has it, and its tile is that cell's.
 * - assets/miami/tiles/index.json (py/blockout.py) lists every tile that owns a building once, each in exactly one
 *   district, with the counts, boxes and collider triangles of the decoded data, at the current MIAMI_ORIGIN.
 * Byte-for-byte reruns: `python3 grid.py --check` and `python3 blockout.py --check` (py/) fail on any drift.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { blockoutTiles, decodeBlockout } from '../../../packages/shared/src/world/miami/blockout';
import { prismTriangles } from '../../../packages/shared/src/world/miami/blockout-physics';
import { districtOfTile, miamiCellKey, miamiCellOf, MIAMI_CELL, MIAMI_DISTRICT_SLOT_MAX, MIAMI_DISTRICT_SLOTS, MIAMI_DISTRICTS, MIAMI_TILE, tileKey, tileOf } from '../../../packages/shared/src/world/miami/grid';
import { MIAMI_DATA_DIR, MIAMI_ORIGIN, type Pt } from './data';

interface Building {
  id: string;
  outline: Pt[];
  holes?: Pt[][];
  owner: Pt;
  cell: [number, number];
}
interface TileIndex {
  version: number;
  cell: number;
  tile: number;
  miamiOrigin: [number, number];
  districts: { id: string; slot: number; chunk: string; tiles: [number, number][] }[];
  tiles: { t: [number, number]; district: number; bounds: [number, number, number, number, number]; buildings: number; colliderTris: number }[];
}

const buildings = (JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'buildings.json'), 'utf8')) as { items: Building[] }).items;
const index = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'tiles', 'index.json'), 'utf8')) as TileIndex;
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);

function inside(ring: readonly Pt[], x: number, z: number): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

describe("Miami's grid data (F1 #1569)", () => {
  it("holds the canonical districts' ids, slots and chunks the game's eager table has (MI2's destruction slots, F6 #1574)", () => {
    // tiles/index.json is the record; grid.ts MIAMI_DISTRICTS is the copy the game reads before the blockout loads.
    expect(index.districts.map(({ id, slot, chunk }) => ({ id, slot, chunk }))).toEqual(MIAMI_DISTRICTS);
    expect(Object.fromEntries(index.districts.map((x) => [x.id, x.slot]))).toEqual(MIAMI_DISTRICT_SLOTS);
    expect(Math.max(...index.districts.map((x) => x.slot))).toBe(MIAMI_DISTRICT_SLOT_MAX);
    expect(new Set(index.districts.map((x) => x.slot)).size).toBe(index.districts.length);
  });

  it('gives every building an owner point inside its footprint, and the cell holding it', () => {
    let offCentroid = 0;
    for (const b of buildings) {
      const [x, z] = b.owner;
      expect(inside(b.outline, x, z) && !(b.holes ?? []).some((h) => inside(h, x, z)), b.id).toBe(true);
      const { cx, cz } = miamiCellOf(x, z);
      expect(b.cell, b.id).toEqual([cx, cz]);
      // (Counted for the report: owners that are not the mean vertex's cell, MI3's old rule.)
      const mx = b.outline.reduce((s, p) => s + p[0], 0) / b.outline.length;
      const mz = b.outline.reduce((s, p) => s + p[1], 0) / b.outline.length;
      const m = miamiCellOf(mx, mz);
      if (m.cx !== cx || m.cz !== cz) offCentroid++;
    }
    expect(buildings.length).toBeGreaterThan(9000);
    expect(offCentroid).toBeLessThan(600);
  });

  it("ships each blockout building's cell as buildings.json has it", () => {
    const byId = new Map(buildings.map((b) => [b.id, b]));
    d.ids.forEach((id, i) => {
      const [cx, cz] = byId.get(id)!.cell;
      expect(d.buildingCell[i], id).toBe(miamiCellKey(cx, cz));
    });
  });

  it('indexes every tile that owns a building once, each in exactly one district, as the blockout has them', () => {
    expect([index.version, index.cell, index.tile]).toEqual([1, MIAMI_CELL, MIAMI_TILE]);
    expect(index.miamiOrigin).toEqual([...MIAMI_ORIGIN]);
    expect(index.districts.map(({ id, slot, chunk }) => ({ id, slot, chunk }))).toEqual(d.districts);
    const tiles = blockoutTiles(d);
    expect(index.tiles.length).toBe(tiles.size);
    const listed = new Map<number, number>();
    index.districts.forEach((dist, i) => {
      for (const [tx, tz] of dist.tiles) {
        expect(listed.has(tileKey(tx, tz)), `${tx},${tz} in two districts`).toBe(false);
        listed.set(tileKey(tx, tz), i);
      }
    });
    expect(listed.size).toBe(tiles.size);
    for (const t of index.tiles) {
      const key = tileKey(t.t[0], t.t[1]);
      const own = tiles.get(key)!;
      expect(own, `${t.t}`).toBeDefined();
      expect(listed.get(key)).toBe(t.district);
      expect(districtOfTile(d, t.t[0], t.t[1])).toEqual(d.districts[t.district]);
      expect(t.buildings).toBe(own.length);
      let [x0, z0, x1, z1, top, tris] = [Infinity, Infinity, -Infinity, -Infinity, 0, 0];
      for (const b of own) {
        for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
          tris += prismTriangles(d, p);
          top = Math.max(top, d.prismTop[p]!);
          for (let v = d.ringStart[d.prismRing[p]!]!; v < d.ringStart[d.prismRing[p + 1]!]!; v++) {
            [x0, x1] = [Math.min(x0, d.xz[v * 2]!), Math.max(x1, d.xz[v * 2]!)];
            [z0, z1] = [Math.min(z0, d.xz[v * 2 + 1]!), Math.max(z1, d.xz[v * 2 + 1]!)];
          }
        }
      }
      [x0, z0, x1, z1, top].forEach((v, i) => expect(t.bounds[i]!, `${t.t} bounds[${i}]`).toBeCloseTo(v, 4));
      expect(t.colliderTris).toBe(tris);
      // A tile's buildings reach past its square (485 footprints are wider than a cell) but are owned inside it.
      const { tx, tz } = tileOf(key);
      expect(tx).toBe(t.t[0]);
      expect(tz).toBe(t.t[1]);
    }
  });

  it('is the only place Miami code turns a position into a cell, tile or square', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
    const shared = join(root, 'packages/shared/src/world/miami');
    const files = [
      ...readdirSync(shared).map((f) => join(shared, f)),
      ...readdirSync(join(root, 'packages/client/src/miami')).map((f) => join(root, 'packages/client/src/miami', f)),
      join(root, 'packages/server/src/miami-zone.ts'),
    ].filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('-data.ts') && !f.endsWith('/grid.ts'));
    // Dividing by a cell or tile size (a literal or a constant), or unpacking a tile key by hand.
    const banned = /\/\s*\(?\s*(64|128|256|512|1024|2048|4096|MIAMI_TILE|MIAMI_CELL|CELL_SIZE|TILE_CELLS|[A-Z_]*_TILES?)\b|\b65536\b|>>\s*2\b/;
    const hits: string[] = [];
    for (const f of files) {
      readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (banned.test(line.replace(/\/\/.*$|^\s*\*.*$/, ''))) hits.push(`${relative(root, f)}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(hits).toEqual([]);
  });
});
