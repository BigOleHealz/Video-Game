import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, HEAT_POINTS, initPhysics, MAINLAND, MAX_HEALTH, PED_HEALTH, TICK_DT, Weapon } from '@game/shared';
import { Room } from './room';
import { HOLDUP_TICKS, TILL_MIN, TILL_REFILL_TICKS, TILL_SPREAD } from './shop-clerks';

beforeAll(() => initPhysics());

const SECOND = Math.round(1 / TICK_DT);

function setup(mode?: 'zombies', police = true) {
  const room = new Room(MAINLAND, { peds: 0, police, cruisers: false, ...(mode ? { mode } : {}) });
  const i = room.clerks.spots().findIndex((s) => s.building === 'cafe');
  const spot = room.clerks.spots()[i]!;
  const p = room.addPlayer();
  room.sim.setPlayer(p.id, { x: spot.x - Math.sin(spot.yaw) * 2, y: 0, z: spot.z - Math.cos(spot.yaw) * 2, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.combat.arms.get(p.id)!.weapon = Weapon.Sidearm;
  let seq = 0;
  const hold = (buttons: number, ticks: number) => {
    for (let t = 0; t < ticks; t++) {
      room.receiveInputs(p.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, buttons }]);
      room.step();
    }
  };
  const move = (dx: number) => room.sim.setPlayer(p.id, { ...room.sim.players.get(p.id)!, x: spot.x + dx, z: spot.z });
  return { room, i, spot, id: p.id, hold, move };
}

describe('shop clerks', () => {
  it('stand behind their counters as pedestrians', () => {
    const { room } = setup();
    const ids = room.clerks.ids();
    expect(ids.length).toBeGreaterThanOrEqual(3);
    room.clerks.spots().forEach((s, k) => expect(room.peds.peds.get(ids[k]!)).toMatchObject({ x: s.x, z: s.z, health: PED_HEALTH }));
  });

  it('hand over the till to a player who holds them up at gunpoint, which is a robbery', () => {
    const { room, id, hold } = setup();
    expect(room.economy.cash(id)).toBe(0);
    hold(Buttons.Aim, HOLDUP_TICKS + 2);
    const cash = room.economy.cash(id);
    expect(cash).toBeGreaterThanOrEqual(TILL_MIN);
    expect(cash).toBeLessThanOrEqual(TILL_MIN + TILL_SPREAD);
    expect(room.police.heat(id)).toBe(HEAT_POINTS.robbery);
  });

  it('have an empty till for a few minutes after a robbery', () => {
    // Without the police, who would come for the robber in that time.
    const { room, id, hold } = setup(undefined, false);
    hold(Buttons.Aim, HOLDUP_TICKS + 2);
    const cash = room.economy.cash(id);
    expect(cash).toBeGreaterThan(0);
    hold(Buttons.Aim, HOLDUP_TICKS + 2);
    expect(room.economy.cash(id)).toBe(cash);
    for (let t = 0; t < TILL_REFILL_TICKS; t++) room.step();
    hold(Buttons.Aim, HOLDUP_TICKS + 2);
    expect(room.economy.cash(id)).toBeGreaterThan(cash);
  });

  it('keep the money when the robber runs off before the till is open', () => {
    const { room, id, hold, move } = setup();
    hold(Buttons.Aim, 2);
    move(30);
    hold(0, HOLDUP_TICKS + 2);
    expect(room.economy.cash(id)).toBe(0);
  });

  it('ignore a bat, and in Zombie Survival a gun', () => {
    const bat = setup();
    bat.room.combat.arms.get(bat.id)!.weapon = Weapon.Bat;
    bat.hold(Buttons.Aim, HOLDUP_TICKS + 2);
    expect(bat.room.economy.cash(bat.id)).toBe(0);
    const zombies = setup('zombies');
    zombies.hold(Buttons.Aim, HOLDUP_TICKS + 2);
    expect(zombies.room.economy.cash(zombies.id)).toBe(0);
  });

  it('are replaced a minute after being killed, once nobody is near', () => {
    const { room, i, spot, move } = setup();
    move(60);
    room.peds.damage(room.clerks.ids()[i]!, PED_HEALTH, room.tick);
    for (let t = 0; t < 3; t++) room.step();
    expect(room.clerks.ids()[i]).toBe(0);
    for (let t = 0; t < 62 * SECOND; t++) room.step();
    const back = room.clerks.ids()[i]!;
    expect(back).not.toBe(0);
    expect(room.peds.peds.get(back)).toMatchObject({ x: spot.x, z: spot.z, health: PED_HEALTH });
  });
});
