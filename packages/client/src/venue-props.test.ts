import { describe, expect, it } from 'vitest';
import { CITY, Destruction } from '@game/shared';
import { BARBER_CHAIR, CASH_REGISTER, GUN_MODELS, POOL_MODEL_SIZE, POOL_TABLE, venueModelPlacements } from './venue-props';

describe('venue props', () => {
  const d = new Destruction(CITY);
  const at = (id: string) => venueModelPlacements(d.buildings.find((b) => b.id === id)!);
  it('puts a real chair where each barber chair stands', () => {
    const b = d.buildings.find((x) => x.id === 'shops-c1')!;
    const chairs = b.plan.furniture.filter((f) => f.kind === 'barber-chair');
    expect(chairs.length).toBeGreaterThan(0);
    expect(at('shops-c1').get(BARBER_CHAIR)).toHaveLength(chairs.length);
  });
  it('puts a till on the bodega counter, on the counter top, inside the building', () => {
    const tills = at('market-2').get(CASH_REGISTER)!;
    expect(tills.length).toBeGreaterThan(0);
    const b = d.buildings.find((x) => x.id === 'market-2')!.footprint;
    for (const t of tills) {
      expect(Math.abs(t.x - b.x)).toBeLessThan(b.w / 2);
      expect(Math.abs(t.z - b.z)).toBeLessThan(b.d / 2);
      expect(t.y).toBeGreaterThan(0.9);
    }
  });
  it('keeps the box chairs on Low (the barber is in view of the spawn), still with tills', () => {
    const low = (id: string) => venueModelPlacements(d.buildings.find((b) => b.id === id)!, { chairs: false, tills: true, pool: true });
    expect(low('shops-c1').has(BARBER_CHAIR)).toBe(false);
    expect(low('market-2').get(CASH_REGISTER)!.length).toBeGreaterThan(0);
  });
  it('puts the real pool table where the bar has one', () => {
    const b = d.buildings.find((x) => x.id === 'market-1')!;
    const f = b.plan.furniture.find((x) => x.kind === 'pool-table')!;
    expect(at('market-1').get(POOL_TABLE)).toEqual([{ x: f.x, y: f.y, z: f.z, yaw: f.yaw, stretch: { x: f.w / POOL_MODEL_SIZE.x, z: f.d / POOL_MODEL_SIZE.z } }]);
  });
  it('makes the pool table a real 8 ft bar table with room to play round it', () => {
    const b = d.buildings.find((x) => x.id === 'market-1')!;
    const f = b.plan.furniture.find((x) => x.kind === 'pool-table')!;
    // The model's frame is about 0.2 m a side: the playing surface is 2:1 and about 2.0-2.2 x 1.0-1.1 m.
    expect(f.w).toBeGreaterThanOrEqual(2.5);
    expect(f.w / f.d).toBeGreaterThan(1.7);
    expect(f.w / f.d).toBeLessThan(2.1);
    // Stretch is flat: the table keeps its height (the model is not scaled up).
    const p = at('market-1').get(POOL_TABLE)![0]!;
    expect(p.scale).toBeUndefined();
    // A cue needs about a metre beyond every edge: no other solid piece within that of the table's footprint.
    const c = Math.cos(f.yaw), s = Math.sin(f.yaw);
    const near = b.plan.furniture.filter((o) => o !== f && o.storey === 0 && o.solid && o.kind !== 'drink-rail').filter((o) => {
      const dx = o.x - f.x, dz = o.z - f.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      return Math.abs(lx) - o.w / 2 < f.w / 2 + 1.0 && Math.abs(lz) - o.d / 2 < f.d / 2 + 1.0;
    });
    expect(near.map((o) => o.kind)).toEqual([]);
  });
  it('leaves lobbies and flats alone', () => {
    expect(at('tower-c1').size).toBe(0);
  });
  it('hangs real guns on the gun store wall and lays them in its cases, inside the shop, only where asked', () => {
    const b = d.buildings.find((x) => x.id === 'deco-w1')!;
    const guns = venueModelPlacements(b, { chairs: true, tills: true, pool: true, guns: true });
    const all = GUN_MODELS.flatMap((id) => guns.get(id) ?? []);
    expect(all.length).toBeGreaterThan(12);
    for (const p of all) {
      expect(Math.abs(p.x - b.footprint.x)).toBeLessThan(b.footprint.w / 2);
      expect(Math.abs(p.z - b.footprint.z)).toBeLessThan(b.footprint.d / 2);
      expect(p.y).toBeGreaterThan(0.7);
    }
    expect(all.some((p) => p.roll)).toBe(true);
    const plain = venueModelPlacements(b, { chairs: true, tills: true, pool: true });
    expect(GUN_MODELS.some((id) => plain.has(id))).toBe(false);
  });
});
