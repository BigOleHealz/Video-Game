import { beforeAll, describe, expect, it } from 'vitest';
import {
  DROP_LIFETIME_TICKS,
  DROP_VIEW_RADIUS,
  initPhysics,
  MAINLAND,
  MAX_DROPS,
  MAX_DROPS_PER_SNAPSHOT,
  MAX_HEALTH,
  NPC_CASH_MIN,
  NPC_CASH_SPREAD,
  STARTING_CASH,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const place = (room: Room, id: number, x: number, z: number, vehicle = 0) =>
  room.sim.setPlayer(id, { ...room.state(id)!, x, y: 0, z, vx: 0, vz: 0, vehicle });

describe('economy', () => {
  it('pay takes only what you have, give adds whole dollars, and both are in the ledger', () => {
    const room = new Room(MAINLAND);
    const a = room.addPlayer();
    const e = room.economy;
    expect(e.cash(a.id)).toBe(0);
    expect(e.pay(a.id, 5, 'bet')).toBe(false);
    e.give(a.id, 100, 'win');
    e.give(a.id, 2.5, 'bad');
    e.give(a.id, -4, 'bad');
    expect(e.cash(a.id)).toBe(100);
    expect(e.pay(a.id, 40, 'bet')).toBe(true);
    expect(e.pay(a.id, 0.5, 'bad')).toBe(false);
    expect(e.cash(a.id)).toBe(60);
    expect(e.ledger.slice(-2)).toEqual([
      { id: a.id, amount: 100, reason: 'win' },
      { id: a.id, amount: -40, reason: 'bet' },
    ]);
  });

  it('a wallet starts at $0 unless the room gives a stake, and the casino charges and pays through it', () => {
    expect(STARTING_CASH).toBe(0);
    const room = new Room(MAINLAND, { startingCash: 500 });
    expect(room.wallet).toBe(room.economy);
    expect(room.economy.cash(room.addPlayer().id)).toBe(500);
  });

  it('a player who dies drops all their cash, and another player on foot picks it up', () => {
    const room = new Room(MAINLAND);
    const a = room.addPlayer();
    const b = room.addPlayer();
    room.economy.give(a.id, 250, 'test');
    const carried = STARTING_CASH + 250;
    place(room, b.id, 30, 30);
    room.combat.hurt(a.id, MAX_HEALTH, room.tick, b.id);
    expect(room.economy.cash(a.id)).toBe(0);
    expect(room.economy.drops).toHaveLength(1);
    const bag = room.economy.drops[0]!;
    expect(bag.cash).toBe(carried);
    // The bag shows to the killer's client once they're near, not from across the map.
    expect(room.dropsFor(b.id)).toHaveLength(Math.hypot(bag.x - 30, bag.z - 30) < DROP_VIEW_RADIUS ? 1 : 0);
    place(room, b.id, bag.x + 0.5, bag.z);
    room.step();
    expect(room.economy.cash(b.id)).toBe(STARTING_CASH + carried);
    expect(room.economy.drops).toHaveLength(0);
    expect(room.snapshotPlayers().find((p) => p.id === b.id)!.cash).toBe(STARTING_CASH + carried);
  });

  it('no pickup from inside a car', () => {
    const room = new Room(MAINLAND);
    const a = room.addPlayer();
    room.economy.drop(10, 0, 10, 50, room.tick);
    place(room, a.id, 10, 10, 1);
    room.economy.step(room.tick);
    expect(room.economy.cash(a.id)).toBe(STARTING_CASH);
    place(room, a.id, 10, 10);
    room.economy.step(room.tick);
    expect(room.economy.cash(a.id)).toBe(STARTING_CASH + 50);
  });

  it('a killed pedestrian drops a little cash', () => {
    const room = new Room(MAINLAND);
    const a = room.addPlayer();
    for (let i = 0; i < 5; i++) {
      const ped = room.peds.spawn(room.peds.nodes[i * 7]!.id, true);
      room.combat.hurt(ped, 999, room.tick, a.id);
    }
    expect(room.economy.drops).toHaveLength(5);
    for (const d of room.economy.drops) {
      expect(d.cash).toBeGreaterThanOrEqual(NPC_CASH_MIN);
      expect(d.cash).toBeLessThanOrEqual(NPC_CASH_MIN + NPC_CASH_SPREAD);
    }
  });

  it('a bag lies three minutes, and the oldest goes past the cap', () => {
    const room = new Room(MAINLAND);
    const e = room.economy;
    e.drop(500, 0, 500, 10, 0);
    e.step(DROP_LIFETIME_TICKS - 1);
    expect(e.drops).toHaveLength(1);
    e.step(DROP_LIFETIME_TICKS);
    expect(e.drops).toHaveLength(0);
    for (let i = 0; i < MAX_DROPS + 5; i++) e.drop(500, 0, 500 + i, i + 1, 0);
    expect(e.drops).toHaveLength(MAX_DROPS);
    expect(e.drops[0]!.cash).toBe(6);
  });

  it('each client gets the nearest bags within view, capped', () => {
    const room = new Room(MAINLAND);
    const e = room.economy;
    for (let i = 0; i < MAX_DROPS_PER_SNAPSHOT + 10; i++) e.drop(i, 0, 0, 1, 0);
    e.drop(DROP_VIEW_RADIUS + 5, 0, 0, 1, 0);
    const near = e.near(0, 0);
    expect(near).toHaveLength(MAX_DROPS_PER_SNAPSHOT);
    expect(near[0]!.x).toBe(0);
    expect(near.every((d) => d.x < MAX_DROPS_PER_SNAPSHOT)).toBe(true);
    expect(near[0]).not.toHaveProperty('cash');
  });
});
