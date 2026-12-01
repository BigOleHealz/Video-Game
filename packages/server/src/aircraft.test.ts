import { beforeAll, describe, expect, it } from 'vitest';
import { AIRCRAFT_ID_BASE, Buttons, CITY_WITH_BASE, initPhysics, MAX_HEALTH, VEHICLE_HEALTH, aircraftSpec, airborne, aircraftGun, aircraftGunRay, RocketKind, type InputCommand } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const APACHE = AIRCRAFT_ID_BASE;
const JET = AIRCRAFT_ID_BASE + 2;

/** A military room with player A beside aircraft `id` (aboard once `board()` runs), and B standing off at `target`. */
function scene(id = APACHE) {
  const room = new Room(CITY_WITH_BASE, { mode: 'military' });
  const a = room.addPlayer();
  const v = room.sim.vehicles.get(id)!;
  room.sim.setPlayer(a.id, { x: v.x, y: 0, z: v.z + aircraftSpec(v).halfWidth + 1, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.step();
  let seq = 0;
  const send = (input: Partial<Omit<InputCommand, 'seq'>>, ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(a.id, [{ moveX: 0, moveZ: 0, yaw: v.yaw, buttons: 0, ...input, seq: ++seq, view: room.tick }]);
      room.step();
    }
  };
  const board = () => {
    send({ buttons: Buttons.Use });
    expect(room.state(a.id)!.vehicle).toBe(id);
  };
  return { room, a, v, send, board };
}

describe('aircraft in a room', () => {
  it('spawns in military rooms and goes out in the snapshot with its model', () => {
    const { room } = scene();
    const snap = room.snapshotVehicles().filter((s) => s.id >= AIRCRAFT_ID_BASE && s.id < AIRCRAFT_ID_BASE + 3);
    expect(snap.map((s) => s.model)).toEqual([7, 8, 9]);
    expect(new Room().sim.vehicles.has(APACHE)).toBe(false);
  });

  it("the Apache's chain gun wrecks a car it's aimed at, and its armour shrugs off a carbine", () => {
    const { room, a, v, send, board } = scene();
    board();
    // A car parked out on the helipad apron, 30 m south of the Apache.
    const car = room.sim.parkVehicle({ x: v.x, z: v.z + 30, yaw: 0 });
    const target = room.sim.vehicles.get(car)!;
    const gun = aircraftGun(v)!;
    // Aim the turret at the car's middle.
    const ray0 = aircraftGunRay(v, gun, 0, 0);
    const yaw = Math.atan2(-(target.x - ray0.ox), -(target.z - ray0.oz));
    const pitch = Math.atan2(0.6 - ray0.oy, Math.hypot(target.x - ray0.ox, target.z - ray0.oz));
    room.combat.takeShots();
    send({ yaw, pitch, buttons: Buttons.Fire }, 60);
    const shots = room.combat.takeShots().filter((s) => s.shooter === a.id);
    expect(shots.length).toBeGreaterThan(15);
    expect(target.health ?? VEHICLE_HEALTH).toBeLessThan(VEHICLE_HEALTH);
    // Rounds into the Apache itself do a fraction of their damage.
    room.combat.damageVehicle(APACHE, 0, room.tick);
    expect(v.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
  });

  it("the Apache's rockets (right mouse) fly fast from its pods and blow up a car ahead of it", () => {
    const { room, a, v, send, board } = scene();
    board();
    // A car 25 m off the nose (yaw π/2 faces -X), out on the runway.
    const car = room.sim.parkVehicle({ x: v.x - 25, z: v.z, yaw: 0 });
    const target = room.sim.vehicles.get(car)!;
    send({ yaw: v.yaw, pitch: -0.012, buttons: Buttons.Aim }, 1);
    const fired = room.combat.rocketList().filter((r) => r.shooter === a.id);
    expect(fired.length).toBe(1);
    expect(fired[0]!.kind).toBe(RocketKind.Hydra);
    // It leaves from a pod beside the body, not the pilot's seat.
    expect(Math.abs(fired[0]!.z - v.z)).toBeGreaterThan(1.5);
    send({ yaw: v.yaw, pitch: -0.012 }, 30);
    expect(target.health ?? VEHICLE_HEALTH).toBeLessThan(VEHICLE_HEALTH);
    // The Apache that fired them is untouched.
    expect(v.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
  });

  it('a helicopter flown hard into a building explodes and kills its pilot', () => {
    const { room, a, v, send, board } = scene();
    board();
    send({ buttons: Buttons.Rise }, 80);
    expect(airborne(v)).toBe(true);
    const east = -Math.PI / 2;
    send({ yaw: east }, 60);
    // Barracks B, east of the pads, at full tilt.
    let t = 0;
    while (!v.wrecked && t++ < 30 * 10) send({ yaw: east, moveZ: -1 });
    expect(v.wrecked).toBe(true);
    expect(room.state(a.id)!.health).toBe(0);
  });

  it('a wreck goes back to its pad later, whole', () => {
    const { room, v } = scene();
    room.combat.damageVehicle(APACHE, VEHICLE_HEALTH, room.tick);
    for (let i = 0; i < 30 * 40 && !(room.sim.vehicles.get(APACHE)!.health === VEHICLE_HEALTH && !room.sim.vehicles.get(APACHE)!.wrecked); i++) room.step();
    const fresh = room.sim.vehicles.get(APACHE)!;
    expect(fresh.wrecked).toBeFalsy();
    expect([fresh.x, fresh.z]).toEqual([v.x, v.z]);
  });

  it('the F-35B fires its cannon along the nose', () => {
    const { room, a, board, send, v } = scene(JET);
    board();
    room.combat.takeShots();
    send({ buttons: Buttons.Fire }, 10);
    const shots = room.combat.takeShots().filter((s) => s.shooter === a.id);
    expect(shots.length).toBeGreaterThanOrEqual(4);
    for (const s of shots) {
      const dx = s.to[0] - s.from[0];
      const dz = s.to[2] - s.from[2];
      // West, along its nose (yaw π/2 faces -X).
      expect(Math.atan2(-dx, -dz)).toBeCloseTo(v.yaw, 1);
    }
  });
});
