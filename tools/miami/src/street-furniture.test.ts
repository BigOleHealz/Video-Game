/**
 * Miami's small street furniture (#1442): the shared placement (packages/shared/src/world/miami/street-furniture.ts
 * miamiFurniturePoses) over the committed data. The mapped stops at their places, facing their street, each with its
 * boarding area clear; the class defaults' "never" list (crosswalk landings, driveways, footprints, carriageways, lamps
 * and trees, Ocean Drive's clear path and café band); determinism; and the committed file is what a run makes. Totals
 * per district and kind are printed.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBlockout } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import {
  compassOf,
  furnitureDistrict,
  furnitureRect,
  MIAMI_BOARDING,
  MIAMI_FURNITURE_EXCLUDED_SECTIONS,
  MIAMI_FURNITURE_KINDS,
  MIAMI_FURNITURE_LANDING_CLEAR,
  MIAMI_FURNITURE_MIN_GAP,
  MIAMI_FURNITURE_POLE_CLEAR,
  MIAMI_FURNITURE_SPACING,
  MIAMI_FURNITURE_SPECS,
  MIAMI_KERB_PARKING_CLASSES,
  MIAMI_NEWS_ROW_GAP,
  MIAMI_STOP_BENCH_WIDTH,
  MIAMI_STOP_NUDGE_MAX,
  miamiFurniturePoses,
  OCEAN_DRIVE_EAST,
  OCEAN_DRIVE_WEST,
  rectDistance,
  rectsOverlap,
  segDistance,
  type MiamiFurnitureKind,
  type MiamiFurniturePose,
} from '../../../packages/shared/src/world/miami/street-furniture';
import { computeStreetFurniture, formatStreetFurniture, furnitureInputs, runFurniture, STREET_FURNITURE_POSES_FILE } from './street-furniture';

const { layout } = runFurniture();
const items = layout.items;
const input = furnitureInputs();
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const byId = new Map(input.streets.map((s) => [s.id, s]));
const rectOf = (it: MiamiFurniturePose) => furnitureRect(it.x, it.z, it.yaw, MIAMI_FURNITURE_SPECS[it.kind].halfX, MIAMI_FURNITURE_SPECS[it.kind].halfZ);

/** Brute-force distance from a point to a street's centreline. */
function lineDistance(points: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) best = Math.min(best, segDistance(x, z, points[i - 1]![0], points[i - 1]![1], points[i]![0], points[i]![1]));
  return best;
}

/** The drawn carriageways (the blockout's asphalt lines), 16 m cells, for brute-force "is this on the road" checks. */
const roads: [number, number, number, number, number][] = [];
const roadCells = new Map<string, number[]>();
for (let i = 0; i < d.streetKind.length; i++) {
  if (d.streetKind[i] !== 0) continue;
  const half = d.streetWidth[i]! / 2;
  for (let p = d.streetStart[i]!; p < d.streetStart[i + 1]! - 1; p++) {
    const seg: [number, number, number, number, number] = [d.streetXz[p * 2]!, d.streetXz[p * 2 + 1]!, d.streetXz[p * 2 + 2]!, d.streetXz[p * 2 + 3]!, half];
    const k = roads.push(seg) - 1;
    for (let cx = Math.floor((Math.min(seg[0], seg[2]) - half) / 16); cx <= Math.floor((Math.max(seg[0], seg[2]) + half) / 16); cx++) {
      for (let cz = Math.floor((Math.min(seg[1], seg[3]) - half) / 16); cz <= Math.floor((Math.max(seg[1], seg[3]) + half) / 16); cz++) (roadCells.get(`${cx},${cz}`) ?? roadCells.set(`${cx},${cz}`, []).get(`${cx},${cz}`)!).push(k);
    }
  }
}
function onRoad(x: number, z: number): boolean {
  for (const k of roadCells.get(`${Math.floor(x / 16)},${Math.floor(z / 16)}`) ?? []) {
    const [ax, az, bx, bz, half] = roads[k]!;
    if (segDistance(x, z, ax, az, bx, bz) < half) return true;
  }
  return false;
}
/** Ground-standing footprints by 32 m cell, brute force. */
const footCells = new Map<string, number[]>();
for (let p = 0; p < d.prismBottom.length; p++) {
  if (d.prismBottom[p]! > 0) continue;
  const r = d.prismRing[p]!;
  let [w, e, n, so] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let v = d.ringStart[r]!; v < d.ringStart[r + 1]!; v++) [w, e, n, so] = [Math.min(w, d.xz[v * 2]!), Math.max(e, d.xz[v * 2]!), Math.min(n, d.xz[v * 2 + 1]!), Math.max(so, d.xz[v * 2 + 1]!)];
  for (let cx = Math.floor(w / 32); cx <= Math.floor(e / 32); cx++) for (let cz = Math.floor(n / 32); cz <= Math.floor(so / 32); cz++) (footCells.get(`${cx},${cz}`) ?? footCells.set(`${cx},${cz}`, []).get(`${cx},${cz}`)!).push(r);
}
function inFootprint(x: number, z: number): boolean {
  for (const r of footCells.get(`${Math.floor(x / 32)},${Math.floor(z / 32)}`) ?? []) {
    let inside = false;
    for (let v = d.ringStart[r]!, w = d.ringStart[r + 1]! - 1; v < d.ringStart[r + 1]!; w = v++) {
      const [xi, zi, xj, zj] = [d.xz[v * 2]!, d.xz[v * 2 + 1]!, d.xz[w * 2]!, d.xz[w * 2 + 1]!];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}
/** The direction an item's back faces (away from its street): local +z, or -z for a newspaper box (it faces the walk). */
function backOf(it: MiamiFurniturePose): [number, number] {
  const s = it.kind === 'newspaper-box' ? -1 : 1;
  return [Math.sin(it.yaw) * s, Math.cos(it.yaw) * s];
}

/** Items near a point (a 16 m grid over them, for the brute-force checks). */
const grid = new Map<string, number[]>();
items.forEach((it, i) => {
  const k = `${Math.floor(it.x / 16)},${Math.floor(it.z / 16)}`;
  (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
});
function near(x: number, z: number, r: number): number[] {
  const out: number[] = [];
  for (let cx = Math.floor((x - r) / 16); cx <= Math.floor((x + r) / 16); cx++) for (let cz = Math.floor((z - r) / 16); cz <= Math.floor((z + r) / 16); cz++) out.push(...(grid.get(`${cx},${cz}`) ?? []));
  return out;
}

describe('Miami street furniture (#1442)', () => {
  it('prints the totals per district and kind', () => {
    const t: Record<string, Record<string, number>> = {};
    for (const it of items) {
      const k = furnitureDistrict(d, it.x, it.z) ?? 'outside the districts';
      const row = (t[k] ??= Object.fromEntries(MIAMI_FURNITURE_KINDS.map((x) => [x, 0])));
      row[it.kind]!++;
    }
    console.log(`Miami street furniture: ${items.length} items`);
    console.table(t);
    expect(items.length).toBeGreaterThan(10_000);
    // Every kind but the single-space meters (switched off: MIAMI_SINGLE_SPACE_METERS).
    for (const k of MIAMI_FURNITURE_KINDS) expect(items.some((i) => i.kind === k), k).toBe(k !== 'parking-meter');
  });

  it('stands every one of the 114 mapped stops within 0.1 m of its point, a shelter where one is mapped, facing its street', () => {
    const points = input.furniture.points.filter((p) => p.kind === 'bus-stop' || p.kind === 'bus-shelter');
    expect(points.length).toBe(114);
    const stops = items.filter((i) => i.mapped && (i.kind === 'bus-shelter' || i.kind === 'bus-stop-sign'));
    expect(stops.length).toBe(114);
    expect(stops.filter((s) => s.kind === 'bus-shelter').length).toBe(37);
    expect(stops.filter((s) => s.kind === 'bus-stop-sign').length).toBe(77);
    const districts: Record<string, number> = {};
    // At its point, or (a few whose outline crossed the drawn carriageway) pushed straight back from the street.
    const nudged = new Map(layout.nudged.map((n) => [n.stop, n.by]));
    expect(nudged.size).toBeLessThanOrEqual(5);
    points.forEach((p, i) => {
      const w = miamiToWorld(p.x, p.z);
      const s = stops[i]!;
      const by = nudged.get(p.id);
      if (by === undefined) expect(Math.hypot(s.x - w.x, s.z - w.z), p.id).toBeLessThan(0.1);
      else {
        expect(by, p.id).toBeLessThanOrEqual(MIAMI_STOP_NUDGE_MAX + 0.05);
        expect(Math.abs(Math.hypot(s.x - w.x, s.z - w.z) - by), p.id).toBeLessThan(0.02);
        // Straight back: away from the street it faces.
        expect(((s.x - w.x) * Math.sin(s.yaw) + (s.z - w.z) * Math.cos(s.yaw)) / by, p.id).toBeGreaterThan(0.99);
      }
      expect(s.kind, p.id).toBe(p.kind === 'bus-shelter' ? 'bus-shelter' : 'bus-stop-sign');
      districts[p.district] = (districts[p.district] ?? 0) + 1;
      // Facing the street: its local -z points at the nearest point of its street's centreline (within 2 degrees).
      const street = s.streetId ? byId.get(s.streetId) : undefined;
      expect(street, p.id).toBeDefined();
      let best = { d: Infinity, x: 0, z: 0 };
      const pts = street!.points;
      for (let k = 1; k < pts.length; k++) {
        const [ax, az] = pts[k - 1]!;
        const [bx, bz] = pts[k]!;
        const l2 = (bx - ax) ** 2 + (bz - az) ** 2;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((s.x - ax) * (bx - ax) + (s.z - az) * (bz - az)) / l2)) : 0;
        const q = { x: ax + t * (bx - ax), z: az + t * (bz - az) };
        const dd = Math.hypot(q.x - s.x, q.z - s.z);
        if (dd < best.d) best = { d: dd, ...q };
      }
      if (best.d > 0.5) {
        const face = { x: -Math.sin(s.yaw), z: -Math.cos(s.yaw) };
        const cos = (face.x * (best.x - s.x) + face.z * (best.z - s.z)) / best.d;
        expect(cos, p.id).toBeGreaterThan(Math.cos((2 * Math.PI) / 180));
      }
    });
    expect(districts).toEqual({ 'south-beach': 42, brickell: 25, downtown: 47 });
  });

  it('gives a sign-post stop a bench if and only if its sidewalk is at least 2.5 m wide, and keeps every boarding area clear', () => {
    expect(layout.boarding.length).toBe(114);
    for (const b of layout.boarding) {
      expect(b.hx * 2).toBeCloseTo(MIAMI_BOARDING.along, 6);
      expect(b.hz * 2).toBeCloseTo(MIAMI_BOARDING.deep, 6);
      for (const i of near(b.x, b.z, 6)) expect(rectsOverlap(b, rectOf(items[i]!)), `${b.stop}: ${items[i]!.kind}`).toBe(false);
    }
    // The stop benches: mapped, beside a sign post (not a shelter: it has its own inside).
    const benches = items.filter((i) => i.mapped && i.kind === 'bench');
    for (const b of benches) expect(near(b.x, b.z, 5).some((i) => items[i]!.kind === 'bus-stop-sign' && Math.hypot(items[i]!.x - b.x, items[i]!.z - b.z) < 4.5)).toBe(true);
    const signs = layout.stops.filter((s) => s.kind === 'bus-stop-sign');
    expect(signs.length).toBe(77);
    expect(benches.length).toBe(signs.filter((s) => s.bench).length);
    // The iff, both ways: a bench at every stop whose sidewalk is 2.5 m or more, and at none narrower.
    for (const s of signs) expect(s.bench, `${s.stop}: ${s.sidewalk.toFixed(2)} m`).toBe(s.sidewalk >= MIAMI_STOP_BENCH_WIDTH);
    // Both kinds occur, so the test says something.
    expect(signs.some((s) => s.bench)).toBe(true);
    expect(signs.some((s) => !s.bench)).toBe(true);
    // And the sidewalk it went by is the real one: at least the clear ground behind the kerb, measured here by brute force
    // (the section's published width may add up to a metre where the drawn carriageway's class width eats into it).
    const pointOf = new Map(input.furniture.points.map((p) => [p.id, p]));
    const posts = items.filter((i) => i.mapped && i.kind === 'bus-stop-sign');
    signs.forEach((s, k) => {
      const post = posts[k]!;
      expect(pointOf.has(s.stop)).toBe(true);
      const street = byId.get(post.streetId!)!;
      // The kerb straight in front of the post: its local -z, the street's half width from the centreline.
      const [bx, bz] = backOf(post);
      const toLine = lineDistance(street.points, post.x, post.z);
      const kerb = { x: post.x - bx * (toLine - street.widthM / 2), z: post.z - bz * (toLine - street.widthM / 2) };
      let walk = 0;
      for (let w = 0.25; w <= 8; w += 0.25) {
        if (inFootprint(kerb.x + bx * w, kerb.z + bz * w) || onRoad(kerb.x + bx * w, kerb.z + bz * w)) break;
        walk = w;
      }
      expect(s.sidewalk, s.stop).toBeGreaterThanOrEqual(walk - 0.3);
      expect(s.sidewalk, s.stop).toBeLessThanOrEqual(walk + 1.3);
    });
  });

  it('stands no mapped stop on the drawn carriageway (its collider clear of every road)', () => {
    for (const it of items) {
      if (!it.mapped || (it.kind !== 'bus-shelter' && it.kind !== 'bus-stop-sign')) continue;
      const spec = MIAMI_FURNITURE_SPECS[it.kind];
      const r = rectOf(it);
      for (const a of [-1, -0.5, 0, 0.5, 1]) {
        for (const b of [-1, 0, 1]) {
          const x = it.x + r.ux * spec.halfX * a - r.uz * spec.halfZ * b;
          const z = it.z + r.uz * spec.halfX * a + r.ux * spec.halfZ * b;
          expect(onRoad(x, z), `${it.kind} at ${it.x.toFixed(1)},${it.z.toFixed(1)}`).toBe(false);
        }
      }
    }
  });

  it('keeps the defaults out of crosswalk landings, driveways, footprints and carriageways, and off each other', () => {
    const landings: [number, number][] = [];
    const drives: { pts: readonly (readonly [number, number])[]; half: number }[] = [];
    for (const s of input.streets) {
      if (s.subclass === 'crosswalk' || s.subclass === 'driveway') landings.push([s.points[0]![0], s.points[0]![1]], [s.points.at(-1)![0], s.points.at(-1)![1]]);
      if (s.subclass === 'driveway') drives.push({ pts: s.points, half: s.widthM / 2 });
    }
    const defaults = items.filter((i) => !i.mapped);
    // Landings: brute force over a grid of them.
    const lgrid = new Map<string, [number, number][]>();
    for (const p of landings) {
      const k = `${Math.floor(p[0] / 16)},${Math.floor(p[1] / 16)}`;
      (lgrid.get(k) ?? lgrid.set(k, []).get(k)!).push(p);
    }
    let checked = 0;
    for (const it of defaults) {
      const r = rectOf(it);
      for (let cx = Math.floor(it.x / 16) - 1; cx <= Math.floor(it.x / 16) + 1; cx++) {
        for (let cz = Math.floor(it.z / 16) - 1; cz <= Math.floor(it.z / 16) + 1; cz++) {
          for (const [x, z] of lgrid.get(`${cx},${cz}`) ?? []) expect(rectDistance(r, x, z), `${it.kind} at ${it.x},${it.z}`).toBeGreaterThanOrEqual(MIAMI_FURNITURE_LANDING_CLEAR - 1e-6);
        }
      }
      checked++;
    }
    expect(checked).toBe(defaults.length);
    // Driveways: no item's centre on one.
    for (const dw of drives) for (const i of near(dw.pts[0]![0], dw.pts[0]![1], 40)) if (!items[i]!.mapped) expect(lineDistance(dw.pts, items[i]!.x, items[i]!.z)).toBeGreaterThan(dw.half);
    // Footprints: no item's centre inside a ground-standing building (every item; footprints filed by 32 m cell).
    const fcell = new Map<string, number[]>();
    for (let p = 0; p < d.prismBottom.length; p++) {
      if (d.prismBottom[p]! > 0) continue;
      const r = d.prismRing[p]!;
      let [w, e, n, so] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let v = d.ringStart[r]!; v < d.ringStart[r + 1]!; v++) [w, e, n, so] = [Math.min(w, d.xz[v * 2]!), Math.max(e, d.xz[v * 2]!), Math.min(n, d.xz[v * 2 + 1]!), Math.max(so, d.xz[v * 2 + 1]!)];
      for (let cx = Math.floor(w / 32); cx <= Math.floor(e / 32); cx++) for (let cz = Math.floor(n / 32); cz <= Math.floor(so / 32); cz++) (fcell.get(`${cx},${cz}`) ?? fcell.set(`${cx},${cz}`, []).get(`${cx},${cz}`)!).push(r);
    }
    for (const it of defaults) {
      for (const r of fcell.get(`${Math.floor(it.x / 32)},${Math.floor(it.z / 32)}`) ?? []) {
        let inside = false;
        for (let v = d.ringStart[r]!, w = d.ringStart[r + 1]! - 1; v < d.ringStart[r + 1]!; w = v++) {
          const [xi, zi, xj, zj] = [d.xz[v * 2]!, d.xz[v * 2 + 1]!, d.xz[w * 2]!, d.xz[w * 2 + 1]!];
          if (zi > it.z !== zj > it.z && it.x < ((xj - xi) * (it.z - zi)) / (zj - zi) + xi) inside = !inside;
        }
        expect(inside, `${it.kind} at ${it.x},${it.z}`).toBe(false);
      }
    }
    // Carriageways: every item's centre is off the asphalt of the street it furnishes.
    for (const it of defaults) {
      const s = byId.get(it.streetId!)!;
      if (s.class === 'pedestrian') continue;
      expect(lineDistance(s.points, it.x, it.z), `${it.kind} on ${s.id}`).toBeGreaterThan(s.widthM / 2);
    }
    // Off each other: no two items overlap (a row of newspaper boxes stands box to box: they may touch on a bend).
    const box = (k: number) => items[k]!.kind === 'newspaper-box';
    for (let i = 0; i < items.length; i++) for (const j of near(items[i]!.x, items[i]!.z, 6)) if (j > i && !(box(i) && box(j))) expect(rectsOverlap(rectOf(items[i]!), rectOf(items[j]!)), `${items[i]!.kind} and ${items[j]!.kind} at ${items[i]!.x},${items[i]!.z}`).toBe(false);
  });

  it('keeps 1.5 m off every lamp post, signal pole and tree pit it is given', () => {
    // No lamp or tree table on main yet (#1440, #1445): give it posts at a spread of default items' own spots, and
    // none of them may stand within 1.5 m of one.
    const posts = items.filter((i) => !i.mapped).filter((_, i) => i % 40 === 0).map((i) => ({ x: i.x + 0.4, z: i.z - 0.3 }));
    const again = miamiFurniturePoses({ streets: input.streets, furniture: input.furniture, blockout: input.blockout, keepClear: posts }).items;
    const pg = new Map<string, { x: number; z: number }[]>();
    for (const p of posts) {
      const k = `${Math.floor(p.x / 16)},${Math.floor(p.z / 16)}`;
      (pg.get(k) ?? pg.set(k, []).get(k)!).push(p);
    }
    for (const it of again) {
      if (it.mapped) continue;
      const r = rectOf(it);
      for (let cx = Math.floor(it.x / 16) - 1; cx <= Math.floor(it.x / 16) + 1; cx++) for (let cz = Math.floor(it.z / 16) - 1; cz <= Math.floor(it.z / 16) + 1; cz++) for (const p of pg.get(`${cx},${cz}`) ?? []) expect(rectDistance(r, p.x, p.z)).toBeGreaterThanOrEqual(MIAMI_FURNITURE_POLE_CLEAR - 1e-6);
    }
  });

  it("leaves Ocean Drive's clear path and café band empty and gives its park side bins and benches only", () => {
    const west = input.furniture.sections.find((s) => s.id === OCEAN_DRIVE_WEST)!;
    const east = input.furniture.sections.find((s) => s.id === OCEAN_DRIVE_EAST)!;
    expect(west.pedestrianClearM! + west.cafeBandM!).toBeCloseTo(west.sidewalkWidthM![0], 3);
    let parkSide = 0;
    for (const id of new Set([...west.streetIds, ...east.streetIds])) {
      const s = byId.get(id)!;
      for (let k = 1; k < s.points.length; k++) {
        const [ax, az] = s.points[k - 1]!;
        const [bx, bz] = s.points[k]!;
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 1e-6) continue;
        const [dx, dz] = [(bx - ax) / len, (bz - az) / len];
        for (const i of near((ax + bx) / 2, (az + bz) / 2, len / 2 + 12)) {
          const it = items[i]!;
          if (it.mapped) continue;
          // Within this segment's span, measured across it.
          const along = (it.x - ax) * dx + (it.z - az) * dz;
          if (along < 0 || along > len) continue;
          const across = (it.x - ax) * -dz + (it.z - az) * dx;
          const side = compassOf(-dz * Math.sign(across), dx * Math.sign(across));
          const out = Math.abs(across) - s.widthM / 2;
          if (out < 0) continue;
          if (side === 'west' && west.streetIds.includes(id)) expect(out, `${it.kind} at ${it.x},${it.z}`).toBeGreaterThan(west.sidewalkWidthM![0] + MIAMI_FURNITURE_SPECS[it.kind].halfZ);
          if (side === 'east' && east.streetIds.includes(id) && out < east.sidewalkWidthM![0] && it.streetId === id) {
            expect(['bin', 'bench'], `${it.kind} at ${it.x},${it.z}`).toContain(it.kind);
            parkSide++;
          }
        }
      }
    }
    expect(parkSide).toBeGreaterThan(5);
  });

  it('stands nothing on a median or a traffic island: no carriageway within its clear path behind it', () => {
    let checked = 0;
    for (const it of items) {
      if (it.mapped) continue;
      const spec = MIAMI_FURNITURE_SPECS[it.kind];
      const [bx, bz] = backOf(it);
      const r = rectOf(it);
      for (const a of [-1, 0, 1]) {
        for (let w = spec.halfZ + 0.1; w <= spec.halfZ + 1.2; w += 0.1) {
          const x = it.x + r.ux * spec.halfX * a + bx * w;
          const z = it.z + r.uz * spec.halfX * a + bz * w;
          expect(onRoad(x, z), `${it.kind} at ${it.x.toFixed(1)},${it.z.toFixed(1)}`).toBe(false);
        }
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(5000);
  });

  it('keeps items of a kind apart (bins 15 m, benches 20 m with the stops\' and shelters\', pay stations 25 m, bike racks 60 m)', () => {
    const counted = (it: MiamiFurniturePose, kind: MiamiFurnitureKind): boolean => it.kind === kind || (kind === 'bench' && it.kind === 'bus-shelter');
    for (const [kind, gap] of Object.entries(MIAMI_FURNITURE_MIN_GAP) as [MiamiFurnitureKind, number][]) {
      let n = 0;
      items.forEach((it, i) => {
        // A default item (a stop's own bench stands by its stop whatever is near).
        if (it.kind !== kind || it.mapped) return;
        n++;
        for (const j of near(it.x, it.z, gap)) if (j !== i && counted(items[j]!, kind)) expect(Math.hypot(items[j]!.x - it.x, items[j]!.z - it.z), `${kind} at ${it.x.toFixed(1)},${it.z.toFixed(1)}`).toBeGreaterThanOrEqual(gap - 1e-6);
      });
      expect(n, kind).toBeGreaterThan(100);
    }
  });

  it('puts a hydrant within 15 m of every junction of drivable streets', () => {
    let total = 0;
    const missing: string[] = [];
    for (const j of layout.junctions) {
      if (!j.drivable) continue;
      for (const [x, z] of j.connectors) {
        total++;
        if (!near(x, z, 16).some((i) => items[i]!.kind === 'hydrant' && Math.hypot(items[i]!.x - x, items[i]!.z - z) <= MIAMI_FURNITURE_SPACING.hydrantJunction)) missing.push(`${x.toFixed(1)},${z.toFixed(1)}`);
      }
    }
    console.log(`hydrants: ${total} junction connectors, ${missing.length} without one within 15 m (no kerb spot passes the never list): ${missing.join(' ')}`);
    expect(total).toBeGreaterThan(2000);
    // Every one, but for the very few where no kerb spot within 15 m passes the never list (landings, driveways,
    // footprints: a 20 m trunk's corner is 17 m from its centre). Listed above.
    expect(missing.length).toBeLessThanOrEqual(Math.ceil(total * 0.002));
  });

  it('gives every commercial junction a corner bin, and about one in four a row of 2 to 4 newspaper boxes at one corner', () => {
    const commercial = layout.junctions.filter((j) => j.commercial);
    expect(commercial.length).toBeGreaterThan(500);
    const lacking = commercial.filter((j) => !j.connectors.some(([x, z]) => near(x, z, 20).some((i) => items[i]!.kind === 'bin' && !items[i]!.mapped && Math.hypot(items[i]!.x - x, items[i]!.z - z) <= 20)));
    // Every one, but for the very few whose corners are all medians or otherwise fail the never list (listed).
    console.log(`commercial junctions without a corner bin: ${lacking.map((j) => `${j.x.toFixed(1)},${j.z.toFixed(1)}`).join(' ')}`);
    expect(lacking.length).toBeLessThanOrEqual(Math.ceil(commercial.length * 0.01));
    // The rows: consecutive boxes in the item list, along one street, pitch apart.
    const rows: MiamiFurniturePose[][] = [];
    items.forEach((it, i) => {
      if (it.kind !== 'newspaper-box') return;
      const prev = items[i - 1];
      if (prev?.kind === 'newspaper-box' && prev.streetId === it.streetId && Math.hypot(prev.x - it.x, prev.z - it.z) < 1.5) rows.at(-1)!.push(it);
      else rows.push([it]);
    });
    for (const row of rows) {
      expect(row.length, `row at ${row[0]!.x},${row[0]!.z}`).toBeGreaterThanOrEqual(2);
      expect(row.length).toBeLessThanOrEqual(4);
    }
    // One row a junction at most, each at a commercial junction's corner, rows' junctions 40 m apart.
    const withRow = layout.junctions.filter((j) => j.row);
    expect(withRow.length).toBe(rows.length);
    for (const j of withRow) expect(j.commercial).toBe(true);
    for (const row of rows) expect(withRow.some((j) => j.connectors.some(([x, z]) => Math.hypot(row[0]!.x - x, row[0]!.z - z) < 30))).toBe(true);
    for (let a = 0; a < withRow.length; a++) for (let b = a + 1; b < withRow.length; b++) expect(Math.hypot(withRow[a]!.x - withRow[b]!.x, withRow[a]!.z - withRow[b]!.z)).toBeGreaterThanOrEqual(MIAMI_NEWS_ROW_GAP);
    const share = withRow.length / commercial.length;
    console.log(`newspaper rows at ${withRow.length} of ${commercial.length} commercial junctions (${(share * 100).toFixed(0)}%)`);
    expect(share).toBeGreaterThan(0.12);
    expect(share).toBeLessThan(0.3);
  });

  it("leaves the Beachwalk (#1446's) bare and gives a park's paths bins and benches only", () => {
    const beachwalk = new Set(input.furniture.sections.filter((s) => MIAMI_FURNITURE_EXCLUDED_SECTIONS.has(s.id)).flatMap((s) => s.streetIds));
    expect(beachwalk.size).toBeGreaterThan(20);
    for (const it of items) expect(it.streetId !== null && beachwalk.has(it.streetId), `${it.kind} at ${it.x},${it.z}`).toBe(false);
    // Nor does a neighbouring street's item stand on it.
    for (const id of beachwalk) {
      const s = byId.get(id)!;
      for (const [x, z] of s.points) for (const i of near(x, z, 8)) expect(lineDistance(s.points, items[i]!.x, items[i]!.z), `${items[i]!.kind} on the Beachwalk`).toBeGreaterThan(s.widthM / 2);
    }
    const park = new Set(layout.parkPaths);
    expect(park.size).toBeGreaterThan(5);
    let onPark = 0;
    for (const it of items) if (it.streetId && park.has(it.streetId) && (it.kind === 'bin' || it.kind === 'bench')) onPark++;
    expect(onPark).toBeGreaterThan(5);
    // Newspaper boxes and bike racks stand by shops, never on a park's side: a building within 20 m behind each.
    for (const it of items) {
      if (it.kind !== 'newspaper-box' && it.kind !== 'bike-rack') continue;
      const [bx, bz] = backOf(it);
      const half = MIAMI_FURNITURE_SPECS[it.kind].halfZ;
      expect([2, 6, 12, 20].some((o) => inFootprint(it.x + bx * (half + o), it.z + bz * (half + o))), `${it.kind} at ${it.x},${it.z}`).toBe(true);
    }
  });

  it('puts a pay station on each parking block face, and no single-space meters unless switched back on (then one a 6.7 m bay)', () => {
    const pay = items.filter((i) => i.kind === 'pay-station');
    expect(pay.length).toBeGreaterThan(500);
    expect(items.filter((i) => i.kind === 'parking-meter')).toEqual([]);
    for (const p of pay) expect(MIAMI_KERB_PARKING_CLASSES.has(byId.get(p.streetId!)!.class), p.streetId!).toBe(true);
    // Mainland and Miami Beach both have them.
    const where = new Set(pay.map((p) => furnitureDistrict(d, p.x, p.z)));
    for (const k of ['south-beach', 'brickell', 'downtown']) expect(where.has(k), k).toBe(true);
    // The meters, switched back on: Brickell and Downtown commercial block faces only, a bay apart along the kerb.
    const metered = miamiFurniturePoses({ ...input, singleSpaceMeters: true }).items.filter((i) => i.kind === 'parking-meter');
    expect(metered.length).toBeGreaterThan(1000);
    const mg = new Map<string, MiamiFurniturePose[]>();
    for (const m of metered) {
      expect(furnitureDistrict(d, m.x, m.z), `meter at ${m.x},${m.z}`).not.toBe('south-beach');
      (mg.get(`${Math.floor(m.x / 16)},${Math.floor(m.z / 16)}`) ?? mg.set(`${Math.floor(m.x / 16)},${Math.floor(m.z / 16)}`, []).get(`${Math.floor(m.x / 16)},${Math.floor(m.z / 16)}`)!).push(m);
    }
    const gaps: number[] = [];
    for (const m of metered) {
      let best = Infinity;
      for (let cx = Math.floor(m.x / 16) - 1; cx <= Math.floor(m.x / 16) + 1; cx++) for (let cz = Math.floor(m.z / 16) - 1; cz <= Math.floor(m.z / 16) + 1; cz++) for (const o of mg.get(`${cx},${cz}`) ?? []) if (o !== m && o.streetId === m.streetId && Math.cos(o.yaw - m.yaw) > 0.9) best = Math.min(best, Math.hypot(o.x - m.x, o.z - m.z));
      if (best < Infinity) gaps.push(best);
    }
    gaps.sort((a, b) => a - b);
    // A bay apart along a kerb (the same side: facing the same way); a bend may bring a few closer.
    expect(gaps.filter((g) => g < MIAMI_FURNITURE_SPACING.meter - 0.3).length / gaps.length).toBeLessThan(0.02);
    expect(Math.abs(gaps[Math.floor(gaps.length / 2)]! - MIAMI_FURNITURE_SPACING.meter)).toBeLessThan(0.1);
  });

  it('is deterministic: the same output twice', () => {
    const again = miamiFurniturePoses({ ...input, onLand: () => true });
    const twice = miamiFurniturePoses({ ...input, onLand: () => true });
    expect(twice).toEqual(again);
  });

  it('the committed assets/miami/street-furniture-poses.json is what a run makes (run pnpm miami:furniture)', () => {
    expect(readFileSync(STREET_FURNITURE_POSES_FILE, 'utf8')).toBe(formatStreetFurniture(computeStreetFurniture()));
  });
});
