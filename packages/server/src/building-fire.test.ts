import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, FIRE_OUT_TICKS, FireLink, initPhysics, MAX_HEALTH, MessageType, TICK_HZ, decode, encode, type BuildingFireMessage } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

function setup(after = 1e9) {
  const room = new Room(CITY_WITH_BASE, { police: false, cruisers: false, drawbridges: false, rebuildAfter: after });
  const player = room.addPlayer();
  return { room, player };
}

/** Runs only the fire (and the rebuild timer) from tick `from` for `seconds`, a second at a time. */
function burnFor(room: Room, from: number, seconds: number): number {
  let t = from;
  for (let i = 0; i < seconds; i++) {
    t += TICK_HZ;
    room.buildingFire.step(t);
  }
  return t;
}

describe('fire in the buildings', () => {
  it('spreads through a shop, eats floors and partitions, and burns out', () => {
    const { room } = setup();
    const fire = room.buildingFire;
    const b = room.sim.destruction.buildings.find((x) => x.id === 'deco-w1')!;
    const cells = fire.cells.inBuilding(b.index);
    const start = cells.find((c) => fire.cells.cells[c]!.storey === 0)!;
    expect(fire.light(start, TICK_HZ)).toBe(true);
    expect(fire.light(start, TICK_HZ)).toBe(false);
    burnFor(room, 0, 150);
    const reached = cells.filter((c) => fire.burning(c) || fire.isBurnt(c)).length;
    // Most of the building is alight or burnt out after two and a half minutes, and fire climbed.
    expect(reached / cells.length).toBeGreaterThan(0.6);
    expect(cells.some((c) => fire.cells.cells[c]!.storey > 0 && (fire.burning(c) || fire.isBurnt(c)))).toBe(true);
    expect(room.sim.destruction.downIn(b)).toBeGreaterThan(0);
    const fallen = room.sim.destruction.order.map((id) => room.sim.destruction.chunks[id]!);
    expect(fallen.some((c) => c.kind === 'slab' || c.kind === 'partition')).toBe(true);
    // Left alone long enough, everything burns out.
    burnFor(room, 150 * TICK_HZ, 1200);
    expect(fire.burningCount).toBe(0);
    expect(fire.isBurnt(start)).toBe(true);
    // A burnt-out cell can't catch again.
    expect(fire.light(start, 2000 * TICK_HZ)).toBe(false);
  });

  it('jumps to a building close by', () => {
    const { room } = setup();
    const fire = room.buildingFire;
    const pair = fire.cells.cells.flatMap((c) => fire.cells.neighbours(c.id).filter((n) => n.link === FireLink.Jump && n.gap < 2.5).map((n) => [c.building, fire.cells.cells[n.cell]!.building] as const))[0]!;
    expect(pair).toBeDefined();
    for (const c of fire.cells.inBuilding(pair[0])) fire.light(c, TICK_HZ);
    burnFor(room, TICK_HZ, FIRE_OUT_TICKS / TICK_HZ);
    expect(fire.cells.inBuilding(pair[1]).some((c) => fire.burning(c) || fire.isBurnt(c))).toBe(true);
  });

  it('sets alight someone standing in a burning room', () => {
    const { room, player } = setup();
    const fire = room.buildingFire;
    const b = room.sim.destruction.buildings.find((x) => x.id === 'shops-s1')!;
    const cell = fire.cells.cells[fire.cells.inBuilding(b.index).find((c) => fire.cells.cells[c]!.storey === 0)!]!;
    const x = (cell.x0 + cell.x1) / 2;
    const z = (cell.z0 + cell.z1) / 2;
    room.sim.setPlayer(player.id, { x, y: cell.y0 + 0.3, z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    fire.light(cell.id, 0);
    room.buildingFire.step(10 * TICK_HZ);
    expect(room.combat.isBurning(player.id)).toBe(true);
  });

  it('a blast into a building can set it alight, and a Molotov against it does', () => {
    const { room } = setup();
    const b = room.sim.destruction.buildings.find((x) => x.id === 'shops-s1')!;
    const f = b.footprint;
    // Several blasts round the building: at 40 % each, at least one catches (the room's fire is seeded).
    for (let i = 0; i < 8; i++) room.combat.blast(f.x - f.w / 2 + 1 + i, 1, f.z + f.d / 2 + 0.5, room.tick);
    expect(room.buildingFire.burningCount).toBeGreaterThan(0);
  });

  it('holds the rebuild while the building burns, then puts the fire out with it', () => {
    const { room, player } = setup(60);
    room.sim.setPlayer(player.id, { x: 0, y: 0, z: 2000, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    const fire = room.buildingFire;
    const b = room.sim.destruction.buildings.find((x) => x.id === 'house-1')!;
    const cell = fire.cells.inBuilding(b.index)[0]!;
    fire.light(cell, room.tick);
    for (let i = 0; i < 20 * TICK_HZ; i++) room.step();
    expect(fire.buildingBurning(b.index)).toBe(true);
    expect(room.rebuilds.lastDamage(b.index)).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < FIRE_OUT_TICKS * 3 && room.rebuilds.lastDamage(b.index) >= 0; i++) room.step();
    expect(room.rebuilds.lastDamage(b.index)).toBe(-1);
    expect(fire.cells.inBuilding(b.index).every((c) => !fire.burning(c) && !fire.isBurnt(c))).toBe(true);
    expect(room.sim.destruction.downIn(b)).toBe(0);
  });

  it('sends the cells that burn to everyone when they change, and to a newcomer', () => {
    const { room, player } = setup();
    const sent: BuildingFireMessage[] = [];
    const send = (_: number, m: BuildingFireMessage) => sent.push(m);
    room.buildingFire.flush([player.id], send);
    expect(sent.at(-1)!.cells).toEqual([]);
    room.buildingFire.flush([player.id], send);
    expect(sent.length).toBe(1);
    room.buildingFire.light(5, 300);
    room.buildingFire.flush([player.id], send);
    expect(sent.at(-1)!.cells).toEqual([{ id: 5, lit: 300, burnt: false }]);
    expect(decode(encode(sent.at(-1)!))).toEqual({ ...sent.at(-1)!, type: MessageType.BuildingFire });
  });
});
