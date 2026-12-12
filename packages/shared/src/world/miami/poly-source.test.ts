import { describe, expect, it } from 'vitest';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { blockoutBuildingAt, decodeBlockout, prismRings } from './blockout';
import { tileAt, tileKey } from './grid';
import { MIAMI_GROUND_DATUM, MIAMI_GROUND_FIELD, miamiBaseY } from './ground';
import { miamiTestHill } from './ground-mesh';
import { MIAMI_HERO_IDS } from './heroes';
import { polySource } from './poly-source';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const source = polySource(d);

/** Distance from a point to a building's footprint by a plain scan of its prisms (the check for `near`). */
function scanDistance(b: number, x: number, z: number): number {
  let best = Infinity;
  for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
    const rings = prismRings(d, p);
    const inside = (ring: readonly (readonly [number, number])[]): boolean => {
      let c = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [xi, zi] = ring[i]!;
        const [xj, zj] = ring[j]!;
        if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
      }
      return c;
    };
    if (inside(rings[0]!) && !rings.slice(1).some(inside)) return 0;
    for (const ring of rings) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [ax, az] = ring[j]!;
        const [ex, ez] = [ring[i]![0] - ax, ring[i]![1] - az];
        const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
        best = Math.min(best, Math.hypot(ax + ex * t - x, az + ez * t - z));
      }
    }
  }
  return best;
}

describe("Miami's polygon source (F6 #1574, docs/miami/ARCHITECTURE.md section 9)", () => {
  it('is made once a decode and lists every building: id, bounds, roof top, destructible', () => {
    expect(polySource(d)).toBe(source);
    expect(source.count).toBe(d.ids.length);
    expect(source.ids).toBe(d.ids);
    expect(source.destructible).toBe(d.destructible);
    for (let b = 0; b < source.count; b++) {
      expect(source.destructible[b]).toBe(MIAMI_HERO_IDS.has(d.ids[b]!) ? 0 : 1);
      const [x0, z0, x1, z1] = source.bounds.subarray(b * 4, b * 4 + 4);
      let top = 0;
      for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
        top = Math.max(top, d.prismTop[p]!);
        for (const [x, z] of prismRings(d, p).flat()) {
          expect(x).toBeGreaterThanOrEqual(x0!);
          expect(x).toBeLessThanOrEqual(x1!);
          expect(z).toBeGreaterThanOrEqual(z0!);
          expect(z).toBeLessThanOrEqual(z1!);
        }
      }
      expect(source.top[b]).toBe(Math.fround(top));
      expect(x1! - x0!).toBeGreaterThan(0);
      expect(z1! - z0!).toBeGreaterThan(0);
    }
  });

  it('finds the buildings whose footprint is within a radius, as a scan of every building does', () => {
    // Points round real buildings (inside, at the wall, a street away) and radii from a car's bump to a big blast.
    let found = 0;
    for (let k = 0; k < 160; k++) {
      const b = (k * 2633) % source.count;
      const [x0, z0, x1, z1] = source.bounds.subarray(b * 4, b * 4 + 4);
      const x = x0! + (x1! - x0!) * (((k * 37) % 23) / 11 - 0.5);
      const z = z0! + (z1! - z0!) * (((k * 53) % 19) / 9 - 0.5);
      const r = [0, 1.5, 4.48, 12, 60, 300][k % 6]!;
      const got = source.near(x, z, r);
      const want: number[] = [];
      for (let o = 0; o < source.count; o++) if (scanDistance(o, x, z) <= r) want.push(o);
      expect(got, `point ${k} radius ${r}`).toEqual(want);
      found += got.length;
      for (const o of got.slice(0, 3)) expect(source.distance(o, x, z)).toBeCloseTo(scanDistance(o, x, z), 9);
    }
    expect(found).toBeGreaterThan(500);
  });

  it('measures to the footprint, not its box: a courtyard is outside, and so is the corner of a turned building\'s box', () => {
    // A building with a courtyard: the middle of its hole is as far as its inner walls.
    const yard = d.ids.indexOf('sb-r6458674');
    expect(yard).toBeGreaterThanOrEqual(0);
    const hole = prismRings(d, d.buildingPrism[yard]!)[1]!;
    const hx = hole.reduce((s, p) => s + p[0], 0) / hole.length;
    const hz = hole.reduce((s, p) => s + p[1], 0) / hole.length;
    expect(blockoutBuildingAt(d, hx, hz)).toBe(-1);
    expect(source.distance(yard, hx, hz)).toBeGreaterThan(3);
    expect(source.near(hx, hz, 1)).not.toContain(yard);
    expect(source.near(hx, hz, source.distance(yard, hx, hz) + 0.01)).toContain(yard);
    // A rectangle standing 37 degrees to the axes: its box's corner is metres from it.
    const turned = d.ids.indexOf('bk-w640369108');
    const [x0, z0] = source.bounds.subarray(turned * 4, turned * 4 + 2);
    expect(source.distance(turned, x0!, z0!)).toBeGreaterThan(4);
    expect(source.near(x0!, z0!, 2)).not.toContain(turned);
    // Inside it: distance 0, whatever the radius.
    const ring = prismRings(d, d.buildingPrism[turned]!)[0]!;
    const mx = ring.reduce((s, p) => s + p[0], 0) / ring.length;
    const mz = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    expect(source.distance(turned, mx, mz)).toBe(0);
    expect(source.near(mx, mz, 0)).toEqual([turned]);
  });

  it('indexes a building wider than a tile under every tile it reaches, and skips what may not be destroyed unless asked', () => {
    let wide = -1;
    for (let b = 0; b < source.count && wide < 0; b++) {
      const lo = tileAt(source.bounds[b * 4]!, source.bounds[b * 4 + 1]!);
      const hi = tileAt(source.bounds[b * 4 + 2]!, source.bounds[b * 4 + 3]!);
      if (tileKey(lo.tx, lo.tz) !== tileKey(hi.tx, hi.tz) && tileKey(hi.tx, hi.tz) !== d.buildingTile[b] && scanDistance(b, source.bounds[b * 4 + 2]!, source.bounds[b * 4 + 3]!) < 40) wide = b;
    }
    expect(wide).toBeGreaterThanOrEqual(0);
    // Asked from its far corner (another tile than its owner's), it is still found.
    expect(source.near(source.bounds[wide * 4 + 2]!, source.bounds[wide * 4 + 3]!, 40)).toContain(wide);
    // A source over a blockout with one building flagged off: `near` leaves it out, `any` brings it back.
    const flags = Uint8Array.from(d.destructible);
    flags[wide] = 0;
    const some = polySource({ ...d, destructible: flags });
    const at = [source.bounds[wide * 4 + 2]!, source.bounds[wide * 4 + 3]!] as const;
    expect(some.near(at[0], at[1], 40)).not.toContain(wide);
    expect(some.near(at[0], at[1], 40, true)).toContain(wide);
    expect(some.near(at[0], at[1], 40, true)).toEqual(source.near(at[0], at[1], 40));
  });

  it('cuts a building afresh each time, the same every time', () => {
    const b = d.ids.indexOf('bk-w640369108');
    const first = source.fracture(b, 1000);
    const again = source.fracture(b, 1000);
    expect(again).not.toBe(first);
    expect(again.chunks).toEqual(first.chunks);
    expect(first.chunks[0]!.id).toBe(1000);
    expect(first.chunks.every((c) => c.building === 'bk-w640369108')).toBe(true);
    expect(source.prisms(b).length).toBe(d.buildingPrism[b + 1]! - d.buildingPrism[b]!);
  });

  it("stands each building on Miami's ground: the datum with no field, miamiBaseY on one (F3 #1571)", () => {
    // No field ships: every base is the datum, and a source asked for with the shipped field is the same one.
    expect(polySource(d, MIAMI_GROUND_FIELD)).toBe(source);
    expect(source.base.every((y) => y === MIAMI_GROUND_DATUM)).toBe(true);
    // On the test hill (a tile of Ocean Drive raised up to 6 m): a source of its own, made once.
    const hill = miamiTestHill(6);
    const raised = polySource(d, hill);
    expect(raised).not.toBe(source);
    expect(polySource(d, hill)).toBe(raised);
    let lifted = -1;
    for (let b = 0; b < raised.count; b++) {
      expect(raised.base[b]).toBeCloseTo(miamiBaseY(d, b, hill), 5);
      if (lifted < 0 && raised.base[b]! > 1 && d.destructible[b]) lifted = b;
    }
    expect(lifted).toBeGreaterThanOrEqual(0);
    // Its chunks are the flat source's, every one lifted by its base (the rules' boxes are measured from the base).
    const flat = source.fracture(lifted, 0);
    const up = raised.fracture(lifted, 0);
    expect(up.chunks.length).toBe(flat.chunks.length);
    up.chunks.forEach((c, i) => {
      const f = flat.chunks[i]!;
      expect(c.y).toBeCloseTo(f.y + raised.base[lifted]!, 2);
      expect([c.x, c.z, c.hx, c.hy, c.hz]).toEqual([f.x, f.z, f.hx, f.hy, f.hz]);
    });
    expect(up.rule).toEqual(flat.rule);
  });
});
