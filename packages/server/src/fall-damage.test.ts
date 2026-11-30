import { beforeAll, describe, expect, it } from 'vitest';
import { fallDamage, initPhysics, isDead, KNOCKDOWN_TICKS, MAX_HEALTH, MoveMode } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

function dropFrom(height: number) {
  const room = new Room();
  const a = room.addPlayer();
  room.step();
  const at = room.spawnPoint(a.id);
  room.sim.setPlayer(a.id, { x: at.x, y: height, z: at.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Fall, move: 0, side: 0 });
  let seq = 0;
  const idle = (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, view: room.tick }]);
      room.step();
    }
  };
  return { room, id: a.id, idle };
}

describe('fall damage', () => {
  it('a 10 m drop hurts by the height and keeps them down for a knockdown, then they get up', () => {
    const { room, id, idle } = dropFrom(10);
    // About 1.4 s in the air.
    let ticks = 0;
    while (room.sim.players.get(id)!.mode === MoveMode.Fall && ticks < 90) {
      idle(1);
      ticks++;
    }
    const p = room.sim.players.get(id)!;
    expect(p.down).toBe(true);
    expect(p.health).toBeCloseTo(MAX_HEALTH - fallDamage(10), 0);
    idle(KNOCKDOWN_TICKS - 5);
    expect(room.sim.players.get(id)!.down).toBe(true);
    idle(10);
    expect(room.sim.players.get(id)!.down).toBe(false);
  });

  it('a 20 m drop kills', () => {
    const { room, id, idle } = dropFrom(20);
    idle(90);
    expect(isDead(room.sim.players.get(id)!)).toBe(true);
  });
});
