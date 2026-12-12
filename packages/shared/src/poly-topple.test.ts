import { describe, expect, it } from 'vitest';
import { Destruction, footprintPoint, frameToWorld, POLY_INDEX, type DestructibleBuilding } from './destruction';
import { TOPPLE_SOFT, toppleBlock, toppleCorners, toppleField, toppleLanding, toppleSpan, toppleStop, type ToppleBlock, type ToppleDir, type ToppleObstacle } from './topple';
import { toppleBlockOf, toppleBreaks, toppleObstacles, toppleSpots, toppleUnder } from './topple-obstacles';
import { MAINLAND } from './world/mainland';
import { CITY_WITH_BASE } from './world/military';
import { MIAMI_BLOCKOUT_DATA } from './world/miami/blockout-data';
import { decodeBlockout } from './world/miami/blockout';
import { polySource } from './world/miami/poly-source';

/**
 * What a toppling Miami polygon building meets and breaks (F6 #1574, docs/miami/ARCHITECTURE.md section 9): its
 * obstacles are the neighbours' real outlines cut to the swath, and its block breaks across the swath's whole width.
 * On the real blockout; the kit's topples are held to what they were before any of this.
 */
const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const source = polySource(d);
const at = (id: string): number => {
  const b = d.ids.indexOf(id);
  if (b < 0) throw new Error(`no building ${id}`);
  return b;
};
const fresh = (): Destruction => {
  const dest = new Destruction(MAINLAND);
  dest.setPolySource(source);
  return dest;
};
const cut = (dest: Destruction, id: string): DestructibleBuilding => dest.ensureBuilding(POLY_INDEX + at(id))!;
/** The obstacles as they were before the outlines: each neighbour's bounding box in the toppler's frame. */
const boxes = (obstacles: readonly ToppleObstacle[]): ToppleObstacle[] =>
  obstacles.map((o) => {
    const box = { ...o };
    delete box.outline;
    return box;
  });
/** A point of a block's swath in the world: `s` m beyond the hinge along the fall, `c` across (as v0..v1). */
const swathPoint = (b: DestructibleBuilding, block: ToppleBlock, s: number, c: number): { x: number; z: number } => {
  const sign = block.dir === 0 || block.dir === 2 ? 1 : -1;
  const along = block.hinge + sign * s;
  return block.dir < 2 ? frameToWorld(b.poly!.frame, along, c) : frameToWorld(b.poly!.frame, c, along);
};
/**
 * Where building `n` really lies in the block's swath, by brute force: points every 0.25 m over the strip (shrunk by
 * 0.3 m a side, out to `reach` beyond the hinge) tested against its outline. The nearest and furthest along the
 * fall, or null when no point is in it.
 */
const sampledSpan = (b: DestructibleBuilding, block: ToppleBlock, n: number, reach: number): { u0: number; u1: number } | null => {
  let u0 = Infinity;
  let u1 = -Infinity;
  // (Rows on both edges of the strip exactly: a neighbour standing a degree off the fall's line comes in as a thin wedge.)
  const rows = [block.v1 - 0.3];
  for (let c = block.v0 + 0.3; c < block.v1 - 0.3; c += 0.25) rows.push(c);
  for (const c of rows) {
    for (let s = 0.05; s <= reach; s += 0.25) {
      const p = swathPoint(b, block, s, c);
      // (Its outline, courtyards filled: the obstacle is the outer ring.)
      if (!source.prisms(n).some((prism) => inRing(prism.rings[0]!, p.x, p.z))) continue;
      u0 = Math.min(u0, s);
      u1 = Math.max(u1, s);
    }
  }
  return u0 > u1 ? null : { u0, u1 };
};
function inRing(ring: readonly (readonly [number, number])[], x: number, z: number): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

describe("a polygon toppler's obstacles are its neighbours' real outlines", () => {
  // A 39.8 m tower with an 18-cornered neighbour wrapped round two of its sides: the neighbour's box covers the
  // tower's own ground, so as a box it stopped every fall toward it at the first degree.
  const WRAPPED = 'ot-w119562094';
  const WRAPPER = 'ot-w119563222';

  it('a neighbour whose box is in the way but whose outline is not does not stop the fall', () => {
    for (const [dir, stop, hit] of [[2, 90, null], [3, 14, 'ot-w119562098']] as const) {
      const dest = fresh();
      const b = cut(dest, WRAPPED);
      const block = toppleBlockOf(b, 0, dir);
      const { obstacles, owners } = toppleObstacles(dest, [], b.index, block.y0 + TOPPLE_SOFT * block.height);
      const k = owners.indexOf(POLY_INDEX + at(WRAPPER));
      expect(k).toBeGreaterThanOrEqual(0);
      // As a box it is flush against the hinge, and tall enough to stop the block where it stands.
      const asBox = toppleStop(block, boxes(obstacles));
      expect(asBox).toMatchObject({ stop: 1, hit: k });
      expect(toppleSpan(block, boxes(obstacles)[k]!)).toMatchObject({ u0: 0.05 });
      // Its outline has nothing in the swath (checked point by point against the footprint itself).
      expect(sampledSpan(b, block, at(WRAPPER), block.height + 10)).toBeNull();
      expect(toppleSpan(block, obstacles[k]!)).toBeNull();
      const real = toppleStop(block, obstacles);
      expect(real.stop).toBe(stop);
      expect(real.hit < 0 ? null : d.ids[owners[real.hit]! - POLY_INDEX]).toBe(hit);
    }
  });

  it('the span of one that is in the way starts where its outline does, not where its box does', () => {
    // A 43.4 m tower falling toward a long eight-cornered building set at an angle: its box starts 15 m nearer.
    const dest = fresh();
    const b = cut(dest, 'dt-w1198194462');
    const block = toppleBlockOf(b, 0, 3);
    const { obstacles, owners } = toppleObstacles(dest, [], b.index, block.y0 + TOPPLE_SOFT * block.height);
    const k = owners.indexOf(POLY_INDEX + at('dt-w823175686'));
    const box = toppleSpan(block, boxes(obstacles)[k]!)!;
    const real = toppleSpan(block, obstacles[k]!)!;
    const sampled = sampledSpan(b, block, at('dt-w823175686'), 140)!;
    expect(real.u0 - box.u0).toBeGreaterThan(10);
    expect(Math.abs(real.u0 - sampled.u0)).toBeLessThan(0.3);
    expect(Math.abs(real.u1 - sampled.u1)).toBeLessThan(0.3);
    expect(toppleStop(block, boxes(obstacles)).stop).toBe(37);
    expect(toppleStop(block, obstacles)).toMatchObject({ stop: 62, hit: k });
  });

  it('agrees with the footprints themselves for every obstacle of 12 real towers, each way they can fall', () => {
    let towers = 0;
    let spans = 0;
    let differ = 0;
    for (let i = 0; i < source.count && towers < 12; i++) {
      if (!source.destructible[i] || source.top[i]! < 20 || source.top[i]! > 70 || source.prisms(i).length !== 1) continue;
      const dest = fresh();
      const b = dest.ensureBuilding(POLY_INDEX + i);
      if (!b || b.count > 700) continue;
      towers++;
      for (const dir of [0, 1, 2, 3] as ToppleDir[]) {
        const block = toppleBlockOf(b, 0, dir);
        const { obstacles, owners } = toppleObstacles(dest, [], b.index, block.y0 + TOPPLE_SOFT * block.height);
        obstacles.forEach((o, k) => {
          const n = owners[k]! >= 0 ? owners[k]! - POLY_INDEX : -1;
          if (n < 0) return;
          const real = toppleSpan(block, o);
          const sampled = sampledSpan(b, block, n, block.height + 30);
          const label = `${d.ids[i]} dir ${dir} -> ${d.ids[n]}`;
          // (The sample's grid is 0.25 m, and stops at `reach`: a sliver between its points may be missed.)
          // Not in the way: no point of the grid is in it, or a tip under one step of the grid long (under the rule's 0.01 m²).
          if (!real) expect(sampled ? sampled.u1 - sampled.u0 : 0, label).toBeLessThan(0.25);
          else if (sampled) {
            spans++;
            expect(Math.abs(real.u0 - sampled.u0), label).toBeLessThan(0.36);
            expect(real.u1, label).toBeGreaterThan(sampled.u1 - 0.36);
            const box = toppleSpan(block, boxes(obstacles)[k]!)!;
            expect(box.u0, label).toBeLessThanOrEqual(real.u0 + 1e-9);
            if (real.u0 - box.u0 > 0.5) differ++;
          }
        });
      }
    }
    expect(towers).toBe(12);
    expect(spans).toBeGreaterThan(20);
    // The boxes were wrong about where a neighbour starts for some of them.
    expect(differ).toBeGreaterThan(0);
  }, 120_000);
});

describe("a polygon toppler's block breaks across the swath's whole width", () => {
  it('breaks something of the soft neighbour in its way for each of 40 real falls (the spots along the middle missed over half)', () => {
    let cases = 0;
    let missedBySpots = 0;
    for (let i = 0; i < source.count && cases < 40; i++) {
      if (!source.destructible[i] || source.top[i]! < 20 || source.top[i]! > 70 || source.prisms(i).length !== 1) continue;
      const probe = fresh().ensureBuilding(POLY_INDEX + i);
      if (!probe || probe.count > 700) continue;
      for (const dir of [0, 1, 2, 3] as ToppleDir[]) {
        const dest = fresh();
        const b = dest.ensureBuilding(POLY_INDEX + i)!;
        const block = toppleBlockOf(b, 0, dir);
        const { obstacles, owners } = toppleObstacles(dest, [], b.index, block.y0 + TOPPLE_SOFT * block.height);
        const { stop, through } = toppleStop(block, obstacles);
        if (!through.length || cases >= 40) continue;
        cases++;
        const first = through[0]!;
        const target = owners[first.index]!;
        const label = `${d.ids[i]} dir ${dir} -> ${d.ids[target - POLY_INDEX]}`;
        expect(dest.building(target), label).toBeUndefined();
        // The server's smash-through: the block a little past first contact (topples.ts).
        const deg = Math.min(stop, first.deg + 8);
        const ids = toppleBreaks(dest, b, block, deg, target);
        // It cut the neighbour (and nothing else), and broke some of it.
        expect(dest.building(target), label).toBeDefined();
        expect(dest.polyCounts.tables, label).toBe(2);
        expect(ids.length, label).toBeGreaterThan(0);
        expect(ids).toEqual([...ids].sort((p, q) => p - q));
        // Every piece it breaks is the neighbour's, stands in the swath (across the block's own span, beyond the
        // hinge), and is no further than a piece's reach from the turned block.
        const q = toppleCorners(block, (deg * Math.PI) / 180);
        const reach = Math.max(...q.map((p) => p[0]));
        for (const id of ids) {
          expect(dest.buildingOf(id).index).toBe(target);
          const c = dest.chunk(id)!;
          const p = footprintPoint(b, c.x, c.z);
          const [along, across] = dir < 2 ? [p.x, p.z] : [p.z, p.x];
          const s = (dir === 0 || dir === 2 ? 1 : -1) * (along - block.hinge);
          expect(across, label).toBeGreaterThanOrEqual(block.v0);
          expect(across, label).toBeLessThanOrEqual(block.v1);
          expect(s, label).toBeGreaterThan(0);
          expect(s, label).toBeLessThan(reach + 1.75);
        }
        // The spots along the block's middle (what a kit tower uses) on the same fall, for the record.
        const old = fresh();
        const b2 = old.ensureBuilding(POLY_INDEX + i)!;
        const hit = new Set<number>();
        for (const s of toppleSpots(b2, block, deg)) for (const id of old.near(s.x, s.y, s.z, s.r)) if (old.buildingOf(id).index === target) hit.add(id);
        if (!hit.size) missedBySpots++;
        // Landed, the block lies in more of it, never less.
        const landed = toppleBreaks(dest, b, block, stop, target);
        if (stop >= deg) for (const id of ids) expect(landed, label).toContain(id);
      }
    }
    expect(cases).toBe(40);
    expect(missedBySpots).toBeGreaterThan(15);
  }, 120_000);

  it('leaves a neighbour beside the swath alone, and the toppler itself', () => {
    const dest = fresh();
    const b = cut(dest, 'sb-w436040891');
    for (const dir of [0, 1, 2, 3] as ToppleDir[]) {
      const block = toppleBlockOf(b, 0, dir);
      const { obstacles, owners } = toppleObstacles(dest, [], b.index, block.y0 + TOPPLE_SOFT * block.height);
      expect(toppleBreaks(dest, b, block, 90, b.index)).toEqual([]);
      obstacles.forEach((o, k) => {
        if (owners[k]! < 0 || toppleSpan(block, o)) return;
        // Nothing of it is in the (shrunk) swath: at most the pieces of a wall standing on the swath's very edge break.
        const ids = toppleBreaks(dest, b, block, 90, owners[k]!);
        for (const id of ids) {
          const c = dest.chunk(id)!;
          const p = footprintPoint(b, c.x, c.z);
          const across = dir < 2 ? p.z : p.x;
          expect(Math.min(across - block.v0, block.v1 - across)).toBeLessThan(0.3 + 1e-6);
        }
      });
    }
  });

  it('crushes under the landed block across its whole width and nowhere beside it', () => {
    const dest = fresh();
    const b = cut(dest, 'bk-w294683622'); // 11.4 x 25.5 m, 30 m tall, standing 37 degrees to the axes
    const block = toppleBlockOf(b, 0, 0);
    const under = toppleUnder(b, block, 90);
    const span = block.v1 - block.v0;
    expect(span).toBeGreaterThan(20);
    // On the street under it: its corners and edges as well as its middle, from the hinge out to its top.
    for (const s of [0.5, block.height / 2, block.height - 0.5]) {
      for (const c of [block.v0 + 0.2, (block.v0 + block.v1) / 2, block.v1 - 0.2]) {
        const p = swathPoint(b, block, s, c);
        expect(under(p.x, 0, p.z, 0.35), `${s}, ${c}`).toBe(true);
      }
    }
    // A step beside the swath, past its top, or behind the building: not under it.
    for (const [s, c] of [[10, block.v0 - 1], [10, block.v1 + 1], [block.height + 1, (block.v0 + block.v1) / 2], [-block.width - 1, (block.v0 + block.v1) / 2]] as const) {
      const p = swathPoint(b, block, s, c);
      expect(under(p.x, 0, p.z, 0.35), `${s}, ${c}`).toBe(false);
    }
    // The spots along its middle, turned out of the frame, are all under it too.
    for (const s of toppleSpots(b, block, 90)) expect(under(s.x, 0, s.z, 0.35)).toBe(true);
    // Leaning at 40 degrees on something: the street under its raised underside is clear, its foot by the hinge is not.
    const leaning = toppleUnder(b, block, 40);
    const far = swathPoint(b, block, 15, (block.v0 + block.v1) / 2);
    const foot = swathPoint(b, block, 1, (block.v0 + block.v1) / 2);
    expect(leaning(far.x, 0, far.z, 0.35)).toBe(false);
    expect(leaning(foot.x, 0, foot.z, 0.35)).toBe(true);
    // ...and someone on a roof it came down on, 16 m up, is.
    expect(leaning(far.x, 16, far.z, 0.35)).toBe(true);
  });
});

describe("the kit's topples are what they were", () => {
  it("every kit tower's obstacles are boxes with no outline, and its stops, landing spots and fields match a checksum taken before F6", () => {
    const dest = new Destruction(CITY_WITH_BASE);
    dest.setPolySource(source);
    let h = 2166136261;
    const eat = (s: string): void => {
      for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
    };
    let n = 0;
    for (const b of dest.buildings) {
      if (!b.plan.tower) continue;
      for (const storey of [0, 2]) {
        for (const dir of [0, 1, 2, 3] as ToppleDir[]) {
          const block = toppleBlock(b.footprint, b.plan.storeys, storey, dir);
          expect(toppleBlockOf(b, storey, dir)).toEqual(block);
          const { obstacles, owners } = toppleObstacles(dest, CITY_WITH_BASE.buildings, b.index, block.y0 + TOPPLE_SOFT * block.height);
          for (const o of obstacles) expect(o.outline).toBeUndefined();
          const r = toppleStop(block, obstacles);
          expect(toppleSpots(b, block, r.stop)).toEqual(toppleLanding(block, r.stop));
          eat(JSON.stringify([b.id, storey, dir, r, owners, toppleLanding(block, r.stop), toppleField(block, r.stop), r.through.map((t) => toppleLanding(block, Math.min(r.stop, t.deg + 8)))]));
          n++;
        }
      }
    }
    // The same loop at commit 25248b3 (before polygon destruction): 72 falls, this checksum.
    expect(n).toBe(72);
    expect(h).toBe(2250498857);
  });
});
