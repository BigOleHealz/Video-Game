import { beforeAll, describe, expect, it } from 'vitest';
import { CAR_BAIL_SPEED, bailDamage, Buttons, initPhysics, KNOCKDOWN_TICKS, MAINLAND, MAX_HEALTH, type InputCommand } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const CAR = MAINLAND.vehicles[0]!;

describe('bailing out of a moving car', () => {
  it('hurts the driver by the speed and keeps them down for a knockdown, then they get up', () => {
    const room = new Room();
    const a = room.addPlayer();
    room.step();
    // At the driver's side of the parked car (it faces -Z).
    room.sim.setPlayer(a.id, { x: CAR.x - 2, y: 0, z: CAR.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    let seq = 0;
    const send = (input: Omit<InputCommand, 'seq'>, ticks = 1) => {
      for (let i = 0; i < ticks; i++) {
        room.receiveInputs(a.id, [{ ...input, seq: ++seq, view: room.tick }]);
        room.step();
      }
    };
    send({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use });
    expect(room.sim.players.get(a.id)!.vehicle).toBe(1);
    send({ moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }, 50);
    const speed = Math.abs(room.sim.vehicles.get(1)!.speed);
    expect(speed).toBeGreaterThan(CAR_BAIL_SPEED + 5);
    send({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use });
    const p = room.sim.players.get(a.id)!;
    expect(p.vehicle).toBe(0);
    expect(p.down).toBe(true);
    // One more tick of speed was added after the reading above, so allow a little.
    expect(p.health).toBeLessThan(MAX_HEALTH - bailDamage(speed) + 2);
    expect(p.health).toBeGreaterThan(0);
    send({ moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }, KNOCKDOWN_TICKS - 5);
    expect(room.sim.players.get(a.id)!.down).toBe(true);
    send({ moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }, 10);
    expect(room.sim.players.get(a.id)!.down).toBe(false);
  });
});
