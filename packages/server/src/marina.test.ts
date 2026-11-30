import { beforeAll, describe, expect, it } from 'vitest';
import { BOAT_ID_BASE, boatSpec, Buttons, CITY, initPhysics, MARINA_BERTHS, MAX_HEALTH, onLandOrWall } from '@game/shared';
import { Room } from './room';
import { RETURN_SECONDS } from './marina';

beforeAll(() => initPhysics());

/** The first club boat id (the marina's berths follow the two free moorings in CITY.boats). */
const CLUB = BOAT_ID_BASE + CITY.boats!.findIndex((b) => b.x === MARINA_BERTHS[0]!.x && b.z === MARINA_BERTHS[0]!.z);

/** A player standing on finger A, beside the club boat on its south side (berth 1), police heat on. */
function onFinger() {
  const room = new Room(CITY, { police: true, traffic: 0, peds: 0, cruisers: false });
  const p = room.addPlayer();
  const berth = MARINA_BERTHS[1]!;
  room.sim.setPlayer(p.id, { x: berth.x, y: 0, z: -446 + 0.9, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.step();
  let seq = 1;
  const use = () => {
    room.receiveInputs(p.id, [{ seq: seq++, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }]);
    room.step();
    room.receiveInputs(p.id, [{ seq: seq++, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }]);
    room.step();
  };
  return { room, p, use, boat: CLUB + 1 };
}

describe('East Quay marina', () => {
  it('moors a yacht-club cruiser either side of each finger, afloat and clear of each other', () => {
    expect(MARINA_BERTHS.length).toBe(6);
    const room = new Room(CITY, { traffic: 0, peds: 0 });
    for (let i = 0; i < MARINA_BERTHS.length; i++) {
      const v = room.sim.vehicles.get(CLUB + i)!;
      expect(v).toBeDefined();
      const spec = boatSpec(v);
      const c = Math.cos(v.yaw);
      const s = Math.sin(v.yaw);
      for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) {
        // Corners of the hull: right is (cos, -sin), forward is (-sin, -cos).
        const x = v.x + c * a * spec.halfWidth - s * b * spec.halfLength;
        const z = v.z - s * a * spec.halfWidth - c * b * spec.halfLength;
        expect(onLandOrWall(CITY.lands, x, z)).toBe(false);
      }
      for (let j = 0; j < i; j++) {
        const o = room.sim.vehicles.get(CLUB + j)!;
        expect(Math.hypot(o.x - v.x, o.z - v.z)).toBeGreaterThan(spec.halfWidth * 2 + 0.5);
      }
    }
    expect(room.marina.clubBoats.size).toBe(6);
    expect(room.marina.dockmasterId).toBeGreaterThan(0);
  });

  it('reports a club boat taken in the dockmaster’s sight as theft, once', () => {
    const { room, p, use, boat } = onFinger();
    expect(room.marina.witnessed(boat)).toBe(true);
    use();
    expect(room.state(p.id)!.vehicle).toBe(boat);
    expect(room.police.heat(p.id)).toBe(1);
    // Stepping off and back on is the same theft.
    use();
    use();
    expect(room.state(p.id)!.vehicle).toBe(boat);
    expect(room.police.heat(p.id)).toBe(1);
  });

  it('says nothing when the dockmaster is down', () => {
    const { room, p, use, boat } = onFinger();
    room.peds.peds.get(room.marina.dockmasterId)!.health = 0;
    room.step();
    use();
    expect(room.state(p.id)!.vehicle).toBe(boat);
    expect(room.police.heat(p.id)).toBe(0);
  });

  it('puts an abandoned boat back at its berth once nobody is around', () => {
    const { room, p, use, boat } = onFinger();
    room.police.setEnabled(p.id, false);
    use();
    const berth = room.sim.spawns.get(boat)!;
    // Out of the berth, then gone: the player is put back on the mainland.
    const v = room.sim.vehicles.get(boat)!;
    room.sim.exitVehicle(p.id);
    room.sim.setVehicle({ ...v, x: berth.x + 20, z: berth.z + 25, driver: 0 });
    room.sim.setPlayer(p.id, { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    for (let i = 0; i < 30 * (RETURN_SECONDS - 5); i++) room.step();
    expect(Math.hypot(v.x - berth.x, v.z - berth.z)).toBeGreaterThan(10);
    for (let i = 0; i < 30 * 10; i++) room.step();
    expect(Math.hypot(v.x - berth.x, v.z - berth.z)).toBeLessThan(0.01);
    expect(v.yaw).toBe(berth.yaw);
  });
});
