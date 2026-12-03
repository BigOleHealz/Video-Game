import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, CRUSH_DAMAGE, createVehicle, HEAT_POINTS, initPhysics, isDead, MAX_HEALTH, rubbleBox, TICK_DT, type DestructibleBuilding } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A room with the police on, one player, and the tower `id`. */
function setup(id: string) {
  const room = new Room(CITY_WITH_BASE, { police: true, cruisers: false, drawbridges: false, rebuildAfter: 1e9 });
  const player = room.addPlayer();
  const b = room.sim.destruction.buildings.find((x) => x.id === id)!;
  return { room, player, b, f: b.footprint };
}

/** Every wall panel of a tower's storey `storey`: its facade all round. */
const storeyWalls = (room: Room, b: DestructibleBuilding, storey = 0) =>
  room.sim.destruction.chunks.filter((c) => c.building === b.id && c.kind === 'wall' && c.storey === storey).map((c) => c.id);

describe('a tower', () => {
  it('is chunks all the way down: walk-in from the street, with rooms and a stair on every storey', () => {
    const { room } = setup('hero-maravela');
    const towers = room.sim.destruction.buildings.filter((b) => b.plan.tower);
    expect(towers.map((b) => b.id).sort()).toEqual(['apartments-c1', 'apartments-w', 'hero-810', 'hero-maravela', 'tower-c1', 'tower-c2', 'tower-w1', 'tower-w2']);
    for (const b of towers) {
      const chunks = room.sim.destruction.chunks.slice(b.first, b.first + b.count);
      // Every storey has its facade and (above the street) its floor as chunks (owner's rule since 2026-12-03: the
      // whole tower can come down).
      for (let storey = 0; storey < b.plan.levels.length; storey++) {
        expect(chunks.some((c) => c.kind === 'wall' && c.storey === storey), `${b.id} walls ${storey}`).toBe(true);
        if (storey > 0) expect(chunks.some((c) => c.kind === 'slab' && c.storey === storey), `${b.id} slab ${storey}`).toBe(true);
      }
      expect(Math.min(...chunks.map((c) => c.y - c.hy)), b.id).toBeCloseTo(0, 6);
      expect(b.plan.doors.length, b.id).toBeGreaterThan(0);
      expect(b.plan.rooms.some((r) => r.storey === 0 && r.use === 'lobby'), b.id).toBe(true);
      for (let storey = 0; storey < b.plan.levels.length; storey++) expect(b.plan.rooms.some((r) => r.storey === storey), `${b.id} ${storey}`).toBe(true);
      expect(b.plan.stairwell, b.id).not.toBeNull();
      expect(b.plan.furniture.some((f) => f.kind === 'stair' && f.storey === 0), b.id).toBe(true);
      // Its stair goes on up to the roof: the roof deck is open over the stair, and a bulkhead stands over it.
      expect(b.plan.stairwell!.roof, b.id).toBe(true);
      const w = b.plan.stairwell!;
      const roof = chunks.filter((c) => c.kind === 'roof');
      const area = roof.reduce((a, c) => a + 4 * c.hx * c.hz, 0);
      const inner = (b.plan.inner.x1 - b.plan.inner.x0) * (b.plan.inner.z1 - b.plan.inner.z0);
      expect(area, b.id).toBeCloseTo(inner - (w.hole.x1 - w.hole.x0) * (w.hole.z1 - w.hole.z0), 3);
      expect(chunks.some((c) => c.y - c.hy >= b.plan.storeys.roof - 1e-6 && c.kind === 'partition'), b.id).toBe(true);
    }
  });

  it("walk in through a lobby's street door, which a car can't get through", () => {
    for (const id of ['tower-c2', 'hero-maravela', 'apartments-w']) {
      const { room, b, f } = setup(id);
      const sim = room.sim;
      const door = b.plan.doors[0]!;
      const cx = (door.x0 + door.x1) / 2;
      const cz = (door.z0 + door.z1) / 2;
      // The way out of the building through the door, along the wall's normal.
      const alongZ = door.z1 - door.z0 < door.x1 - door.x0;
      const [nx, nz] = alongZ ? [0, Math.sign(cz - f.z)] : [Math.sign(cx - f.x), 0];
      // Face in (yaw 0 faces -z) and walk forward from 3 m out.
      const yaw = Math.atan2(nx, nz);
      sim.setPlayer(1, { x: cx + nx * 3, y: 0, z: cz + nz * 3, vx: 0, vz: 0, yaw, vehicle: 0, health: MAX_HEALTH });
      for (let t = 0; t < 60; t++) sim.applyInput(1, { seq: t, moveX: 0, moveZ: -1, yaw, buttons: 0 }, TICK_DT);
      const p = sim.players.get(1)!;
      const r = b.plan.inner;
      expect(p.x > r.x0 && p.x < r.x1 && p.z > r.z0 && p.z < r.z1, `${id} walked in (${p.x.toFixed(2)}, ${p.z.toFixed(2)})`).toBe(true);
      expect(p.y, id).toBeLessThan(0.5);
      // A car aimed at the same door stops at the facade.
      sim.setVehicle({ ...createVehicle(9, cx + nx * 6, cz + nz * 6, yaw), speed: 10 });
      const hit = sim.physics.sweepBox(9, cx + nx * 6, cz + nz * 6, yaw, -nx * 8, -nz * 8);
      expect(hit, id).not.toBeNull();
      expect(hit!.fraction * 8, id).toBeLessThan(4.5);
    }
  });

  it('a rocket only blows a hole; knocking out the street floor all round brings the whole tower down to a heap in the street', () => {
    const { room, b, f } = setup('hero-maravela');
    // One blast at a corner of the street floor.
    room.combat.blast(f.x + f.w / 2 + 0.5, 1.5, f.z + f.d / 2 - 2, room.tick);
    const hole = room.sim.destruction.downIn(b);
    expect(hole).toBeGreaterThan(0);
    expect(hole).toBeLessThan(b.count * 0.1);
    expect(room.sim.destruction.mound(b)).toBeNull();
    // Its facade all round: the partitions behind it hold nothing up, so everything above comes down.
    room.sim.breakChunks(storeyWalls(room, b));
    const standing = room.sim.destruction.chunks.slice(b.first, b.first + b.count).filter((c) => room.sim.destruction.isAlive(c.id));
    expect(standing.every((c) => c.kind === 'partition' && c.storey === 0)).toBe(true);
    const m = room.sim.destruction.mound(b)!;
    expect(m.y).toBe(0);
    expect(m.h).toBeGreaterThan(1);
    // The heap is solid, on the street.
    const hit = room.sim.physics.raycast(m.x, 60, m.z, 0, -1, 0, 80)!;
    expect(60 - hit.t).toBeCloseTo(m.y + m.h, 1);
    const r = rubbleBox(room.sim.destruction.chunks[storeyWalls(room, b, 3)[0]!]!);
    expect(r.y).toBe(0);
  });

  it('crush whoever is under its falling floors, and bringing it down is a collapse for the police', () => {
    const { room, player, b, f } = setup('tower-c2');
    // Another player well away in the street watching.
    const away = room.addPlayer();
    room.sim.setPlayer(player.id, { x: f.x, y: 0, z: f.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.setPlayer(away.id, { x: f.x + f.w / 2 + 80, y: 0, z: f.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.breakChunks(storeyWalls(room, b), away.id);
    // The pieces take a moment to come down: nobody is crushed before they arrive.
    expect(isDead(room.sim.players.get(player.id)!)).toBe(false);
    for (let t = 0; t < 90; t++) room.step();
    expect(isDead(room.sim.players.get(player.id)!)).toBe(true);
    expect(room.sim.players.get(away.id)!.health).toBe(MAX_HEALTH);
    // (Plus the killing, as the one who brought it down.)
    expect(room.police.heat(away.id)).toBeGreaterThanOrEqual(HEAT_POINTS.collapse);
    expect(CRUSH_DAMAGE).toBe(250);
  });

  it('rebuilds whole, and not while someone stands in its footprint', () => {
    const room = new Room(CITY_WITH_BASE, { police: false, cruisers: false, drawbridges: false, rebuildAfter: 30 });
    const player = room.addPlayer();
    const b = room.sim.destruction.buildings.find((x) => x.id === 'tower-c2')!;
    room.sim.setPlayer(player.id, { x: b.footprint.x + 400, y: 0, z: b.footprint.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.breakChunks(storeyWalls(room, b));
    expect(room.sim.destruction.downIn(b)).toBeGreaterThan(b.count / 2);
    for (let t = 0; t < 120; t++) room.step();
    expect(room.sim.destruction.downIn(b)).toBe(0);
    expect(room.sim.destruction.mound(b)).toBeNull();
  });
});
