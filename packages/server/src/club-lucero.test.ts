import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, LUCERO, LUCERO_PEOPLE, MAINLAND, PartyAct, PED_HEALTH, TICK_DT, inLucero } from '@game/shared';
import { Room } from './room';
import { LuceroCrowd } from './club-lucero';

beforeAll(() => initPhysics());

const SECOND = Math.round(1 / TICK_DT);
const run = (room: Room, ticks: number) => {
  for (let i = 0; i < ticks; i++) room.step();
};

describe('Club Lucero crowd', () => {
  it('posts everyone at their marks as pedestrians who can be hurt', () => {
    const room = new Room(MAINLAND, { peds: 0 });
    const ids = room.luceroCrowd.ids();
    expect(ids).toHaveLength(LUCERO_PEOPLE.length);
    LUCERO_PEOPLE.forEach((person, i) => {
      const p = room.peds.peds.get(ids[i]!)!;
      expect(p, person.role).toBeDefined();
      expect(p).toMatchObject({ x: person.x, z: person.z, y: person.y, health: PED_HEALTH, look: person.look });
    });
  });

  it('can be shot dead, and the shot goes into the snapshot like anyone', () => {
    const room = new Room(MAINLAND, { peds: 0 });
    const bouncer = room.luceroCrowd.ids()[0]!;
    expect(room.peds.damage(bouncer, PED_HEALTH, room.tick)).toBe(true);
    const shot = room.peds.snapshot().find((p) => p.id === bouncer)!;
    expect(shot.health).toBe(0);
  });

  it('brings a killed person back at their mark a minute later, but not in front of a player', () => {
    const room = new Room(MAINLAND, { peds: 0 });
    const dancer = LUCERO_PEOPLE.findIndex((p) => p.role === 'dancer');
    const id = room.luceroCrowd.ids()[dancer]!;
    room.peds.damage(id, PED_HEALTH, room.tick);
    run(room, 3);
    expect(room.luceroCrowd.ids()[dancer]).toBe(0);
    run(room, 58 * SECOND);
    expect(room.luceroCrowd.ids()[dancer]).toBe(0);
    run(room, 4 * SECOND);
    const back = room.luceroCrowd.ids()[dancer]!;
    expect(back).not.toBe(0);
    const person = LUCERO_PEOPLE[dancer]!;
    expect(room.peds.peds.get(back)).toMatchObject({ x: person.x, z: person.z, health: PED_HEALTH });
  });

  it('waits to replace someone while a player stands near their mark', () => {
    const room = new Room(MAINLAND, { peds: 0 });
    const bouncer = LUCERO_PEOPLE[0]!;
    const body = room.addPlayer({ x: bouncer.x + 3, z: bouncer.z + 3, yaw: 0 });
    room.peds.damage(room.luceroCrowd.ids()[0]!, PED_HEALTH, room.tick);
    run(room, 70 * SECOND);
    expect(room.luceroCrowd.ids()[0]).toBe(0);
    const me = room.sim.players.get(body.id)!;
    room.sim.setPlayer(body.id, { ...me, x: bouncer.x + 60 });
    run(room, 2 * SECOND);
    expect(room.luceroCrowd.ids()[0]).not.toBe(0);
  });

  it('has everyone drop to the floor at a nearby shot, then get back to what they were doing', () => {
    const room = new Room(MAINLAND, { peds: 0 });
    const dancer = LUCERO_PEOPLE.findIndex((p) => p.role === 'dancer');
    const patron = LUCERO_PEOPLE.findIndex((p) => p.role === 'patron');
    const ids = room.luceroCrowd.ids();
    const at = LUCERO_PEOPLE[dancer]!;
    const act = (i: number) => room.peds.snapshot().find((p) => p.id === ids[i]!);
    expect(act(dancer)!.act).toBe(PartyAct.Pole);
    expect(act(patron)!.act).toBe(PartyAct.Sit);
    room.peds.alarm(at.x, at.z, 30, room.tick);
    run(room, 3);
    expect(act(dancer)).toMatchObject({ cower: true });
    expect(act(dancer)!.act).toBeUndefined();
    expect(act(patron)).toMatchObject({ cower: true });
    run(room, 25 * SECOND);
    expect(act(dancer)).toMatchObject({ cower: false, running: false });
    expect(act(dancer)!.act).toBe(PartyAct.Pole);
    expect(act(patron)!.act).toBe(PartyAct.Sit);
    expect(room.peds.peds.get(ids[dancer]!)).toMatchObject({ x: at.x, z: at.z });
  });

  it('stay on the floor for as long as the shooting goes on, not just the first few seconds', () => {
    const room = new Room(MAINLAND, { peds: 0 });
    const dancer = LUCERO_PEOPLE.findIndex((p) => p.role === 'dancer');
    const ids = room.luceroCrowd.ids();
    const at = LUCERO_PEOPLE[dancer]!;
    const cowering = () => room.peds.snapshot().find((p) => p.id === ids[dancer]!)!.cower;
    // A shot every 4 s for 40 s: they never stand for more than the couple of ticks between looks at them.
    let standing = 0;
    let longest = 0;
    for (let shot = 0; shot < 10; shot++) {
      room.peds.alarm(at.x, at.z, 30, room.tick);
      for (let t = 0; t < 4 * SECOND; t++) {
        room.step();
        standing = cowering() ? 0 : standing + 1;
        longest = Math.max(longest, standing);
      }
    }
    expect(longest).toBeLessThanOrEqual(3);
  });

  it('is sent to players near the club only', () => {
    expect(LuceroCrowd.sees(LUCERO.x, LUCERO.z + 40)).toBe(true);
    expect(LuceroCrowd.sees(LUCERO.x + 400, LUCERO.z)).toBe(false);
    const room = new Room(MAINLAND, { peds: 0 });
    expect(room.luceroCrowd.present()).toHaveLength(LUCERO_PEOPLE.length);
    for (const p of LUCERO_PEOPLE.filter((q) => q.role !== 'bouncer' && q.role !== 'valet' && q.role !== 'queue')) expect(inLucero(p.x, p.z)).toBe(true);
  });

  it('is not in a layout without the club', () => {
    const room = new Room({ ...MAINLAND, buildings: MAINLAND.buildings.filter((b) => b.id !== LUCERO.id) }, { peds: 0 });
    expect(room.luceroCrowd.ids()).toHaveLength(0);
  });
});
