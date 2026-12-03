import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, CITY, GUEST_ROOM, initPhysics, TOWERS, towerRoomAt, walkInPlan, type InputCommand } from '@game/shared';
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
    it(`${tower.name}: in at the street door, up the lift through every floor, back down to the lobby`, () => {
      const { s, put, press, walk } = setup();
      // The street door is the walk-in's: Use there does nothing, and walking on goes into the lobby.
      put(tower.door.x + tower.door.out * 1.5, tower.door.z);
      press();
      expect(towerRoomAt(s.x, s.z)).toBeNull();
      walk(-tower.door.out, 0, 45);
      expect((s.x - tower.door.x) * tower.door.out, 'inside the lobby').toBeLessThan(-1);

      // The lift goes lobby -> each floor -> lobby.
      put(tower.lift.x, tower.lift.z);
      press();
      expect(towerRoomAt(s.x, s.z)?.key).toBe(tower.rooms[0]!.key);
      for (let i = 1; i < tower.rooms.length; i++) {
        const here = towerRoomAt(s.x, s.z)!;
        put(here.lift.x, here.lift.z);
        press();
        expect(towerRoomAt(s.x, s.z)?.key).toBe(tower.rooms[i]!.key);
      }
      const top = towerRoomAt(s.x, s.z)!;
      put(top.lift.x, top.lift.z);
      press();
      expect(towerRoomAt(s.x, s.z)).toBeNull();
      expect(Math.hypot(s.x - tower.liftOut.x, s.z - tower.liftOut.z)).toBeLessThan(0.5);
    });

    it(`${tower.name}: the door is a walk-in doorway and the lift core stands clear of the lobby's furniture, stair and doors`, () => {
      const b = CITY.buildings.find((f) => f.id === tower.building)!;
      const plan = walkInPlan(b, CITY);
      expect(plan.doors.some((d) => tower.door.x >= d.x0 - 0.01 && tower.door.x <= d.x1 + 0.01 && tower.door.z >= d.z0 - 0.01 && tower.door.z <= d.z1 + 0.01), 'a doorway').toBe(true);
      const c = tower.core;
      const clear = (r: { x0: number; x1: number; z0: number; z1: number }, gap: number) => r.x1 <= c.x0 - gap || r.x0 >= c.x1 + gap || r.z1 <= c.z0 - gap || r.z0 >= c.z1 + gap;
      expect(c.x0 >= plan.inner.x0 - 0.01 && c.x1 <= plan.inner.x1 + 0.01 && c.z0 >= plan.inner.z0 - 0.01 && c.z1 <= plan.inner.z1 + 0.01, 'inside the walls').toBe(true);
      for (const f of plan.furniture.filter((f) => f.storey === 0)) {
        const [hw, hd] = Math.abs(Math.sin(f.yaw)) > 0.5 ? [f.d / 2, f.w / 2] : [f.w / 2, f.d / 2];
        expect(clear({ x0: f.x - hw, x1: f.x + hw, z0: f.z - hd, z1: f.z + hd }, 0), `${f.kind} at ${f.x}, ${f.z}`).toBe(true);
      }
      expect(clear(plan.stairwell!.shaft, 0), 'the stairwell').toBe(true);
      expect(clear(plan.stairwell!.landing, 1), 'the way onto the stair').toBe(true);
      for (const d of plan.doors) expect(clear(d, 0.6), `doorway at ${d.x0}, ${d.z0}`).toBe(true);
    });
  }

  it('keeps a player inside the walls when they walk into one', () => {
    const { s, put, walk } = setup();
    const r = TOWERS[0]!.rooms[0]!; // the narrow corridor
    put(r.x, r.z);
    walk(1, 0, 90); // three seconds east into the wall
    expect(s.x).toBeLessThan(r.x + r.hx);
    expect(towerRoomAt(s.x, s.z)?.key).toBe(r.key);
  });

  it('walks from the hotel corridor through the open door into the guest room, and the bed stops them', () => {
    const { s, put, walk } = setup();
    const r = TOWERS[0]!.rooms[0]!;
    const door = (GUEST_ROOM.door.z0 + GUEST_ROOM.door.z1) / 2;
    put(r.x, r.z + door);
    walk(1, 0, 40); // east through the doorway
    expect(s.x - r.x, 'in the room').toBeGreaterThan(GUEST_ROOM.x0 + 0.3);
    expect(s.x - r.x, 'stopped by the bed').toBeLessThan(GUEST_ROOM.bed.x - GUEST_ROOM.bed.hx);
    expect(towerRoomAt(s.x, s.z)?.key).toBe(r.key);
  });

  it('does nothing on Use away from a lift', () => {
    const { s, put, press } = setup();
    const r = TOWERS[0]!.rooms[1]!;
    put(r.x, r.z);
    press();
    expect(towerRoomAt(s.x, s.z)?.key).toBe(r.key);
  });
});
