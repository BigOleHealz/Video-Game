import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from '../physics';
import { Simulation } from '../sim';
import { TICK_DT } from '../constants';
import { CITY } from './city';
import { Destruction } from '../destruction';
import { CAFE, cafeChunks, cafeGlass, CAFE_BAYS, CAFE_COUNTER, CAFE_DOOR, CAFE_EAST, CAFE_NORTH, CAFE_SOUTH, CAFE_STAFF, CAFE_STOOLS, CAFE_TABLES, CAFE_TERRACE_TABLES, CAFE_WEST, cafeStatics, wallSpans } from './lantern-cafe';

beforeAll(() => initPhysics());

const overlaps = (x: number, z: number, r: number, b: { x: number; z: number; hx: number; hz: number }) => Math.abs(x - b.x) < b.hx + r && Math.abs(z - b.z) < b.hz + r;

/** Walks player 1 from `from` towards each point in turn; returns where they got to. */
function walk(sim: Simulation, from: { x: number; z: number }, points: { x: number; z: number }[], seconds: number) {
  sim.setPlayer(1, { x: from.x, y: 0, z: from.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  sim.physics.placeCharacter(1, from.x, 0, from.z);
  let seq = 0;
  let k = 0;
  for (let i = 0; i < seconds * 30 && k < points.length; i++) {
    const p = sim.players.get(1)!;
    const t = points[k]!;
    if (Math.hypot(t.x - p.x, t.z - p.z) < 0.35) {
      k++;
      continue;
    }
    sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw: Math.atan2(-(t.x - p.x), -(t.z - p.z)), buttons: 0 }, TICK_DT);
  }
  const p = sim.players.get(1)!;
  return { x: p.x, z: p.z, reached: k };
}

describe('Caffè Lanterna', () => {
  it('is the walk-in café in the city layout, on the east block', () => {
    const b = CITY.buildings.find((q) => q.id === CAFE.id);
    expect(b?.open).toBe(true);
    expect(b?.kind).toBe('cafe');
    expect(CITY.buildings.some((q) => q.id === 'lantern-yacht-club')).toBe(false);
  });

  it('cuts every opening out of its wall exactly once', () => {
    const spans = wallSpans(0, 10, 4, [{ a: 2, b: 4, y0: 0.5, y1: 3 }, { a: 6, b: 7, y0: 0, y1: 2.5 }]);
    const area = spans.reduce((a, s) => a + (s.b - s.a) * (s.y1 - s.y0), 0);
    expect(area).toBeCloseTo(10 * 4 - 2 * 2.5 - 1 * 2.5, 6);
  });

  it('keeps the doorway clear from the terrace to the counter, below head height', () => {
    const solids = cafeStatics().filter((b) => b.y - b.hy < 2);
    for (let z = CAFE_SOUTH + 3; z > CAFE_COUNTER.z + 1.2; z -= 0.1) {
      for (const b of solids) expect(overlaps(CAFE_DOOR.x, z, 0.3, b), `z ${z.toFixed(1)}`).toBe(false);
    }
  });

  it('seats the staff and the customer on open floor, in the room', () => {
    const solids = cafeStatics().filter((b) => b.y - b.hy < 1.8 && b.y + b.hy > 0.3);
    for (const s of CAFE_STAFF) {
      expect(s.x).toBeGreaterThan(CAFE_WEST);
      expect(s.x).toBeLessThan(CAFE_EAST);
      expect(s.z).toBeGreaterThan(CAFE_NORTH);
      expect(s.z).toBeLessThan(CAFE_SOUTH);
      for (const b of solids) expect(overlaps(s.x, s.z, 0.25, b), `${s.x},${s.z}`).toBe(false);
    }
    // The barista and the scooper work behind the counter; the customer stands in front of it.
    expect(CAFE_STAFF.filter((s) => s.z < CAFE_COUNTER.z)).toHaveLength(2);
    expect(CAFE_STAFF.filter((s) => s.z > CAFE_COUNTER.z)).toHaveLength(1);
  });

  it('keeps tables and stools off the walls and out of each other', () => {
    for (const t of [...CAFE_TABLES, ...CAFE_TERRACE_TABLES]) {
      for (const c of t.chairs) expect(Math.hypot(c.x - t.x, c.z - t.z)).toBeLessThan(1);
    }
    for (const s of CAFE_STOOLS) expect(s.z).toBeGreaterThan(CAFE_COUNTER.z + 1);
    for (const [a, b] of CAFE_BAYS) {
      expect(a).toBeGreaterThanOrEqual(CAFE_WEST);
      expect(b).toBeLessThanOrEqual(CAFE_EAST);
      expect(b <= CAFE_DOOR.x - CAFE_DOOR.halfWidth || a >= CAFE_DOOR.x + CAFE_DOOR.halfWidth).toBe(true);
    }
  });

  it('lets a walker in through the door and up to the counter', () => {
    const sim = new Simulation(CITY);
    const route = [
      { x: CAFE_DOOR.x, z: CAFE_SOUTH + 0.5 },
      { x: CAFE_DOOR.x, z: CAFE_SOUTH - 1.5 },
      { x: CAFE_DOOR.x + 2, z: CAFE_COUNTER.z + 1.4 },
    ];
    const end = walk(sim, { x: CAFE_DOOR.x, z: CAFE_SOUTH + 4 }, route, 20);
    expect(end.reached).toBe(route.length);
    expect(end.z).toBeLessThan(CAFE_SOUTH - 2);
  });

  it('stops a walker at the glass, the walls and the counter', () => {
    const sim = new Simulation(CITY);
    // Straight at the window bay east of the door.
    const bay = CAFE_BAYS[2]!;
    const glass = walk(sim, { x: (bay[0] + bay[1]) / 2, z: CAFE_SOUTH + 3 }, [{ x: (bay[0] + bay[1]) / 2, z: CAFE_COUNTER.z + 1.2 }], 8);
    expect(glass.z).toBeGreaterThan(CAFE_SOUTH - 0.3);
    // Into the north wall from the lawn behind.
    const wall = walk(sim, { x: 22, z: CAFE_NORTH - 3 }, [{ x: 22, z: CAFE_COUNTER.z }], 8);
    expect(wall.z).toBeLessThan(CAFE_NORTH);
    // Over the counter from the room.
    const counter = walk(sim, { x: 30, z: CAFE_COUNTER.z + 2 }, [{ x: 30, z: CAFE_COUNTER.z - 1.5 }], 6);
    expect(counter.z).toBeGreaterThan(CAFE_COUNTER.z);
  });

  it('is destructible: walls, glass and roof are chunks after the mansions, a pane per glass chunk', () => {
    const d = new Destruction(CITY);
    const b = d.buildings.find((x) => x.id === CAFE.id)!;
    expect(b.bespoke).toBe('cafe');
    expect(b.first).toBe(Math.max(...d.buildings.filter((x) => x !== b).map((x) => x.first + x.count)));
    const chunks = d.chunks.slice(b.first, b.first + b.count);
    expect(chunks.filter((c) => c.kind === 'slab').length).toBeGreaterThanOrEqual(20);
    const { glass } = cafeChunks(b.first);
    expect(cafeGlass()).toHaveLength(glass.flat().length);
    // The room's counters, bar, banquette and tables are fixtures that go with a chunk; nothing in the room is left
    // standing on its own.
    expect(b.fixtures.length).toBe(10);
    for (const f of b.fixtures) expect(f.owner).toBeGreaterThanOrEqual(b.first);
  });

  it('takes a blast at the front without losing its roof, and comes down when its walls go', () => {
    const d = new Destruction(CITY);
    const b = d.buildings.find((x) => x.id === CAFE.id)!;
    const roof = (): number => d.chunks.slice(b.first, b.first + b.count).filter((c) => c.kind === 'slab' && d.isAlive(c.id)).length;
    const whole = roof();
    const fallen = d.destroy(d.near(CAFE_BAYS[0]![0] + 2, 1.5, CAFE_SOUTH, 2.5));
    expect(fallen.length).toBeGreaterThan(0);
    expect(roof()).toBeGreaterThan(whole * 0.7);
    // Every wall out: nothing holds the roof up.
    const walls = d.chunks.slice(b.first, b.first + b.count).filter((c) => c.kind === 'wall' && c.y < 3).map((c) => c.id);
    d.destroy(walls);
    expect(roof()).toBe(0);
    expect(d.downIn(b)).toBe(b.count);
    d.restore(b.index);
    expect(roof()).toBe(whole);
  });

  it('keeps its walls solid to walkers until they fall, then lets them through the gap', () => {
    const sim = new Simulation(CITY);
    const b = sim.destruction.buildings.find((x) => x.id === CAFE.id)!;
    const x = 22;
    const wall = walk(sim, { x, z: CAFE_NORTH - 3 }, [{ x, z: CAFE_NORTH + 2 }], 6);
    expect(wall.z).toBeLessThan(CAFE_NORTH);
    const ids = sim.destruction.chunks.slice(b.first, b.first + b.count).filter((c) => c.kind === 'wall' && Math.abs(c.z - (CAFE_NORTH + 0.15)) < 0.2 && Math.abs(c.x - x) < c.hx + 0.6).map((c) => c.id);
    sim.breakChunks(ids, 0);
    const through = walk(sim, { x, z: CAFE_NORTH - 3 }, [{ x, z: CAFE_NORTH + 2 }], 6);
    expect(through.z).toBeGreaterThan(CAFE_NORTH + 1);
  });
});
