import { beforeAll, describe, expect, it } from 'vitest';
import { CITY, CROSSING_ROADS, initPhysics, isCampLook, onFarIsland } from '@game/shared';
import { Room } from './room';
import { TRAFFIC_COUNT, trafficFor } from './traffic';

beforeAll(() => initPhysics());

describe('the far islands (Isla Larga, 4.5 km out)', () => {
  it("don't take the city's traffic or its people: everyone starts in the city", () => {
    // Isla Larga's streets added 11 cars to the count, all spread out there where nobody was.
    expect(TRAFFIC_COUNT).toBe(trafficFor({ ...CITY, roads: CITY.roads.filter((r) => !CROSSING_ROADS.includes(r)) }));
    const room = new Room(CITY, { traffic: TRAFFIC_COUNT, seed: 7 });
    let cars = 0;
    for (const id of room.traffic.drivers.keys()) {
      const v = room.sim.vehicles.get(id)!;
      expect(onFarIsland(CITY, v.x, v.z), `car ${id} at ${v.x}, ${v.z}`).toBe(false);
      cars++;
    }
    expect(cars).toBe(TRAFFIC_COUNT);
    let people = 0;
    // Cayo Pilar's camp residents are posted there on purpose (pilar-camp-people.ts): they're the camp's, not the city's.
    const camp = new Set(room.campCrowd.ids());
    expect(camp.size).toBeGreaterThan(0);
    for (const [id, p] of room.peds.peds) {
      if (camp.has(id)) {
        expect(isCampLook(p.look), `camp person ${id}`).toBe(true);
        continue;
      }
      expect(onFarIsland(CITY, p.x, p.z), `person at ${p.x}, ${p.z}`).toBe(false);
      people++;
    }
    expect(people).toBeGreaterThan(10);
    room.dispose();
  });
});
