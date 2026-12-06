import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, STOREY_CRUSH, STOREY_HOLD, CRUSH_DAMAGE, createVehicle, HEAT_POINTS, initPhysics, isDead, MAX_HEALTH, rubbleBox, TICK_DT, toppleBlock, toppleLandTicks, toppleStop, TOPPLE_SOFT, MessageType, type DestructibleBuilding, type ToppleDir, type ToppleMessage } from '@game/shared';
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
    expect(towers.map((b) => b.id).sort()).toEqual(['apartments-c1', 'apartments-w', 'hero-810', 'hero-maravela', 'isla-apartments-e1', 'isla-apartments-n1', 'isla-tower-w1', 'tower-c1', 'tower-c2', 'tower-w1', 'tower-w2']);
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

  describe('storey support', () => {
    /** A storey's full-height wall panels, sorted round from one corner, for knocking out a share of them. */
    const round = (room: Room, b: DestructibleBuilding, storey: number) => {
      const s = b.plan.storeys;
      const floor = storey === 0 ? 0 : s.ground + (storey - 1) * s.floorHeight;
      return storeyWalls(room, b, storey).filter((id) => { const c = room.sim.destruction.chunks[id]!; return c.y - c.hy < floor + 0.05 && c.y - c.hy < s.roof - 0.05; })
        .sort((a, c) => { const p = room.sim.destruction.chunks[a]!; const q = room.sim.destruction.chunks[c]!; return Math.atan2(p.z - b.footprint.z, p.x - b.footprint.x) - Math.atan2(q.z - b.footprint.z, q.x - b.footprint.x); });
    };
    /** About `part` of `ids`, spread evenly all round (a storey worn down evenly, which drops straight). */
    const even = (ids: number[], part: number) => ids.filter((_, i) => Math.floor((i + 1) * part) > Math.floor(i * part));

    it('holds while over half the street floor\'s walls stand; under half and the whole tower comes down', () => {
      const { room, b } = setup('hero-maravela');
      const walls = round(room, b, 0);
      const some = even(walls, STOREY_HOLD - 0.12);
      const fell = room.sim.breakChunks(some);
      // (A lintel over a doorway goes with its jambs; nothing over the street floor does, the roof bulkhead's cap
      // included: regression, it fell on a tower's first hit anywhere.)
      expect(fell.every((id) => room.sim.destruction.chunks[id]!.storey === 0)).toBe(true);
      expect(room.sim.destruction.mound(b)).toBeNull();
      room.sim.breakChunks(even(walls, STOREY_HOLD + 0.12).filter((id) => room.sim.destruction.isAlive(id)));
      const standing = room.sim.destruction.chunks.slice(b.first, b.first + b.count).filter((c) => room.sim.destruction.isAlive(c.id));
      expect(standing).toEqual([]);
      // A tower's heap is taller than a shop's (2.6 m at most).
      expect(room.sim.destruction.mound(b)!.h).toBeGreaterThan(3);
    });

    it('a high storey failing drops only what is over it onto its floor; three or more storeys smash through to the street', () => {
      const top = (room: Room, b: DestructibleBuilding) => b.plan.storeys.floors;
      {
        const { room, b } = setup('hero-maravela');
        const storey = top(room, b) - (STOREY_CRUSH - 2);
        room.sim.breakChunks(even(round(room, b, storey), 0.62));
        const alive = room.sim.destruction.chunks.slice(b.first, b.first + b.count).filter((c) => room.sim.destruction.isAlive(c.id));
        expect(alive.some((c) => c.storey > storey)).toBe(false);
        expect(alive.some((c) => c.storey === storey && c.kind === 'slab')).toBe(true);
        expect(alive.filter((c) => c.storey < storey).length).toBe(room.sim.destruction.chunks.slice(b.first, b.first + b.count).filter((c) => c.storey < storey).length);
      }
      {
        const { room, b } = setup('hero-maravela');
        const storey = top(room, b) - (STOREY_CRUSH - 1);
        room.sim.breakChunks(even(round(room, b, storey), 0.62));
        expect(room.sim.destruction.downIn(b)).toBe(b.count);
      }
    });
  });

  describe('toppling', () => {
    /** The street floor's walls on the `dir` side of the middle (a little past it): half its base knocked out. */
    const halfBase = (room: Room, b: DestructibleBuilding, dir: ToppleDir) => {
      const f = b.footprint;
      const [ax, az] = [[1, 0], [-1, 0], [0, 1], [0, -1]][dir]!;
      const reach = (ax ? f.w : f.d) / 2;
      return storeyWalls(room, b, 0).filter((id) => { const c = room.sim.destruction.chunks[id]!; return (c.x - f.x) * ax! + (c.z - f.z) * az! > -0.15 * reach; });
    };
    const ticksToLand = (room: Room, index: number) => {
      const t = room.sim.destruction.topples.get(index)!;
      const b = room.sim.destruction.buildings[index]!;
      return t.start + toppleLandTicks(toppleBlock(b.footprint, b.plan.storeys, t.storey, t.dir).height, t.stop) - room.tick;
    };

    it('knocking out one half of the base tips the whole tower over that way: it lands, crushes who is there, and leaves a field', () => {
      const { room, player, b, f } = setup('tower-c2');
      // tower-c2 falls east (+x) here: someone in the street it falls across, and someone across the tower from it.
      const [inLine, behind] = [player, room.addPlayer()];
      room.sim.setPlayer(inLine.id, { x: f.x + f.w / 2 + 8, y: 0, z: f.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
      room.sim.setPlayer(behind.id, { x: f.x - f.w / 2 - 6, y: 0, z: f.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
      const sent: ToppleMessage[] = [];
      room.combat.topples.flush([], () => {});
      room.sim.breakChunks(halfBase(room, b, 0));
      const t = room.sim.destruction.topples.get(b.index)!;
      expect(t).toMatchObject({ building: b.index, storey: 0, dir: 0 });
      expect(t.stop).toBeGreaterThan(20);
      expect(t.stop).toBeLessThanOrEqual(90);
      room.combat.topples.flush([inLine.id, behind.id], (_, m) => sent.push(m));
      expect(sent).toHaveLength(2);
      expect(sent[0]!.type).toBe(MessageType.Topple);
      expect(sent[0]!.topples[0]).toMatchObject({ building: b.index, dir: 0, stop: t.stop, start: room.tick });
      // Its whole block is down at once, and no heap is left on the footprint: it went sideways.
      const alive = room.sim.destruction.chunks.slice(b.first, b.first + b.count).filter((c) => room.sim.destruction.isAlive(c.id));
      expect(alive.every((c) => c.storey === 0)).toBe(true);
      expect(room.sim.destruction.mound(b)).toBeNull();
      expect(room.sim.destruction.field(b)).toBeNull();
      const land = ticksToLand(room, b.index);
      expect(land).toBeGreaterThan(30);
      for (let i = 0; i < land - 2; i++) room.step();
      // Nobody is crushed before it arrives.
      expect(isDead(room.sim.players.get(inLine.id)!)).toBe(false);
      for (let i = 0; i < 4; i++) room.step();
      expect(isDead(room.sim.players.get(inLine.id)!)).toBe(true);
      expect(room.sim.players.get(behind.id)!.health).toBe(MAX_HEALTH);
      // Its field runs out across the street it fell into, and is solid.
      const m = room.sim.destruction.field(b)!;
      expect(m.x + m.hx + m.spread).toBeGreaterThan(f.x + f.w / 2 + 8);
      expect(Math.abs(m.z - f.z)).toBeLessThan(1);
      const hit = room.sim.physics.raycast(f.x + f.w / 2 + 6, 40, f.z, 0, -1, 0, 60)!;
      expect(40 - hit.t).toBeGreaterThan(0.8);
      expect(room.combat.topples.fallingCount).toBe(0);
    });

    it('a storey worn down evenly all round drops straight, and a toppled tower’s stump only drops', () => {
      const { room, b } = setup('hero-maravela');
      room.sim.breakChunks(storeyWalls(room, b, 0));
      expect(room.sim.destruction.topples.size).toBe(0);
      // A tower that toppled from high up: blowing out its stump later brings that straight down, no second topple.
      const t2 = setup('tower-c2');
      const s = 2;
      const walls = storeyWalls(t2.room, t2.b, s);
      const f = t2.b.footprint;
      t2.room.sim.breakChunks(walls.filter((id) => t2.room.sim.destruction.chunks[id]!.x - f.x > -0.15 * f.w / 2));
      expect(t2.room.sim.destruction.topples.get(t2.b.index)).toMatchObject({ storey: s, dir: 0 });
      const lower = storeyWalls(t2.room, t2.b, 0);
      t2.room.sim.breakChunks(lower.filter((id) => t2.room.sim.destruction.chunks[id]!.x - f.x < 0.15 * f.w / 2));
      expect(t2.room.sim.destruction.topples.get(t2.b.index)!.storey).toBe(s);
    });

    /** A tower and a side to topple it to that meets another destructible building: one it leans on, or one it smashes through. */
    const find = (d: Room['sim']['destruction'], soft: boolean) => {
      const others = (b: DestructibleBuilding) => d.buildings.filter((o) => o !== b && !o.house && !o.bespoke);
      for (const b of d.buildings) {
        if (!b.plan.tower) continue;
        for (const dir of [0, 1, 2, 3] as ToppleDir[]) {
          const block = toppleBlock(b.footprint, b.plan.storeys, 0, dir);
          const list = others(b);
          const r = toppleStop(block, list.map((o) => ({ x0: o.footprint.x - o.footprint.w / 2, x1: o.footprint.x + o.footprint.w / 2, z0: o.footprint.z - o.footprint.d / 2, z1: o.footprint.z + o.footprint.d / 2, top: o.footprint.h, soft: o.footprint.h < TOPPLE_SOFT * block.height })));
          if (soft && r.through.length) return { b, dir, other: list[r.through[0]!.index]!, deg: r.through[0]!.deg };
          if (!soft && r.hit >= 0) return { b, dir, other: list[r.hit]!, deg: r.stop };
        }
      }
      return null;
    };

    it('leans on a neighbour as tall as it is and breaks it where it hits; smashes on through a lower one as it reaches it', () => {
      for (const soft of [false, true]) {
        const room = new Room(CITY_WITH_BASE, { police: false, cruisers: false, drawbridges: false, rebuildAfter: 1e9 });
        room.addPlayer();
        const d = room.sim.destruction;
        const pick = find(d, soft);
        expect(pick).not.toBeNull();
        const { b, dir, other, deg } = pick!;
        room.sim.breakChunks(halfBase(room, b, dir));
        expect(d.topples.get(b.index)?.dir).toBe(dir);
        if (soft) {
          // It falls on past the lower building, which breaks as the block reaches it, before it lands.
          expect(d.topples.get(b.index)!.stop).toBeGreaterThan(deg);
          const height = toppleBlock(b.footprint, b.plan.storeys, 0, dir).height;
          for (let i = 0; i < toppleLandTicks(height, deg) - 2; i++) room.step();
          expect(d.downIn(other)).toBe(0);
          for (let i = 0; i < 4; i++) room.step();
          expect(d.downIn(other)).toBeGreaterThan(0);
        } else {
          expect(d.topples.get(b.index)!.stop).toBe(deg);
          const land = ticksToLand(room, b.index);
          for (let i = 0; i <= land; i++) room.step();
          expect(d.downIn(other)).toBeGreaterThan(0);
        }
      }
    });
  });
});
