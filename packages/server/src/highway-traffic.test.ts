import { beforeAll, describe, expect, it } from 'vitest';
import { CITY, EB_Z, HIGHWAY_PROFILE, initPhysics, WB_Z } from '@game/shared';
import { Room } from './room';
import { HIGHWAY_CARS, TRAFFIC_COUNT, trafficFor } from './traffic';

beforeAll(() => initPhysics());

const run = (room: Room, ticks: number, each?: () => void) => {
  for (let i = 0; i < ticks; i++) {
    room.step();
    each?.();
  }
};

describe('traffic on the Isla Larga highway', () => {
  it("doesn't grow the city's car count: its lanes aren't the city's", () => {
    // Counted, its 9 km of lanes took the city from 31 cars to the cap of 48, and the server tick over budget.
    expect(TRAFFIC_COUNT).toBe(trafficFor({ ...CITY, highways: [] }));
  });

  it('city traffic stays in the city: none of it turns onto the highway', () => {
    const room = new Room(CITY, { traffic: TRAFFIC_COUNT, seed: 5 });
    room.addPlayer();
    let onHighway = 0;
    run(room, 30 * 90, () => {
      if (room.tick % 30) return;
      for (const [id, d] of room.traffic.drivers) if (room.traffic.lanes[d.lane]!.highway && !room.traffic.isHighwayCar(id)) onHighway++;
    });
    expect(onHighway).toBe(0);
    room.dispose();
  });

  it('has cars of its own round a player out on the bridge: on the deck, at 65 mph, in their lanes, and gone once the player leaves', () => {
    const room = new Room(CITY, { traffic: TRAFFIC_COUNT, seed: 9 });
    const p = room.addPlayer();
    // Standing on the eastbound deck's shoulder at x 2000, 70 m up.
    const stand = () => room.sim.setPlayer(p.id, { x: 2000, y: HIGHWAY_PROFILE(2000), z: EB_Z + 4.5, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    stand();
    let worstHeight = 0;
    let worstLane = 0;
    let fastest = 0;
    run(room, 30 * 40, () => {
      stand();
      for (const id of room.traffic.drivers.keys()) {
        const v = room.sim.vehicles.get(id)!;
        if (v.x < 200 || v.x > 4500) continue;
        worstHeight = Math.max(worstHeight, Math.abs(v.y - HIGHWAY_PROFILE(v.x)));
        worstLane = Math.max(worstLane, Math.min(Math.abs(v.z - (EB_Z + 1.825)), Math.abs(v.z - (WB_Z - 1.825))));
        fastest = Math.max(fastest, v.speed);
      }
    });
    const cars = [...room.traffic.drivers.keys()].filter((id) => room.traffic.isHighwayCar(id));
    expect(cars.length).toBeGreaterThan(1);
    expect(cars.length).toBeLessThanOrEqual(HIGHWAY_CARS);
    expect(worstHeight).toBeLessThan(0.3);
    expect(worstLane).toBeLessThan(1.5);
    expect(fastest).toBeGreaterThan(25);
    expect(fastest).toBeLessThan(36);
    // Back on the mainland: the highway's cars out on the bridge are cleared away (those near the mainland stay).
    room.sim.setPlayer(p.id, { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    run(room, 30 * 5);
    const left = [...room.traffic.drivers.keys()].filter((id) => room.traffic.isHighwayCar(id)).map((id) => room.sim.vehicles.get(id)!);
    expect(left.length).toBeLessThan(cars.length);
    for (const v of left) expect(Math.hypot(v.x, v.z)).toBeLessThan(700 + 30 * 5 * 0.5);
    room.dispose();
  });

  it('stays out of a room with no traffic (an e2e room\'s empty street at the spawn)', () => {
    // Its cars came off the highway's west end into the city and stopped in front of the spawn, where the robot dog's
    // e2e walked into one.
    const room = new Room(CITY, { traffic: 0, seed: 3, spawn: { x: -2, z: 8, yaw: 0 } });
    room.addPlayer();
    room.addPlayer();
    run(room, 30 * 60);
    expect(room.traffic.drivers.size).toBe(0);
    room.dispose();
  });

  it('retires its cars that drive off the highway into the city once no player is near, so the city keeps its count', () => {
    const room = new Room(CITY, { traffic: TRAFFIC_COUNT, seed: 4 });
    const p = room.addPlayer();
    const offHighway = () => [...room.traffic.drivers].filter(([id, d]) => room.traffic.isHighwayCar(id) && !room.traffic.lanes[d.lane]!.highway).map(([id]) => room.sim.vehicles.get(id)!);
    // At the mainland end, where the highway meets the streets: its westbound cars come down into the city.
    room.sim.setPlayer(p.id, { x: 20, y: 0, z: -9, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    let offSeen = 0;
    run(room, 30 * 120, () => {
      if (room.tick % 30 === 0) offSeen += offHighway().length;
    });
    expect(offSeen).toBeGreaterThan(0);
    // The player walks off 300 m into town: those cars, behind them now, are retired.
    room.sim.setPlayer(p.id, { x: -250, y: 0, z: 200, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    run(room, 30);
    for (const v of offHighway()) expect(Math.hypot(v.x + 250, v.z - 200)).toBeLessThan(120);
    room.dispose();
  });
});
