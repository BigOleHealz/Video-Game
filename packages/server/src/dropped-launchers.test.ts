import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, initPhysics, MAX_HEALTH, Weapon, weaponBit } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

describe.each([Weapon.Mortar, Weapon.Stinger])('weapon %i dropped on death', (w) => {
  it('is picked up again by walking over it after respawn', () => {
    const room = new Room(CITY_WITH_BASE, { police: false, cruisers: false, traffic: 0, peds: 0 });
    const a = room.addPlayer();
    room.sim.setPlayer(a.id, { x: -2, y: 0, z: 10, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
    room.combat.give(a.id, w, room.tick);
    room.receiveInputs(a.id, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, view: room.tick, buttons: 0, select: w }]);
    room.step();
    room.combat.damage(a.id, 1000, room.tick);
    room.step();
    const k = room.pickups.list().find((p) => p.id >= 1000 && p.weapon === w);
    expect(k).toBeTruthy();
    for (let i = 0; i < 200; i++) room.step();
    const p = room.state(a.id)!;
    room.sim.setPlayer(a.id, { x: k!.x, y: k!.y, z: k!.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    for (let i = 0; i < 5; i++) room.step();
    void p;
    expect((room.snapshotPlayers().find((q) => q.id === a.id)!.owned ?? 0) & weaponBit(w)).not.toBe(0);
  });
});
