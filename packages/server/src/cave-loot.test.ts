import { beforeAll, describe, expect, it } from 'vitest';
import { CAVE_LOOT_REFRESH_TICKS, CAVE_NODES, CITY, createRng, initPhysics, MoveMode, Simulation, STASH_SPOT, SWIM_DRAFT, TREASURE_VALUES, TreasureKind, sunbreakCache, sunbreakFinds, sunbreakLayout } from '@game/shared';
import { CaveLoot } from './cave-loot';

beforeAll(async () => {
  await initPhysics();
});

describe('Blackwater Caves loot', () => {
  function setup() {
    const sim = new Simulation(CITY);
    const paid: { id: number; amount: number }[] = [];
    const guns: number[] = [];
    const loot = new CaveLoot(sim, createRng(3), { give: (id, amount) => paid.push({ id, amount }), giveWeapon: (_id, w) => (guns.push(w), true) });
    return { sim, loot, paid, guns };
  }

  it('pays the stash and a gun to each diver who reaches it, once per refresh, and shows it only to those yet to take it', () => {
    const { sim, loot, paid, guns } = setup();
    const stash = loot.near(1, STASH_SPOT.x, CAVE_NODES.stash.y, STASH_SPOT.z, 0).find((t) => t.kind === TreasureKind.CaveStash)!;
    expect(stash).toBeDefined();
    sim.setPlayer(1, { x: stash.x, y: stash.y - SWIM_DRAFT + 0.5, z: stash.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, mode: MoveMode.Swim });
    sim.setPlayer(2, { x: CAVE_NODES.a3.x, y: CAVE_NODES.a3.y, z: CAVE_NODES.a3.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, mode: MoveMode.Swim });
    loot.step(10);
    loot.step(11);
    expect(paid).toEqual([{ id: 1, amount: TREASURE_VALUES[TreasureKind.CaveStash] }]);
    expect(guns).toHaveLength(1);
    expect(loot.near(1, stash.x, stash.y + 1, stash.z, 12).some((t) => t.kind === TreasureKind.CaveStash)).toBe(false);
    expect(loot.near(2, stash.x, stash.y + 1, stash.z, 12).some((t) => t.kind === TreasureKind.CaveStash)).toBe(true);
    // Twenty minutes on, it's there for them again.
    loot.step(10 + CAVE_LOOT_REFRESH_TICKS);
    expect(paid).toHaveLength(2);
    sim.dispose();
  });

  it('sends nothing to someone far from the cave', () => {
    const { sim, loot } = setup();
    expect(loot.near(1, 0, 0, 0, 0)).toEqual([]);
    // On the plateau right over the stash: not in the cave, so nothing.
    expect(loot.near(1, STASH_SPOT.x, -3, STASH_SPOT.z, 0)).toEqual([]);
    expect(loot.near(1, STASH_SPOT.x, CAVE_NODES.stash.y, STASH_SPOT.z, 0)).toHaveLength(3);
    sim.dispose();
  });
});

describe("the Sunbreak Caves' scavenger cache", () => {
  it('pays a walker who reaches it in its room, once per refresh, and is sent only to players in or by the caves', () => {
    const sim = new Simulation(CITY);
    const paid: { id: number; amount: number }[] = [];
    const loot = new CaveLoot(sim, createRng(3), { give: (id, amount) => paid.push({ id, amount }), giveWeapon: () => true });
    // The cache's alcove, deep in the labyrinth.
    const layout = sunbreakLayout();
    const room = layout.nodes[layout.cacheNode]!;
    const sent = loot.near(1, room.x, room.floor + SWIM_DRAFT, room.z, 0).filter((t) => t.kind === TreasureKind.ScavengerCache);
    expect(sent).toHaveLength(1);
    const cache = sent[0]!;
    expect(Math.hypot(cache.x - sunbreakCache().x, cache.z - sunbreakCache().z)).toBeLessThan(0.01);
    expect(loot.near(1, 0, 0, 0, 0)).toEqual([]);
    // A walker in the room, a step from it.
    sim.setPlayer(1, { x: cache.x - 1.2, y: cache.y, z: cache.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    // Another out of reach, back along the way in.
    const back = Math.hypot(room.x - cache.x, room.z - cache.z) || 1;
    sim.setPlayer(2, { x: cache.x + ((room.x - cache.x) / back) * 3.5, y: room.floor, z: cache.z + ((room.z - cache.z) / back) * 3.5, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    loot.step(10);
    loot.step(11);
    expect(paid).toEqual([{ id: 1, amount: TREASURE_VALUES[TreasureKind.ScavengerCache] }]);
    const caches = (pid: number) => loot.near(pid, room.x, room.floor + SWIM_DRAFT, room.z, 12).filter((t) => t.kind === TreasureKind.ScavengerCache);
    expect(caches(1)).toEqual([]);
    expect(caches(2)).toHaveLength(1);
    loot.step(10 + CAVE_LOOT_REFRESH_TICKS);
    expect(paid).toHaveLength(2);
    sim.dispose();
  });
});

describe("the Sunbreak Caves' finds", () => {
  it('pays a walker at a dry find and a diver at a drowned one, each once per refresh, and sends them only nearby', () => {
    const sim = new Simulation(CITY);
    const paid: { id: number; amount: number }[] = [];
    const loot = new CaveLoot(sim, createRng(3), { give: (id, amount) => paid.push({ id, amount }), giveWeapon: () => true });
    const dry = sunbreakFinds().find((f) => !f.drowned)!;
    const wet = sunbreakFinds().find((f) => f.drowned)!;
    expect(sunbreakFinds().filter((f) => !f.drowned).length).toBeGreaterThanOrEqual(4);
    expect(sunbreakFinds().filter((f) => f.drowned).length).toBeGreaterThanOrEqual(3);
    // Sent to someone in its part of the labyrinth, not to someone across the key.
    expect(loot.near(1, dry.x + 3, dry.y + 0.1, dry.z, 0).some((t) => t.kind === TreasureKind.CaveFind && Math.hypot(t.x - dry.x, t.z - dry.z) < 0.01)).toBe(true);
    expect(loot.near(1, 0, 0, 0, 0)).toEqual([]);
    // A walker beside the dry one, a diver beside the drowned one.
    sim.setPlayer(1, { x: dry.x + 0.6, y: dry.y, z: dry.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    sim.setPlayer(2, { x: wet.x, y: wet.y + 0.6 - SWIM_DRAFT, z: wet.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, mode: MoveMode.Swim });
    loot.step(10);
    loot.step(11);
    expect(paid).toEqual([
      { id: 1, amount: TREASURE_VALUES[TreasureKind.CaveFind] },
      { id: 2, amount: TREASURE_VALUES[TreasureKind.CaveFind] },
    ]);
    expect(loot.near(2, wet.x, wet.y + 1, wet.z, 12).some((t) => Math.hypot(t.x - wet.x, t.z - wet.z) < 0.01)).toBe(false);
    loot.step(10 + CAVE_LOOT_REFRESH_TICKS);
    expect(paid).toHaveLength(4);
    sim.dispose();
  });
});
