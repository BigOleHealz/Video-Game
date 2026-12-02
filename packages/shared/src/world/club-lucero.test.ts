import { describe, expect, it } from 'vitest';
import { CAR_CLASSES, carClassIndex, SUPERCAR_IDS } from '../vehicle';
import { CITY } from './city';
import { LUCERO, LUCERO_CARS, LUCERO_CURB_OUT, LUCERO_DOOR, LUCERO_POSTS, LUCERO_STAFF, LUCERO_STATICS, LUCERO_VALET, luceroPlan, luceroWorld } from './club-lucero';
import { RESORT_BUILDINGS } from './resort';
import { buildSidewalks } from './sidewalks';
import { MAINLAND_ROADS, ROAD_WIDTH, SIDEWALK, STREETS_Z } from './mainland';

const south = LUCERO.z + LUCERO.d / 2;
/** Street 27: the drive west to the casino, along the club's south face. */
const street = MAINLAND_ROADS.find((r) => r.axis === 'ew' && r.at === STREETS_Z[2])!;
const curb = street.at - ROAD_WIDTH / 2;
const CASINO = RESORT_BUILDINGS.find((b) => b.id === 'casino')!;

describe('Club Lucero front', () => {
  it('opens on the south face, onto the street that runs to the casino', () => {
    expect(LUCERO_DOOR.z).toBe(south);
    expect(LUCERO_DOOR.out).toBe(1);
    expect(LUCERO_DOOR.x).toBe(LUCERO.x);
    // The street in front of the door runs on west past the seawall onto the casino's quay.
    expect(street.from).toBeLessThan(LUCERO.x - LUCERO.w / 2);
    expect(CASINO.x).toBeLessThan(street.from + 1);
    expect(Math.abs(CASINO.z - street.at)).toBeLessThan(CASINO.d);
    expect(LUCERO_CURB_OUT).toBeCloseTo(curb - south, 6);
    expect(LUCERO_CURB_OUT).toBeLessThan(SIDEWALK + 1.5);
  });

  it('turns the plan half round about the footprint centre (and back)', () => {
    const p = { x: LUCERO.x - 3, z: LUCERO.z - LUCERO.d / 2 };
    expect(luceroWorld(p)).toEqual({ x: LUCERO.x + 3, z: south });
    expect(luceroPlan(luceroWorld(p))).toEqual(p);
  });

  it('keeps the rope and the stand off the road, outside the club and clear of the door', () => {
    for (const b of LUCERO_STATICS) {
      expect(b.z + b.hz).toBeLessThan(curb);
      expect(b.z - b.hz).toBeGreaterThan(south);
    }
    // The way in: no collider stands in front of the door.
    const inDoorway = LUCERO_STATICS.filter((b) => Math.abs(b.x - LUCERO_DOOR.x) < b.hx + LUCERO_DOOR.halfWidth);
    expect(inDoorway).toEqual([]);
    expect(LUCERO_POSTS.length).toBeGreaterThan(2);
  });

  it('leaves the sidewalk walking line clear of the rope and the stand', () => {
    const nodes = buildSidewalks(CITY);
    // The walking line along the club's front: corners on street 27's north side.
    const line = nodes.filter((n) => Math.abs(n.z - (curb - SIDEWALK / 2)) < 0.01 && n.x < LUCERO.x + 30);
    expect(line.length).toBeGreaterThan(0);
    const z = line[0]!.z;
    for (const b of LUCERO_STATICS) expect(Math.abs(b.z - z) - b.hz, `${b.x},${b.z}`).toBeGreaterThan(0.45);
  });

  it('stands the people where nothing solid is', () => {
    const people = [LUCERO_STAFF.bouncer, LUCERO_STAFF.valet, ...LUCERO_STAFF.queue];
    for (const p of people) {
      for (const b of LUCERO_STATICS) expect(Math.abs(p.x - b.x) > b.hx + 0.2 || Math.abs(p.z - b.z) > b.hz + 0.2, `${p.x},${p.z}`).toBe(true);
      expect(p.z).toBeGreaterThan(south);
      expect(p.z).toBeLessThan(curb);
    }
    // The queue waits between the rope and the wall, facing the door (west).
    for (const q of LUCERO_STAFF.queue) {
      expect(q.z).toBeLessThan(LUCERO_POSTS[1]!.z);
      expect(-Math.sin(q.yaw)).toBeLessThan(-0.9);
    }
    expect(LUCERO_VALET.x).toBeGreaterThan(LUCERO.x + LUCERO.w / 2);
  });

  it('parks two supercars nose west at the north curb of the street out front, in the layout after the spawn car', () => {
    expect(CITY.vehicles.slice(1, 3)).toEqual(LUCERO_CARS);
    expect(CITY.vehicles.length).toBe(SUPERCAR_IDS);
    for (const car of LUCERO_CARS) {
      // On the westbound lane, east of the valet stand and short of the avenue's junction.
      expect(car.z - 1.1).toBeGreaterThan(curb);
      expect(car.z).toBeLessThan(street.at);
      expect(car.x - 2.4).toBeGreaterThan(LUCERO_VALET.x);
      expect(car.x + 2.4).toBeLessThan(-38 - ROAD_WIDTH / 2);
      expect(car.yaw).toBeCloseTo(Math.PI / 2, 6);
    }
    expect(Math.abs(LUCERO_CARS[1]!.x - LUCERO_CARS[0]!.x)).toBeGreaterThan(5);
  });

  it('makes the layout cars Cheetahs and leaves the rest to the hash', () => {
    for (let id = 1; id <= SUPERCAR_IDS; id++) expect(CAR_CLASSES[carClassIndex(id)]!.id).toBe('cheetah');
    const others = new Set(Array.from({ length: 200 }, (_, i) => carClassIndex(SUPERCAR_IDS + 1 + i)));
    expect(others.size).toBeGreaterThan(2);
  });
});

describe('Club Lucero curb', () => {
  it('keeps the street lamps off the carpet in every room layout', async () => {
    const { CITY_WITH_BASE } = await import('./military');
    for (const layout of [CITY, CITY_WITH_BASE]) {
      const onCarpet = layout.lamps.filter((l) => Math.abs(l.x - LUCERO_DOOR.x) < 2.5 && l.z > south && l.z < curb + 0.5);
      expect(onCarpet).toEqual([]);
      // The lamp moved aside, not dropped: still one on this curb west of the door.
      expect(layout.lamps.some((l) => l.x < LUCERO_DOOR.x - 2.5 && l.x > LUCERO.x - LUCERO.w / 2 && Math.abs(l.z - (curb - 0.6)) < 0.01)).toBe(true);
    }
  });
});
