import { describe, expect, it } from 'vitest';
import { CITY, Destruction } from '@game/shared';
import { BARBER_CHAIR, CASH_REGISTER, GARAGE_CAR, GUN_MODELS, HOME_MODELS, HOME_MODEL_IDS, homeNear, POOL_MODEL_SIZE, POOL_TABLE, venueModelPlacements, YARD_TENDER } from './venue-props';
import { furnitureOwners } from '@game/shared';
import { homeModelled } from './kit/interior';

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
  it('furnishes homes, flats and lobbies with real models only where asked, each piece with the chunk it stands on', () => {
    const b = d.buildings.find((x) => x.id === 'tower-c2')!;
    const homes = { chairs: true, tills: true, pool: true, homes: true };
    const owners = furnitureOwners(b.plan, d.chunks.slice(b.first, b.first + b.count));
    const placed = venueModelPlacements(b, homes, owners);
    const modelled = b.plan.furniture.filter((f) => homeModelled(f));
    expect(modelled.length).toBeGreaterThan(10);
    const all = HOME_MODEL_IDS.flatMap((id) => placed.get(id) ?? []);
    expect(all).toHaveLength(modelled.length);
    // Upper floors' pieces stand on a slab chunk; the street floor's are fixed (-1).
    expect(all.some((p) => (p.owner ?? -1) >= 0)).toBe(true);
    for (const p of all) expect(p.owner).not.toBeUndefined();
    // A plan's double bed becomes the bed model, fitted to its footprint.
    const bed = b.plan.furniture.find((f) => f.kind === 'bed' && homeModelled(f))!;
    const model = placed.get(HOME_MODELS.bed)!.find((p) => p.x === bed.x && p.z === bed.z)!;
    expect(model.stretch!.x).toBeGreaterThan(0.8);
    expect(model.stretch!.z).toBeGreaterThan(0.8);
    // Without the flag (Low) nothing of the home set is placed.
    const low = venueModelPlacements(b, { chairs: false, tills: true, pool: true });
    expect(HOME_MODEL_IDS.some((id) => low.has(id))).toBe(false);
  });
  it('keeps twin beds and floor mattresses as boxes (a double bed squeezed to a single reads wrong)', () => {
    expect(homeModelled({ kind: 'bed', w: 0.95, h: 0.6 })).toBe(false);
    expect(homeModelled({ kind: 'bed', w: 1.4, h: 0.42 })).toBe(false);
    expect(homeModelled({ kind: 'bed', w: 1.6, h: 0.6 })).toBe(true);
  });
  it('keeps every home model out of the first download at the spawn (they load at the door: homeNear)', () => {
    // The mainland spawn (6.5, 36), the chase camera up to 6 m from the player at 1-4 m up, any direction outside walls.
    const homes = { chairs: true, tills: true, pool: true, homes: true };
    let checked = 0;
    for (const b of d.buildings) {
      const placed = venueModelPlacements(b, homes);
      const ys = HOME_MODEL_IDS.flatMap((id) => (placed.get(id) ?? []).map((p) => p.y ?? 0));
      if (!ys.length) continue;
      const floor = Math.min(...ys);
      for (let a = 0; a < 16; a++) {
        for (const r of [0, 3, 6]) for (const y of [1, 2.5, 4]) {
          const x = 6.5 + Math.cos((a / 16) * Math.PI * 2) * r;
          const z = 36 + Math.sin((a / 16) * Math.PI * 2) * r;
          // The camera doesn't go through walls (tower-c2's west wall is 1.8 m from the spawn).
          if (d.buildings.some((o) => x > o.plan.inner.x0 && x < o.plan.inner.x1 && z > o.plan.inner.z0 && z < o.plan.inner.z1)) continue;
          expect(homeNear(b, floor, x, y, z, false), `${b.id} from ${x.toFixed(1)},${y},${z.toFixed(1)}`).toBe(false);
        }
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(5);
  });

  it('loads a house\'s models at its door and a flat\'s up with it', () => {
    const house = d.buildings.find((b) => b.id === 'house-2')!;
    const f = house.footprint;
    expect(homeNear(house, 0.1, f.x, 1.7, f.z + f.d / 2 + 1, false)).toBe(true);
    expect(homeNear(house, 0.1, f.x, 1.7, f.z + f.d / 2 + 20, false)).toBe(false);
    const tower = d.buildings.find((b) => b.id === 'tower-c2')!;
    expect(homeNear(tower, 4.5, tower.footprint.x, 6, tower.footprint.z, false)).toBe(true);
  });
  it('parks real sedans in the garage, one up on the lift, only where asked', () => {
    const b = d.buildings.find((x) => x.id === 'garage')!;
    const cars = venueModelPlacements(b, { chairs: true, tills: true, pool: true, cars: true }).get(GARAGE_CAR) ?? [];
    expect(cars).toHaveLength(2);
    expect(cars.filter((c) => (c.y ?? 0) > 1).length).toBe(1);
    expect(cars.every((c) => (c.scale ?? 1) > 0.8 && (c.scale ?? 1) <= 1)).toBe(true);
    expect(venueModelPlacements(b).get(GARAGE_CAR)).toBeUndefined();
  });
  it('puts the inflatable tender on the boat-yard cradle, only where asked', () => {
    const b = d.buildings.find((x) => x.id === 'lantern-service')!;
    const boats = venueModelPlacements(b, { chairs: true, tills: true, pool: true, boats: true }).get(YARD_TENDER) ?? [];
    expect(boats).toHaveLength(1);
    expect(boats[0]!.y ?? 0).toBeGreaterThan(0.5);
    expect(boats[0]!.scale ?? 1).toBeLessThanOrEqual(1.05);
    expect(venueModelPlacements(b).get(YARD_TENDER)).toBeUndefined();
  });
});
