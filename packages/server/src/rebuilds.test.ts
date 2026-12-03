import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, Destruction, initPhysics, MAX_HEALTH, MessageType, type RebuildMessage } from '@game/shared';
import { Room } from './room';
import { BUILDING_REBUILD_CLEAR } from './rebuilds';
import { relativeCost } from './cpu-calibration';

beforeAll(() => initPhysics());

/** A room that rebuilds after `after` ticks, with one player parked `away` metres from the walk-in building `id`. */
function setup(id: string, after: number, away: number) {
  const room = new Room(CITY_WITH_BASE, { police: false, cruisers: false, drawbridges: false, rebuildAfter: after });
  const player = room.addPlayer();
  const b = room.sim.destruction.buildings.find((x) => x.id === id)!;
  room.sim.setPlayer(player.id, { x: b.footprint.x + b.footprint.w / 2 + away, y: 0, z: b.footprint.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  return { room, player, b };
}

describe('destructible buildings on the server', () => {
  it('opens a room with every low-rise building destructible in a few milliseconds', () => {
    // Per-building, lazy neighbour lists: no all-pairs pass over the city (that took 220 ms, about 270 calibration runs).
    // Timed against a fixed workload run beside it, not the wall clock: a 40 ms limit failed at 42 ms on a busy CI runner
    // while a warm build takes ~20 ms on a quiet one. A build costs 25 to 60 calibration runs on a quiet machine (24 to
    // 31 on a fast laptop, 39 to 59 on a 4-core sandbox), so 80 left almost no margin. Best of three runs, limit 120:
    // a neighbouring process spoils a run, rarely all three, and the regression this guards against costs ~270.
    for (let i = 0; i < 2; i++) new Destruction(CITY_WITH_BASE); // warm up the JIT
    const best = Math.min(...[0, 1, 2].map(() => relativeCost(() => new Destruction(CITY_WITH_BASE), 15, 1)));
    expect(best).toBeLessThan(120);
  });

  it('a blast breaches a shop wall and the room sends the fallen chunks', () => {
    const { room, player, b } = setup('shops-s1', 1e9, 30);
    const f = b.footprint;
    room.combat.blast(f.x, 1, f.z + f.d / 2 + 0.5, room.tick);
    room.step();
    const sent = room.takeChunks(player.id);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every((id) => room.sim.destruction.chunks[id]!.building === 'shops-s1')).toBe(true);
  });

  it('collapses a building whose street floor is blown out, upper floors and all', () => {
    const { room, b } = setup('deco-w1', 1e9, 30);
    const ground = room.sim.destruction.chunks.filter((c) => c.building === b.id && c.storey === 0 && c.y - c.hy < 0.01).map((c) => c.id);
    room.sim.breakChunks(ground);
    expect(room.sim.destruction.downIn(b)).toBe(b.count);
  });

  it('rebuilds a damaged building once its time is up and nobody is near, and tells everyone once', () => {
    const { room, player, b } = setup('house-1', 90, BUILDING_REBUILD_CLEAR + 20);
    const watcher = room.addPlayer();
    room.sim.setPlayer(watcher.id, { x: b.footprint.x, y: 0, z: b.footprint.z + 400, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.breakChunks(room.sim.destruction.near(b.footprint.x + b.footprint.w / 2, 1, b.footprint.z, 3));
    const down = room.sim.destruction.downIn(b);
    expect(down).toBeGreaterThan(0);
    room.step();
    // The player is sent the losses...
    expect(room.takeChunks(player.id).length).toBe(down);
    const sent: RebuildMessage[] = [];
    for (let i = 0; i < 150; i++) {
      room.step();
      room.rebuilds.flush([player.id, watcher.id], (id, m) => id === player.id && sent.push(m));
    }
    // ...then, after the wait, the building stands whole and one Rebuild names it.
    expect(room.sim.destruction.downIn(b)).toBe(0);
    expect(sent).toEqual([{ type: MessageType.Rebuild, buildings: [b.index] }]);
    // Nothing stale is streamed afterwards, and a newcomer hears of no losses.
    expect(room.takeChunks(player.id)).toEqual([]);
    const late = room.addPlayer();
    expect(room.takeChunks(late.id)).toEqual([]);
  });

  it('stands a building up with its windows whole, long before glass would mend on its own', () => {
    const { room, b } = setup('house-1', 90, BUILDING_REBUILD_CLEAR + 20);
    const broken = () => room.glass.map.ids().filter((id) => room.glass.map.buildingOf(id) === b.id && room.glass.level(id) > 0).length;
    room.sim.breakChunks(room.sim.destruction.near(b.footprint.x + b.footprint.w / 2, 1, b.footprint.z, 3));
    room.step();
    // The fallen wall took its windows with it...
    expect(broken()).toBeGreaterThan(0);
    for (let i = 0; i < 150; i++) room.step();
    // ...and the rebuild puts them back with it (regression: a rebuilt shop kept gone panes for the rest of their 10 minutes).
    expect(room.sim.destruction.downIn(b)).toBe(0);
    expect(broken()).toBe(0);
  });

  it('keeps the rubble while a player is near enough to watch it come back', () => {
    const { room, b } = setup('house-2', 30, 20);
    room.sim.breakChunks(room.sim.destruction.near(b.footprint.x + b.footprint.w / 2, 1, b.footprint.z, 3));
    const down = room.sim.destruction.downIn(b);
    for (let i = 0; i < 120; i++) room.step();
    expect(room.sim.destruction.downIn(b)).toBe(down);
  });

  it('moves every player on in the destroyed log, so later losses still reach them', () => {
    const { room, player, b } = setup('house-1', 30, BUILDING_REBUILD_CLEAR + 20);
    const other = room.sim.destruction.buildings.find((x) => x.id === 'house-4')!;
    room.sim.breakChunks(room.sim.destruction.near(b.footprint.x + b.footprint.w / 2, 1, b.footprint.z, 3));
    room.step();
    room.takeChunks(player.id);
    for (let i = 0; i < 90; i++) room.step();
    expect(room.sim.destruction.downIn(b)).toBe(0);
    // A later loss elsewhere still reaches the player.
    const fresh = room.sim.breakChunks(room.sim.destruction.near(other.footprint.x - other.footprint.w / 2, 1, other.footprint.z, 2));
    expect(room.takeChunks(player.id).sort()).toEqual(fresh.sort());
  });
});
