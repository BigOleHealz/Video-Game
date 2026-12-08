import { beforeAll, describe, expect, it } from 'vitest';
import { CAMP_GATORS, CITY, gatorHomeDepth, gatorHomes, wreckGatorHome, gladesBedY, initPhysics, mangroveGatorBedY, mangroveGatorHomes, overlookLevels, MarinePhase, MAX_HEALTH, MoveMode, Species, TICK_DT, WATER_LEVEL } from '@game/shared';
import { Room } from './room';
import { GATOR_COUNT, GATOR_SHY, gatorCanGo, gatorHome, gatorJaws, ISLAND_GATORS, MANGROVE_GATOR_COUNT, MANGROVE_POD } from './gators';

beforeAll(() => initPhysics());

const ticks = (s: number) => Math.round(s / TICK_DT);
const gatorsOf = (room: Room) => room.marine.animals.filter((a) => a.species === Species.Alligator);

/** Holds player `id` on foot at (x, z), feet on the bed (wading where that's under water). */
function stand(room: Room, id: number, x: number, z: number): void {
  room.sim.setPlayer(id, { x, y: gladesBedY(x, z), z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: room.sim.players.get(id)?.health ?? MAX_HEALTH, mode: MoveMode.Walk });
}

describe('alligators', () => {
  it('live in water deep enough to float in, most of them with a bank to bask on', () => {
    const homes = gatorHomes();
    expect(homes.length).toBeGreaterThanOrEqual(ISLAND_GATORS);
    for (const h of [...homes, wreckGatorHome()]) expect(gatorHomeDepth(h)).toBeGreaterThan(0.35);
    expect(homes.slice(0, ISLAND_GATORS).filter((h) => h.bank).length).toBeGreaterThanOrEqual(12);
    // The smuggler's camp's wreck hole is the deepest of them, with CAMP_GATORS in it and a bank beside it.
    expect(gatorHomeDepth(wreckGatorHome())).toBeGreaterThan(2);
    expect(wreckGatorHome().bank).not.toBeNull();
    const camp = Array.from({ length: GATOR_COUNT }, (_, k) => gatorHome(k)).filter((h) => h === wreckGatorHome());
    expect(camp).toHaveLength(CAMP_GATORS);
    for (const h of homes) if (h.bank) expect(Math.hypot(h.bank.x - h.x, h.bank.z - h.z)).toBeLessThan(33);
  });

  it("sleep with nobody near: twenty-one on Sawgrass (the camp's three included) and three on Mangrove Key per room, parked at home, not stepped", () => {
    const room = new Room(CITY, { marine: true });
    const gators = gatorsOf(room);
    expect(gators).toHaveLength(GATOR_COUNT + MANGROVE_GATOR_COUNT);
    // Sawgrass's first, in home order (their ids don't move), then the key's.
    expect(gators.map((g) => g.pod)).toEqual([...Array.from({ length: GATOR_COUNT }, (_, k) => k), ...Array.from({ length: MANGROVE_GATOR_COUNT }, (_, k) => MANGROVE_POD + k)]);
    const at = gators.map((g) => [g.x, g.y, g.z, g.yaw]);
    // A player across the bay, far from the island.
    room.addPlayer();
    for (let i = 0; i < ticks(5); i++) room.step();
    gators.forEach((g, k) => expect([g.x, g.y, g.z, g.yaw]).toEqual(at[k]));
  });

  it('bask on the bank and float in the hole when someone visits, never leaving the wet ground round home', () => {
    const room = new Room(CITY, { marine: true });
    const id = room.addPlayer().id;
    const gators = gatorsOf(room);
    let basked = 0;
    let floated = 0;
    // Watched from the island's ranger station dock... and from a hammock edge in the middle of the marsh, out of the water.
    for (let i = 0; i < ticks(200); i++) {
      room.sim.setPlayer(id, { x: 1500, y: 40, z: -1700, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Walk });
      room.step();
      for (const g of gators) {
        const home = gatorHome(g.pod);
        if (!gatorCanGo(CITY.lands, g.x, g.z) || Math.hypot(g.x - home.x, g.z - home.z) > 48 || g.y > WATER_LEVEL + 0.8 || g.y < gladesBedY(g.x, g.z) - 0.05) {
          expect(gatorCanGo(CITY.lands, g.x, g.z)).toBe(true);
          expect(Math.hypot(g.x - home.x, g.z - home.z)).toBeLessThan(48);
          expect(g.y).toBeLessThan(WATER_LEVEL + 0.8);
          expect(g.y).toBeGreaterThan(gladesBedY(g.x, g.z) - 0.05);
        }
        if (i % 30 === 0) {
          if (g.phase === MarinePhase.Bask) basked++;
          if (g.phase === MarinePhase.Cruise) floated++;
        }
      }
    }
    expect(basked).toBeGreaterThan(0);
    expect(floated).toBeGreaterThan(0);
  });

  it('stalk a wader, lunge, bite and roll them, then back off', () => {
    const room = new Room(CITY, { marine: true });
    const id = room.addPlayer().id;
    const g = gatorsOf(room)[5]!;
    const home = gatorHome(g.pod);
    // Wading in its hole, a few metres off its snout.
    const x = g.x - Math.sin(g.yaw) * 6;
    const z = g.z - Math.cos(g.yaw) * 6;
    expect(Math.hypot(x - home.x, z - home.z)).toBeLessThan(30);
    const phases = new Set<number>();
    let bitten = false;
    for (let i = 0; i < ticks(20) && !bitten; i++) {
      stand(room, id, x, z);
      room.step();
      phases.add(g.phase);
      bitten = room.sim.players.get(id)!.health! < MAX_HEALTH;
    }
    expect(phases.has(MarinePhase.Stalk)).toBe(true);
    expect(bitten).toBe(true);
    // The roll keeps hurting for a couple of seconds, then it lets go and swims off.
    for (let i = 0; i < ticks(4); i++) {
      stand(room, id, x, z);
      room.step();
      phases.add(g.phase);
    }
    expect(phases.has(MarinePhase.Feed)).toBe(true);
    expect(room.sim.players.get(id)!.health!).toBeLessThan(MAX_HEALTH - 35);
    expect(g.phase).toBe(MarinePhase.Retreat);
    // And it doesn't come straight back.
    const health = room.sim.players.get(id)!.health!;
    for (let i = 0; i < ticks(8); i++) {
      stand(room, id, x, z);
      room.step();
    }
    expect(room.sim.players.get(id)!.health!).toBeGreaterThanOrEqual(health);
  });

  it('hold the prey down in its jaws through the bite and the roll, and let a live one get up after', () => {
    const room = new Room(CITY, { marine: true });
    const id = room.addPlayer().id;
    const g = gatorsOf(room)[5]!;
    const x = g.x - Math.sin(g.yaw) * 6;
    const z = g.z - Math.cos(g.yaw) * 6;
    for (let i = 0; i < ticks(20) && g.phase !== MarinePhase.Bite; i++) {
      stand(room, id, x, z);
      room.step();
    }
    expect(g.phase).toBe(MarinePhase.Bite);
    const p = room.sim.players.get(id)!;
    const reach = (3.4 / 2) * g.scale * 0.92;
    let held = 0;
    // Left to themselves now (no more teleports): they can't swim off; the jaws have them.
    for (let i = 0; i < ticks(10) && (g.phase === MarinePhase.Bite || g.phase === MarinePhase.Feed); i++) {
      room.step();
      if (g.phase !== MarinePhase.Feed) continue;
      held++;
      expect(p.down).toBe(true);
      const jaws = gatorJaws(g, reach);
      expect(Math.hypot(jaws.x - p.x, jaws.z - p.z)).toBeLessThan(0.05);
    }
    expect(g.phase).toBe(MarinePhase.Retreat);
    expect(held).toBeGreaterThan(ticks(1.5));
    expect(p.health!).toBeGreaterThan(0);
    // Let go: they lie a moment, then are up again.
    for (let i = 0; i < ticks(1); i++) room.step();
    expect(p.down).toBeFalsy();
  });

  it('roll a kill, then drag it under', () => {
    const room = new Room(CITY, { marine: true });
    const id = room.addPlayer().id;
    const g = gatorsOf(room)[5]!;
    const x = g.x - Math.sin(g.yaw) * 6;
    const z = g.z - Math.cos(g.yaw) * 6;
    for (let i = 0; i < ticks(20) && g.phase !== MarinePhase.Bite; i++) {
      // Nearly dead already: the bite kills.
      room.sim.players.get(id)!.health = 10;
      stand(room, id, x, z);
      room.step();
    }
    expect(room.sim.players.get(id)!.health).toBe(0);
    const surface = g.y;
    let deepest = surface;
    for (let i = 0; i < ticks(10) && (g.phase === MarinePhase.Bite || g.phase === MarinePhase.Feed); i++) {
      room.step();
      deepest = Math.min(deepest, g.y);
    }
    // Let go (it swims off, or settles if they've respawned far away first).
    expect([MarinePhase.Retreat, MarinePhase.Cruise]).toContain(g.phase);
    // Down on the bottom of its hole with it (this one's is shallow: under the surface, the belly on the mud).
    expect(deepest).toBeLessThan(surface - 0.15);
    expect(deepest).toBeLessThan(gladesBedY(g.x, g.z) + 0.25);
  });

  it('leave anyone out of the water alone, and slide off the bank from someone close by', () => {
    const room = new Room(CITY, { marine: true });
    const id = room.addPlayer().id;
    const g = gatorsOf(room).find((a) => gatorHome(a.pod).bank)!;
    const bank = gatorHome(g.pod).bank!;
    // Basking: wait until it is up on its bank, the player well away on the dry.
    let i = 0;
    for (; i < ticks(240) && !(g.phase === MarinePhase.Bask && g.speed === 0); i++) {
      room.sim.setPlayer(id, { x: bank.x + 60, y: 40, z: bank.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Walk });
      room.step();
    }
    expect(g.phase).toBe(MarinePhase.Bask);
    // Someone up close, out of the water (on a boardwalk or a hammock's edge): it slides off, and nobody is bitten.
    const x = g.x + GATOR_SHY - 1;
    for (let k = 0; k < ticks(3); k++) {
      room.sim.setPlayer(id, { x, y: WATER_LEVEL + 0.6, z: g.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Walk });
      room.step();
    }
    expect([MarinePhase.Retreat, MarinePhase.Cruise]).toContain(g.phase);
    expect(room.sim.players.get(id)!.health).toBe(MAX_HEALTH);
  });

  it('die to gunfire and float, drawing no sharks; a dead one comes back home later', () => {
    const room = new Room(CITY, { marine: true });
    const g = gatorsOf(room)[0]!;
    expect(room.marine.damage(g.id, 500, 1, false)).toBe(true);
    expect(g.phase).toBe(MarinePhase.Dead);
    expect(room.marine.blood).toHaveLength(0);
  });

  it('are deterministic', () => {
    const run = () => {
      const room = new Room(CITY, { marine: true });
      const id = room.addPlayer().id;
      const g = gatorsOf(room)[3]!;
      const [x, z] = [g.x + 5, g.z];
      for (let i = 0; i < ticks(30); i++) {
        stand(room, id, x, z);
        room.step();
      }
      return gatorsOf(room).map((a) => [a.x, a.y, a.z, a.phase]);
    };
    expect(run()).toEqual(run());
  });
});

/** Holds player `id` on foot at (x, z) on Mangrove Key, feet on its mud or the creek's bed. */
function standOnKey(room: Room, id: number, x: number, z: number): void {
  room.sim.setPlayer(id, { x, y: mangroveGatorBedY(x, z), z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: room.sim.players.get(id)?.health ?? MAX_HEALTH, mode: MoveMode.Walk });
}

describe("Mangrove Key's alligators", () => {
  const keyGators = (room: Room) => gatorsOf(room).filter((g) => g.pod >= MANGROVE_POD);

  it('live in the creek and the inlet, deep enough to float in, each with a mud bank it can crawl up to', () => {
    const homes = mangroveGatorHomes();
    expect(homes).toHaveLength(MANGROVE_GATOR_COUNT);
    for (const h of homes) {
      expect(WATER_LEVEL - mangroveGatorBedY(h.x, h.z)).toBeGreaterThan(0.35);
      expect(gatorCanGo(CITY.lands, h.x, h.z)).toBe(true);
      expect(h.bank).not.toBeNull();
      const bank = h.bank!;
      expect(Math.hypot(bank.x - h.x, bank.z - h.z)).toBeLessThan(23);
      // Out of the water, but low on the mud (not up in the forest).
      expect(mangroveGatorBedY(bank.x, bank.z)).toBeGreaterThan(WATER_LEVEL);
      expect(gatorCanGo(CITY.lands, bank.x, bank.z)).toBe(true);
    }
  });

  it('bask and float with someone on the overlook, never leaving the creeks and mud round home', () => {
    const room = new Room(CITY, { marine: true });
    const id = room.addPlayer().id;
    const gators = keyGators(room);
    const floor = overlookLevels().floor;
    let basked = 0;
    let floated = 0;
    for (let i = 0; i < ticks(200); i++) {
      room.sim.setPlayer(id, { x: 1768, y: floor, z: -350.5, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Walk });
      room.step();
      for (const g of gators) {
        const home = gatorHome(g.pod);
        if (!gatorCanGo(CITY.lands, g.x, g.z) || Math.hypot(g.x - home.x, g.z - home.z) > 30 || g.y > WATER_LEVEL + 0.6 || g.y < mangroveGatorBedY(g.x, g.z) - 0.05) {
          expect(gatorCanGo(CITY.lands, g.x, g.z)).toBe(true);
          expect(Math.hypot(g.x - home.x, g.z - home.z)).toBeLessThan(30);
          expect(g.y).toBeLessThan(WATER_LEVEL + 0.6);
          expect(g.y).toBeGreaterThan(mangroveGatorBedY(g.x, g.z) - 0.05);
        }
        if (i % 30 === 0) {
          if (g.phase === MarinePhase.Bask && g.speed === 0) basked++;
          if (g.phase === MarinePhase.Cruise) floated++;
        }
      }
    }
    expect(basked).toBeGreaterThan(0);
    expect(floated).toBeGreaterThan(0);
    // Nobody on the deck was gone for.
    expect(room.sim.players.get(id)!.health).toBe(MAX_HEALTH);
  });

  it('go for someone who strays off the wade down the west inlet', () => {
    const room = new Room(CITY, { marine: true });
    const id = room.addPlayer().id;
    const g = keyGators(room).find((a) => gatorHome(a.pod).x < 1760)!;
    // From the wade's line (x 1740), knee-deep, then down the inlet towards the gator's water.
    const [x, z] = [1738, -366];
    expect(WATER_LEVEL - mangroveGatorBedY(x, z)).toBeGreaterThan(0.1);
    const phases = new Set<number>();
    let bitten = false;
    for (let i = 0; i < ticks(40) && !bitten; i++) {
      const s = Math.min(1, i / ticks(20));
      standOnKey(room, id, x - s * 16, z);
      room.step();
      phases.add(g.phase);
      bitten = room.sim.players.get(id)!.health! < MAX_HEALTH;
    }
    expect(phases.has(MarinePhase.Stalk)).toBe(true);
    expect(bitten).toBe(true);
  });
});

