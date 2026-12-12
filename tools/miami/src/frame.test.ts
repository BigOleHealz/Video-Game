/**
 * The Miami data frame (#1644, docs/miami/ARCHITECTURE.md section 3, "Data frames"): every committed data file holds
 * packet-local metres and says so, and only the generated output is placed in the world, through the one segments table
 * (tools/miami/py/frame.py SEGMENTS, shared world/miami/frame.ts MIAMI_SEGMENTS). A move of the origin is a change of that
 * table and a re-run of the generators (tools/miami/py/reframe.py): no data file changes.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MIAMI_ORIGIN as GAME_ORIGIN, MIAMI_SEGMENTS, miamiToLocal, miamiToWorld, type MiamiSegment } from '../../../packages/shared/src/world/miami/frame';
import {
  FRAME_FIELDS,
  MIAMI_DATA_DIR,
  MIAMI_DATA_FRAME,
  MIAMI_ORIGIN,
  miamiDataFiles,
  miamiFilesOffFrame,
  pairsIn,
  placeDoc,
  readLocal,
  type Pt,
} from './data';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const FRAME_PY = readFileSync(join(ROOT, 'tools/miami/py/frame.py'), 'utf8');
// Generated, not data: blockout.py writes the tile index in world metres beside the blockout module it indexes.
const GENERATED = ['assets/miami/tiles/index.json'];
// Shipped bytes the Miami data hash (#1578) and the built tables' source hashes cover: labelled in a commit of their own,
// which changes that hash (docs/miami/ARCHITECTURE.md section 3). They hold no world position either way.
const HASHED_UNLABELLED = ['assets/miami/ground/ground.json', 'assets/miami/places.json', 'assets/miami/water/bathymetry.json'];

/** frame.py SEGMENTS, read from its source (one row per line: id, north, south, origin). */
function pySegments(): MiamiSegment[] {
  const block = FRAME_PY.match(/^SEGMENTS = \(\n([\s\S]*?)\n\)/m)![1]!;
  const num = (v: string, open: number) => (v === 'None' ? open : Number(v));
  return [...block.matchAll(/\{"id": "([\w-]+)", "north": (None|-?[\d.]+), "south": (None|-?[\d.]+), "origin": (MIAMI_ORIGIN|\((-?[\d.]+), (-?[\d.]+)\))\}/g)].map((m) => ({
    id: m[1]!,
    north: num(m[2]!, -Infinity),
    south: num(m[3]!, Infinity),
    origin: m[4] === 'MIAMI_ORIGIN' ? { x: MIAMI_ORIGIN[0], z: MIAMI_ORIGIN[1] } : { x: Number(m[5]), z: Number(m[6]) },
  }));
}

describe('the Miami frame: one origin, one segments table (docs/miami/ARCHITECTURE.md section 3)', () => {
  it('has one origin: the game, this tool and the Python pipeline agree', () => {
    expect([...MIAMI_ORIGIN]).toEqual([GAME_ORIGIN.x, GAME_ORIGIN.z]);
    const py = FRAME_PY.match(/^MIAMI_ORIGIN = \((-?[\d.]+), (-?[\d.]+)\)/m);
    expect(py && [Number(py[1]), Number(py[2])]).toEqual([...MIAMI_ORIGIN]);
  });

  it('has one segments table: frame.py SEGMENTS row for row as frame.ts MIAMI_SEGMENTS, bands in order, origins whole tiles apart', () => {
    const rows = MIAMI_SEGMENTS.map((s) => ({ id: s.id, north: s.north, south: s.south, origin: { ...s.origin } }));
    expect(pySegments()).toEqual(rows);
    expect(rows.length).toBeGreaterThanOrEqual(1);
    rows.forEach((s, i) => {
      expect(s.north, s.id).toBeLessThan(s.south);
      if (i > 0) expect(s.north, s.id).toBeGreaterThanOrEqual(rows[i - 1]!.south);
      expect(Math.abs(s.origin.x - MIAMI_ORIGIN[0]) % 256, s.id).toBe(0);
      expect(Math.abs(s.origin.z - MIAMI_ORIGIN[1]) % 256, s.id).toBe(0);
    });
    // Each placed band holds its own segment's points, and nothing else's.
    for (const s of rows) {
      const z = Number.isFinite(s.north) ? s.north : Number.isFinite(s.south) ? s.south - 1 : 0;
      const w = miamiToWorld(10, z);
      expect(w).toEqual({ x: 10 + s.origin.x, z: z + s.origin.z });
      expect(miamiToLocal(w.x, w.z)).toEqual({ x: 10, z });
    }
  });
});

describe('the Miami data files: packet-local, and say so (#1644)', () => {
  const files = miamiDataFiles().filter((f) => !GENERATED.includes(f));

  it('labels every committed data file `"frame": "packet-local"`', () => {
    expect(files.length).toBeGreaterThan(25);
    expect(miamiFilesOffFrame(files)).toEqual(HASHED_UNLABELLED);
  });

  it('fails on a file without the label (or with a pre-#1644 frame object)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'miami-frame-'));
    writeFileSync(join(dir, 'labelled.json'), JSON.stringify({ meta: { frame: MIAMI_DATA_FRAME }, items: [] }));
    writeFileSync(join(dir, 'top.json'), JSON.stringify({ frame: MIAMI_DATA_FRAME, items: [] }));
    writeFileSync(join(dir, 'bare.json'), JSON.stringify({ meta: { generated: 'x' }, items: [] }));
    writeFileSync(join(dir, 'world.json'), JSON.stringify({ meta: { frame: { miamiOrigin: [4500, -8188] } }, items: [] }));
    expect(miamiFilesOffFrame(['labelled.json', 'top.json', 'bare.json', 'world.json'], dir)).toEqual(['bare.json', 'world.json']);
  });

  it('records no world origin in any data file, and names a position key for every file that holds positions', () => {
    for (const f of files) expect(readFileSync(join(ROOT, f), 'utf8'), f).not.toContain('"miamiOrigin"');
    for (const f of [...Object.keys(FRAME_FIELDS.pairs), ...FRAME_FIELDS.cells]) expect(files, f).toContain(f);
  });

  it("keeps civic.json's site controls in the frame where its outlines are (regression: a merge left them 12 km away)", () => {
    const civic = readLocal<{ siteControls: { xz?: Pt }[] }>('civic.json');
    let n = 0;
    for (const c of civic.siteControls) {
      if (!c.xz) continue;
      n++;
      expect(c.xz[1], JSON.stringify(c.xz)).toBeGreaterThan(-3000);
      expect(c.xz[1], JSON.stringify(c.xz)).toBeLessThan(3400);
    }
    expect(n).toBeGreaterThan(0);
  });
});

describe('the placed view: TS and Python place the data alike', () => {
  const py = spawnSync('python3', ['-c', 'import pyproj'], { encoding: 'utf8' });
  it.skipIf(py.status !== 0)('readPlaced gives every position and cell frame.py load_placed gives, bit for bit', () => {
    const files = [...new Set([...Object.keys(FRAME_FIELDS.pairs), ...FRAME_FIELDS.cells])];
    const script = `
import json, sys
sys.path.insert(0, ${JSON.stringify(join(ROOT, 'tools/miami/py'))})
import frame
out = {}
for rel in ${JSON.stringify(files)}:
    p = frame.ROOT / rel
    d = frame.load_placed(p)
    out[rel] = {"pairs": frame.pairs_in(d, frame.fields_of(p), []), "cells": [c["cell"] for c in frame.cells_in(d, [])] if p.resolve() in frame.CELL_FIELDS else []}
print(json.dumps(out))
`;
    const r = spawnSync('python3', ['-c', script], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 });
    expect(r.status, r.stderr).toBe(0);
    const want = JSON.parse(r.stdout) as Record<string, { pairs: Pt[]; cells: Pt[] }>;
    for (const rel of files) {
      const doc = placeDoc(JSON.parse(readFileSync(join(ROOT, rel), 'utf8')) as unknown, join(ROOT, rel));
      const pairs = pairsIn(doc, FRAME_FIELDS.pairs[rel] ?? []);
      expect(pairs.length, rel).toBe(want[rel]!.pairs.length);
      expect(pairs.length + want[rel]!.cells.length, rel).toBeGreaterThan(0);
      const off = pairs.filter((p, i) => p[0] !== want[rel]!.pairs[i]![0] || p[1] !== want[rel]!.pairs[i]![1]);
      expect(off.slice(0, 3), rel).toEqual([]);
      if (FRAME_FIELDS.cells.includes(rel)) {
        const cells: Pt[] = [];
        const visit = (d: unknown): void => {
          if (Array.isArray(d)) d.forEach(visit);
          else if (d && typeof d === 'object') {
            const c = (d as { cell?: unknown }).cell;
            if (Array.isArray(c) && c.length === 2) cells.push(c as Pt);
            Object.values(d).forEach(visit);
          }
        };
        visit(doc);
        expect(cells, rel).toEqual(want[rel]!.cells);
      }
    }
  }, 120_000);
});

// A move of the origin by whole tiles (256 m east, 512 m north): the generated output moves by exactly that, the data
// doesn't change.
const MOVE = { x: 256, z: -512 } as const;
/**
 * A generated ring (decimetres) after the move against before it: every vertex moved by the move, give or take the one
 * decimetre a world-metre quantisation may round the other way where a coordinate sits on a half decimetre.
 */
function expectMovedRing(after: number[][], before: number[][], id: string): void {
  expect(after.length, id).toBe(before.length);
  after.forEach(([x, z], i) => {
    expect(Math.abs(x! - (before[i]![0]! + MOVE.x * 10)), id).toBeLessThanOrEqual(1);
    expect(Math.abs(z! - (before[i]![1]! + MOVE.z * 10)), id).toBeLessThanOrEqual(1);
  });
}
const moved: MiamiSegment[] = MIAMI_SEGMENTS.map((s) => ({ ...s, origin: { x: s.origin.x + MOVE.x, z: s.origin.z + MOVE.z } }));

describe('a move of the Miami origin (#1644 AC3)', () => {
  interface B {
    id: string;
    outline: Pt[];
    owner: Pt;
    cell: Pt;
  }
  const path = join(MIAMI_DATA_DIR, 'buildings.json');
  const data = readLocal<{ meta: unknown; items: B[] }>('buildings.json');
  const fixture = { meta: data.meta, items: data.items.filter((_, i) => i % 997 === 0).slice(0, 12) };
  const bytes = JSON.stringify(fixture);
  const dm = (v: number) => Math.round(v / 0.1);
  // A small generator, as blockout.py writes the blockout: each outline in decimetres, the owner, its cell and tile.
  const generate = (segments: readonly MiamiSegment[]) =>
    placeDoc(structuredClone(fixture), path, segments).items.map((b) => ({
      id: b.id,
      ring: b.outline.map(([x, z]) => [dm(x), dm(z)]),
      owner: [dm(b.owner[0]), dm(b.owner[1])],
      cell: b.cell,
      tile: [b.cell[0] >> 2, b.cell[1] >> 2],
    }));

  it('moves only the placed output, by exactly the move, and leaves the data as it is (TS placement)', () => {
    const at = generate(MIAMI_SEGMENTS);
    const after = generate(moved);
    expect(JSON.stringify(fixture)).toBe(bytes);
    expect(after.length).toBe(fixture.items.length);
    after.forEach((b, i) => {
      const a = at[i]!;
      expectMovedRing(b.ring, a.ring, b.id);
      expect(b.owner, b.id).toEqual([a.owner[0]! + MOVE.x * 10, a.owner[1]! + MOVE.z * 10]);
      expect(b.cell, b.id).toEqual([a.cell[0] + MOVE.x / 64, a.cell[1] + MOVE.z / 64]);
      expect(b.tile, b.id).toEqual([a.tile[0]! + MOVE.x / 256, a.tile[1]! + MOVE.z / 256]);
    });
    // The fixture's own numbers are the packet-local ones on disk.
    expect(fixture.items[0]!.outline[0]).toEqual(data.items[0]!.outline[0]);
  });

  const py = spawnSync('python3', ['-c', 'import shapely, pyproj, numpy'], { encoding: 'utf8' });
  it.skipIf(py.status !== 0)('regenerates through the Python frame: blockout rows and grid stamps move, the data file keeps its bytes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'miami-move-'));
    const script = `
import copy, json, sys
from pathlib import Path
sys.path.insert(0, ${JSON.stringify(join(ROOT, 'tools/miami/py'))})
import frame, build, blockout, grid
src = json.loads((frame.OUT / "buildings.json").read_text("utf-8"))
f = (Path(${JSON.stringify(dir)}).resolve() / "buildings.json")
build.write(f, {"meta": src["meta"], "items": [b for i, b in enumerate(src["items"]) if i % 997 == 0][:12], "parts": []})
frame.PLACED_FIELDS[f] = frame.PLACED_FIELDS[(frame.OUT / "buildings.json").resolve()]
frame.CELL_FIELDS.add(f)
data = f.read_bytes()

def regenerate():
    doc = frame.load_placed(f)
    stamped = grid.stamp(doc["items"])
    rows = [{"id": b["id"], "ring": blockout.qring(b["outline"]), "cell": b["cell"], "tile": list(grid.tile_of_cell(*b["cell"]))} for b in doc["items"]]
    build.write(f, frame.unplace(doc, f))
    return {"stamped": stamped, "rows": rows, "same": f.read_bytes() == data}

at = regenerate()
frame.SEGMENTS = tuple({**s, "origin": (s["origin"][0] + ${MOVE.x}, s["origin"][1] + ${MOVE.z})} for s in frame.SEGMENTS)
frame.MIAMI_ORIGIN = frame.SEGMENTS[0]["origin"]
after = regenerate()
print(json.dumps({"at": at, "after": after}))
`;
    const r = spawnSync('python3', ['-c', script], { cwd: ROOT, encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    type Run = { stamped: number; same: boolean; rows: { id: string; ring: number[][]; cell: number[]; tile: number[] }[] };
    const { at, after } = JSON.parse(r.stdout) as { at: Run; after: Run };
    // The data is current and comes back byte for byte at either origin: nothing to move.
    expect([at.stamped, after.stamped, at.same, after.same]).toEqual([0, 0, true, true]);
    expect(after.rows.length).toBe(at.rows.length);
    expect(at.rows.length).toBeGreaterThanOrEqual(8);
    after.rows.forEach((b, i) => {
      const a = at.rows[i]!;
      expectMovedRing(b.ring, a.ring, b.id);
      expect(b.cell, b.id).toEqual([a.cell[0]! + MOVE.x / 64, a.cell[1]! + MOVE.z / 64]);
      expect(b.tile, b.id).toEqual([a.tile[0]! + MOVE.x / 256, a.tile[1]! + MOVE.z / 256]);
    });
  }, 60_000);
});
