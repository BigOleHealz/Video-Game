import { beforeAll, describe, expect, it } from 'vitest';
import { CITY, initPhysics, TUNNEL_RAMPS, tunnelRoadAt, tunnelSigns, viaductPose } from '@game/shared';
import { Room } from './room';
import { HIGHWAY_CARS, TRAFFIC_COUNT } from './traffic';

beforeAll(() => initPhysics());

const run = (room: Room, ticks: number, each?: () => void) => {
  for (let i = 0; i < ticks; i++) {
    room.step();
    each?.();
  }
};

/** Where each bore's lane comes out: the mainland (to-mainland) and the airport's south shore (to-airport). */
const exitOf = (id: string) => {
  const r = TUNNEL_RAMPS.find((q) => q.viaduct.id === id)!;
  return viaductPose(r.viaduct, r.laneTo);
};

describe('traffic through the Mudshark Tunnel', () => {
  it('brings none for a player at the mainland spawn, a street away from the portal (they would only drive into the city)', () => {
    const room = new Room(CITY, { traffic: TRAFFIC_COUNT, seed: 7 });
    const p = room.addPlayer();
    let seen = 0;
    run(room, 30 * 60, () => {
      room.sim.setPlayer(p.id, { x: 6.5, y: 0, z: 36, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
      for (const id of room.traffic.drivers.keys()) if (room.traffic.isHighwayCar(id)) seen++;
    });
    expect(seen).toBe(0);
    room.dispose();
  });

  for (const [bore, label] of [['tunnel-to-mainland', 'the mainland'], ['tunnel-to-airport', 'the airport']] as const) {
    it(`brings cars out of the tunnel at ${label} for a player standing at its portal, on the road all the way`, () => {
      const room = new Room(CITY, { traffic: TRAFFIC_COUNT, seed: 7 });
      const p = room.addPlayer();
      const end = exitOf(bore);
      // Standing on the ground over the tube, 10 m in from the portal's mouth (the sign over the other bore's way in).
      const mouth = tunnelSigns().reduce((m, s) => (Math.hypot(s.x - end.x, s.z - end.z) < Math.hypot(m.x - end.x, m.z - end.z) ? s : m));
      const stand = () => room.sim.setPlayer(p.id, { x: mouth.x - mouth.nx * 10, y: 0, z: mouth.z - mouth.nz * 10, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
      stand();
      const deep = new Set<number>();
      const out = new Set<number>();
      let worst = 0;
      run(room, 30 * 90, () => {
        stand();
        for (const id of room.traffic.drivers.keys()) {
          if (!room.traffic.isHighwayCar(id)) continue;
          const v = room.sim.vehicles.get(id)!;
          const road = tunnelRoadAt(v.x, v.z, v.y + 1);
          if (road !== undefined && road < -1) {
            deep.add(id);
            worst = Math.max(worst, Math.abs(v.y - road));
          }
          if (deep.has(id) && Math.hypot(v.x - end.x, v.z - end.z) < 12 && v.y > -0.5) out.add(id);
        }
      });
      expect(out.size).toBeGreaterThan(1);
      expect(worst).toBeLessThan(0.4);
      expect([...room.traffic.drivers.keys()].filter((id) => room.traffic.isHighwayCar(id)).length).toBeLessThanOrEqual(HIGHWAY_CARS);
      room.dispose();
    });
  }
});
