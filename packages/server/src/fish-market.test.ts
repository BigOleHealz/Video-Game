import { beforeAll, describe, expect, it } from 'vitest';
import { CITY, FISH, FISH_BAG_COUNT, FISH_STALL_ZONE, fishNotice, fishValue, FishKind, FishSale, initPhysics, MAX_HEALTH, type BagFish, type FishMarketStateMessage } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const fish = (kind: FishKind, lengthCm: number, trophy = false, bounty = false): BagFish => ({ kind, lengthCm, trophy, bounty });
const snapper = fish(FishKind.Snapper, 45);
const marlin = fish(FishKind.Marlin, 300);

function setup() {
  const room = new Room(CITY);
  const id = room.addPlayer().id;
  const other = room.addPlayer().id;
  const sent: Map<number, FishMarketStateMessage[]> = new Map();
  const flush = () => room.fishMarket.flush(room.players.keys(), (to, m) => sent.set(to, [...(sent.get(to) ?? []), structuredClone(m)]));
  const stand = (x: number, z: number, pid = id) => room.sim.setPlayer(pid, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  const atStall = (pid = id) => stand((FISH_STALL_ZONE.x0 + FISH_STALL_ZONE.x1) / 2, (FISH_STALL_ZONE.z0 + FISH_STALL_ZONE.z1) / 2, pid);
  return { room, id, other, sent, flush, stand, atStall, last: (pid = id) => sent.get(pid)?.at(-1) };
}

describe('FishMarket', () => {
  it('posts a fishmonger behind the counter', () => {
    const { room } = setup();
    expect(room.fishMarket.present).toBe(true);
  });

  it('puts a landed fish in the bag and pays nothing until it is sold', () => {
    const { room, id, atStall } = setup();
    const cash = room.economy.cash(id);
    expect(room.fishMarket.canStore(id, snapper.kind, snapper.lengthCm)).toBe(true);
    room.fishMarket.store(id, snapper);
    expect(room.fishMarket.bag(id)).toEqual([snapper]);
    expect(room.economy.cash(id)).toBe(cash);
    atStall();
    room.fishMarket.sell(id, FishSale.All);
    expect(room.economy.cash(id) - cash).toBe(fishValue(snapper));
    expect(room.fishMarket.bag(id)).toEqual([]);
  });

  it('pays once: a second sale finds nothing to sell', () => {
    const { room, id, atStall, flush, last } = setup();
    room.fishMarket.store(id, snapper);
    atStall();
    room.fishMarket.sell(id, FishSale.All);
    const cash = room.economy.cash(id);
    room.fishMarket.sell(id, FishSale.All);
    expect(room.economy.cash(id)).toBe(cash);
    flush();
    expect(last()!.notice).toBe(fishNotice('Nothing to sell.'));
  });

  it('refuses a full bag and says why', () => {
    const { room, id, flush, last } = setup();
    for (let i = 0; i < FISH_BAG_COUNT; i++) room.fishMarket.store(id, snapper);
    expect(room.fishMarket.canStore(id, snapper.kind, snapper.lengthCm)).toBe(false);
    flush();
    expect(last()!.notice).toBe(fishNotice('Bag full. Sell your catch.'));
    room.fishMarket.store(id, snapper);
    expect(room.fishMarket.bag(id)).toHaveLength(FISH_BAG_COUNT);
  });

  it('carries a haul alone, and tells everyone who is hauling', () => {
    const { room, id, other, flush, last } = setup();
    room.fishMarket.store(id, snapper);
    expect(room.fishMarket.canStore(id, marlin.kind, marlin.lengthCm)).toBe(false);
    room.fishMarket.remove(other);
    const again = setup();
    expect(again.room.fishMarket.canStore(again.id, marlin.kind, marlin.lengthCm)).toBe(true);
    again.room.fishMarket.store(again.id, marlin);
    expect(again.room.fishMarket.canStore(again.id, snapper.kind, snapper.lengthCm)).toBe(false);
    again.flush();
    expect(again.last(again.other)!.haulers).toEqual([{ id: again.id, kind: marlin.kind, lengthCm: marlin.lengthCm }]);
    expect(again.last(again.id)!.bag).toEqual([marlin]);
    // Nothing changed: nothing goes out.
    again.sent.clear();
    again.flush();
    expect(again.sent.size).toBe(0);
    void flush;
    void last;
  });

  it('keeps trophies when asked and sells the rest', () => {
    const { room, id, atStall } = setup();
    const trophy = fish(FishKind.Grouper, 90, true);
    room.fishMarket.store(id, trophy);
    room.fishMarket.store(id, snapper);
    atStall();
    room.fishMarket.sell(id, FishSale.KeepTrophies);
    expect(room.fishMarket.bag(id)).toEqual([trophy]);
  });

  it('lowers the price of a species sold again and then lets it recover', () => {
    const { room, id, atStall } = setup();
    atStall();
    room.fishMarket.store(id, snapper);
    room.fishMarket.sell(id, FishSale.All);
    const first = room.economy.cash(id);
    room.fishMarket.store(id, snapper);
    room.fishMarket.sell(id, FishSale.All);
    expect(room.economy.cash(id) - first).toBeLessThan(fishValue(snapper));
    // Recovery runs inside the market's own step; call it directly rather than ticking the whole room 6000 times.
    for (let t = room.tick + 1; t <= room.tick + 30 * 200; t++) room.fishMarket.step(t);
    const before = room.economy.cash(id);
    room.fishMarket.store(id, snapper);
    room.fishMarket.sell(id, FishSale.All);
    expect(room.economy.cash(id) - before).toBe(fishValue(snapper));
  });

  it('refuses away from the stall, behind the counter, in a car and when dead', () => {
    const { room, id, stand, atStall } = setup();
    room.fishMarket.store(id, snapper);
    const cash = room.economy.cash(id);
    stand(0, 0);
    room.fishMarket.sell(id, FishSale.All);
    stand(88.3, -427.45);
    room.fishMarket.sell(id, FishSale.All);
    atStall();
    room.sim.players.get(id)!.vehicle = 7;
    room.fishMarket.sell(id, FishSale.All);
    expect(room.economy.cash(id)).toBe(cash);
    expect(room.fishMarket.bag(id)).toEqual([snapper]);
    room.sim.players.get(id)!.vehicle = 0;
    room.sim.players.get(id)!.health = 0;
    room.step();
    expect(room.fishMarket.bag(id)).toEqual([]);
  });

  it('drops the bag when the diver leaves and starts empty for the next', () => {
    const { room, id } = setup();
    room.fishMarket.store(id, snapper);
    room.removePlayer(id);
    expect(room.fishMarket.bag(id)).toEqual([]);
    expect(FISH.length).toBeGreaterThan(0);
  });
});
