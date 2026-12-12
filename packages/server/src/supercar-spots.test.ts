import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, carClassIndex, initPhysics, placeStart, supercarSpots, SUPERCAR_SPOT_PLACES, isSupercarSpot } from '@game/shared';
import { Room } from './room';
import { SHOWROOM_RETURN_SECONDS } from './showroom';

beforeAll(() => initPhysics());

describe('supercars at the place links', () => {
  const spots = supercarSpots(CITY_WITH_BASE);

  it('parks a Cheetah beside most listed places, with unique ids in the reserved range', () => {
    expect(spots.length).toBeGreaterThanOrEqual(9);
    expect(new Set(spots.map((s) => s.id)).size).toBe(spots.length);
    for (const s of spots) {
      expect(isSupercarSpot(s.id), s.place).toBe(true);
      expect(carClassIndex(s.id), s.place).toBe(0);
    }
  });

  it('never lands on the id of a layout car, boat or aircraft (a collision would turn it into a tank)', () => {
    const taken = new Set<number>([...CITY_WITH_BASE.vehicles.keys()].map((i) => i + 1));
    for (const s of spots) expect(taken.has(s.id), s.place).toBe(false);
    const room = new Room(CITY_WITH_BASE);
    for (const s of spots) expect(room.sim.vehicles.get(s.id)!.model ?? 0, s.place).toBe(0);
  });

  it('stands each one beside its place (regression: the Miami cars stayed behind when Miami moved north of the map)', () => {
    expect(spots.some((s) => s.place === 'ocean-drive')).toBe(true);
    for (const s of spots) {
      const start = placeStart(CITY_WITH_BASE, s.place)!;
      expect(Math.hypot(s.x - start.x, s.z - start.z), s.place).toBeLessThan(60);
    }
  });

  it('gives every entry its own id', () => {
    const ids = SUPERCAR_SPOT_PLACES.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(SUPERCAR_SPOT_PLACES.map((e) => e.place)).size).toBe(ids.length);
  });

  it('stands each one clear of walls and props, free to take', () => {
    const room = new Room(CITY_WITH_BASE);
    for (const s of spots) {
      const v = room.sim.vehicles.get(s.id)!;
      expect(v, s.place).toBeDefined();
      expect(v.driver, s.place).toBeFalsy();
      expect(v.wrecked, s.place).toBeFalsy();
    }
  });

  it('puts a fresh one back after it is driven off and left alone', () => {
    const room = new Room(CITY_WITH_BASE);
    const s = spots[0]!;
    room.sim.setVehicle({ ...room.sim.vehicles.get(s.id)!, x: s.x + 300, z: s.z + 300 });
    for (let t = 0; t < (SHOWROOM_RETURN_SECONDS + 5) * 30; t++) room.step();
    const v = room.sim.vehicles.get(s.id)!;
    expect(Math.hypot(v.x - s.x, v.z - s.z)).toBeLessThan(2);
  });

  it('comes back for someone waiting at its spot (regression: wrecked at a Miami bridge end, never back while they waited)', () => {
    const room = new Room(CITY_WITH_BASE);
    const s = spots[0]!;
    const a = room.addPlayer();
    room.sim.setPlayer(a.id, { ...room.sim.players.get(a.id)!, x: s.x + 6, z: s.z });
    room.sim.setVehicle({ ...room.sim.vehicles.get(s.id)!, x: s.x + 400, z: s.z + 400 });
    for (let t = 0; t < (SHOWROOM_RETURN_SECONDS + 5) * 30; t++) room.step();
    const v = room.sim.vehicles.get(s.id)!;
    expect(Math.hypot(v.x - s.x, v.z - s.z)).toBeLessThan(2);
  });

  it('is back at once for a place link\'s join, wherever it was left', () => {
    const room = new Room(CITY_WITH_BASE);
    for (const s of spots.filter((x) => x.place === 'macarthur' || x.place === 'ocean-drive')) {
      room.sim.setVehicle({ ...room.sim.vehicles.get(s.id)!, x: s.x + 500, z: s.z - 500 });
      expect(room.startAt(s.place), s.place).not.toBeNull();
      const v = room.sim.vehicles.get(s.id)!;
      expect(Math.hypot(v.x - s.x, v.z - s.z), s.place).toBeLessThan(2);
    }
  });

  it('stays where it is while someone is beside it, even for a place link\'s join', () => {
    const room = new Room(CITY_WITH_BASE);
    const s = spots[0]!;
    const a = room.addPlayer();
    room.sim.setVehicle({ ...room.sim.vehicles.get(s.id)!, x: s.x + 500, z: s.z });
    room.sim.setPlayer(a.id, { ...room.sim.players.get(a.id)!, x: s.x + 505, z: s.z });
    room.startAt(s.place);
    expect(room.sim.vehicles.get(s.id)!.x).toBeCloseTo(s.x + 500, 0);
  });

  it('stands a car back on the surface once someone is near, when it was made before its ground existed', () => {
    const room = new Room(CITY_WITH_BASE);
    const s = spots[0]!;
    const a = room.addPlayer();
    room.sim.setPlayer(a.id, { ...room.sim.players.get(a.id)!, x: s.x + 5, z: s.z });
    room.sim.setVehicle({ ...room.sim.vehicles.get(s.id)!, y: -6 });
    for (let t = 0; t < 40; t++) room.step();
    expect(room.sim.vehicles.get(s.id)!.y).toBeGreaterThan(-1);
  });
});
