import { beforeAll, describe, expect, it } from 'vitest';
import { GOODS, initPhysics, PED_HEALTH, KEEPER_RETURN_SECONDS, MarketActionCode as Action, MAX_HEALTH, notice, RESTOCK_SECONDS, STALLS, VEHICLE_HEALTH, type MarketStateMessage } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const S = 30;
const SNACK = GOODS.indexOf('snack');
const WRAP = GOODS.indexOf('wrap');
const TAPE = GOODS.indexOf('tape');

function setup(cash = 100) {
  const room = new Room(undefined, { startingCash: cash });
  const join = () => room.addPlayer().id;
  const put = (id: number, x: number, z: number) => {
    Object.assign(room.sim.players.get(id)!, { x, y: 0, z, vx: 0, vz: 0 });
    room.sim.physics.placeCharacter(id, x, 0, z);
  };
  /** In front of counter `i`, where its customers stand. */
  const atStall = (id: number, i: number) => {
    const s = STALLS[i]!;
    put(id, s.x, s.z + s.side * 0.85);
  };
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) room.step();
  };
  const act = (id: number, action: number, stall: number, item: number) => room.market.action(id, action, stall, item);
  const reply = (id: number) => room.market.stateFor(id).you.notice;
  return { room, join, put, atStall, run, act, reply };
}

describe('Market', () => {
  it('posts a shopkeeper behind every counter, who stays put', () => {
    const { room, run } = setup();
    for (const [i, s] of STALLS.entries()) {
      const keeper = room.peds.peds.get(room.market.keeper(i))!;
      expect(keeper).toMatchObject({ x: s.keeper.x, z: s.keeper.z, health: PED_HEALTH });
    }
    run(5 * S);
    for (const [i, s] of STALLS.entries()) expect(room.peds.peds.get(room.market.keeper(i))).toMatchObject({ x: s.keeper.x, z: s.keeper.z });
  });

  it('sells at the counter for cash, out of the counter’s stock', () => {
    const { room, join, atStall, act, reply } = setup(30);
    const a = join();
    atStall(a, 2);
    act(a, Action.Buy, 2, WRAP);
    expect(reply(a)).toBe(notice('Bought it.'));
    expect(room.economy.cash(a)).toBe(10);
    expect(room.market.items(a).wrap).toBe(1);
    expect(room.market.stall(2)!.stock.wrap).toBe(2);
    act(a, Action.Buy, 2, WRAP);
    expect(reply(a)).toBe(notice('You need more cash for that.'));
    expect(room.economy.cash(a)).toBe(10);
    act(a, Action.Buy, 2, TAPE);
    expect(reply(a)).toBe(notice('Sold out.'));
  });

  it('only serves you at the counter you stand at, on foot', () => {
    const { room, join, put, atStall, act, reply } = setup();
    const a = join();
    put(a, 0, -100);
    act(a, Action.Buy, 0, TAPE);
    expect(reply(a)).toBe(notice('Walk up to a counter.'));
    atStall(a, 2);
    act(a, Action.Buy, 0, TAPE);
    expect(reply(a)).toBe(notice('Walk up to a counter.'));
    expect(room.economy.cash(a)).toBe(100);
  });

  it('heals with a snack or a wrap, but not past full', () => {
    const { room, join, atStall, act, reply } = setup();
    const a = join();
    atStall(a, 2);
    act(a, Action.Buy, 2, SNACK);
    act(a, Action.Use, 0, SNACK);
    expect(reply(a)).toBe(notice('You already have full health.'));
    expect(room.market.items(a).snack).toBe(1);
    room.sim.players.get(a)!.health = 50;
    act(a, Action.Use, 0, SNACK);
    expect(reply(a)).toBe(notice('Used it.'));
    expect(room.sim.players.get(a)!.health).toBe(68);
    expect(room.market.items(a).snack).toBe(0);
    act(a, Action.Use, 0, SNACK);
    expect(reply(a)).toBe(notice('You do not have that.'));
    room.sim.players.get(a)!.health = 90;
    act(a, Action.Buy, 2, WRAP);
    act(a, Action.Use, 0, WRAP);
    expect(room.sim.players.get(a)!.health).toBe(MAX_HEALTH);
  });

  it('repairs a damaged, empty car beside you with a repair kit', () => {
    const { room, join, put, atStall, act, reply } = setup(200);
    const a = join();
    atStall(a, 0);
    act(a, Action.Buy, 0, TAPE);
    const car = [...room.sim.vehicles.values()][0]!;
    put(a, car.x + 3, car.z);
    act(a, Action.Use, 0, TAPE);
    expect(reply(a)).toBe(notice('Stand beside a damaged, empty car.'));
    car.health = 100;
    act(a, Action.Use, 0, TAPE);
    expect(reply(a)).toBe(notice('Used it.'));
    expect(car.health).toBe(160);
    expect(room.market.items(a).tape).toBe(0);
    // Never past new, and not on a car someone is driving.
    atStall(a, 0);
    act(a, Action.Buy, 0, TAPE);
    act(a, Action.Buy, 0, TAPE);
    put(a, car.x + 3, car.z);
    car.health = VEHICLE_HEALTH - 10;
    act(a, Action.Use, 0, TAPE);
    expect(car.health).toBe(VEHICLE_HEALTH);
    car.health = 100;
    car.driver = 99;
    act(a, Action.Use, 0, TAPE);
    expect(reply(a)).toBe(notice('Stand beside a damaged, empty car.'));
    expect(car.health).toBe(100);
  });

  it('leaves an unattended counter when its keeper is killed: free to take, until a new keeper comes back with fresh stock', () => {
    const { room, join, atStall, run, act, reply } = setup(0);
    const a = join();
    atStall(a, 0);
    act(a, Action.Take, 0, TAPE);
    expect(reply(a)).toBe(notice('The shopkeeper is serving customers.'));
    room.peds.damage(room.market.keeper(0), 1000, room.tick);
    run(1);
    expect(room.market.stall(0)!.down).toBe(true);
    act(a, Action.Buy, 0, TAPE);
    expect(reply(a)).toBe(notice('The counter is unattended.'));
    act(a, Action.Take, 0, TAPE);
    expect(room.market.items(a).tape).toBe(1);
    act(a, Action.TakeAll, 0, 0);
    expect(reply(a)).toBe(notice('Collected the remaining stock.'));
    expect(room.market.items(a)).toEqual({ snack: 0, wrap: 2, tape: 3 });
    act(a, Action.TakeAll, 0, 0);
    expect(reply(a)).toBe(notice('Sold out.'));
    const dead = room.market.keeper(0);
    run(KEEPER_RETURN_SECONDS * S);
    expect(room.market.stall(0)).toEqual({ down: false, stock: STALLS[0]!.stock });
    expect(room.market.keeper(0)).not.toBe(dead);
    expect(room.peds.isAlive(room.market.keeper(0))).toBe(true);
  });

  it('restocks every counter every four minutes', () => {
    const { room, join, atStall, run, act } = setup();
    const a = join();
    atStall(a, 1);
    act(a, Action.Buy, 1, SNACK);
    act(a, Action.Buy, 1, SNACK);
    expect(room.market.stall(1)!.stock.snack).toBe(0);
    run(RESTOCK_SECONDS * S);
    expect(room.market.stall(1)!.stock.snack).toBe(2);
  });

  it('drops your goods with your cash when you die, for whoever picks the bag up', () => {
    const { room, join, atStall, run, act, put } = setup();
    const a = join();
    const b = join();
    atStall(a, 2);
    act(a, Action.Buy, 2, SNACK);
    act(a, Action.Buy, 2, WRAP);
    const p = room.sim.players.get(a)!;
    put(b, p.x + 6, p.z);
    room.combat.hurt(a, 1000, room.tick);
    expect(room.market.items(a)).toEqual({ snack: 0, wrap: 0, tape: 0 });
    const bag = room.economy.drops.at(-1)!;
    put(b, bag.x, bag.z);
    run(2);
    expect(room.market.items(b)).toMatchObject({ snack: 1, wrap: 1 });
    expect(room.economy.cash(b)).toBe(100 + 72);
  });

  it('sends the counters to everyone when one changes, and your own part only to you', () => {
    const { room, join, atStall, act } = setup();
    const a = join();
    const b = join();
    const sent: [number, MarketStateMessage][] = [];
    const flush = () => {
      sent.length = 0;
      room.market.flush(room.players.keys(), (id, m) => sent.push([id, m]));
    };
    flush();
    expect(sent.map(([id]) => id).sort()).toEqual([a, b]);
    flush();
    expect(sent).toEqual([]);
    atStall(a, 2);
    act(a, Action.Buy, 2, SNACK);
    flush();
    expect(sent.map(([id]) => id).sort()).toEqual([a, b]);
    expect(sent.find(([id]) => id === b)![1].stalls[2]!.stock.snack).toBe(5);
    expect(sent.find(([id]) => id === a)![1].you.items.snack).toBe(1);
    act(a, Action.Use, 0, SNACK);
    flush();
    expect(sent.map(([id]) => id)).toEqual([a]);
  });
});
