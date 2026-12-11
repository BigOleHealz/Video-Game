import { beforeAll, describe, expect, it } from 'vitest';
import { buildLanes, CITY, isCoastalGun, CITY_WITH_BASE, CROSSING_Z, HIGHWAY_PROFILE, initPhysics, CAYO_PILAR, insideLand, ISLA_BUILDINGS, ISLA_LARGA, ISLA_PARKING, ISLA_ROADS, onFarIsland, PILAR_MIDDLE, PILAR_ST_SOUTH } from '@game/shared';
import { Room } from './room';
import { ISLE_CAR_FORGET, ISLE_CARS, TRAFFIC_COUNT } from './traffic';
import { ISLE_FORGET, ISLE_PEDS, PED_COUNT } from './pedestrians';

beforeAll(() => initPhysics());

const run = (room: Room, ticks: number, each?: () => void) => {
  for (let i = 0; i < ticks; i++) {
    each?.();
    room.step();
  }
};

/**
 * Cars standing on Isla Larga (traffic, parked or otherwise); Turtle Rocks' emplaced guns (#949) are fixtures, not street
 * life. (Cayo Pilar, an isle too, is in reach of the city's spawn: its own cars and walkers are about whenever anyone is.)
 */
const onIsla = (x: number, z: number) => insideLand(ISLA_LARGA, x, z);
const carsOnIsla = (room: Room) => [...room.sim.vehicles.values()].filter((v) => !isCoastalGun(v) && onIsla(v.x, v.z));
const islePeds = (room: Room) => room.peds.isleIds([]).map((id) => room.peds.peds.get(id)!).filter((q) => onIsla(q.x, q.z));
const isleCars = (room: Room) => room.traffic.isleCarIds().filter((id) => { const v = room.sim.vehicles.get(id)!; return onIsla(v.x, v.z); });

describe("Isla Larga's street life (#914)", () => {
  it('has walkers, traffic and parked cars only while a player is near, and none left once they go', () => {
    const room = new Room(CITY_WITH_BASE, { traffic: TRAFFIC_COUNT, peds: PED_COUNT, seed: 11 });
    const p = room.addPlayer();
    const at = (x: number, z: number, y = 0.1) => () => room.sim.setPlayer(p.id, { x, y, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    // In the city: nothing out there at all.
    run(room, 30 * 5, at(0, 30));
    expect(carsOnIsla(room)).toHaveLength(0);
    expect(islePeds(room)).toHaveLength(0);
    // Coming over the bridge's last stretch, 250 m out: the parked cars are in their bays before the player gets there.
    run(room, 30 * 6, at(4450, CROSSING_Z + 4, HIGHWAY_PROFILE(4450) + 0.1));
    const parked = room.traffic.parking.length;
    expect(parked).toBe(ISLA_PARKING.length);
    for (const bay of room.traffic.parking) {
      const v = [...room.sim.vehicles.values()].find((c) => Math.hypot(c.x - bay.x, c.z - bay.z) < 0.5);
      expect(v, `a car parked at ${bay.x}, ${bay.z}`).toBeDefined();
      expect(room.traffic.isParked(v!.id)).toBe(true);
      expect(v!.ai).toBeFalsy();
    }
    // On the island, in the town: people on its sidewalks, cars on its streets.
    let worstPeds = 0;
    let worstCars = 0;
    run(room, 30 * 30, () => {
      at(4720, -4)();
      worstPeds = Math.max(worstPeds, islePeds(room).length);
      worstCars = Math.max(worstCars, isleCars(room).length);
    });
    const people = islePeds(room);
    expect(people.length).toBeGreaterThanOrEqual(8);
    expect(worstPeds).toBeLessThanOrEqual(Math.min(ISLE_PEDS, room.peds.isleMax));
    for (const q of people) expect(onFarIsland(CITY, q.x, q.z), `walker at ${q.x}, ${q.z}`).toBe(true);
    const cars = isleCars(room);
    expect(cars.length).toBeGreaterThanOrEqual(3);
    expect(worstCars).toBeLessThanOrEqual(ISLE_CARS);
    for (const id of cars) {
      const v = room.sim.vehicles.get(id)!;
      expect(onFarIsland(CITY, v.x, v.z), `car at ${v.x}, ${v.z}`).toBe(true);
      expect(v.ai).toBe(true);
    }
    // The parked cars haven't moved: traffic and people go round them.
    for (const bay of room.traffic.parking) expect([...room.sim.vehicles.values()].some((c) => Math.hypot(c.x - bay.x, c.z - bay.z) < 0.5 && room.traffic.isParked(c.id))).toBe(true);
    // The city keeps its own counts: the island's are on top.
    expect([...room.traffic.drivers.keys()].filter((id) => !room.traffic.isHighwayCar(id)).length - cars.length).toBeLessThanOrEqual(TRAFFIC_COUNT);
    // Back to the city: the island empties (beyond ISLE_FORGET / ISLE_CAR_FORGET from everyone) and stays empty.
    expect(Math.min(ISLE_FORGET, ISLE_CAR_FORGET)).toBeGreaterThan(450);
    run(room, 30 * 5, at(0, 30));
    expect(islePeds(room)).toHaveLength(0);
    expect(isleCars(room)).toHaveLength(0);
    expect(carsOnIsla(room)).toHaveLength(0);
    run(room, 30 * 10, at(0, 30));
    expect(carsOnIsla(room)).toHaveLength(0);
    expect(islePeds(room)).toHaveLength(0);
    room.dispose();
  }, 60_000);

  it("brings Cayo Pilar's own cars and walkers round a player out on it, not round one in town across the water", () => {
    const room = new Room(CITY_WITH_BASE, { traffic: TRAFFIC_COUNT, peds: PED_COUNT, seed: 11 });
    const p = room.addPlayer();
    const at = (x: number, z: number) => () => room.sim.setPlayer(p.id, { x, y: 0.1, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    const onPilar = (x: number, z: number) => insideLand(CAYO_PILAR, x, z);
    const pilarCars = () => room.traffic.isleCarIds().filter((id) => { const v = room.sim.vehicles.get(id)!; return onPilar(v.x, v.z); });
    const pilarPeds = () => room.peds.isleIds([]).filter((id) => { const q = room.peds.peds.get(id)!; return onPilar(q.x, q.z); });
    // At the mainland's spawn, 300 m from its west end: the island stays quiet (the Low tier's spawn view and the tick).
    run(room, 30 * 20, at(0, 30));
    expect(pilarCars()).toHaveLength(0);
    expect(pilarPeds()).toHaveLength(0);
    // On its middle avenue: its streets come alive.
    run(room, 30 * 30, at(PILAR_MIDDLE + 6, PILAR_ST_SOUTH - 20));
    expect(pilarCars().length).toBeGreaterThanOrEqual(2);
    expect(pilarPeds().length).toBeGreaterThanOrEqual(4);
    room.dispose();
  }, 60_000);

  it('lets a parked car go once someone takes it: it is theirs, and the bay fills again out of sight', () => {
    const room = new Room(CITY, { traffic: TRAFFIC_COUNT, peds: PED_COUNT, seed: 4 });
    const p = room.addPlayer();
    const stand = (x: number, z: number, y = 0.1) => room.sim.setPlayer(p.id, { x, y, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    run(room, 30 * 5, () => stand(4450, CROSSING_Z + 4, HIGHWAY_PROFILE(4450) + 0.1));
    const bay = room.traffic.parking[0]!;
    const car = [...room.sim.vehicles.values()].find((c) => Math.hypot(c.x - bay.x, c.z - bay.z) < 0.5)!;
    expect(room.traffic.isParked(car.id)).toBe(true);
    // Shoved 5 m out of the bay (as a player driving it away would): no longer parked, and not cleared with the bays.
    car.x += 5;
    run(room, 16, () => stand(4450, CROSSING_Z + 4, HIGHWAY_PROFILE(4450) + 0.1));
    expect(room.traffic.isParked(car.id)).toBe(false);
    expect(room.sim.vehicles.has(car.id)).toBe(true);
    room.dispose();
  });

  it("brings nobody to a room with no traffic or walkers (the e2e rooms' empty streets)", () => {
    const room = new Room(CITY, { traffic: 0, peds: 0, seed: 2 });
    const p = room.addPlayer();
    run(room, 30 * 10, () => room.sim.setPlayer(p.id, { x: 4720, y: 0.1, z: -4, vx: 0, vz: 0, yaw: 0, vehicle: 0 }));
    expect(room.peds.isleMax).toBe(0);
    expect(islePeds(room)).toHaveLength(0);
    expect(carsOnIsla(room)).toHaveLength(0);
    room.dispose();
  });

  it('shows the island walkers only to players near enough to see them', () => {
    const room = new Room(CITY, { traffic: 0, peds: PED_COUNT, seed: 2 });
    // Out at sea north of the city, far from every isle; from the spawn, Cayo Pilar is in sight (its walkers, should a
    // visitor bring any, show to players in town too).
    expect(room.peds.seesIsles(-400, -600)).toBe(false);
    expect(room.peds.seesIsles(0, 30)).toBe(true);
    expect(room.peds.seesIsles(4720, -4)).toBe(true);
    expect(room.peds.seesIsles(4300, CROSSING_Z)).toBe(true);
    room.dispose();
  });
});

describe("Isla Larga's parking bays", () => {
  const boulevard = ISLA_ROADS[0]!;
  const avenues = ISLA_ROADS.filter((r) => r.axis === 'ns');
  const lanes = buildLanes(CITY).filter((l) => !l.highway && onFarIsland(CITY, (l.ax + l.bx) / 2, (l.az + l.bz) / 2));

  it('are in the boulevard\'s shoulders, clear of its traffic lanes, the junctions and every building', () => {
    for (const b of ISLA_PARKING) {
      const off = Math.abs(b.z - boulevard.at);
      // On the asphalt (a car's half width inside the kerb) and a car's width and some from the lane's centre line.
      expect(off).toBeLessThan(boulevard.width / 2 - 0.9);
      expect(off - boulevard.laneOffset!).toBeGreaterThan(2.6);
      // At least 10 m (and half a car) from either avenue's kerb: the junction and its crossings stay open.
      for (const a of avenues) expect(Math.abs(b.x - a.at) - a.width / 2, `bay at ${b.x}`).toBeGreaterThan(10 + 2.2);
      // Not past the end of the parapets (the highway's ramp) or the boulevard's end.
      expect(b.x).toBeGreaterThan(4690);
      expect(b.x).toBeLessThan(boulevard.to);
      for (const f of ISLA_BUILDINGS) expect(Math.abs(b.x - f.x) < f.w / 2 + 2.5 && Math.abs(b.z - f.z) < f.d / 2 + 1.5, `${f.id}`).toBe(false);
      // Parallel to the kerb, facing the way that side's traffic goes (right-hand traffic: eastbound on the south side).
      expect(Math.sin(b.yaw)).toBeCloseTo(b.z > boulevard.at ? -1 : 1);
    }
    // No two overlap: a car's length and a little apart along each kerb.
    for (const a of ISLA_PARKING) for (const b of ISLA_PARKING) if (a !== b && a.z === b.z) expect(Math.abs(a.x - b.x)).toBeGreaterThan(5.5);
    // The traffic lanes they sit beside run at the lane offset, so a passing car clears them.
    expect(lanes.some((l) => Math.abs(l.az - boulevard.at) === boulevard.laneOffset)).toBe(true);
  });
});
