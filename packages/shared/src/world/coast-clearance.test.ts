import { describe, expect, it } from 'vitest';
import type { Land } from './block';
import { coastClearanceIssues, type CoastReservation } from './coast-clearance';

const rectangle = (name: string, west: number, east: number): Land => ({
  name, kind: 'land', west, east, north: 0, south: 100, terrainHeight: () => 0,
  coast: { vertices: [
    { x: west, z: 0, edge: 'sand' }, { x: east, z: 0, edge: 'limestone' },
    { x: east, z: 100, edge: 'limestone' }, { x: west, z: 100, edge: 'sand' },
  ] },
});
const shelf = { west: -100, east: 800, north: -100, south: 300 };
const reserved: CoastReservation[] = [
  { name: 'airport', bounds: { west: -100, east: -35, north: -100, south: 300 }, gapFromApron: 90 },
  { name: 'bridge pier', bounds: { west: 100, east: 510, north: 235, south: 250 }, gapFromApron: 90 },
  { name: 'cruise reserve', bounds: { west: 630, east: 800, north: -100, south: 300 }, gapFromApron: 75 },
];

describe('island apron clearances', () => {
  it('checks actual coast gaps, protected reservations, and shelf edge at the required margins', () => {
    const a = { land: rectangle('A', 100, 200), apronReach: 45 };
    const b = { land: rectangle('B', 410, 510), apronReach: 45 };
    expect(coastClearanceIssues([a, b], shelf, reserved)).toEqual([]);
    const shifted = { land: rectangle('B', 405, 505), apronReach: 45 };
    expect(coastClearanceIssues([a, shifted], shelf, reserved)).toContainEqual({ subject: 'A to B', actual: 205, required: 210 });
    expect(coastClearanceIssues([a, b], { ...shelf, north: -40 }, reserved)).toContainEqual({ subject: 'A shelf', actual: 40, required: 45 });
    const channel = reserved.map((r) => r.name === 'cruise reserve' ? { ...r, bounds: { ...r.bounds, west: 625 } } : r);
    expect(coastClearanceIssues([a, b], shelf, channel)).toContainEqual({ subject: 'B to cruise reserve', actual: 115, required: 120 });
  });

  it('rejects an invalid apron and a bounds envelope narrower than the polygon', () => {
    const a = { land: rectangle('A', 100, 200), apronReach: 46 };
    expect(() => coastClearanceIssues([a], shelf, [])).toThrow('at most 45');
    a.apronReach = 45;
    a.land.east = 199;
    expect(coastClearanceIssues([a], shelf, [])).toContainEqual({ subject: 'A broad-phase bounds', actual: -1, required: 0 });
  });
});
