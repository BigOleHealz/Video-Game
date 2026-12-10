import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE } from '../index';
import { AIRPORT_ISLAND, AIRPORT_RUNWAY } from './isla-larga';
import { AIRLINE_HANGAR_ROW } from './airport-hangars';
import { mapPois } from './map';
import { JET_CENTER, JET_HANGAR_PLOT, JET_LINK, JET_LOUNGE_PLOT, JET_STAND_HALF, JET_STANDS, jetCenterPavement, jetStandMarkings } from './private-aviation';

const layout = CITY_WITH_BASE;
type Rect = readonly [number, number, number, number];
const inside = ([w, e, n, s]: Rect, o: Rect): boolean => w >= o[0] - 1e-6 && e <= o[1] + 1e-6 && n >= o[2] - 1e-6 && s <= o[3] + 1e-6;
const apart = (a: Rect, b: Rect): boolean => a[1] <= b[0] || a[0] >= b[1] || a[3] <= b[2] || a[2] >= b[3];
const apron: Rect = [JET_CENTER.west, JET_CENTER.east, JET_CENTER.north, JET_CENTER.south];
const runwaySouth = AIRPORT_RUNWAY.z + AIRPORT_RUNWAY.width / 2;

describe('the jet centre', () => {
  it('sits on the airport island south of the runway, across it from the airline hangars', () => {
    expect(JET_CENTER.west).toBeGreaterThan(AIRPORT_RUNWAY.west);
    expect(JET_CENTER.east).toBeLessThan(AIRPORT_RUNWAY.east);
    expect(JET_CENTER.north).toBeGreaterThan(runwaySouth);
    expect(JET_CENTER.south).toBeLessThan(AIRPORT_ISLAND.south - 5);
    expect(JET_CENTER.north).toBeGreaterThan(AIRLINE_HANGAR_ROW.south);
  });

  it('leaves the south shore strip to the Mudshark Tunnel (its road cut and kerb road from z 425)', () => {
    expect(JET_CENTER.south).toBeLessThanOrEqual(422);
  });

  it('is joined to the runway by its link, edge to edge, so taxiing never leaves the paving', () => {
    const [main, link] = jetCenterPavement();
    expect(main).toEqual(apron);
    expect(link![2]).toBeCloseTo(runwaySouth, 6);
    expect(link![3]).toBeCloseTo(JET_CENTER.north, 6);
    expect(link![0]).toBeGreaterThan(JET_CENTER.west);
    expect(link![1]).toBeLessThan(JET_CENTER.east);
    for (const r of jetCenterPavement()) expect(inside(r, [AIRPORT_ISLAND.west, AIRPORT_ISLAND.east, AIRPORT_ISLAND.north, AIRPORT_ISLAND.south])).toBe(true);
  });

  it('has stands on the apron, apart from each other, the link mouth and the buildings, nose to the runway', () => {
    const boxes = JET_STANDS.map((s): Rect => [s.x - JET_STAND_HALF.x, s.x + JET_STAND_HALF.x, s.z - JET_STAND_HALF.z, s.z + JET_STAND_HALF.z]);
    const linkMouth: Rect = [JET_LINK.x - JET_LINK.width / 2, JET_LINK.x + JET_LINK.width / 2, JET_CENTER.north, JET_CENTER.south];
    for (const [i, b] of boxes.entries()) {
      expect(inside(b, apron)).toBe(true);
      expect(apart(b, linkMouth)).toBe(true);
      expect(apart(b, [JET_LOUNGE_PLOT.west, JET_LOUNGE_PLOT.east, JET_LOUNGE_PLOT.north, JET_LOUNGE_PLOT.south])).toBe(true);
      expect(apart(b, [JET_HANGAR_PLOT.west, JET_HANGAR_PLOT.east, JET_HANGAR_PLOT.north, JET_HANGAR_PLOT.south])).toBe(true);
      for (const o of boxes.slice(i + 1)) expect(apart(b, o)).toBe(true);
      expect(JET_STANDS[i]!.yaw).toBe(0);
    }
    expect(inside([JET_LOUNGE_PLOT.west, JET_LOUNGE_PLOT.east, JET_LOUNGE_PLOT.north, JET_LOUNGE_PLOT.south], apron)).toBe(true);
    expect(inside([JET_HANGAR_PLOT.west, JET_HANGAR_PLOT.east, JET_HANGAR_PLOT.north, JET_HANGAR_PLOT.south], apron)).toBe(true);
  });

  it('paints only on its own paving', () => {
    const paving = jetCenterPavement();
    for (const m of jetStandMarkings()) expect(paving.some((p) => inside(m, p)), `${m}`).toBe(true);
  });

  it('keeps clear of every road, lamp and parked vehicle', () => {
    for (const r of layout.roads) {
      const box: Rect = r.axis === 'ew' ? [r.from, r.to, r.at - r.width / 2, r.at + r.width / 2] : [r.at - r.width / 2, r.at + r.width / 2, r.from, r.to];
      for (const p of jetCenterPavement()) expect(apart(box, p), `road at ${r.at}`).toBe(true);
    }
    const near = (x: number, z: number, pad: number) => x > JET_CENTER.west - pad && x < JET_CENTER.east + pad && z > JET_CENTER.north - pad && z < JET_CENTER.south + pad;
    for (const l of layout.lamps) expect(near(l.x, l.z, 1), `lamp ${l.x},${l.z}`).toBe(false);
    for (const v of layout.vehicles) expect(near(v.x, v.z, 4), `vehicle ${v.x},${v.z}`).toBe(false);
  });

  it('is on the map, on the apron', () => {
    const poi = mapPois(layout).find((p) => p.id === 'jet-center');
    expect(poi?.name).toBe(JET_CENTER.name);
    expect(inside([poi!.x, poi!.x, poi!.z, poi!.z], apron)).toBe(true);
  });
});
