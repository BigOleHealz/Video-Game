/**
 * Miami's street trees and palms (#1445): the shipped assets/miami/street-trees.json is exactly the shared placement's
 * output (miamiTreePoses, re-run here), and the placement keeps the ticket's rules: every mapped tree at its place, no
 * default tree near one, street pits clear of footprints, carriageways, lamps, crossings and stops, Brickell Avenue's
 * royal palm rows, planting density from the hint and never from points, heights per species.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MIAMI_CELL, miamiCellKey, miamiCellOf } from '../../../packages/shared/src/world/miami/grid';
import { Footprints, PointGrid, SegGrid, segDistance } from '../../../packages/shared/src/world/miami/street-lights';
import {
  MIAMI_DEFAULT_DENSITY,
  MIAMI_PLANTING,
  MIAMI_TREE_CROSSWALK_CLEAR,
  MIAMI_TREE_KERB_SETBACK,
  MIAMI_TREE_LAMP_CLEAR,
  MIAMI_TREE_MAPPED_CLEAR,
  MIAMI_TREE_SPECS,
  MIAMI_TREE_STOP_CLEAR,
  miamiTreePoses,
} from '../../../packages/shared/src/world/miami/street-trees';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { computeStreetTrees, formatStreetTrees, STREET_TREES_FILE, streetTreesInput } from './street-trees';

const input = streetTreesInput();
const trees = miamiTreePoses(input);
const mapped = trees.filter((t) => t.source === 'mapped');
const street = trees.filter((t) => t.source === 'street');

describe('Miami street trees (#1445)', () => {
  it('ships exactly what the shared placement makes, and the placement is the same twice', () => {
    expect(readFileSync(STREET_TREES_FILE, 'utf8')).toBe(formatStreetTrees(computeStreetTrees()));
    const again = miamiTreePoses(streetTreesInput());
    expect(again.length).toBe(trees.length);
    expect(again.every((t, i) => t.x === trees[i]!.x && t.z === trees[i]!.z && t.species === trees[i]!.species && t.height === trees[i]!.height && t.yaw === trees[i]!.yaw)).toBe(true);
  });

  it('stands all 3,542 OpenStreetMap trees within 0.1 m of their places, with no default tree within 4 m of one', () => {
    expect(input.mapped.length).toBe(3542);
    expect(mapped.length).toBe(3542);
    input.mapped.forEach(([x, z], i) => expect(Math.hypot(mapped[i]!.x - x, mapped[i]!.z - z)).toBeLessThan(0.1));
    const grid = new PointGrid(8);
    for (const m of mapped) grid.add(m.x, m.z);
    const near = trees.filter((t) => t.source !== 'mapped' && grid.any(t.x, t.z, MIAMI_TREE_MAPPED_CLEAR));
    expect(near.length).toBe(0);
  });

  it('keeps street pits in the furniture band, out of footprints, carriageways, crosswalk landings, stops and clear of lamps', () => {
    const d = input.blockout;
    const asphalt = new SegGrid(16);
    for (let i = 0; i < d.streetKind.length; i++) {
      if (d.streetKind[i] !== 0) continue;
      const half = d.streetWidth[i]! / 2;
      for (let p = d.streetStart[i]!; p < d.streetStart[i + 1]! - 1; p++) asphalt.add(d.streetXz[p * 2]!, d.streetXz[p * 2 + 1]!, d.streetXz[p * 2 + 2]!, d.streetXz[p * 2 + 3]!, half, half + 2);
    }
    const footprints = new Footprints(d);
    const lamps = new PointGrid(8);
    for (const [x, z] of input.lamps) lamps.add(x, z);
    const landings = new PointGrid(8);
    for (const s of input.streets) {
      if (s.subclass !== 'crosswalk' && s.subclass !== 'driveway') continue;
      for (const p of [s.points[0]!, s.points[s.points.length - 1]!]) landings.add(p[0], p[1]);
    }
    const stops = new PointGrid(8);
    for (const p of input.furniture.points) {
      if (p.kind === 'street-lamp') continue;
      const w = miamiToWorld(p.x, p.z);
      stops.add(w.x, w.z);
    }
    let bad = 0;
    for (const t of street) {
      let edge = Infinity;
      for (const i of asphalt.near(t.x, t.z)) edge = Math.min(edge, asphalt.clearance(i, t.x, t.z));
      if (edge < 0.25) bad++;
      if (footprints.inside(t.x, t.z)) bad++;
      if (lamps.any(t.x, t.z, MIAMI_TREE_LAMP_CLEAR)) bad++;
      if (landings.any(t.x, t.z, MIAMI_TREE_CROSSWALK_CLEAR)) bad++;
      if (stops.any(t.x, t.z, MIAMI_TREE_STOP_CLEAR)) bad++;
    }
    expect(bad).toBe(0);
    // The pits stand the setback from their own street's kerb: most street trees are within 0.3 m of it from some street.
    const byId = new Map(input.streets.map((s) => [s.id, s] as const));
    let banded = 0;
    for (const t of street.slice(0, 2000)) {
      for (const s of byId.values()) {
        if (Math.abs(s.points[0]![0] - t.x) > 600) continue;
        let dmin = Infinity;
        for (let i = 1; i < s.points.length; i++) dmin = Math.min(dmin, segDistance(t.x, t.z, s.points[i - 1]![0], s.points[i - 1]![1], s.points[i]![0], s.points[i]![1]));
        if (Math.abs(dmin - (s.widthM / 2 + MIAMI_TREE_KERB_SETBACK)) < 0.3) {
          banded++;
          break;
        }
      }
    }
    expect(banded / 2000).toBeGreaterThan(0.9);
  });

  it('lines Brickell Avenue (streetscape-09) with royal palm rows on both kerbs', () => {
    const sec = input.furniture.sections.find((s) => s.id === 'streetscape-09')!;
    const ids = new Set(sec.streetIds);
    const lines = input.streets.filter((s) => ids.has(s.id));
    const along = trees.filter((t) => t.source !== 'park' && lines.some((s) => s.points.some((p, i) => i > 0 && segDistance(t.x, t.z, s.points[i - 1]![0], s.points[i - 1]![1], p[0], p[1]) < s.widthM / 2 + 3)));
    const royal = along.filter((t) => t.species === 'royal');
    expect(royal.length).toBeGreaterThan(150);
    expect(royal.length / along.length).toBeGreaterThan(0.75);
    // Both sides: the trees' side of their nearest centreline splits.
    let left = 0;
    let right = 0;
    for (const t of royal.filter((r) => r.source === 'street')) {
      let best = Infinity;
      let side = 0;
      for (const s of lines) {
        for (let i = 1; i < s.points.length; i++) {
          const [a, b] = [s.points[i - 1]!, s.points[i]!];
          const dd = segDistance(t.x, t.z, a[0], a[1], b[0], b[1]);
          if (dd < best) {
            best = dd;
            side = Math.sign((b[0] - a[0]) * (t.z - a[1]) - (b[1] - a[1]) * (t.x - a[0]));
          }
        }
      }
      if (side > 0) left++;
      else right++;
    }
    expect(Math.min(left, right)).toBeGreaterThan(30);
    // The median: Brickell is two carriageways, and the palms on their inner kerbs stand between them.
    const dist = (t: { x: number; z: number }, s: (typeof lines)[number]) => Math.min(...s.points.slice(1).map((p, i) => segDistance(t.x, t.z, s.points[i]![0], s.points[i]![1], p[0], p[1])));
    const median = royal.filter((t) => t.source === 'street' && lines.filter((s) => dist(t, s) < 15).length >= 2);
    expect(median.length).toBeGreaterThan(30);
  });

  it('sizes every tree within its species range, the royal palms upright', () => {
    for (const t of trees) {
      const s = MIAMI_TREE_SPECS[t.species];
      expect(t.height).toBeGreaterThanOrEqual(s.height[0]);
      expect(t.height).toBeLessThanOrEqual(s.height[1]);
      expect(t.lean).toBeLessThanOrEqual(s.lean + 1e-9);
    }
    expect(MIAMI_TREE_SPECS.royal.lean).toBeLessThan((3 * Math.PI) / 180);
  });

  it('plants areas from the density hint, never past the class maximum, and never at a source point (provenance)', () => {
    // Per cell, the planted trees are at most the hint times the densest class's maximum over the cell (one spare).
    const perCell = new Map<number, number>();
    for (const t of trees) {
      if (t.source !== 'park') continue;
      const c = miamiCellOf(t.x, t.z);
      const k = miamiCellKey(c.cx, c.cz);
      perCell.set(k, (perCell.get(k) ?? 0) + 1);
    }
    const densest = Math.max(...Object.values(MIAMI_PLANTING).filter((p) => p.source === 'park').map((p) => p.perM2));
    for (const [k, n] of perCell) expect(n).toBeLessThanOrEqual(Math.ceil((input.density.get(k) ?? MIAMI_DEFAULT_DENSITY) * densest * MIAMI_CELL * MIAMI_CELL) + 2);
    // A placed tree's position never equals an input point it didn't come from (the density cells' centres included).
    const points = new Set<string>();
    const key = (x: number, z: number) => `${Math.round(x * 100)},${Math.round(z * 100)}`;
    for (const [x, z] of input.mapped) points.add(key(x, z));
    for (const t of trees) if (t.source !== 'mapped') expect(points.has(key(t.x, t.z))).toBe(false);
    expect(trees.filter((t) => t.source === 'park').length).toBeGreaterThan(1000);
    expect(trees.filter((t) => t.species === 'seagrape').length).toBeGreaterThan(100);
    expect(trees.filter((t) => t.source === 'yard').length).toBeGreaterThan(1000);
  });
});
