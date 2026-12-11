import { beforeAll, describe, expect, it } from 'vitest';
import { createRng, initPhysics, MAINLAND, distToRun } from '@game/shared';
import { Room } from './room';
import { Traffic, TRAFFIC_ID_BASE, TRAFFIC_ID_END } from './traffic';
import { Pursuit } from './pursuit';
import { Pedestrians } from './pedestrians';
import { scaleNet, type ScaleNet } from './scale-net';

beforeAll(() => initPhysics());

// Route search at Miami scale (#1576): the real search code on a synthetic network the size of Miami's (13,075 nodes,
// 36,952 lanes). Its timings are perf/route-scale.ts's job; these check it gives the right answers.
let net: ScaleNet;
const room = () => new Room(MAINLAND, {});
beforeAll(() => {
  net = scaleNet();
});

describe('route search at Miami scale', () => {
  it('is the size of Miami\'s street graph', () => {
    expect(net.nodes).toBe(13_075);
    expect(net.junctions).toBe(5_550);
    expect(net.lanes.length).toBeGreaterThan(33_000);
  });

  it('keeps the whole of a 5 km chase route, from the car to the suspect', () => {
    // Short blocks (20 m, as many of Miami's pieces of street are), so the route runs to some 270 lanes.
    const long = scaleNet(262, 20, 20, 0);
    const r = room();
    const pursuit = new Pursuit(r.sim, r.police, long.lanes, 3);
    const plan = (pursuit as unknown as { plan(c: object, v: object, x: number, z: number, tick: number): void }).plan.bind(pursuit);
    const car = { x: long.x0 + 12.5, z: long.z0 + 2.5, yaw: -Math.PI / 2, speed: 10, siren: false };
    const suspect = { x: long.x0 + 5200, z: long.z0 + 300 };
    expect(Math.hypot(suspect.x - car.x, suspect.z - car.z)).toBeGreaterThan(5000);
    const c = { nextRoute: 0, path: [] as { x: number; z: number }[], pathAt: 0 };
    plan(c, car, suspect.x, suspect.z, 0);
    // Starts where the car is (a route cut at 200 lanes started a kilometre and more down the road), ends at the
    // suspect...
    expect(Math.hypot(c.path[0]!.x - car.x, c.path[0]!.z - car.z)).toBeLessThan(12);
    expect(c.path.at(-1)).toEqual(suspect);
    // ...and runs unbroken between, along the streets (the blocks' Manhattan distance, give or take the corners).
    let length = 0;
    for (let i = 1; i < c.path.length - 1; i++) {
      const step = Math.hypot(c.path[i]!.x - c.path[i - 1]!.x, c.path[i]!.z - c.path[i - 1]!.z);
      expect(step).toBeLessThan(12);
      length += step;
    }
    expect(length).toBeGreaterThan(5300);
    expect(length).toBeLessThan(5600);
  });

  it('aims goal searches by landmarks and still finds every lane\'s true cost', () => {
    const r = room();
    const aimed = new Traffic(r.sim, new Map(), 1, 0, undefined, 0, { lanes: net.lanes, ids: [0x8000, 0x9000] });
    const whole = new Traffic(r.sim, new Map(), 1, 0, undefined, 0, { lanes: net.lanes, ids: [0x9000, 0xa000] });
    const rng = createRng(9);
    for (let g = 0; g < 6; g++) {
      const goal = rng.int(0, net.lanes.length);
      const field = whole.costTo(goal);
      // Many lanes asking one goal in turn, near and far: each answer exact, whatever the search was aimed at before.
      for (let i = 0; i < 60; i++) {
        const lane = rng.int(0, net.lanes.length);
        const want = field[lane]!;
        const got = aimed.goalCost(goal, lane);
        if (want === Infinity) expect(got).toBe(Infinity);
        else expect(Math.abs(got - want)).toBeLessThan(1e-6 * want);
      }
    }
  });

  it('finds the nearest lane by cell as a scan of every lane would', () => {
    const r = room();
    const traffic = new Traffic(r.sim, new Map(), 1, 0, undefined, 0, { lanes: net.lanes, ids: [0x8000, 0x9000] });
    const rng = createRng(4);
    for (let i = 0; i < 200; i++) {
      // Inside the network and well outside it.
      const x = net.x0 - 500 + rng.next() * (net.x1 - net.x0 + 1000);
      const z = net.z0 - 500 + rng.next() * (net.z1 - net.z0 + 1000);
      let best = -1;
      let bd = Infinity;
      for (const l of net.lanes) {
        const d = distToRun(x, z, l.ax, l.az, l.dx, l.dz, l.length);
        if (d < bd) {
          bd = d;
          best = l.id;
        }
      }
      expect(traffic.laneNear(x, z)?.id).toBe(best);
    }
  });

  it('runs two traffic instances in one room on their own id ranges, and dispose() takes one\'s cars back out', () => {
    const r = new Room(MAINLAND, { traffic: 6 });
    for (let i = 0; i < 30; i++) r.step();
    const city = [...r.traffic.drivers.keys()];
    expect(city.length).toBeGreaterThan(0);
    const zone = new Traffic(r.sim, new Map(), 5, 0, undefined, 0, { lanes: net.lanes, ids: [0x8000, 0x8004] });
    const ids: number[] = [];
    for (let i = 0; i < 12 && ids.length < 4; i++) {
      const id = zone.spawn(net.lanes[i * 997]!, 10, true);
      if (id) ids.push(id);
    }
    expect(ids).toEqual([0x8000, 0x8001, 0x8002, 0x8003]);
    for (const id of ids) {
      expect(zone.isTraffic(id)).toBe(true);
      expect(r.sim.vehicles.has(id)).toBe(true);
    }
    for (const id of city) {
      expect(id).toBeGreaterThanOrEqual(TRAFFIC_ID_BASE);
      expect(id).toBeLessThan(TRAFFIC_ID_END);
      expect(ids).not.toContain(id);
      expect(zone.isTraffic(id)).toBe(false);
    }
    // The city's instance counts every id from its base up, as it always has.
    expect(r.traffic.isTraffic(0x8000)).toBe(true);
    zone.goalCost(net.lanes[5]!.id, net.lanes[900]!.id);
    zone.dispose();
    for (const id of ids) expect(r.sim.vehicles.has(id)).toBe(false);
    expect(zone.drivers.size).toBe(0);
    expect((zone as unknown as { goalCosts: Map<number, unknown> }).goalCosts.size).toBe(0);
    for (const id of city) if (r.traffic.drivers.has(id)) expect(r.sim.vehicles.has(id)).toBe(true);
    for (let i = 0; i < 30; i++) r.step();
  });

  it('runs a second pedestrian instance on its own ids, and dispose() lets its walkers go', () => {
    const r = new Room(MAINLAND, { peds: 4 });
    const zone = new Pedestrians(r.sim, 7, 4, 0, { nodes: net.walk, ids: [0x9000, 0x9004] });
    const ids = [0, 1, 2].map((i) => zone.spawn(i * 1000 + 1, true));
    expect(ids).toEqual([0x9000, 0x9001, 0x9002]);
    for (const id of r.peds.peds.keys()) expect(ids).not.toContain(id);
    for (const id of ids) expect(zone.peds.has(id)).toBe(true);
    zone.dispose();
    expect(zone.peds.size).toBe(0);
  });
});
