import { describe, expect, it } from 'vitest';
import { CAR_CLASSES, carClassIndex, SUPERCAR_IDS } from '../vehicle';
import { CUL_DE_SAC_RADIUS } from './block';
import { CITY } from './city';
import { LUCERO, LUCERO_CARS, LUCERO_DOOR, LUCERO_POSTS, LUCERO_STAFF, LUCERO_STATICS, LUCERO_VALET } from './club-lucero';
import { MAINLAND_ROADS, ROAD_WIDTH, SIDEWALK } from './mainland';

const north = LUCERO.z - LUCERO.d / 2;
const culDeSac = MAINLAND_ROADS.find((r) => r.culDeSac && r.axis === 'ew' && r.at < LUCERO.z && r.at > north - 16)!;
const bulb = { x: culDeSac.from + CUL_DE_SAC_RADIUS, z: culDeSac.at };

describe('Club Lucero front', () => {
  it('opens on the cul-de-sac north of the club', () => {
    expect(culDeSac).toBeDefined();
    expect(LUCERO_DOOR.z).toBe(north);
    // The bulb's sidewalk reaches the door.
    expect(Math.hypot(LUCERO_DOOR.x - bulb.x, LUCERO_DOOR.z - bulb.z)).toBeLessThan(CUL_DE_SAC_RADIUS + SIDEWALK + 0.1);
  });

  it('keeps the rope and the stand off the road and clear of the door', () => {
    for (const b of LUCERO_STATICS) {
      // Not on the bulb's asphalt, nor the street's.
      expect(Math.hypot(b.x - bulb.x, b.z - bulb.z)).toBeGreaterThan(CUL_DE_SAC_RADIUS);
      expect(b.z - b.hz).toBeGreaterThan(culDeSac.at + ROAD_WIDTH / 2);
      // Outside the building, on its north side.
      expect(b.z + b.hz).toBeLessThan(north);
    }
    // The way in: no collider stands in front of the door.
    const inDoorway = LUCERO_STATICS.filter((b) => Math.abs(b.x - LUCERO_DOOR.x) < b.hx + LUCERO_DOOR.halfWidth);
    expect(inDoorway).toEqual([]);
    expect(LUCERO_POSTS.length).toBeGreaterThan(2);
  });

  it('stands the people where nothing solid is', () => {
    const people = [LUCERO_STAFF.bouncer, LUCERO_STAFF.valet, ...LUCERO_STAFF.queue];
    for (const p of people) {
      for (const b of LUCERO_STATICS) expect(Math.abs(p.x - b.x) > b.hx + 0.2 || Math.abs(p.z - b.z) > b.hz + 0.2, `${p.x},${p.z}`).toBe(true);
      expect(p.z).toBeLessThan(north);
    }
    // The queue waits between the rope and the wall.
    for (const q of LUCERO_STAFF.queue) expect(q.z).toBeGreaterThan(LUCERO_POSTS[1]!.z);
    expect(LUCERO_VALET.x).toBeGreaterThan(LUCERO.x + LUCERO.w / 2);
  });

  it('parks two supercars at the curb past the cul-de-sac, in the layout after the spawn car', () => {
    expect(CITY.vehicles.slice(1, 3)).toEqual(LUCERO_CARS);
    expect(CITY.vehicles.length).toBe(SUPERCAR_IDS);
    for (const car of LUCERO_CARS) {
      // On the street's south lane, beyond the bulb.
      expect(car.x - 2.4).toBeGreaterThan(bulb.x + CUL_DE_SAC_RADIUS);
      expect(car.z).toBeGreaterThan(culDeSac.at);
      expect(car.z + 1.1).toBeLessThan(culDeSac.at + ROAD_WIDTH / 2);
    }
    expect(Math.abs(LUCERO_CARS[1]!.x - LUCERO_CARS[0]!.x)).toBeGreaterThan(5);
  });

  it('makes the layout cars Cheetahs and leaves the rest to the hash', () => {
    for (let id = 1; id <= SUPERCAR_IDS; id++) expect(CAR_CLASSES[carClassIndex(id)]!.id).toBe('cheetah');
    const others = new Set(Array.from({ length: 200 }, (_, i) => carClassIndex(SUPERCAR_IDS + 1 + i)));
    expect(others.size).toBeGreaterThan(2);
  });
});
