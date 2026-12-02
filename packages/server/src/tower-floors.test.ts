import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, CRUSH_DAMAGE, HEAT_POINTS, initPhysics, isDead, MAX_HEALTH, rubbleBox, walkInFloor, type DestructibleBuilding } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A room with the police on, one player, and the tower `id`. */
function setup(id: string) {
  const room = new Room(CITY_WITH_BASE, { police: true, cruisers: false, drawbridges: false, rebuildAfter: 1e9 });
  const player = room.addPlayer();
  const b = room.sim.destruction.buildings.find((x) => x.id === id)!;
  return { room, player, b, f: b.footprint };
}

/** Every wall panel of the tower's first destructible storey: its facade all round. */
const firstStoreyWalls = (room: Room, b: DestructibleBuilding) =>
  room.sim.destruction.chunks.filter((c) => c.building === b.id && c.kind === 'wall' && c.storey === b.plan.base).map((c) => c.id);

describe("a tower's upper floors", () => {
  it('are the only destructible part: chunks, rooms and stairs start on a floor over its solid lower storeys', () => {
    const { room } = setup('hero-maravela');
    const towers = room.sim.destruction.buildings.filter((b) => b.ground > 0);
    expect(towers.map((b) => b.id).sort()).toEqual(['apartments-c1', 'apartments-w', 'hero-810', 'hero-maravela', 'tower-c1', 'tower-c2', 'tower-w1', 'tower-w2']);
    for (const b of towers) {
      expect(b.ground, b.id).toBeCloseTo(walkInFloor(b.footprint), 6);
      // Two to four storeys, the top ones (owner's rule: towers lose upper floors only).
      expect(b.plan.levels.length - b.plan.base, b.id).toBeGreaterThanOrEqual(2);
      expect(b.plan.levels.length - b.plan.base, b.id).toBeLessThanOrEqual(4);
      for (let id = b.first; id < b.first + b.count; id++) expect(room.sim.destruction.chunks[id]!.y - room.sim.destruction.chunks[id]!.hy, b.id).toBeGreaterThanOrEqual(b.ground - 1e-6);
      expect(b.plan.doors, b.id).toEqual([]);
      expect(b.plan.rooms.length, b.id).toBeGreaterThan(0);
      expect(b.plan.rooms.every((r) => r.storey >= b.plan.base), b.id).toBe(true);
      expect(b.plan.stairwell, b.id).not.toBeNull();
      // Its stair stops at the top floor: the roof deck is whole and has no bulkhead (the kit city draws it whole).
      expect(b.plan.stairwell!.roof, b.id).toBe(false);
      const roof = room.sim.destruction.chunks.slice(b.first, b.first + b.count).filter((c) => c.kind === 'roof');
      const area = roof.reduce((a, c) => a + 4 * c.hx * c.hz, 0);
      expect(area, b.id).toBeCloseTo((b.plan.inner.x1 - b.plan.inner.x0) * (b.plan.inner.z1 - b.plan.inner.z0), 3);
      expect(room.sim.destruction.chunks.slice(b.first, b.first + b.count).some((c) => c.y - c.hy >= b.plan.storeys.roof - 1e-6 && c.kind === 'partition'), b.id).toBe(false);
      // The solid block below: a ray down the middle stops on its top, under the upper floors' own slabs.
      const hit = room.sim.physics.raycast(b.footprint.x + 0.3, b.footprint.h + 5, b.footprint.z + 0.3, 0, -1, 0, b.footprint.h + 10)!;
      expect(b.footprint.h + 5 - hit.t, b.id).toBeGreaterThanOrEqual(b.ground - 0.05);
    }
  });

  it('a rocket only blows a hole; knocking out a storey all round brings down everything above it onto that floor', () => {
    const { room, b, f } = setup('hero-maravela');
    // One blast at a corner of the first destructible storey.
    room.combat.blast(f.x + f.w / 2 + 0.5, b.ground + 1.5, f.z + f.d / 2 - 2, room.tick);
    const hole = room.sim.destruction.downIn(b);
    expect(hole).toBeGreaterThan(0);
    expect(hole).toBeLessThan(b.count * 0.1);
    expect(room.sim.destruction.mound(b)).toBeNull();
    // Its facade all round: the partitions behind it hold nothing up, so the floors above come down.
    room.sim.breakChunks(firstStoreyWalls(room, b));
    const standing = room.sim.destruction.chunks.slice(b.first, b.first + b.count).filter((c) => room.sim.destruction.isAlive(c.id));
    expect(standing.every((c) => c.kind === 'partition' && c.storey === b.plan.base)).toBe(true);
    const m = room.sim.destruction.mound(b)!;
    expect(m.y).toBeCloseTo(b.ground, 2);
    expect(m.h).toBeGreaterThan(1);
    // The heap is solid on the tower's floor, far above the street.
    const hit = room.sim.physics.raycast(m.x, 60, m.z, 0, -1, 0, 80)!;
    expect(60 - hit.t).toBeCloseTo(m.y + m.h, 1);
    // A fallen piece's rubble lands on that floor too, inside its walls.
    const wall = room.sim.destruction.chunks[firstStoreyWalls(room, b)[0]!]!;
    const r = rubbleBox(wall);
    expect(r.y).toBeCloseTo(b.ground, 6);
    expect(r.x - r.hx).toBeGreaterThanOrEqual(f.x - f.w / 2);
    expect(r.x + r.hx).toBeLessThanOrEqual(f.x + f.w / 2);
    expect(r.z - r.hz).toBeGreaterThanOrEqual(f.z - f.d / 2);
    expect(r.z + r.hz).toBeLessThanOrEqual(f.z + f.d / 2);
  });

  it('crush whoever is on the floor under them, not the street below, and bringing them down is a collapse for the police', () => {
    const { room, player, b, f } = setup('tower-c2');
    // Another player down at street level inside the tower's solid lower block, right under the falling floors (pieces drifting out over the edge do fall to the street: see rubble.test.ts).
    const below = room.addPlayer();
    room.sim.setPlayer(player.id, { x: f.x, y: b.ground, z: f.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.setPlayer(below.id, { x: f.x - f.w / 2 + 1.2, y: 0, z: f.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.breakChunks(firstStoreyWalls(room, b), below.id);
    // The pieces take a moment to come down: nobody is crushed before they arrive.
    expect(isDead(room.sim.players.get(player.id)!)).toBe(false);
    for (let t = 0; t < 60; t++) room.step();
    expect(isDead(room.sim.players.get(player.id)!)).toBe(true);
    expect(room.sim.players.get(below.id)!.health).toBe(MAX_HEALTH);
    // (Plus the killing, as the one who brought it down.)
    expect(room.police.heat(below.id)).toBeGreaterThanOrEqual(HEAT_POINTS.collapse);
    expect(CRUSH_DAMAGE).toBe(250);
  });

  it('rebuild whole, and not while someone stands on that floor', () => {
    const room = new Room(CITY_WITH_BASE, { police: false, cruisers: false, drawbridges: false, rebuildAfter: 30 });
    const player = room.addPlayer();
    const b = room.sim.destruction.buildings.find((x) => x.id === 'tower-c2')!;
    room.sim.setPlayer(player.id, { x: b.footprint.x + 400, y: 0, z: b.footprint.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.breakChunks(firstStoreyWalls(room, b));
    expect(room.sim.destruction.downIn(b)).toBeGreaterThan(b.count / 2);
    for (let t = 0; t < 120; t++) room.step();
    expect(room.sim.destruction.downIn(b)).toBe(0);
    expect(room.sim.destruction.mound(b)).toBeNull();
  });
});
