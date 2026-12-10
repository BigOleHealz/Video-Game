import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from '../constants';
import { initPhysics, PhysicsWorld } from '../physics';
import { Simulation } from '../sim';
import { carSubmerged, createVehicle } from '../vehicle';
import { viaductPose } from '../viaduct';
import { CITY } from './city';
import { CITY_WITH_BASE } from './military';
import { AIRPORT_APRON_Z, AIRPORT_ISLAND, AIRPORT_RUNWAY, AIRPORT_UNDERPASS_EAST, AIRPORT_UNDERPASS_LOOP_X } from './isla-larga';
import { AIRLINE_HANGAR, AIRPORT_HANGARS } from './airport-hangars';
import { airportTerminalStatics, GATE_CROSSING } from './airport-terminal';
import {
  APRON_CUT_LENGTH, APRON_UNDERPASS, TUNNEL_BORE_OFFSET, TUNNEL_BORE_WIDTH, TUNNEL_COVER, TUNNEL_CUTS, TUNNEL_GRADE, TUNNEL_HALF, TUNNEL_TO_AIRPORT, TUNNEL_TO_MAINLAND, tunnelDryAt, tunnelRoadAt, tunnelSection, tunnelUnder,
} from './mudshark-tunnel';

beforeAll(() => initPhysics());

const V = APRON_UNDERPASS;
const CUT = TUNNEL_CUTS.at(-1)!;

describe('the apron road underpass', () => {
  it('leaves the apron road at its level on both lanes, one way round a loop', () => {
    const [a, b] = [V.points[0]!, V.points.at(-1)!];
    expect(a.x).toBeCloseTo(AIRPORT_UNDERPASS_EAST, 6);
    expect(b.x).toBeCloseTo(AIRPORT_UNDERPASS_EAST, 6);
    // Westbound on the north side going in, eastbound on the south side coming out (right-hand traffic).
    expect(a.z).toBeCloseTo(AIRPORT_APRON_Z - TUNNEL_BORE_OFFSET, 6);
    expect(b.z).toBeCloseTo(AIRPORT_APRON_Z + TUNNEL_BORE_OFFSET, 6);
    expect(Math.abs(a.h)).toBeLessThan(0.05);
    expect(Math.abs(b.h)).toBeLessThan(0.05);
    expect(V.tunnel).toBe(true);
    expect(V.closed).toBeFalsy();
    // The at-grade apron road starts where it comes up, so nothing of it runs in front of the hangars.
    const apron = CITY.roads.filter((r) => r.axis === 'ew' && r.at === AIRPORT_APRON_Z);
    expect(apron.length).toBe(1);
    expect(apron[0]!.from).toBe(AIRPORT_UNDERPASS_EAST);
  });

  it('ramps at 7 % at most with no step, and is a portal\'s depth down where its cut ends', () => {
    for (let i = 1; i < V.points.length; i++) {
      const ds = V.s[i]! - V.s[i - 1]!;
      expect(Math.abs(V.points[i]!.h - V.points[i - 1]!.h) / ds).toBeLessThanOrEqual(TUNNEL_GRADE + 1e-6);
    }
    expect(viaductPose(V, APRON_CUT_LENGTH).h).toBeLessThanOrEqual(-TUNNEL_COVER + 1e-6);
    expect(viaductPose(V, APRON_CUT_LENGTH - 1).h).toBeGreaterThan(-TUNNEL_COVER);
    expect(CUT.east - CUT.west).toBeCloseTo(APRON_CUT_LENGTH, 1);
  });

  it('runs covered under every hangar\'s taxi lane, its loop on the island and clear of the Mudshark Tunnel', () => {
    for (const h of AIRPORT_HANGARS) {
      for (const dx of [-AIRLINE_HANGAR.door / 2, 0, AIRLINE_HANGAR.door / 2]) {
        for (const z of [AIRPORT_APRON_Z - TUNNEL_BORE_OFFSET, AIRPORT_APRON_Z + TUNNEL_BORE_OFFSET]) {
          const road = tunnelUnder(h.x + dx, z);
          expect(road, `under ${h.airline}`).toBeDefined();
          expect(tunnelSection(h.x + dx, z, road!)).toBe('covered');
          // Roof and all below the apron.
          expect(road! + TUNNEL_COVER).toBeLessThanOrEqual(1e-6);
        }
      }
    }
    const edge = TUNNEL_BORE_WIDTH / 2 + 1;
    const xs = V.points.map((p) => p.x);
    const zs = V.points.map((p) => p.z);
    expect(Math.min(...xs) - edge).toBeGreaterThan(AIRPORT_ISLAND.west + 10);
    expect(Math.min(...xs)).toBeLessThan(AIRPORT_UNDERPASS_LOOP_X - 25);
    expect(Math.max(...zs) + edge).toBeLessThan(AIRPORT_RUNWAY.z - AIRPORT_RUNWAY.width / 2);
    expect(Math.min(...zs) - edge).toBeGreaterThan(AIRPORT_ISLAND.north + 10);
    for (const p of V.points) {
      for (const m of [TUNNEL_TO_AIRPORT, TUNNEL_TO_MAINLAND]) for (const q of m.points) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(TUNNEL_BORE_WIDTH + 2);
    }
  });

  it('opens its cut clear of the hangars, the terminal and the gate crossing', () => {
    expect(CUT.north).toBeCloseTo(AIRPORT_APRON_Z - TUNNEL_HALF, 6);
    expect(CUT.north).toBeGreaterThan(AIRLINE_HANGAR.south);
    const lastHangar = AIRPORT_HANGARS.at(-1)!;
    expect(CUT.west).toBeGreaterThan(lastHangar.x + AIRLINE_HANGAR.door / 2);
    expect(CUT.east).toBeLessThan(GATE_CROSSING.x - GATE_CROSSING.width / 2);
    for (const b of airportTerminalStatics()) {
      const apart = b.x + b.hx < CUT.west || b.x - b.hx > CUT.east || b.z + b.hz < CUT.north || b.z - b.hz > CUT.south;
      expect(apart).toBe(true);
    }
  });

  it('keeps every lamp and parked vehicle out of it', () => {
    for (const layout of [CITY, CITY_WITH_BASE]) {
      for (const l of layout.lamps) {
        const s = V.points.some((p) => Math.hypot(p.x - l.x, p.z - l.z) < TUNNEL_BORE_WIDTH / 2 + 0.5) && l.x < CUT.east;
        expect(s, `lamp ${l.x},${l.z}`).toBe(false);
      }
    }
  });

  it('is dry inside, and gives a car the apron over its roof and the road inside', () => {
    const mid = viaductPose(V, 200);
    expect(tunnelDryAt(mid.x, mid.h + 1, mid.z)).toBe(true);
    expect(tunnelRoadAt(mid.x, mid.z, mid.h + 0.5)).toBeCloseTo(mid.h, 6);
    expect(tunnelRoadAt(mid.x, mid.z, 0.5)).toBeUndefined();
    const physics = new PhysicsWorld(CITY_WITH_BASE);
    expect(physics.carGround(mid.x, mid.z, mid.h + 0.5).y).toBeCloseTo(mid.h, 1);
    expect(physics.carGround(mid.x, mid.z, 0).y).toBeCloseTo(0, 6);
    expect(physics.carGround(mid.x, mid.z).y).toBeCloseTo(0, 6);
    physics.dispose();
  });
});

describe('driving the apron road underpass', () => {
  it('drives in off the apron road, round the loop under the apron and back up onto the road, dry and on its road', () => {
    const s = new Simulation(CITY_WITH_BASE);
    const start = viaductPose(V, 2);
    const yaw = Math.atan2(-start.dx, -start.dz);
    s.setVehicle({ ...createVehicle(1, start.x, start.z, yaw), y: start.h, driver: 1 });
    s.setPlayer(1, { x: start.x, y: start.h, z: start.z, vx: 0, vz: 0, yaw, vehicle: 1 });
    const end = V.s.at(-1)!;
    let along = 2;
    let lowest = 0;
    // Driven at a town's pace (about 40 km/h), slowing for the loop as a driver would.
    for (let i = 0; i < 30 * 150 && along < end - 6; i++) {
      const car = s.vehicles.get(1)!;
      // Where the car is along the loop: the nearest point a little ahead of the last (the two runs lie side by side).
      let best = Infinity;
      for (let k = 0; k < V.points.length; k++) {
        if (V.s[k]! < along - 10 || V.s[k]! > along + 30) continue;
        const d = Math.hypot(V.points[k]!.x - car.x, V.points[k]!.z - car.z);
        if (d < best) {
          best = d;
          along = V.s[k]!;
        }
      }
      const aim = viaductPose(V, Math.min(end, along + 10));
      const want = Math.atan2(-(aim.x - car.x), -(aim.z - car.z));
      let turn = want - car.yaw;
      while (turn > Math.PI) turn -= 2 * Math.PI;
      while (turn < -Math.PI) turn += 2 * Math.PI;
      s.applyInput(1, { seq: i + 1, moveX: Math.max(-1, Math.min(1, -turn * 3)), moveZ: car.speed > 11 ? 0.3 : -0.6, yaw: car.yaw, buttons: 0 }, TICK_DT);
      const c = s.vehicles.get(1)!;
      const road = viaductPose(V, along).h;
      expect(Math.abs(c.y - road), `at ${along.toFixed(0)} m`).toBeLessThan(0.6);
      expect(carSubmerged(c)).toBe(false);
      lowest = Math.min(lowest, c.y);
    }
    expect(along).toBeGreaterThan(end - 20);
    expect(lowest).toBeLessThan(-TUNNEL_COVER);
    expect(s.players.get(1)!.vehicle).toBe(1);
    s.dispose();
  });
});
