import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../../physics';
import { CITY_WITH_BASE } from '../military';
import CROSSINGS from '../../../../../assets/miami/crossings.json';
import { controlError, crossingBoxes, measuredY, miamiCrossings, type CrossingsData } from './crossings';
import { navd88ToGameY } from './frame';

const DATA = CROSSINGS as unknown as CrossingsData;
const layout = CITY_WITH_BASE;
const crossings = miamiCrossings(DATA, layout.lands);
const byId = (id: string) => crossings.find((c) => c.data.id === id)!;

beforeAll(() => initPhysics());

describe('Miami crossings data (MI4)', () => {
  it('has every crossing the phase lists', () => {
    const ids = DATA.crossings.map((c) => c.id);
    for (const id of ['macarthur', 'brickell-ave-bridge', 'south-miami-ave-bridge', 'brickell-key-bridge', 'venetian', 'rickenbacker-stub', 'i-395', 'i-95']) expect(ids).toContain(id);
  });

  it('holds every deck within 0.3 m of the independent LiDAR deck samples (the MI4 gate)', () => {
    let checked = 0;
    for (const c of crossings) {
      expect(controlError(c), c.data.id).toBeLessThan(0.3);
      checked += c.data.controls.length;
    }
    // Both research packets' samples: the MacArthur twins, the river bridges, Brickell Key, the Venetian's twelve bridges...
    expect(checked).toBeGreaterThan(200);
    expect(byId('macarthur-eb').data.controls.length).toBeGreaterThanOrEqual(15);
    expect(byId('macarthur-wb').data.controls.length).toBeGreaterThanOrEqual(10);
  });

  it("peaks the MacArthur's west bridge where the LiDAR has it (22.3 m NAVD88, the packet's highest sample)", () => {
    const eb = byId('macarthur-eb');
    const top = Math.max(...eb.viaduct.points.map((p) => p.h));
    expect(Math.abs(top - navd88ToGameY(22.2))).toBeLessThan(0.4);
  });

  it('ships no county-derived geometry: plan from OSM, heights from NOAA, controls only as distance along our line', () => {
    const text = JSON.stringify(DATA);
    expect(text).not.toMatch(/"x_m"|"z_m"|objectid|county_axis/i);
    for (const c of DATA.crossings) for (const cw of c.carriageways) for (const [s] of cw.controls) expect(s).toBeGreaterThanOrEqual(0);
    expect(String((DATA.meta['sources'] as Record<string, unknown>)['plan'])).toMatch(/OpenStreetMap/);
  });

  it('builds a viaduct per carriageway that follows its data over water', () => {
    for (const c of crossings) {
      const v = c.viaduct;
      expect(v.points.length).toBeGreaterThan(2);
      // Over water (bridge sections) the road is exactly the measured profile.
      for (const r of c.sections.filter((r) => r.kind === 'bridge')) {
        const s = (r.s0 + r.s1) / 2;
        const i = v.s.findIndex((q) => q >= s);
        expect(Math.abs(v.points[i]!.h - measuredY(c.data, v.s[i]!)), c.data.id).toBeLessThan(0.05);
      }
    }
  });

  it('puts piers under the bridges and fill under the causeway', () => {
    const eb = byId('macarthur-eb');
    expect(eb.piers.length).toBeGreaterThan(10);
    const boxes = crossingBoxes(eb, layout.lands);
    expect(boxes.filter((b) => b.kind === 'pier').length).toBeGreaterThan(10);
    expect(boxes.filter((b) => b.kind === 'fill').length).toBeGreaterThan(10);
    for (const b of boxes) expect(Number.isFinite(b.y) && b.sy > 0).toBe(true);
  });
});

describe('Miami crossings in the zone', () => {
  it('drives the MacArthur only while the zone is built, and frees every collider it made', () => {
    const physics = new PhysicsWorld(layout);
    const eb = byId('macarthur-eb');
    const crest = eb.viaduct.points.reduce((a, b) => (b.h > a.h ? b : a));
    expect(physics.viaductUnder(crest.x, crest.z)).toBeUndefined();
    physics.setZoneCrossings('miami', crossings.map((c) => c.viaduct), crossings.flatMap((c) => crossingBoxes(c, layout.lands)));
    const before = physics.colliderCount;
    expect(physics.viaductUnder(crest.x, crest.z)).toBeUndefined();
    physics.buildZone('miami');
    expect(physics.colliderCount).toBeGreaterThan(before + 100);
    const v = physics.viaductUnder(crest.x, crest.z);
    expect(v).toBeDefined();
    expect(Math.abs(v!.h - crest.h)).toBeLessThan(0.05);
    expect(Math.abs(physics.carGround(crest.x, crest.z, crest.h + 0.5).y - crest.h)).toBeLessThan(0.05);
    physics.freeZone('miami');
    expect(physics.colliderCount).toBe(before);
    expect(physics.viaductUnder(crest.x, crest.z)).toBeUndefined();
    expect(physics.carGround(crest.x, crest.z, crest.h + 0.5).y).toBeLessThan(0);
  });

  it('builds the crossings at once when they arrive after the zone (the client loads them lazily)', () => {
    const physics = new PhysicsWorld(layout);
    physics.buildZone('miami');
    const n = physics.zoneBuilt('miami');
    physics.setZoneCrossings('miami', crossings.map((c) => c.viaduct), crossings.flatMap((c) => crossingBoxes(c, layout.lands)));
    expect(physics.zoneBuilt('miami')).toBeGreaterThan(n + 100);
    const crest = byId('macarthur-wb').viaduct.points.reduce((a, b) => (b.h > a.h ? b : a));
    expect(physics.viaductUnder(crest.x, crest.z)).toBeDefined();
  });
});
