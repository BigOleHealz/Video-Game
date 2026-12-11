import { beforeAll, describe, expect, it } from 'vitest';
import {
  BANK_DESK,
  BANK_DOOR,
  BANK_PEOPLE,
  BankActionCode as Action,
  bankDoorOf,
  EPHUE_BANK,
  HEAT_POINTS,
  initPhysics,
  inVault,
  PROTESTERS,
  protestLook,
  protesterOf,
  PROTEST_CENTRE,
  PROTEST_SEND_RANGE,
  seesProtest,
  TELLER_PAYOUT,
  VAULT_DOOR,
  VAULT_DOOR_SPOT,
  type BankStateMessage,
  type InputCommand,
} from '@game/shared';
import { PROTEST_COME_RANGE, PROTEST_LEAVE_RANGE, PROTEST_RETURN_TICKS } from './protest';
import { Room } from './room';

beforeAll(() => initPhysics());

const S = 30;
const { dx, dz } = EPHUE_BANK;

function setup(police = true) {
  const room = new Room(undefined, { police });
  let seq = 0;
  const join = () => room.addPlayer().id;
  const put = (id: number, x: number, z: number) => {
    const p = room.sim.players.get(id)!;
    Object.assign(p, { x, y: 0, z, vx: 0, vz: 0 });
    room.sim.physics.placeCharacter(id, x, 0, z);
  };
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) room.step();
  };
  const input = (id: number, moveZ: number, moveX = 0, buttons = 0) => {
    const cmd: InputCommand = { seq: ++seq, moveX, moveZ, yaw: 0, buttons };
    room.receiveInputs(id, [cmd]);
  };
  const ephue = room.banks[EPHUE_BANK.index]!;
  /** At a spot in Ephue Bank, given in the Harbor Key branch's own coordinates. */
  const inside = (id: number, at: { x: number; z: number }) => put(id, at.x + dx, at.z + dz);
  return { room, ephue, join, put, run, input, inside };
}

describe('Ephue Bank on Cayo Pilar', () => {
  it('is a second branch in the room, with its own heist state', () => {
    const { room, ephue } = setup();
    expect(room.banks).toHaveLength(2);
    expect(ephue.site).toBe(EPHUE_BANK);
    expect(room.bank).toBe(room.banks[0]);
  });

  it('is walked into through its doors on the avenue', () => {
    const { ephue, join, put, input, room } = setup(false);
    const id = join();
    put(id, BANK_DOOR.x + dx, BANK_DOOR.z + dz);
    for (let i = 0; i < 2 * S; i++) {
      input(id, 0, -1);
      room.step();
    }
    expect(ephue.isInside(id)).toBe(true);
    expect(room.bank.isInside(id)).toBe(false);
  });

  it('robs its teller like Biscayne Mutual: alarm, handoff, collect, heat, and the other branch is untouched', () => {
    const { room, ephue, join, inside, run } = setup();
    const id = join();
    inside(id, BANK_DESK);
    // Robbing Harbor Key's branch from Cayo Pilar does nothing.
    room.bank.action(id, Action.Rob, 0, room.tick);
    expect(room.bank.teller).toBe('ready');
    ephue.action(id, Action.Rob, 0, room.tick);
    expect(ephue.teller).toBe('alarm');
    expect(room.police.heat(id)).toBe(HEAT_POINTS.bank);
    run(8 * S);
    expect(ephue.teller).toBe('handoff');
    ephue.action(id, Action.Collect, 0, room.tick);
    expect(room.economy.cash(id)).toBe(TELLER_PAYOUT);
    expect(room.bank.teller).toBe('ready');
  });

  it('a gun drawn inside holds up only this branch', () => {
    const { room, ephue, join, inside } = setup(false);
    const id = join();
    inside(id, { x: BANK_DESK.x + 3, z: BANK_DESK.z });
    for (const bank of room.banks) bank.holdUp(id, room.tick);
    room.step();
    expect(ephue.holdup).toBe(true);
    expect(ephue.hostages).toBe('down');
    expect(room.bank.holdup).toBe(false);
  });

  it('its vault door is its own: shut to walkers until its charge blows it, while Harbor Key stays shut', () => {
    const { room, ephue, join, inside, run, input } = setup();
    const id = join();
    inside(id, VAULT_DOOR_SPOT);
    const p = room.sim.players.get(id)!;
    for (let i = 0; i < S; i++) {
      input(id, -1, 0);
      room.step();
    }
    expect(p.z).toBeGreaterThan(VAULT_DOOR.z + dz);
    ephue.action(id, Action.Charge, 0, room.tick);
    expect(ephue.vault).toBe('fuse');
    run(5 * S);
    expect(ephue.vault).toBe('open');
    expect(room.sim.physics.vaultOpenAt(EPHUE_BANK.index)).toBe(true);
    expect(room.sim.physics.vaultOpen).toBe(false);
    // Back on our feet after the blast, and in through the open door.
    Object.assign(p, { health: 100 });
    inside(id, VAULT_DOOR_SPOT);
    for (let i = 0; i < 2 * S; i++) {
      input(id, -1, 0);
      room.step();
    }
    expect(inVault(p.x - dx, p.z - dz)).toBe(true);
  });

  it('stands its own staff at their posts, with their own ids', () => {
    const { room } = setup();
    BANK_PEOPLE.forEach((person, i) => {
      const ped = room.peds.peds.get(EPHUE_BANK.pedBase + i)!;
      expect(ped).toMatchObject({ x: person.x + dx, z: person.z + dz });
      expect(room.peds.peds.get(room.bank.site.pedBase + i)).toMatchObject({ x: person.x, z: person.z });
    });
  });

  it('tells clients which branch a state is for', () => {
    const { room, ephue, join } = setup(false);
    const id = join();
    const sent: BankStateMessage[] = [];
    for (const bank of room.banks) bank.flush([id], (_to, m) => sent.push(m));
    expect(sent.map((m) => m.site).sort()).toEqual([0, 1]);
    expect(ephue.site.index).toBe(1);
  });

  it('police wait at its own front door for a robber inside', () => {
    const { room, ephue, join, inside } = setup();
    const id = join();
    inside(id, BANK_DESK);
    expect(ephue.isInside(id)).toBe(true);
    expect(room.police.locate?.(id)).toEqual(bankDoorOf(EPHUE_BANK));
  });
});

describe('The protest outside Ephue Bank', () => {
  it('stands sixteen protesters on the sidewalk in front of the doors once a player comes near', () => {
    const { room, join, put, run } = setup();
    const id = join();
    put(id, PROTESTERS[0]!.x + 100, PROTESTERS[0]!.z);
    run(S + 1);
    const ids = room.protest!.people;
    expect(ids).toHaveLength(PROTESTERS.length);
    ids.forEach((id, i) => {
      const ped = room.peds.peds.get(id)!;
      expect(ped.look).toBe(protestLook(i));
      expect(ped).toMatchObject({ x: PROTESTERS[i]!.x, z: PROTESTERS[i]!.z });
    });
  });

  it('replaces the fallen once nobody is near, and not before', () => {
    const { room, join, put, run } = setup(false);
    const id = join();
    put(id, PROTESTERS[0]!.x + 3, PROTESTERS[0]!.z);
    run(S + 1);
    const victim = room.protest!.people[0]!;
    room.peds.damage(victim, Infinity, room.tick);
    expect(room.peds.isAlive(victim)).toBe(false);
    run(PROTEST_RETURN_TICKS + 2 * S);
    expect(room.peds.isAlive(room.protest!.people[0]!)).toBe(false);
    put(id, PROTESTERS[0]!.x + 200, PROTESTERS[0]!.z);
    run(2 * S);
    const back = room.protest!.people[0]!;
    expect(room.peds.isAlive(back)).toBe(true);
    expect(room.peds.peds.get(back)!.look).toBe(protestLook(0));
  });

  it('is only there while a player is near, and leaves with its dead when everyone has gone', () => {
    const { room, join, put, run } = setup(false);
    const living = () => [...room.peds.peds.values()].filter((p) => protesterOf(p.look) >= 0).length;
    run(S + 1);
    expect(room.protest!.present()).toHaveLength(0);
    expect(living()).toBe(0);
    const id = join();
    put(id, PROTEST_CENTRE.x + PROTEST_COME_RANGE - 20, PROTEST_CENTRE.z);
    run(S + 1);
    expect(room.protest!.present()).toHaveLength(PROTESTERS.length);
    room.peds.damage(room.protest!.people[3]!, Infinity, room.tick);
    put(id, PROTEST_CENTRE.x + PROTEST_LEAVE_RANGE + 20, PROTEST_CENTRE.z);
    run(S + 1);
    expect(room.protest!.present()).toHaveLength(0);
    expect(living()).toBe(0);
    expect(seesProtest(PROTEST_CENTRE.x + PROTEST_SEND_RANGE + 1, PROTEST_CENTRE.z)).toBe(false);
    expect(PROTEST_COME_RANGE).toBeGreaterThan(PROTEST_SEND_RANGE);
  });
});
