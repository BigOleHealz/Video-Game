import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CELL_SIZE, cellOf } from '../cells';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { blockoutTiles, decodeBlockout } from './blockout';
import { blockoutColliderParts } from './blockout-physics';
import { miamiToWorld } from './frame';
import { cellInTile, cellPlace, districtOfTile, MIAMI_CELL, MIAMI_TILE, miamiCellKey, squareIndex, squareSize, tileAt, tileCentre, tileKey, tileOf, tileOfCell } from './grid';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);

describe("Miami's grid (F1 #1569, docs/miami/ARCHITECTURE.md section 4)", () => {
  it('is the world cell, four by four cells a tile, and squares of whole tiles', () => {
    expect(MIAMI_CELL).toBe(CELL_SIZE);
    expect(MIAMI_TILE).toBe(4 * CELL_SIZE);
    // Points round Miami (packet-local, so this holds wherever MIAMI_ORIGIN puts it) and either side of zero.
    for (let i = 0; i < 2000; i++) {
      const p = miamiToWorld(((i * 7919) % 9000) - 8100 + i / 7, ((i * 104729) % 6000) - 2300 - i / 3);
      const { cx, cz } = cellOf(p.x, p.z);
      const t = tileAt(p.x, p.z);
      expect(t).toEqual(tileOfCell(cx, cz));
      expect(t).toEqual({ tx: Math.floor(p.x / (4 * CELL_SIZE)), tz: Math.floor(p.z / (4 * CELL_SIZE)) });
      for (const n of [1, 2, 8]) expect(squareIndex(p.x, n)).toBe(Math.floor(p.x / squareSize(n)));
      expect(tileOf(tileKey(t.tx, t.tz))).toEqual(t);
    }
    expect(tileOfCell(-1, -4)).toEqual({ tx: -1, tz: -1 });
    expect(tileOfCell(-5, 3)).toEqual({ tx: -2, tz: 0 });
    expect(tileCentre(tileKey(-1, 2))).toEqual({ x: -MIAMI_TILE / 2, z: 2.5 * MIAMI_TILE });
    expect(() => squareIndex(0, 3)).toThrow();
    for (const [cx, cz] of [[-5, 3], [0, 0], [7, -1], [-1, -8]] as const) {
      const { tx, tz } = tileOfCell(cx, cz);
      expect(cellInTile(tx, tz, cellPlace(cx, cz))).toEqual({ cx, cz });
    }
  });

  it("gives each building one cell, one tile and one district, the colliders' and the decode's alike", () => {
    const tiles = blockoutTiles(d);
    let seen = 0;
    for (const [key, buildings] of tiles) {
      const { tx, tz } = tileOf(key);
      expect(districtOfTile(d, tx, tz)).not.toBeNull();
      for (const b of buildings) {
        const cell = tileOf(d.buildingCell[b]!);
        expect(tileOfCell(cell.tx, cell.tz)).toEqual({ tx, tz });
        expect(d.buildingTile[b]).toBe(key);
        seen++;
      }
    }
    expect(seen).toBe(d.ids.length);
    // The buildings come a tile at a time (the encoding's promise, and what a per-tile decode will lean on).
    for (let b = 1; b < d.ids.length; b++) if (d.buildingTile[b] !== d.buildingTile[b - 1]) expect(tiles.get(d.buildingTile[b]!)![0]).toBe(b);
    // Every collider part holds buildings of its own tile only, and every building is in exactly one part.
    const parted = new Uint8Array(d.ids.length);
    for (const part of blockoutColliderParts(d)) {
      expect(Math.floor(part.key / 64)).toBe(part.tile);
      for (const b of part.buildings) {
        expect(d.buildingTile[b]).toBe(part.tile);
        parted[b]!++;
      }
    }
    expect(parted.every((n) => n === 1)).toBe(true);
    expect(d.districts.map((x) => x.id)).toEqual(['south-beach', 'brickell', 'downtown', 'islands', 'crossings']);
    expect(d.districts.map((x) => x.slot)).toEqual([1, 2, 3, 4, 5]);
    expect(districtOfTile(d, 0, 0)).toBeNull();
    expect(miamiCellKey(3, -2)).toBe(tileKey(3, -2));
  });

  it('is the only place Miami code turns a position into a cell, tile or square', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const root = join(here, '../../../../..');
    const files = [
      ...readdirSync(here).map((f) => join(here, f)),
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
