import { describe, expect, it } from 'vitest';
import { bagFishKg, bagHauling, bagKg, bagRefusal, DEMAND_FLOOR, DEMAND_STEP, FISH_BAG_COUNT, FISH_BAG_KG, FISH_NOTICES, fishStallAt, fishStallStatics, fishValue, isHaul, priceSale, FISH_STALL, FISHMONGER, type BagFish } from './fish-market';
import { FISH, FishKind, TROPHY_SCALE } from './spearfish';
import { initPhysics, PhysicsWorld } from './physics';
import { CITY_WITH_BASE } from './world/military';

const fish = (kind: FishKind, lengthCm: number, trophy = false, bounty = false): BagFish => ({ kind, lengthCm, trophy, bounty });
const typical = (kind: FishKind): BagFish => fish(kind, Math.round(FISH[kind]!.length * 100 * 0.96));

describe('fish prices', () => {
  it('pay more for a longer fish and more for a trophy and a bounty', () => {
    for (const [kind] of FISH.entries()) {
      const k = kind as FishKind;
      const [lo, hi] = FISH[k]!.sizeCm;
      expect(fishValue(fish(k, hi))).toBeGreaterThan(fishValue(fish(k, lo)));
      const base = fishValue(typical(k));
      expect(fishValue({ ...typical(k), trophy: true })).toBeGreaterThan(base);
      expect(fishValue({ ...typical(k), bounty: true })).toBeGreaterThan(base);
    }
  });

  it('keep the prizes the prizes and the market in line with the other money', () => {
    const yellowfin = fishValue(typical(FishKind.YellowfinTuna));
    const marlin = fishValue(typical(FishKind.Marlin));
    const bluefin = fishValue(typical(FishKind.BluefinTuna));
    expect(yellowfin).toBeGreaterThan(100);
    expect(yellowfin).toBeLessThan(250);
    expect(marlin).toBeGreaterThan(700);
    expect(marlin).toBeLessThan(1500);
    // A marlin and a bluefin outrank every other species by a wide margin.
    const rest = Math.max(...FISH.map((_, i) => (i === FishKind.Marlin || i === FishKind.BluefinTuna ? 0 : fishValue(typical(i as FishKind)))));
    expect(Math.min(marlin, bluefin)).toBeGreaterThan(rest * 2);
    expect(marlin).toBeGreaterThan(bluefin * 0.5);
  });

  it('a trophy is worth half again and a bounty double, with demand scaling the lot', () => {
    const f = typical(FishKind.Grouper);
    expect(fishValue({ ...f, trophy: true })).toBeCloseTo(fishValue(f) * 1.5, -1);
    expect(fishValue({ ...f, bounty: true })).toBeCloseTo(fishValue(f) * 2, -1);
    expect(fishValue(f, 0.5)).toBeCloseTo(fishValue(f) / 2, -1);
  });
});

describe('the catch bag', () => {
  it('takes fish until the count or the weight is full', () => {
    const bag: BagFish[] = [];
    for (let i = 0; i < FISH_BAG_COUNT; i++) {
      expect(bagRefusal(bag, typical(FishKind.Snapper))).toBeNull();
      bag.push(typical(FishKind.Snapper));
    }
    expect(bagRefusal(bag, typical(FishKind.Snapper))).toBe('full');
    const heavy: BagFish[] = [typical(FishKind.YellowfinTuna)];
    expect(bagKg(heavy)).toBeLessThan(FISH_BAG_KG);
    expect(bagRefusal(heavy, typical(FishKind.YellowfinTuna))).toBe('full');
  });

  it('a fish heavier than the bag is a haul: it needs an empty bag and nothing fits beside it', () => {
    const marlin = typical(FishKind.Marlin);
    expect(bagFishKg(marlin)).toBeGreaterThan(FISH_BAG_KG);
    expect(isHaul(marlin)).toBe(true);
    expect(bagRefusal([], marlin)).toBeNull();
    expect(bagRefusal([typical(FishKind.Snapper)], marlin)).toBe('heavy');
    expect(bagRefusal([marlin], typical(FishKind.Snapper))).toBe('heavy');
    expect(bagHauling([marlin])).toBe(true);
    expect(bagHauling([typical(FishKind.Snapper)])).toBe(false);
  });

  it('a record-sized tuna is a haul too, and a trophy marlin is the biggest prize', () => {
    expect(TROPHY_SCALE).toBeGreaterThan(1);
    expect(isHaul(fish(FishKind.BluefinTuna, 160))).toBe(true);
    expect(fishValue(fish(FishKind.Marlin, 330, true))).toBeGreaterThan(fishValue(typical(FishKind.Marlin)));
  });
});

describe('selling a bag', () => {
  it('sells each fish at the demand its species has, and drops it for the next of that species', () => {
    const bag = [typical(FishKind.Snapper), typical(FishKind.Snapper), typical(FishKind.Grouper)];
    const sale = priceSale(bag, FISH.map(() => 1), false);
    expect(sale.sold[0]!.price).toBe(fishValue(bag[0]!));
    expect(sale.sold[1]!.price).toBe(fishValue(bag[1]!, DEMAND_STEP));
    expect(sale.sold[2]!.price).toBe(fishValue(bag[2]!));
    expect(sale.total).toBe(sale.sold.reduce((n, s) => n + s.price, 0));
    expect(sale.demand[FishKind.Snapper]).toBeCloseTo(DEMAND_STEP ** 2);
    expect(sale.demand[FishKind.Grouper]).toBeCloseTo(DEMAND_STEP);
  });

  it('never drops the price below the floor', () => {
    const bag = Array.from({ length: FISH_BAG_COUNT }, () => typical(FishKind.Coral));
    const sale = priceSale(bag, FISH.map(() => 0.52), false);
    expect(sale.demand[FishKind.Coral]).toBe(DEMAND_FLOOR);
  });

  it('keep trophies leaves them in the bag', () => {
    const bag = [typical(FishKind.Grouper), { ...typical(FishKind.Grouper), trophy: true }];
    const sale = priceSale(bag, FISH.map(() => 1), true);
    expect(sale.sold).toHaveLength(1);
    expect(sale.kept).toEqual([bag[1]]);
  });
});

describe('the stall', () => {
  it('has a counter that is solid and a service zone in front of it', () => {
    const [counter] = fishStallStatics();
    expect(counter!.hy * 2).toBeCloseTo(FISH_STALL.counterTop);
    expect(fishStallAt((FISH_STALL.west + FISH_STALL.east) / 2, -425.5)).toBe(true);
    // Behind the counter is not the customer's side.
    expect(fishStallAt(FISHMONGER.x, FISHMONGER.z)).toBe(false);
    expect(fishStallAt(0, 0)).toBe(false);
  });

  it('has a solid back wall the full height of the stall, so the camera stops at it (#962)', async () => {
    const wall = fishStallStatics()[3]!;
    expect(wall.y + wall.hy).toBeGreaterThan(3);
    expect(wall.z - wall.hz).toBeCloseTo(FISH_STALL.edge);
    await initPhysics();
    const physics = new PhysicsWorld(CITY_WITH_BASE);
    // From the angler's shoulder at the jetty spot, facing south, back to where the camera wants to sit (5 m north,
    // over the water behind the stall): the sweep stops at the wall.
    const n = Math.hypot(0.2, 1);
    const reach = physics.sphereCast(89.3, 1.5, -425.8, 0, 0.2 / n, -1 / n, 5, 0.16, true);
    expect(reach).toBeLessThan(2.3);
    physics.dispose();
  });

  it('notices are all distinct', () => {
    expect(new Set(FISH_NOTICES).size).toBe(FISH_NOTICES.length);
  });
});
