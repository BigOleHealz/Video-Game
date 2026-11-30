import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, initPhysics, TOWERS, towerRoomAt, type InputCommand } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

function setup() {
  const room = new Room(undefined, {});
  const p = room.addPlayer();
  const id = p.id;
  const s = room.sim.players.get(id)!;
  const put = (x: number, z: number) => {
    Object.assign(s, { x, z });
    room.sim.physics.placeCharacter(id, x, 0, z);
  };
  let seq = 0;
  const press = () => {
    // Use is edge-triggered: release, then press.
    room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 } satisfies InputCommand]);
    room.step();
    room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }]);
    room.step();
  };
  const walk = (moveX: number, moveZ: number, ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(id, [{ seq: ++seq, moveX, moveZ, yaw: 0, buttons: 0 }]);
      room.step();
    }
  };
  return { room, id, s, put, press, walk };
}

describe('Towers', () => {
  for (const tower of TOWERS) {
    it(`${tower.name}: door to lobby, lift through every floor, out by the front doors`, () => {
      const { s, put, press } = setup();
      put(tower.door.x, tower.door.z);
      press();
      expect(towerRoomAt(s.x, s.z)?.key).toBe(tower.rooms[0]!.key);

      // The lift cycles lobby -> each floor -> lobby.
      for (let i = 1; i <= tower.rooms.length; i++) {
        const here = towerRoomAt(s.x, s.z)!;
        put(here.lift.x, here.lift.z);
        press();
        expect(towerRoomAt(s.x, s.z)?.key).toBe(tower.rooms[i % tower.rooms.length]!.key);
      }

      const lobby = tower.rooms[0]!;
      put(lobby.exit!.x, lobby.exit!.z);
      press();
      expect(towerRoomAt(s.x, s.z)).toBeNull();
      expect(Math.hypot(s.x - tower.doorExit.x, s.z - tower.doorExit.z)).toBeLessThan(0.5);
    });
  }

  it('keeps a player inside the walls when they walk into one', () => {
    const { s, put, walk } = setup();
    const r = TOWERS[0]!.rooms[1]!; // the narrow corridor
    put(r.x, r.z);
    walk(1, 0, 90); // three seconds east into the wall
    expect(s.x).toBeLessThan(r.x + r.hx);
    expect(towerRoomAt(s.x, s.z)?.key).toBe(r.key);
  });

  it('does nothing on Use away from a door or lift', () => {
    const { s, put, press } = setup();
    put(TOWERS[0]!.rooms[0]!.x, TOWERS[0]!.rooms[0]!.z);
    press();
    expect(towerRoomAt(s.x, s.z)?.key).toBe(TOWERS[0]!.rooms[0]!.key);
  });
});
