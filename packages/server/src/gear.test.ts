import { beforeAll, describe, expect, it } from 'vitest';
import { BREATH, Buttons, CITY, GEAR, gearBit, SCOOTER_BATTERY, SCOOTER_SPEED, TICK_DT, GEAR_DESK, GEAR_INFO, GearActionCode, gearNotice, initPhysics, MAX_HEALTH, MoveMode, SWIM_REST_Y, type GearStateMessage, type InputCommand } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const SCUBA = 0;

function setup(cash: number) {
  // The street armory: nobody is handed a jetpack, so the masks hold only what's bought here.
  const room = new Room(CITY, { armory: 'street' });
  const id = room.addPlayer().id;
  room.economy.give(id, cash, 'test');
  const sent: GearStateMessage[] = [];
  const flush = () => room.gear.flush(room.players.keys(), (to, m) => to === id && sent.push(structuredClone(m)));
  const at = (x: number, z: number) => room.sim.setPlayer(id, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  return { room, id, sent, flush, at };
}

describe('Gear', () => {
  it('puts a saved scuba set on automatically for a returning owner (no switch needed on a phone)', () => {
    const { room, id, sent, flush } = setup(0);
    room.gear.restore(id, 'scuba');
    flush();
    expect(sent.at(-1)).toMatchObject({ owned: 1, worn: 1 });
  });

  it('sells a scuba set at the dive desk, once, and puts it on', () => {
    const { room, id, sent, flush, at } = setup(1000);
    flush();
    expect(sent.at(-1)).toMatchObject({ owned: 0, worn: 0 });
    at(GEAR_DESK.x - 20, GEAR_DESK.z);
    room.gear.action(id, GearActionCode.Buy, SCUBA);
    flush();
    expect(sent.at(-1)).toMatchObject({ owned: 0, notice: gearNotice('Walk up to the dive desk.') });
    at(GEAR_DESK.x, GEAR_DESK.z + 1);
    room.gear.action(id, GearActionCode.Buy, SCUBA);
    flush();
    expect(sent.at(-1)).toMatchObject({ owned: 1, worn: 1, notice: gearNotice('Bought it. It goes on when you enter the water.') });
    expect(room.economy.cash(id)).toBe(1000 - GEAR_INFO.scuba.price);
    // On land it's stowed; it only goes on in the water.
    expect(room.sim.players.get(id)!.scuba).toBeUndefined();
    room.gear.action(id, GearActionCode.Buy, SCUBA);
    flush();
    expect(sent.at(-1)?.notice).toBe(gearNotice('You already own that.'));
    expect(room.economy.cash(id)).toBe(1000 - GEAR_INFO.scuba.price);
  });

  it('needs the cash, and takes nothing without it', () => {
    const { room, id, sent, flush, at } = setup(GEAR_INFO.scuba.price - 1);
    at(GEAR_DESK.x, GEAR_DESK.z);
    room.gear.action(id, GearActionCode.Buy, SCUBA);
    flush();
    expect(sent.at(-1)).toMatchObject({ owned: 0, notice: gearNotice('You need more cash for that.') });
    expect(room.economy.cash(id)).toBe(GEAR_INFO.scuba.price - 1);
  });

  it('takes it off and puts it back on only if owned, and ignores junk', () => {
    const { room, id, sent, flush, at } = setup(1000);
    at(GEAR_DESK.x, GEAR_DESK.z);
    room.gear.action(id, GearActionCode.Wear, SCUBA);
    room.gear.action(id, 9, SCUBA);
    room.gear.action(id, GearActionCode.Wear, 7);
    flush();
    expect(sent.at(-1)).toMatchObject({ owned: 0, worn: 0, notice: gearNotice('You don’t own that.') });
    room.gear.action(id, GearActionCode.Buy, SCUBA);
    room.gear.action(id, GearActionCode.TakeOff, SCUBA);
    expect(room.sim.players.get(id)!.scuba).toBeUndefined();
    room.gear.action(id, GearActionCode.Wear, SCUBA);
    flush();
    expect(sent.at(-1)).toMatchObject({ owned: 1, worn: 1, notice: gearNotice('Scuba on. It goes on in the water.') });
    // Worn but on land: stowed, so the snapshot carries no scuba bit.
    at(GEAR_DESK.x, GEAR_DESK.z);
    room.step();
    expect(room.snapshotPlayers().find((p) => p.id === id)?.scuba).toBeFalsy();
  });

  it('puts the set on in the water and stows it again on land, through a death and respawn', () => {
    const { room, id, at } = setup(1000);
    at(GEAR_DESK.x, GEAR_DESK.z);
    room.gear.action(id, GearActionCode.Buy, SCUBA);
    const scuba = () => room.snapshotPlayers().find((p) => p.id === id)?.scuba;
    room.sim.setPlayer(id, { x: 110, y: SWIM_REST_Y, z: -443, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Swim });
    room.step();
    expect(scuba()).toBe(true);
    // Out on the quay: off by itself.
    at(GEAR_DESK.x, GEAR_DESK.z);
    room.step();
    expect(scuba()).toBeFalsy();
    // Dead in the water: nothing worn. A fresh life on land has it stowed, and it goes on again when they swim.
    room.sim.setPlayer(id, { x: 110, y: SWIM_REST_Y, z: -443, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 0, mode: MoveMode.Swim });
    room.step();
    expect(scuba()).toBeFalsy();
    at(GEAR_DESK.x, GEAR_DESK.z);
    room.step();
    expect(scuba()).toBeFalsy();
    room.sim.setPlayer(id, { x: 110, y: SWIM_REST_Y, z: -443, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Swim });
    room.step();
    expect(scuba()).toBe(true);
  });

  it('lets a diver on scuba stay down far longer than a breath', () => {
    const { room, id, at } = setup(1000);
    at(GEAR_DESK.x, GEAR_DESK.z);
    room.gear.action(id, GearActionCode.Buy, SCUBA);
    room.sim.setPlayer(id, { x: 110, y: SWIM_REST_Y - 1.5, z: -443, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Swim });
    let seq = 0;
    for (let i = 0; i < (BREATH + 10) * 30; i++) {
      room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Dive } satisfies InputCommand]);
      room.step();
    }
    const p = room.sim.players.get(id)!;
    expect(p.surfacing).toBeUndefined();
    expect(SWIM_REST_Y - p.y).toBeGreaterThan(1);
  });

  it('sells the diver scooter at the same desk as the scuba set, brings it out in the water and stows it on land', () => {
    const { room, id, sent, flush, at } = setup(1000);
    const SCOOTER = GEAR.indexOf('scooter');
    at(GEAR_DESK.x, GEAR_DESK.z + 1);
    room.gear.action(id, GearActionCode.Buy, SCOOTER);
    flush();
    expect(sent.at(-1)).toMatchObject({ owned: gearBit('scooter'), worn: gearBit('scooter'), notice: gearNotice('Bought it. Push forward in the water to ride it.') });
    expect(room.economy.cash(id)).toBe(1000 - GEAR_INFO.scooter.price);
    room.gear.step();
    expect(room.sim.players.get(id)!.scooter).toBeUndefined();
    // In the water it's out, and the snapshot says so.
    room.sim.setPlayer(id, { x: 110, y: SWIM_REST_Y - 3, z: -443, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Swim });
    room.gear.step();
    expect(room.sim.players.get(id)!.scooter).toBe(true);
    expect(room.snapshotPlayers().find((p) => p.id === id)?.scooter).toBe(true);
    // Switched off, it stows even in the water.
    room.gear.action(id, GearActionCode.TakeOff, SCOOTER);
    room.gear.step();
    expect(room.sim.players.get(id)!.scooter).toBeUndefined();
    flush();
    expect(sent.at(-1)?.notice).toBe(gearNotice('Scooter off. Stowed in your kit.'));
    // Buying the scuba set there too still works.
    at(GEAR_DESK.x, GEAR_DESK.z + 1);
    room.gear.action(id, GearActionCode.Buy, SCUBA);
    flush();
    expect(sent.at(-1)?.owned).toBe(gearBit('scooter') | gearBit('scuba'));
  });

  it('pulls a scooter rider through the room at the scooter\'s speed', () => {
    const { room, id } = setup(1000);
    room.gear.restore(id, 'scooter');
    room.sim.setPlayer(id, { x: 150, y: SWIM_REST_Y - 6, z: -640, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Swim, scuba: true });
    room.gear.step();
    const forward: InputCommand = { seq: 0, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 };
    for (let i = 1; i <= 90; i++) room.sim.applyInput(id, { ...forward, seq: i }, TICK_DT);
    const p = room.sim.players.get(id)!;
    expect(Math.hypot(p.vx, p.vz)).toBeGreaterThan(SCOOTER_SPEED * 0.9);
    expect(room.snapshotPlayers().find((s) => s.id === id)).toMatchObject({ scooter: true, motor: true, battery: SCOOTER_BATTERY - 90 });
  });
});
