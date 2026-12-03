import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, Weapon } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

describe('own magazines for the holster cards', () => {
  it('sends every count once, then only what changed, and all of them again after a reconnect', () => {
    const room = new Room();
    const a = room.addPlayer();
    const b = room.addPlayer();
    room.step();
    const arms = room.combat.arms.get(a.id)!;
    const first = room.magsFor(a.id);
    expect(first).toHaveLength(arms.ammo.length);
    expect(first.find((m) => m.weapon === Weapon.Shotgun)!.rounds).toBe(arms.ammo[Weapon.Shotgun]);
    expect(room.magsFor(a.id)).toEqual([]);
    // Another player's counts are theirs: b gets its own full set.
    expect(room.magsFor(b.id)).toHaveLength(room.combat.arms.get(b.id)!.ammo.length);
    arms.ammo[Weapon.Shotgun] = 2;
    expect(room.magsFor(a.id)).toEqual([{ weapon: Weapon.Shotgun, rounds: 2 }]);
    expect(room.magsFor(b.id)).toEqual([]);
    room.resetConnection(a.id);
    expect(room.magsFor(a.id)).toHaveLength(arms.ammo.length);
    expect(room.magsFor(999)).toEqual([]);
  });
});
