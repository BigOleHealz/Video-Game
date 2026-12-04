import { beforeAll, describe, expect, it } from 'vitest';
import { DeathCause, initPhysics, MAX_HEALTH, MoveMode, NO_WEAPON, Weapon, type DeathMessage } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

function twoPlayers() {
  const room = new Room();
  const a = room.addPlayer();
  const b = room.addPlayer();
  room.step();
  const sent: { id: number; message: DeathMessage }[] = [];
  const flush = () => room.flushDeaths((id, message) => sent.push({ id, message }));
  return { room, a: a.id, b: b.id, sent, flush };
}

describe('death notice (kill cam)', () => {
  it('tells the player who died who killed them and with which gun, and nobody else', () => {
    const { room, a, b, sent, flush } = twoPlayers();
    room.combat.arms.get(a)!.weapon = Weapon.Shotgun;
    room.combat.hurt(b, MAX_HEALTH * 5, room.tick, a, 'body');
    flush();
    expect(sent).toEqual([{ id: b, message: { type: 60, killer: a, cause: DeathCause.Player, weapon: Weapon.Shotgun, name: '' } }]);
    // Sent once: a second flush has nothing.
    flush();
    expect(sent).toHaveLength(1);
  });

  it('a kill from a vehicle is not the carried gun’s', () => {
    const { room, a, b, sent, flush } = twoPlayers();
    room.combat.arms.get(a)!.weapon = Weapon.Shotgun;
    room.sim.players.get(a)!.vehicle = 9;
    room.combat.hurt(b, MAX_HEALTH * 5, room.tick, a);
    flush();
    expect(sent[0]!.message).toMatchObject({ killer: a, cause: DeathCause.Player, weapon: NO_WEAPON });
  });

  it('no killer: the cause is named instead, a fall for a hard landing', () => {
    const { room, a, sent, flush } = twoPlayers();
    const at = room.spawnPoint(a);
    room.sim.setPlayer(a, { x: at.x, y: 80, z: at.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Fall, move: 0, side: 0 });
    let seq = 0;
    for (let i = 0; i < 400 && sent.length === 0; i++) {
      room.receiveInputs(a, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, view: room.tick }]);
      room.step();
      flush();
    }
    expect(sent).toEqual([{ id: a, message: { type: 60, killer: 0, cause: DeathCause.Fall, weapon: NO_WEAPON, name: '' } }]);
  });

  it('killing yourself credits no one', () => {
    const { room, a, sent, flush } = twoPlayers();
    room.combat.hurt(a, MAX_HEALTH * 5, room.tick, a);
    flush();
    expect(sent[0]!.message).toMatchObject({ killer: 0, cause: DeathCause.Other });
  });

  it('a person who is not a player (a pedestrian) is not told anything', () => {
    const { room, sent, flush } = twoPlayers();
    const ped = room.peds.peds.keys().next().value as number;
    room.combat.hurt(ped, MAX_HEALTH * 5, room.tick);
    flush();
    expect(sent).toEqual([]);
  });
});
