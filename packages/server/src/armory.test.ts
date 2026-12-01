import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, LOADOUTS, MAINLAND, MAX_HEALTH, OFFICER_DROP, OFFICER_HEALTH, PICKUP_SPOTS, RESPAWN_TICKS, STARTING_WEAPONS, STREET_GUN_SPOTS, Weapon, weaponBit } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

describe('armory', () => {
  it('testing (the default) is unchanged: carbine and sidearm from the start, no guns on the map, officers drop nothing', () => {
    const room = new Room(MAINLAND, { police: true, cruisers: false });
    const a = room.addPlayer();
    const arms = room.combat.arms.get(a.id)!;
    expect(arms.owned).toBe(STARTING_WEAPONS);
    expect(arms.weapon).toBe(Weapon.Carbine);
    expect(room.pickups.list()).toHaveLength(PICKUP_SPOTS.length);
    room.police.record(a.id, 'theft', room.tick);
    room.step();
    room.step();
    const [officer] = room.police.officers.values();
    room.combat.hurt(officer!.id, OFFICER_HEALTH, room.tick, a.id);
    expect(room.pickups.list()).toHaveLength(PICKUP_SPOTS.length);
  });

  it('street: a bat in hand and fists to start, the guns lie on the map, and walking over one takes it', () => {
    const room = new Room(MAINLAND, { armory: 'street' });
    const a = room.addPlayer();
    const arms = room.combat.arms.get(a.id)!;
    expect(arms.owned).toBe(weaponBit(Weapon.Bat) | weaponBit(Weapon.Fists));
    expect(arms.weapon).toBe(Weapon.Bat);
    expect(room.snapshotPlayers()[0]).toMatchObject({ weapon: Weapon.Bat, owned: LOADOUTS.street.owned });
    const guns = room.pickups.list().filter((k) => k.weapon === Weapon.Sidearm || k.weapon === Weapon.Carbine || k.weapon === Weapon.Shotgun || k.weapon === Weapon.Launcher || k.weapon === Weapon.Flamethrower);
    expect(guns).toHaveLength(STREET_GUN_SPOTS.length);
    const sidearm = STREET_GUN_SPOTS.find((s) => s.weapon === Weapon.Sidearm)!;
    room.sim.setPlayer(a.id, { x: sidearm.x, y: 0, z: sidearm.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
    expect(arms.owned & weaponBit(Weapon.Sidearm)).toBeTruthy();
    // The bat was out, so it stays out: the gun waits in the inventory until they switch.
    expect(arms.weapon).toBe(Weapon.Bat);
    expect(room.pickups.list().some((k) => k.weapon === Weapon.Sidearm && k.x === sidearm.x && k.z === sidearm.z)).toBe(false);
  });

  it('street: an officer who goes down drops a sidearm where they stood', () => {
    const room = new Room(MAINLAND, { armory: 'street', police: true, cruisers: false });
    const a = room.addPlayer();
    room.police.record(a.id, 'theft', room.tick);
    room.step();
    room.step();
    const [officer] = room.police.officers.values();
    const at = { x: officer!.x, z: officer!.z };
    room.combat.hurt(officer!.id, OFFICER_HEALTH, room.tick, a.id);
    const drop = room.pickups.list().find((k) => k.id >= 1000);
    expect(drop).toMatchObject({ weapon: OFFICER_DROP, x: at.x, z: at.z });
  });

  it('street: dying drops a gun in hand and respawns with the bat', () => {
    const room = new Room(MAINLAND, { armory: 'street' });
    const a = room.addPlayer();
    // Away from the spawn, so the respawn doesn't land on the dropped carbine and pick it straight back up.
    room.sim.setPlayer(a.id, { x: -2, y: 0, z: 10, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
    const arms = room.combat.arms.get(a.id)!;
    expect(room.combat.give(a.id, Weapon.Carbine, room.tick)).toBe(true);
    room.combat.input(a.id, { seq: 0, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, select: Weapon.Carbine }, room.tick);
    expect(arms.weapon).toBe(Weapon.Carbine);
    const p = room.state(a.id)!;
    room.combat.hurt(a.id, MAX_HEALTH * 2, room.tick);
    expect(room.pickups.list().find((k) => k.id >= 1000)).toMatchObject({ weapon: Weapon.Carbine, x: p.x, z: p.z });
    expect(arms.owned).toBe(LOADOUTS.street.owned);
    for (let i = 0; i < RESPAWN_TICKS + 1; i++) room.step();
    expect(arms.weapon).toBe(Weapon.Bat);
  });
});
