import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, carOverlap, CHEETAH, Wheel, CITY, gateLines, LeafPhase, createVehicle, initPhysics, JACK_APPROACH_TICKS, JACK_TICKS, MAINLAND, MAX_HEALTH, signalLight, TICK_DT, VEHICLE_HEALTH, WRECK_RESPAWN_TICKS, type Lane } from '@game/shared';
import { Room } from './room';
import { CRUISE_SPEED, TRAFFIC_COUNT, TRAFFIC_ID_BASE, TRAFFIC_MAX, TRAFFIC_SPACING, trafficFor, TURN_LATERAL, turnSpeed, YIELD_SHIFT } from './traffic';

/** Minutes of simulated world in one test: ~2.5 s here, about twice that on a CI runner, so the 5 s default is too tight. */
const LONG_SIM = 20_000;

beforeAll(() => initPhysics());

const run = (room: Room, ticks: number, each?: () => void) => {
  for (let i = 0; i < ticks; i++) {
    room.step();
    each?.();
  }
};

/** A lane on the middle avenue heading north (-Z) that ends at a stop line, long enough to test on. */
const northbound = (room: Room): Lane => room.traffic.lanes.find((l) => l.dz === -1 && l.ax === 2.5 && l.turns.length && l.length > 20)!;

/** Steps until `group`'s light turns `light` (at most one cycle). */
const until = (room: Room, group: 0 | 1, light: string) => {
  for (let i = 0; i < 1000 && signalLight(group, room.tick * TICK_DT) !== light; i++) room.step();
};

describe('traffic', () => {
  it('scales with the road network: one car per TRAFFIC_SPACING metres of lane, capped for the server', () => {
    expect(TRAFFIC_COUNT).toBe(trafficFor(CITY));
    expect(TRAFFIC_COUNT).toBeGreaterThan(25);
    expect(TRAFFIC_COUNT).toBeLessThanOrEqual(TRAFFIC_MAX);
    // Half the roads, about half the cars.
    const half = { ...CITY, roads: CITY.roads.filter((_, i) => i % 2 === 0) };
    expect(trafficFor(half)).toBeLessThan(TRAFFIC_COUNT);
    expect(TRAFFIC_SPACING).toBeGreaterThan(0);
  });

  it('keeps cars passing the spawn: never long with nothing in sight (regression: 10 to 25 s gaps at 10 cars)', () => {
    for (const seed of [1, 2]) {
      const room = new Room(CITY, { traffic: TRAFFIC_COUNT, police: true, seed });
      const p = room.addPlayer();
      const at = room.spawnPoint(p.id);
      let gap = 0;
      let worst = 0;
      run(room, 30 * 120, () => {
        room.sim.setPlayer(p.id, { x: at.x, y: 0, z: at.z, vx: 0, vz: 0, yaw: at.yaw, vehicle: 0, health: MAX_HEALTH });
        let near = false;
        for (const id of room.traffic.drivers.keys()) {
          const v = room.sim.vehicles.get(id);
          if (v && Math.hypot(v.x - at.x, v.z - at.z) < 38) near = true;
        }
        gap = near ? 0 : gap + 1;
        worst = Math.max(worst, gap);
      });
      expect(worst * TICK_DT).toBeLessThan(5);
      // Every car fits the snapshot's one-byte vehicle count, parked cars included.
      expect(room.sim.vehicles.size).toBeLessThan(255);
    }
  }, LONG_SIM);

  it('fills the grid with AI cars that stay on the roads and never stack on each other in a lane', () => {
    const room = new Room(MAINLAND, { traffic: 10 });
    expect(room.traffic.drivers.size).toBe(10);
    const onRoad = (x: number, z: number) => MAINLAND.roads.some((r) => Math.abs((r.axis === 'ns' ? x : z) - r.at) <= r.width / 2 + 0.5);
    let checked = 0;
    run(room, 30 * 90, () => {
      const cars = [...room.sim.vehicles.values()].filter((v) => v.id >= TRAFFIC_ID_BASE);
      for (const v of cars) {
        expect(onRoad(v.x, v.z)).toBe(true);
        for (const o of cars) {
          // Same heading and nose to tail: queued cars keep a gap.
          if (o.id <= v.id || Math.abs(Math.cos(o.yaw - v.yaw)) < 0.99) continue;
          const along = Math.abs((o.x - v.x) * -Math.sin(v.yaw) + (o.z - v.z) * -Math.cos(v.yaw));
          const side = Math.abs((o.x - v.x) * Math.cos(v.yaw) - (o.z - v.z) * Math.sin(v.yaw));
          if (side < 1) expect(along).toBeGreaterThan(CHEETAH.halfLength * 2);
          checked++;
        }
      }
    });
    expect(checked).toBeGreaterThan(0);
    // Cars come and go at the edges but the grid stays topped up.
    expect(room.traffic.drivers.size).toBeGreaterThanOrEqual(8);
  });

  it('pulls over to the kerb and stops for a siren coming up behind, then drives on once it has gone by', () => {
    const room = new Room();
    const lane = northbound(room);
    until(room, lane.group, 'green');
    const id = room.traffic.spawn(lane, 6, true);
    run(room, 20);
    const car = room.sim.vehicles.get(id)!;
    // A police car, siren on, running up the middle of the road behind it at 16 m/s.
    const cop = 0xe001;
    let z = car.z + 40;
    room.sim.setVehicle({ ...createVehicle(cop, lane.ax - 1.7, z, 0), speed: 16, ai: true, police: true, siren: true, health: VEHICLE_HEALTH });
    let slowest = Infinity;
    let widest = 0;
    let closest = Infinity;
    run(room, 30 * 5, () => {
      z -= 16 * TICK_DT;
      const c = room.sim.vehicles.get(cop)!;
      c.z = z;
      room.sim.physics.placeBox(cop, c.x, c.z, 0);
      const v = room.sim.vehicles.get(id)!;
      if (Math.abs(z - v.z) < 15) slowest = Math.min(slowest, v.speed);
      widest = Math.max(widest, v.x - lane.ax);
      closest = Math.min(closest, Math.hypot(c.x - v.x, c.z - v.z));
    });
    // Pulled right (east, for a northbound car) to the kerb and stopped as it went by, never touching it.
    expect(widest).toBeGreaterThan(YIELD_SHIFT * 0.9);
    expect(slowest).toBeLessThan(0.5);
    expect(closest).toBeGreaterThan(CHEETAH.halfWidth * 2 + 0.3);
    // Long gone: back into the lane and on its way.
    room.sim.removeVehicle(cop);
    run(room, 30 * 4);
    const v = room.sim.vehicles.get(id)!;
    expect(v.speed).toBeGreaterThan(3);
    expect(Math.abs(v.x - lane.ax)).toBeLessThan(0.2);
  });

  it('a traffic car with a tyre shot out pulls over to the kerb, stops, and is left there for the rest to drive round', () => {
    const room = new Room();
    const lane = northbound(room);
    until(room, lane.group, 'green');
    const id = room.traffic.spawn(lane, 6, true);
    run(room, 20);
    expect(room.sim.vehicles.get(id)!.speed).toBeGreaterThan(2);
    const car = room.sim.vehicles.get(id)!;
    car.flats = Wheel.FrontRight;
    run(room, 30 * 6);
    expect(car.speed).toBeLessThan(0.05);
    expect(car.x - lane.ax, 'toward the kerb').toBeGreaterThan(YIELD_SHIFT * 0.5);
    expect(room.traffic.drivers.has(id)).toBe(false);
    expect(car.ai).toBeFalsy();
  });

  it('stops at the stop line on red and goes again on green', () => {
    const room = new Room();
    const lane = northbound(room);
    until(room, lane.group, 'red');
    const id = room.traffic.spawn(lane, 1, true);
    run(room, 30 * 8);
    const d = room.traffic.drivers.get(id)!;
    expect(d.turn).toBe(-1);
    expect(d.s).toBeLessThan(lane.length);
    expect(d.s).toBeGreaterThan(lane.length - 4);
    expect(room.sim.vehicles.get(id)!.speed).toBeLessThan(0.1);
    until(room, lane.group, 'green');
    run(room, 30 * 4);
    expect(room.traffic.drivers.get(id)?.lane !== lane.id || room.traffic.drivers.get(id)!.turn >= 0).toBe(true);
  });

  it('stops at a bridge\'s lowered gates, in both directions, and drives on over it once they lift', () => {
    const room = new Room();
    const b = room.sim.physics.bridges[0]!;
    const gates = gateLines(b);
    const onBridge = (l: Lane, dz: number, z: number) => l.dz === dz && Math.abs(l.ax - b.x) < b.width / 2 && Math.min(l.az, l.bz) < z - 30 && Math.max(l.az, l.bz) > z + 30;
    const north = room.traffic.lanes.find((l) => onBridge(l, -1, gates.south))!;
    const south = room.traffic.lanes.find((l) => onBridge(l, 1, gates.north))!;
    room.sim.bridgeStates[0] = { phase: LeafPhase.Raising, since: room.tick };
    const up = room.traffic.spawn(north, north.az - (gates.south + 30), true);
    const down = room.traffic.spawn(south, gates.north - 30 - south.az, true);
    run(room, 30 * 8);
    const a = room.sim.vehicles.get(up)!;
    const c = room.sim.vehicles.get(down)!;
    for (const [v, line, sense] of [[a, gates.south, 1], [c, gates.north, -1]] as const) {
      expect(v.speed).toBeLessThan(0.1);
      expect((v.z - line) * sense).toBeGreaterThan(0);
      expect((v.z - line) * sense).toBeLessThan(4);
    }
    // Down and the gates up: on across.
    room.sim.bridgeStates[0] = { phase: LeafPhase.Closed, since: room.tick };
    run(room, 30 * 6);
    expect(room.sim.vehicles.get(up)!.z).toBeLessThan(b.openNorth);
  }, LONG_SIM);

  it('brakes for a person standing in the lane', () => {
    const room = new Room();
    const lane = northbound(room);
    until(room, lane.group, 'green');
    const p = room.addPlayer();
    const at = { x: lane.ax, z: lane.az + lane.dz * (lane.length - 2) };
    room.sim.setPlayer(p.id, { x: at.x, y: 0, z: at.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    const id = room.traffic.spawn(lane, 2, true);
    run(room, 30 * 6);
    const v = room.sim.vehicles.get(id)!;
    expect(v.speed).toBeLessThan(0.1);
    expect(Math.hypot(v.x - at.x, v.z - at.z)).toBeGreaterThan(CHEETAH.halfLength + 0.8);
    expect(room.state(p.id)!.health).toBe(MAX_HEALTH);
  });

  it('pulls out round a parked car and back into its lane', () => {
    const room = new Room();
    const lane = northbound(room);
    // The layout's Cheetah sits in this lane; put it mid-lane, then start a car behind it.
    const parked = room.sim.vehicles.get(1)!;
    room.sim.setVehicle({ ...parked, x: lane.ax, z: lane.az + lane.dz * (lane.length / 2), yaw: lane.yaw });
    until(room, lane.group, 'green');
    const id = room.traffic.spawn(lane, 1, true);
    let pulledOut = false;
    run(room, 30 * 12, () => {
      const d = room.traffic.drivers.get(id);
      if (d && d.offset > 3) pulledOut = true;
    });
    expect(pulledOut).toBe(true);
    const d = room.traffic.drivers.get(id);
    // Past it and back in lane (or already through the next intersection).
    expect(!d || d.lane !== lane.id || d.offset < 0.01).toBe(true);
    expect(room.sim.vehicles.get(1)!.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
  });

  it('never slides sideways: every tick a traffic car moves along its heading, and pulls out by turning', () => {
    const room = new Room();
    const lane = northbound(room);
    const parked = room.sim.vehicles.get(1)!;
    room.sim.setVehicle({ ...parked, x: lane.ax, z: lane.az + lane.dz * (lane.length / 2), yaw: lane.yaw });
    until(room, lane.group, 'green');
    const id = room.traffic.spawn(lane, 1, true);
    let last: { x: number; z: number } | undefined;
    let worst = 0;
    let maxTurn = 0;
    run(room, 30 * 12, () => {
      const v = room.sim.vehicles.get(id);
      const d = room.traffic.drivers.get(id);
      if (!v || !d) return;
      if (last) {
        // Sideways part of this tick's move, across the heading (forward is (-sin, -cos)).
        const dx = v.x - last.x;
        const dz = v.z - last.z;
        worst = Math.max(worst, Math.abs(dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw)));
      }
      maxTurn = Math.max(maxTurn, Math.abs(v.yaw - lane.yaw));
      last = { x: v.x, z: v.z };
    });
    // Round the parked car and back, the heading turned into the pass and the path never went across it.
    expect(maxTurn).toBeGreaterThan(0.05);
    expect(worst).toBeLessThan(0.05);
  });

  it('gets round a car parked just past a junction instead of queueing in the junction for good', () => {
    // Regression: passing never started mid-junction, so a car left just past one stopped the
    // next car inside the junction for good, and the queue behind it blocked shots along the avenue.
    const room = new Room();
    const lane = northbound(room);
    const before = room.traffic.lanes.find((l) => l.turns.some((t) => t.to === lane.id && t.kind === 'straight'))!;
    const parked = room.sim.vehicles.get(1)!;
    room.sim.setVehicle({ ...parked, x: lane.ax, z: lane.az + lane.dz * 2.5, yaw: lane.yaw, speed: 0 });
    until(room, lane.group, 'green');
    const id = room.traffic.spawn(before, before.length - 4, true);
    const driver = room.traffic.drivers.get(id)!;
    driver.next = before.turns.findIndex((t) => t.to === lane.id);
    // Already past the point of picking another way (the car was left there after this driver looked).
    driver.rerouted = before.id;
    let pulledOut = false;
    run(room, 30 * 40, () => {
      const d = room.traffic.drivers.get(id);
      if (d && d.offset > 3) pulledOut = true;
    });
    expect(pulledOut).toBe(true);
    const d = room.traffic.drivers.get(id);
    expect(!d || (d.lane !== lane.id && d.lane !== before.id) || (d.lane === lane.id && d.offset < 0.01)).toBe(true);
    expect(room.sim.vehicles.get(1)!.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
  });

  it('city traffic never drives into or through another car, and no queue near a player stays jammed (regression: piled-up queues)', () => {
    // Regression: traffic was placed along its lanes without colliding, so queues, passes and turns drove into each other.
    // Seed 3 also jammed for good behind the Cheetah parked just past the spawn junction before drivers took another way.
    const room = new Room(CITY, { traffic: TRAFFIC_COUNT, police: true, seed: 3 });
    room.addPlayer();
    const still = new Map<number, number>();
    let worst = 0;
    run(room, 30 * 150, () => {
      for (const [id] of room.traffic.drivers) {
        const v = room.sim.vehicles.get(id)!;
        still.set(id, v.speed < 0.1 ? (still.get(id) ?? 0) + 1 : 0);
      }
      if (room.tick % 3) return;
      const cars = [...room.sim.vehicles.values()].filter((v) => !v.model);
      for (let i = 0; i < cars.length; i++) {
        for (let j = i + 1; j < cars.length; j++) {
          const a = cars[i]!;
          const b = cars[j]!;
          if (Math.abs(a.x - b.x) < 6 && Math.abs(a.z - b.z) < 6) worst = Math.max(worst, carOverlap(a.x, a.z, a.yaw, b.x, b.z, b.yaw));
        }
      }
    });
    expect(worst, 'deepest overlap between two cars (m)').toBeLessThan(0.05);
    const jammed = [...still].filter(([id, n]) => n > 30 * 45 && room.traffic.drivers.has(id));
    expect(jammed.length, 'traffic stopped for more than 45 s').toBe(0);
  }, 120_000);

  it('a driver whose turn leads straight into a car parked just past the junction takes another way', () => {
    const room = new Room();
    const lane = northbound(room);
    const before = room.traffic.lanes.find((l) => l.turns.some((t) => t.to === lane.id) && l.turns.some((t) => t.to !== lane.id && room.traffic.routable[t.to]))!;
    const parked = room.sim.vehicles.get(1)!;
    room.sim.setVehicle({ ...parked, x: lane.ax + lane.dx * 6, z: lane.az + lane.dz * 6, yaw: lane.yaw, speed: 0 });
    const id = room.traffic.spawn(before, Math.max(0, before.length - 40), true);
    room.traffic.drivers.get(id)!.next = before.turns.findIndex((t) => t.to === lane.id);
    const lanes = new Set<number>();
    run(room, 30 * 30, () => {
      const d = room.traffic.drivers.get(id);
      if (d) lanes.add(d.lane);
    });
    expect(lanes.has(before.id)).toBe(true);
    expect(lanes.size, 'it drove on through the junction').toBeGreaterThan(1);
    expect(lanes.has(lane.id), 'it went the way the parked car blocks').toBe(false);
  });

  it('a car rolling into traffic at a walking pace shoves it, and the driver lets the physics have it', () => {
    const room = new Room();
    const lane = northbound(room);
    until(room, lane.group, 'red');
    const id = room.traffic.spawn(lane, 4, true);
    run(room, 30 * 6);
    const v = room.sim.vehicles.get(id)!;
    expect(Math.abs(v.speed)).toBeLessThan(0.1);
    const z0 = v.z;
    // A loose car rolls up behind it at 3 m/s (it faces north, -Z, as the queue does).
    room.sim.setVehicle({ ...createVehicle(2, v.x, v.z + CHEETAH.halfLength * 2 + 1.5, v.yaw), speed: 3 });
    run(room, 30 * 2);
    expect(v.ai).toBe(false);
    expect(room.traffic.drivers.has(id)).toBe(false);
    expect(v.z).toBeLessThan(z0 - 0.3);
  });

  it('a player who gets in takes the car over from traffic for good', () => {
    const room = new Room();
    const lane = northbound(room);
    until(room, lane.group, 'red');
    const id = room.traffic.spawn(lane, 4, true);
    run(room, 30 * 6);
    const v = room.sim.vehicles.get(id)!;
    const p = room.addPlayer();
    room.sim.setPlayer(p.id, { x: v.x - 2.2, y: 0, z: v.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
    room.receiveInputs(p.id, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }]);
    room.step();
    for (let i = 0; i < JACK_TICKS + JACK_APPROACH_TICKS && !room.state(p.id)!.vehicle; i++) {
      room.receiveInputs(p.id, [{ seq: 2 + i, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }]);
      room.step();
    }
    expect(room.state(p.id)!.vehicle).toBe(id);
    expect(room.traffic.drivers.has(id)).toBe(false);
    expect(v.ai).toBe(false);
    // And it drives like any car: W moves it.
    const z = v.z;
    for (let i = 0; i < 30; i++) {
      room.receiveInputs(p.id, [{ seq: 100 + i, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }]);
      room.step();
    }
    expect(v.z).toBeLessThan(z - 1);
  });

  it('cars leave at the map edge, and blown-up traffic is cleared after the wreck time', () => {
    const room = new Room();
    const exit = room.traffic.lanes.find((l) => !l.turns.length && l.length > 6)!;
    const gone = room.traffic.spawn(exit, exit.length - 3, true);
    run(room, 30 * 3);
    expect(room.sim.vehicles.has(gone)).toBe(false);
    const lane = northbound(room);
    const id = room.traffic.spawn(lane, 2, true);
    room.combat.damageVehicle(id, VEHICLE_HEALTH, room.tick);
    run(room, 30 * 5);
    expect(room.sim.vehicles.get(id)!.wrecked).toBe(true);
    run(room, WRECK_RESPAWN_TICKS);
    expect(room.sim.vehicles.has(id)).toBe(false);
  });

  it('cruises at town speed on an open road', () => {
    // The mainland's long northbound block: on Harbor Key the first such lane is short enough that the car is
    // already braking for the next junction four seconds in.
    const room = new Room(MAINLAND);
    const lane = northbound(room);
    until(room, lane.group, 'green');
    const id = room.traffic.spawn(lane, 0, true);
    run(room, 30 * 4);
    expect(room.sim.vehicles.get(id)!.speed).toBeGreaterThan(CRUISE_SPEED * 0.8);
  });

  it('never drives into a dead end or off a road end into the bay: the same cars keep driving the grid', () => {
    const room = new Room(MAINLAND, { traffic: 10 });
    const ids = new Set(room.traffic.drivers.keys());
    const { west, east, north, south } = MAINLAND.bounds;
    run(room, 30 * 240, () => {
      for (const [id, d] of room.traffic.drivers) {
        expect(room.traffic.routable[d.lane]).toBe(true);
        const v = room.sim.vehicles.get(id)!;
        // Clear of the seawall at every edge.
        expect(v.x).toBeGreaterThan(west + 8);
        expect(v.x).toBeLessThan(east - 8);
        expect(v.z).toBeGreaterThan(north + 8);
        expect(v.z).toBeLessThan(south - 8);
      }
    });
    // Nobody left the map, so nobody had to be replaced.
    expect(new Set(room.traffic.drivers.keys())).toEqual(ids);
  }, LONG_SIM);

  it('takes turns at a calm cornering speed, tighter ones slower', () => {
    const room = new Room();
    const lane = northbound(room);
    const right = lane.turns.find((t) => t.kind === 'right')!;
    const left = lane.turns.find((t) => t.kind === 'left')!;
    expect(turnSpeed(right)).toBeLessThan(turnSpeed(left));
    for (const t of [right, left]) expect(turnSpeed(t) ** 2 / t.radius).toBeLessThanOrEqual(TURN_LATERAL * 1.6);
    // Driven: through a turn the car's sideways acceleration stays gentle.
    until(room, lane.group, 'green');
    const id = room.traffic.spawn(lane, 0, true);
    const d = room.traffic.drivers.get(id)!;
    d.next = lane.turns.indexOf(right);
    let worst = 0;
    let prevYaw = room.sim.vehicles.get(id)!.yaw;
    run(room, 30 * 8, () => {
      const v = room.sim.vehicles.get(id);
      if (!v) return;
      const rate = Math.atan2(Math.sin(v.yaw - prevYaw), Math.cos(v.yaw - prevYaw)) / TICK_DT;
      prevYaw = v.yaw;
      worst = Math.max(worst, Math.abs(rate * v.speed));
    });
    expect(worst).toBeGreaterThan(0.5);
    expect(worst).toBeLessThan(TURN_LATERAL * 1.8);
  });

  it('tops up traffic mid-block, out of sight of every player', () => {
    const room = new Room(MAINLAND, { traffic: 4 });
    room.addPlayer();
    for (const id of [...room.traffic.drivers.keys()]) room.sim.removeVehicle(id);
    const seen = new Set<number>();
    const players = [...room.sim.players.values()];
    // Where each new car first appears (they drive on from there, maybe towards the player).
    run(room, 30 * 6, () => {
      for (const id of room.traffic.drivers.keys()) {
        if (seen.has(id)) continue;
        seen.add(id);
        const v = room.sim.vehicles.get(id)!;
        for (const p of players) expect(Math.hypot(p.x - v.x, p.z - v.z)).toBeGreaterThan(44);
        expect(room.traffic.routable[room.traffic.drivers.get(id)!.lane]).toBe(true);
      }
    });
    expect(room.traffic.drivers.size).toBe(4);
  });

  it('waits in a queue at a long red light without nosing into the car in front', () => {
    const room = new Room();
    const lane = room.traffic.lanes.find((l) => l.dz === -1 && l.ax === 2.5 && l.turns.length && l.length > 20)!;
    until(room, lane.group, 'amber');
    run(room, 30 * 3);
    const front = room.traffic.spawn(lane, lane.length - 4, true);
    const back = room.traffic.spawn(lane, lane.length - 12, true);
    let closest = Infinity;
    // Most of a red (15 s): longer than the stuck timer.
    run(room, 30 * 14, () => {
      const a = room.sim.vehicles.get(front)!;
      const b = room.sim.vehicles.get(back)!;
      closest = Math.min(closest, Math.hypot(a.x - b.x, a.z - b.z));
    });
    expect(closest).toBeGreaterThan(CHEETAH.halfLength * 2 + 0.5);
  });
});
