import { describe, expect, it } from 'vitest';
import { BLAST_CHUNK_RADIUS } from './combat';
import { Destruction, frameToWorld, POLY_BLAST_FLOOR, POLY_BLAST_SHARE, POLY_INDEX, type DestructibleBuilding } from './destruction';
import { HIMARS_REACH } from './himars';
import { MAINLAND } from './world/mainland';
import { MIAMI_BLOCKOUT_DATA } from './world/miami/blockout-data';
import { decodeBlockout } from './world/miami/blockout';
import { polySource } from './world/miami/poly-source';

/**
 * Owner's rule: one HIMARS rocket must not level a building, a small one included (#1574 review: one rocket at the wall
 * of a building under 8 m levelled 10 of 12). A blast's reach into a polygon building is capped by the building's own
 * size (`near(..., blast)`, POLY_BLAST_SHARE of its shorter side, never under POLY_BLAST_FLOOR); a few more rockets
 * still finish it. Everything here runs on the real blockout.
 */
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const source = polySource(d);
/** One HIMARS rocket's reach (server combat.ts himarsBurst), and its delay fuse's bursts a storey and two under a roof. */
const HIMARS = BLAST_CHUNK_RADIUS * HIMARS_REACH;
const PENETRATION = [3.4, 6.8];

const shared = new Destruction(MAINLAND);
shared.setPolySource(source);
/** The one Destruction, every polygon building stood up and freed (building the core city for every shot is what costs). */
const fresh = (): Destruction => {
  for (const b of shared.polyBuilt()) {
    shared.restore(b.index);
    shared.freePoly(b.index);
  }
  expect(shared.polyCounts.tables).toBe(0);
  return shared;
};
/** Its longest side in plan (the blockout's bounding box), m. */
const size = (b: number): number => Math.max(source.bounds[b * 4 + 2]! - source.bounds[b * 4]!, source.bounds[b * 4 + 3]! - source.bounds[b * 4 + 1]!);

/** A size-stratified sample: every destructible building under 12 m, and every 20th of the rest. */
const sample: number[] = [];
{
  let big = 0;
  for (let b = 0; b < source.count; b++) {
    if (!source.destructible[b]) continue;
    if (size(b) < 12 || big++ % 20 === 0) sample.push(b);
  }
}

/** One rocket's bursts: at a wall, 0.5 m out at 1.5 m up; or through the roof's middle, with the delay fuse's bursts under it. */
type Shot = { u: number; v: number; ys: number[] };
const shots = (b: DestructibleBuilding): Shot[] => {
  const f = b.footprint;
  const top = source.base[b.index - POLY_INDEX]! + source.top[b.index - POLY_INDEX]!;
  const roof = [top, ...PENETRATION.map((k) => top - k).filter((y) => y >= 1)];
  return [
    { u: f.x + f.w / 2 + 0.5, v: f.z, ys: [1.5] },
    { u: f.x - f.w / 2 - 0.5, v: f.z, ys: [1.5] },
    { u: f.x, v: f.z + f.d / 2 + 0.5, ys: [1.5] },
    { u: f.x, v: f.z - f.d / 2 - 0.5, ys: [1.5] },
    { u: f.x, v: f.z, ys: roof },
  ];
};
const fire = (dest: Destruction, b: DestructibleBuilding, s: Shot): number[] => {
  const at = frameToWorld(b.poly!.frame, s.u, s.v);
  const fallen: number[] = [];
  for (const y of s.ys) fallen.push(...dest.destroy(dest.near(at.x, y, at.z, HIMARS, true)));
  return fallen;
};
const roofUp = (dest: Destruction, b: DestructibleBuilding): number => dest.chunksOf(b).filter((c) => c.kind === 'roof' && dest.isAlive(c.id)).length;
const levelled = (dest: Destruction, b: DestructibleBuilding): boolean => roofUp(dest, b) === 0 || dest.downIn(b) > 0.9 * b.count;

describe("a blast's reach into a polygon building is capped by the building's size", () => {
  it('one HIMARS rocket at any wall leaves every sampled building standing in part (some roof up, at most 60% down), and through the roof a third of its walls stand', () => {
    expect(sample.length).toBeGreaterThan(300);
    let small = 0;
    for (const b of sample) {
      const probe = fresh().ensureBuilding(POLY_INDEX + b);
      if (!probe) continue;
      if (size(b) < 8) small++;
      for (const [k, s] of shots(probe).entries()) {
        const dest = fresh();
        fire(dest, probe, s);
        const hit = dest.building(probe.index);
        if (!hit) continue;
        if (k < 4) {
          // Some of its roof stays up. (A kiosk with two roof tiles hit at their seam loses both, and its walls stand.)
          const roofs = dest.chunksOf(hit).filter((c) => c.kind === 'roof').length;
          if (roofs > 2) expect(roofUp(dest, hit), `${d.ids[b]} shot ${k}`).toBeGreaterThan(0);
          expect(dest.downIn(hit), `${d.ids[b]} shot ${k}`).toBeLessThanOrEqual(0.6 * hit.count);
          continue;
        }
        // Through the roof it guts the room it lands in (roof tiles, partitions, floors under it), and the shell stands:
        // at least a third of the walls (the worst measured, a 6.7 x 6.9 m house, keeps 4 of 12), and in a shed under 5 m
        // across (where the floor of the reach meets the walls from the middle) at least one.
        const walls = dest.chunksOf(hit).filter((c) => c.kind === 'wall');
        const wallsDown = walls.filter((c) => !dest.isAlive(c.id)).length;
        if (Math.min(probe.footprint.w, probe.footprint.d) >= 5) expect(wallsDown, `${d.ids[b]} roof`).toBeLessThanOrEqual((2 / 3) * walls.length);
        else expect(wallsDown, `${d.ids[b]} roof`).toBeLessThan(walls.length);
        expect(dest.topples.size).toBe(0);
      }
    }
    // (The small ones the review found levelled are in it.)
    expect(small).toBeGreaterThan(20);
  });

  it('a few more rockets still finish a small building: four at its walls level most under 8 m, and six all but a long narrow few', () => {
    let tried = 0;
    let byFour = 0;
    let bySix = 0;
    for (const b of sample) {
      if (size(b) >= 8) continue;
      const dest = fresh();
      const building = dest.ensureBuilding(POLY_INDEX + b);
      if (!building) continue;
      tried++;
      const list = shots(building);
      // The four walls, then the roof's middle, then the roof again a quarter off it.
      list.push({ ...list[4]!, u: building.footprint.x + building.footprint.w / 4, v: building.footprint.z + building.footprint.d / 4 });
      for (const [k, s] of list.entries()) {
        fire(dest, building, s);
        if (k === 3 && levelled(dest, building)) byFour++;
      }
      if (levelled(dest, building)) bySix++;
    }
    expect(tried).toBeGreaterThan(20);
    expect(byFour).toBeGreaterThanOrEqual(0.9 * tried);
    expect(bySix).toBeGreaterThanOrEqual(0.95 * tried);
  });

  it('caps the reach at its share of the shorter side, with a floor that still breaks the wall piece it hits', () => {
    // The smallest sampled building: its cap is the floor.
    const b = sample.reduce((p, q) => (size(q) < size(p) ? q : p));
    const dest = fresh();
    const building = dest.ensureBuilding(POLY_INDEX + b)!;
    const f = building.footprint;
    expect(POLY_BLAST_SHARE * Math.min(f.w, f.d)).toBeLessThan(HIMARS);
    const at = frameToWorld(building.poly!.frame, f.x + f.w / 2 + 0.5, f.z);
    const capped = dest.near(at.x, 1.5, at.z, HIMARS, true);
    expect(capped.length).toBeGreaterThan(0);
    expect(capped.every((id) => dest.chunk(id)!.kind === 'wall' || dest.chunk(id)!.kind === 'roof')).toBe(true);
    expect(capped.length).toBeLessThan(dest.near(at.x, 1.5, at.z, HIMARS).length);
    // A blast smaller than the cap (a car's impact never asks for the cap at all) is unchanged.
    expect(dest.near(at.x, 1.5, at.z, POLY_BLAST_FLOOR * 0.9, true)).toEqual(dest.near(at.x, 1.5, at.z, POLY_BLAST_FLOOR * 0.9));
  });

  it("leaves the core city's buildings as they were: a blast's query there is the plain one", () => {
    const dest = fresh();
    expect(dest.buildings.length).toBeGreaterThan(10);
    let found = 0;
    for (const b of dest.buildings) {
      const f = b.footprint;
      const x = f.x + f.w / 2 + 0.5;
      const plain = dest.near(x, 1.5, f.z, HIMARS);
      found += plain.length;
      expect(dest.near(x, 1.5, f.z, HIMARS, true)).toEqual(plain);
    }
    expect(found).toBeGreaterThan(0);
  });
});
