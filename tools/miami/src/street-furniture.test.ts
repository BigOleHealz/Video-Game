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
  MIAMI_FURNITURE_KINDS,
  MIAMI_FURNITURE_LANDING_CLEAR,
  MIAMI_FURNITURE_POLE_CLEAR,
  MIAMI_FURNITURE_SPECS,
  miamiFurniturePoses,
  OCEAN_DRIVE_EAST,
  OCEAN_DRIVE_WEST,
  rectDistance,
  rectsOverlap,
  segDistance,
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
    for (const k of MIAMI_FURNITURE_KINDS) expect(items.some((i) => i.kind === k), k).toBe(true);
  });

  it('stands every one of the 114 mapped stops within 0.1 m of its point, a shelter where one is mapped, facing its street', () => {
    const points = input.furniture.points.filter((p) => p.kind === 'bus-stop' || p.kind === 'bus-shelter');
    expect(points.length).toBe(114);
    const stops = items.filter((i) => i.mapped && (i.kind === 'bus-shelter' || i.kind === 'bus-stop-sign'));
    expect(stops.length).toBe(114);
    expect(stops.filter((s) => s.kind === 'bus-shelter').length).toBe(37);
    expect(stops.filter((s) => s.kind === 'bus-stop-sign').length).toBe(77);
    const districts: Record<string, number> = {};
    points.forEach((p, i) => {
      const w = miamiToWorld(p.x, p.z);
      const s = stops[i]!;
      expect(Math.hypot(s.x - w.x, s.z - w.z), p.id).toBeLessThan(0.1);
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

  it('gives a sign-post stop a bench only where its sidewalk is at least 2.5 m wide, and keeps every boarding area clear', () => {
    expect(layout.boarding.length).toBe(114);
    for (const b of layout.boarding) {
      expect(b.hx * 2).toBeCloseTo(MIAMI_BOARDING.along, 6);
      expect(b.hz * 2).toBeCloseTo(MIAMI_BOARDING.deep, 6);
      for (const i of near(b.x, b.z, 6)) expect(rectsOverlap(b, rectOf(items[i]!)), `${b.stop}: ${items[i]!.kind}`).toBe(false);
    }
    // The stop benches: mapped, beside a sign post (not a shelter: it has its own inside).
    const benches = items.filter((i) => i.mapped && i.kind === 'bench');
    expect(benches.length).toBeGreaterThan(20);
    expect(benches.length).toBeLessThanOrEqual(77);
    for (const b of benches) expect(near(b.x, b.z, 4).some((i) => items[i]!.kind === 'bus-stop-sign' && Math.hypot(items[i]!.x - b.x, items[i]!.z - b.z) < 3.5)).toBe(true);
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

  it('is deterministic: the same output twice', () => {
    const again = miamiFurniturePoses({ ...input, onLand: () => true });
    const twice = miamiFurniturePoses({ ...input, onLand: () => true });
    expect(twice).toEqual(again);
  });

  it('the committed assets/miami/street-furniture-poses.json is what a run makes (run pnpm miami:furniture)', () => {
    expect(readFileSync(STREET_FURNITURE_POSES_FILE, 'utf8')).toBe(formatStreetFurniture(computeStreetFurniture()));
  });
});
