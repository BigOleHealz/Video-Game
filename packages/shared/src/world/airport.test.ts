import { describe, expect, it } from 'vitest';
import type { StaticBox } from '../casino/geometry';
import { CITY } from './city';
import { STRIP_BUILDINGS } from './the-strip';
import { PILAR_BUILDINGS } from './pilar-buildings';
import { EPHUE_BANK_FOOTPRINT } from '../bank/sites';
import { palmTrees } from './trees';
import { AIRPORT_ISLAND, AIRPORT_SPUR_X } from './isla-larga';
import { AIRPORT_FENCE_RUNS, airportStatics, hasAirport, PARKED_AIRCRAFT, PARKED_GSE, turnedBox } from './airport';
import { JET_CENTER, JET_LOUNGE_PLOT } from './private-aviation';

/** A static's corners on the ground (it may be turned). */
function corners(b: StaticBox): [number, number][] {
  const [c, s] = [Math.cos(b.ry ?? 0), Math.sin(b.ry ?? 0)];
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, k]) => [b.x + i! * b.hx * c + k! * b.hz * s, b.z - i! * b.hx * s + k! * b.hz * c]);
}
/** Whether the point lies within `pad` of the static on the ground. */
function near(b: StaticBox, x: number, z: number, pad: number): boolean {
  const [c, s] = [Math.cos(b.ry ?? 0), Math.sin(b.ry ?? 0)];
  const [dx, dz] = [x - b.x, z - b.z];
  const [lx, lz] = [dx * c - dz * s, dx * s + dz * c];
  return Math.abs(lx) < b.hx + pad && Math.abs(lz) < b.hz + pad;
}

describe('the airport', () => {
  const statics = airportStatics();

  it('is in the city, its buildings its own solids rather than footprints, so the Strip keeps its building indices', () => {
    expect(hasAirport(CITY)).toBe(true);
    expect(CITY.buildings.some((b) => b.kind === 'airport')).toBe(false);
    // The Strip's, then Cayo Pilar's town after them (pilar-buildings.ts), then Ephue Bank.
    const end = CITY.buildings.length - PILAR_BUILDINGS.length - 1;
    expect(CITY.buildings.slice(end - STRIP_BUILDINGS.length, end)).toEqual(STRIP_BUILDINGS);
    expect(CITY.buildings.slice(end)).toEqual([...PILAR_BUILDINGS, EPHUE_BANK_FOOTPRINT]);
  });

  it('stands everything on the island, inside the fence', () => {
    const L = AIRPORT_ISLAND;
    for (const b of statics) for (const [x, z] of corners(b)) {
      expect(x).toBeGreaterThanOrEqual(L.west);
      expect(x).toBeLessThanOrEqual(L.east);
      expect(z).toBeGreaterThanOrEqual(L.north);
      expect(z).toBeLessThanOrEqual(L.south);
    }
  });

  it('keeps every solid off the roads, so traffic never meets one', () => {
    const roads = CITY.roads.filter((r) => (r.axis === 'ew' ? r.at > L().north - 20 && r.at < L().south : r.at > L().west && r.at < L().east && r.to > L().north));
    expect(roads.length).toBeGreaterThan(2);
    for (const b of statics) {
      for (const r of roads) {
        for (let t = Math.max(r.from, -1e9); t <= r.to; t += 1) {
          for (const off of [-r.width / 2, 0, r.width / 2]) {
            const [x, z] = r.axis === 'ew' ? [t, r.at + off] : [r.at + off, t];
            expect(near(b, x, z, 0.2), `static at ${b.x.toFixed(1)},${b.z.toFixed(1)} on road ${r.axis} ${r.at}`).toBe(false);
          }
        }
      }
    }
  });

  it('leaves the palms and the street lamps where they stood', () => {
    const island = (p: { x: number; z: number }) => p.x >= L().west && p.x <= L().east && p.z >= L().north - 130 && p.z <= L().south;
    const trees = palmTrees(CITY).filter(island);
    const lamps = CITY.lamps.filter(island);
    expect(trees.length).toBeGreaterThan(10);
    for (const b of statics) for (const p of [...trees, ...lamps]) expect(near(b, p.x, p.z, 0.6), `static at ${b.x.toFixed(1)},${b.z.toFixed(1)} by ${p.x},${p.z}`).toBe(false);
  });

  it('opens the fence where the spur comes off the drawbridge, and closes it everywhere else', () => {
    const north = AIRPORT_FENCE_RUNS.filter(([, z0, , z1]) => z0 === z1 && z0 < L().north + 5);
    expect(north).toHaveLength(2);
    const gap = [Math.max(...north.map(([x0, , x1]) => Math.min(x0, x1))), Math.min(...north.map(([x0, , x1]) => Math.max(x0, x1)))].sort((a, b) => a - b);
    expect(gap[0]).toBeLessThan(AIRPORT_SPUR_X - 5);
    expect(gap[1]).toBeGreaterThan(AIRPORT_SPUR_X + 5);
    let length = 0;
    for (const [x0, z0, x1, z1] of AIRPORT_FENCE_RUNS) length += Math.hypot(x1 - x0, z1 - z0);
    const perimeter = 2 * (L().east - L().west + L().south - L().north);
    expect(length).toBeGreaterThan(perimeter - 40);
  });

  it('parks the aircraft and their equipment on the jet centre\'s apron, apart from each other and clear of the lounge\'s plot', () => {
    const J = JET_CENTER;
    for (const a of [...PARKED_AIRCRAFT, ...PARKED_GSE]) {
      expect(a.x > J.west && a.x < J.east && a.z > J.north && a.z < J.south, `${a.kind} at ${a.x},${a.z}`).toBe(true);
    }
    for (let i = 0; i < PARKED_AIRCRAFT.length; i++) for (let j = i + 1; j < PARKED_AIRCRAFT.length; j++) {
      const [a, b] = [PARKED_AIRCRAFT[i]!, PARKED_AIRCRAFT[j]!];
      expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.kind} and ${b.kind}`).toBeGreaterThan(14);
    }
    // The airliner's tail (13.2 m behind its middle) stops short of the lounge's plot.
    const airliner = PARKED_AIRCRAFT.find((a) => a.kind === 'airliner')!;
    expect(airliner.z + 13.2).toBeLessThan(JET_LOUNGE_PLOT.north);
  });

  it('turns a box about its frame the way three.js turns a mesh', () => {
    const b = turnedBox(10, 20, -Math.PI / 2, 0, 1, -5, 1, 1, 2);
    // Nose (local -Z) turned to face east: 5 m ahead is 5 m east.
    expect(b.x).toBeCloseTo(15, 6);
    expect(b.z).toBeCloseTo(20, 6);
    expect(b.ry).toBe(-Math.PI / 2);
  });
});

function L() {
  return AIRPORT_ISLAND;
}
