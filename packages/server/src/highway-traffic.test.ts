import { beforeAll, describe, expect, it } from 'vitest';
import { CITY, EB_Z, HIGHWAY_PROFILE, initPhysics, tunnelUnder, WATER_LEVEL, WB_Z } from '@game/shared';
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

  it('has cars of its own round a player out on the bridge: on the deck, at 80 mph, in their lanes, and gone once the player leaves', () => {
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
    expect(fastest).toBeLessThan(44);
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
    // Out on the approach, 200 m from the seawall: westbound cars pass them and drive off the end into the city.
    const at = { x: 250, z: EB_Z + 4.5 };
    let cars = 0;
    let strays = 0;
    run(room, 30 * 120, () => {
      room.sim.setPlayer(p.id, { x: at.x, y: HIGHWAY_PROFILE(at.x), z: at.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
      if (room.tick % 30) return;
      for (const [id, d] of room.traffic.drivers) {
        if (!room.traffic.isHighwayCar(id)) continue;
        cars++;
        const v = room.sim.vehicles.get(id)!;
        // Off it, out of the player's sight (with slack for the check every half second at 30 m/s).
        if (!room.traffic.lanes[d.lane]!.highway && Math.hypot(v.x - at.x, v.z - at.z) > 120 + 20) strays++;
      }
    });
    expect(cars).toBeGreaterThan(0);
    expect(strays).toBe(0);
    room.dispose();
  });

  it('brings no cars round players in the towns at its ends (they would only drive off it into the streets)', () => {
    const room = new Room(CITY, { traffic: TRAFFIC_COUNT, seed: 4 });
    const p = room.addPlayer();
    run(room, 30 * 60, () => room.sim.setPlayer(p.id, { x: 20, y: 0, z: -9, vx: 0, vz: 0, yaw: 0, vehicle: 0 }));
    expect([...room.traffic.drivers.keys()].filter((id) => room.traffic.isHighwayCar(id)).length).toBe(0);
    room.dispose();
  });

  it('leaves the city\'s traffic exactly as it is without the highway while nobody is out on the crossing', () => {
    // Its spawn checks drew from the city's random stream, so every city car's look and route changed with it: the soak
    // then met a driver's look for the first time mid-run.
    const cars = (layout: typeof CITY) => {
      const room = new Room(layout, { traffic: TRAFFIC_COUNT, seed: 7 });
      room.addPlayer();
      run(room, 30 * 30);
      // (Cayo Pilar's own cars come round the spawn too, and its streets meet the highway's ramps: they're left out.)
      const isle = new Set(room.traffic.isleCarIds());
      const out = [...room.traffic.drivers.keys()].filter((id) => !isle.has(id)).sort((a, b) => a - b).map((id) => {
        const v = room.sim.vehicles.get(id)!;
        return `${id} ${v.x.toFixed(2)} ${v.z.toFixed(2)} ${v.occupant}`;
      });
      room.dispose();
      return out;
    };
    expect(cars(CITY)).toEqual(cars({ ...CITY, highways: [] }));
  });

  it('drives each airport ramp end to end: on its own level all the way, never down in the water, out onto the island or the highway', () => {
    const probe = new Room(CITY, { traffic: 0, seed: 3 });
    const lanes = probe.traffic.lanes;
    probe.dispose();
    // Each ramp's first piece: a ramp lane no other ramp lane turns into.
    const fed = new Set(lanes.filter((l) => l.ya !== undefined).flatMap((l) => l.turns.map((t) => t.to)));
    // (Not the Mudshark Tunnel's bores, ramps for the traffic too: tunnel-traffic.test.ts drives those.)
    const heads = lanes.filter((l) => l.ya !== undefined && !fed.has(l.id) && tunnelUnder(l.ax, l.az) === undefined);
    expect(heads.length).toBe(4);
    for (const head of heads) {
      const room = new Room(CITY, { traffic: 0, seed: 3 });
      const p = room.addPlayer();
      const id = room.traffic.spawn(head, 1, true);
      expect(id).toBeGreaterThan(0);
      let worst = 0;
      let lowest = Infinity;
      let off = false;
      run(room, 30 * 70, () => {
        const v = room.sim.vehicles.get(id);
        if (!v) return;
        // The player rides along out of sight, so the car isn't cleared away.
        room.sim.setPlayer(p.id, { x: v.x + 200, y: v.y, z: v.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
        const d = room.traffic.drivers.get(id);
        const lane = d && lanes[d.lane];
        if (lane?.ya !== undefined && d!.turn < 0) {
          const want = lane.ya + (lane.yb! - lane.ya) * Math.min(1, d!.s / lane.length);
          worst = Math.max(worst, Math.abs(v.y - want));
        }
        lowest = Math.min(lowest, v.y);
        if (lane && lane.ya === undefined) off = true;
      });
      expect(worst, `ramp from ${head.ax.toFixed(0)},${head.az.toFixed(0)}`).toBeLessThan(0.3);
      expect(lowest).toBeGreaterThan(WATER_LEVEL);
      expect(off, 'came off the ramp onto the island or the highway').toBe(true);
      room.dispose();
    }
  });
});
