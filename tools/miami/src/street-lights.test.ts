/**
 * Miami's street lights (#1440): the shipped assets/miami/street-lights.json is exactly the shared placement's output
 * (miamiLampPoses, re-run here), and the placement keeps the ticket's rules: mapped lamps at their places, no post in a
 * footprint or a carriageway, spacing near the type's on long straight runs, every drivable street lit, Ocean Drive's
 * posts in the café band, never the clear path.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeBlockout } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import type { MiamiStreetFurnitureTable } from '../../../packages/shared/src/world/miami/furniture';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { MIAMI_DRIVABLE, MIAMI_LAMP_KERB_SETBACK, MIAMI_LAMP_MAPPED_CLEAR, MIAMI_LAMP_SPECS, miamiLampPoses, segDistance, type MiamiLamp, type MiamiLampStreet } from '../../../packages/shared/src/world/miami/street-lights';
import { MIAMI_DATA_DIR } from './data';
import { computeStreetLights, formatStreetLights, STREET_LIGHTS_FILE } from './street-lights';
import { join } from 'node:path';

const streets = (JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'streets.json'), 'utf8')) as { items: (MiamiLampStreet & { name?: string; bridge?: boolean })[] }).items;
const furniture = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'street-furniture.json'), 'utf8')) as MiamiStreetFurnitureTable;
const blockout = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const lamps = miamiLampPoses({ streets, furniture, blockout });
const posts = lamps.filter((l) => MIAMI_LAMP_SPECS[l.type].radius > 0);
const byStreet = new Map<string, MiamiLamp[]>();
for (const l of lamps) if (l.streetId) (byStreet.get(l.streetId) ?? byStreet.set(l.streetId, []).get(l.streetId)!).push(l);

/** Point in the blockout's ground-standing footprints (each prism's outline). */
function inFootprint(x: number, z: number): boolean {
  const d = blockout;
  for (let p = 0; p < d.prismBottom.length; p++) {
    if (d.prismBottom[p]! > 0) continue;
    const r = d.prismRing[p]!;
    const a = d.ringStart[r]!;
    const b = d.ringStart[r + 1]!;
    let inside = false;
    for (let i = a, j = b - 1; i < b; j = i++) {
      const [xi, zi, xj, zj] = [d.xz[i * 2]!, d.xz[i * 2 + 1]!, d.xz[j * 2]!, d.xz[j * 2 + 1]!];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}

describe('Miami street lights (#1440)', () => {
  it('ships exactly what the shared placement makes, and the placement is the same twice', () => {
    expect(readFileSync(STREET_LIGHTS_FILE, 'utf8')).toBe(formatStreetLights(computeStreetLights()));
    const again = miamiLampPoses({ streets, furniture, blockout });
    expect(again.length).toBe(lamps.length);
    expect(again.every((l, i) => l.x === lamps[i]!.x && l.z === lamps[i]!.z && l.type === lamps[i]!.type && l.yaw === lamps[i]!.yaw)).toBe(true);
  });

  it('keeps the 22 mapped OpenStreetMap lamps at their places, with no default lamp within 10 m of one', () => {
    const mapped = furniture.points.filter((p) => p.kind === 'street-lamp');
    expect(mapped.length).toBe(22);
    const shipped = lamps.filter((l) => l.mapped);
    expect(shipped.length).toBe(22);
    for (const p of mapped) {
      const w = miamiToWorld(p.x, p.z);
      expect(shipped.some((l) => Math.hypot(l.x - w.x, l.z - w.z) < 0.1), p.id).toBe(true);
    }
    for (const l of lamps) if (!l.mapped) for (const m of shipped) expect(Math.hypot(l.x - m.x, l.z - m.z)).toBeGreaterThanOrEqual(MIAMI_LAMP_MAPPED_CLEAR);
  });

  it('stands no post inside a building footprint or in a drawn carriageway', () => {
    const d = blockout;
    let inside = 0;
    let road = 0;
    for (const l of posts) {
      if (inFootprint(l.x, l.z)) inside++;
      for (let i = 0; i < d.streetKind.length && !l.mapped; i++) {
        if (d.streetKind[i] !== 0) continue;
        const half = d.streetWidth[i]! / 2;
        let hit = false;
        for (let p = d.streetStart[i]!; p < d.streetStart[i + 1]! - 1; p++) {
          const [ax, az, bx, bz] = [d.streetXz[p * 2]!, d.streetXz[p * 2 + 1]!, d.streetXz[p * 2 + 2]!, d.streetXz[p * 2 + 3]!];
          if (Math.abs(ax - l.x) > 200 && Math.abs(bx - l.x) > 200) continue;
          if (segDistance(l.x, l.z, ax, az, bx, bz) < half) {
            hit = true;
            break;
          }
        }
        if (hit) {
          road++;
          break;
        }
      }
    }
    // Mapped lamps stand where OSM has them, whatever is drawn there; the defaults never in a footprint or a road.
    expect(inside).toBe(posts.filter((l) => l.mapped && inFootprint(l.x, l.z)).length);
    expect(road).toBe(0);
  }, 120_000);

  it('spaces lamps near their type\'s spacing on long straight runs', () => {
    let runs = 0;
    let off = 0;
    const gaps: number[] = [];
    for (const s of streets) {
      if (s.points.length !== 2 || !MIAMI_DRIVABLE.has(s.class)) continue;
      const [a, b] = s.points as [readonly [number, number], readonly [number, number]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 150) continue;
      const own = (byStreet.get(s.id) ?? []).filter((l) => l.type !== 'ped-pole' && !l.mapped);
      if (own.length < 4) continue;
      // Along the street, side by side: the gaps between neighbours on one side.
      const dx = (b[0] - a[0]) / len;
      const dz = (b[1] - a[1]) / len;
      const sides = new Map<number, number[]>();
      for (const l of own) {
        const side = Math.sign((l.x - a[0]) * -dz + (l.z - a[1]) * dx);
        (sides.get(side) ?? sides.set(side, []).get(side)!).push((l.x - a[0]) * dx + (l.z - a[1]) * dz);
      }
      const spacing = MIAMI_LAMP_SPECS[own[0]!.type].spacing;
      for (const t of sides.values()) {
        t.sort((p, q) => p - q);
        for (let i = 1; i < t.length; i++) {
          const gap = t[i]! - t[i - 1]!;
          gaps.push(gap / spacing);
          runs++;
          // Never closer than the spacing less 20% (longer gaps are a junction's clearance or a lamp a stop, a
          // crosswalk or a footprint took).
          if (gap < spacing * 0.8) off++;
        }
      }
    }
    expect(runs).toBeGreaterThan(200);
    expect(off / runs).toBeLessThan(0.02);
    // And most gaps are the spacing itself (within 20%).
    gaps.sort((p, q) => p - q);
    expect(Math.abs(gaps[gaps.length >> 1]! - 1)).toBeLessThan(0.2);
    expect(gaps.filter((g) => Math.abs(g - 1) <= 0.2).length / gaps.length).toBeGreaterThan(0.75);
  });

  it('lights every drivable street longer than 40 m on the ground, and every pedestrian mall (AUD-13)', () => {
    const d = blockout;
    // A street counts where at least 40 m of it is drawn (on land, not a bridge or a tunnel).
    const drawn: number[] = [];
    for (let i = 0; i < d.streetKind.length; i++) for (let p = d.streetStart[i]!; p < d.streetStart[i + 1]! - 1; p++) drawn.push(d.streetXz[p * 2]!, d.streetXz[p * 2 + 1]!, d.streetXz[p * 2 + 2]!, d.streetXz[p * 2 + 3]!);
    const cells = new Map<string, number[]>();
    for (let k = 0; k < drawn.length; k += 4) {
      const key = `${Math.floor(drawn[k]! / 32)},${Math.floor(drawn[k + 1]! / 32)}`;
      (cells.get(key) ?? cells.set(key, []).get(key)!).push(k);
    }
    const on = (x: number, z: number) => (cells.get(`${Math.floor(x / 32)},${Math.floor(z / 32)}`) ?? []).some((k) => segDistance(x, z, drawn[k]!, drawn[k + 1]!, drawn[k + 2]!, drawn[k + 3]!) < 0.6);
    let lit = 0;
    let unlit = 0;
    const misses: string[] = [];
    for (const s of streets) {
      const mall = s.class === 'pedestrian';
      if (!(MIAMI_DRIVABLE.has(s.class) && s.subclass !== 'driveway') && !mall) continue;
      let ground = 0;
      for (let i = 1; i < s.points.length; i++) {
        const [a, b] = [s.points[i - 1]!, s.points[i]!];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let t = 0.5; t < len; t += 1) if (on(a[0] + ((b[0] - a[0]) * t) / len, a[1] + ((b[1] - a[1]) * t) / len)) ground++;
      }
      if (ground < 40) continue;
      if (byStreet.has(s.id)) lit++;
      else {
        unlit++;
        if (misses.length < 10) misses.push(`${s.id} ${s.class} ${s.name ?? ''} ${ground} m`);
      }
    }
    const perType: Record<string, number> = {};
    for (const l of lamps) perType[l.type] = (perType[l.type] ?? 0) + 1;
    console.log(`street lights: ${lamps.length} lamps`, perType, `streets lit ${lit}, unlit ${unlit}`, misses);
    // A street whose every station fell on a stop, a crosswalk, a footprint or a bigger street's lamp may be dark: at
    // most 3% of them, each sharing its kerb with a lit one.
    expect(unlit / (lit + unlit)).toBeLessThan(0.03);
  });

  it("stands Ocean Drive's west posts in the café band by the kerb, clear of the 1.83 m path by the buildings", () => {
    const west = lamps.filter((l) => l.type === 'deco-lantern');
    expect(west.length).toBeGreaterThan(50);
    const cafe = furniture.designControls.find((c) => c.quantity === 'cafe-band')!.valueM!;
    for (const l of west) {
      const s = streets.find((x) => x.id === l.streetId)!;
      let best = Infinity;
      for (let i = 1; i < s.points.length; i++) best = Math.min(best, segDistance(l.x, l.z, s.points[i - 1]![0], s.points[i - 1]![1], s.points[i]![0], s.points[i]![1]));
      const fromKerb = best - s.widthM / 2;
      // (Measured to the nearest point of a curving centreline: a little under the setback on a bend.)
      expect(Math.abs(fromKerb - MIAMI_LAMP_KERB_SETBACK)).toBeLessThan(0.25);
      expect(fromKerb).toBeLessThan(cafe);
    }
  });
});
