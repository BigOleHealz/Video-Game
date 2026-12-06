import { beforeAll, describe, expect, it } from 'vitest';
import { CHEETAH, CITY, CITY_WITH_BASE, initPhysics, MAX_HEALTH, signalLight, TICK_DT, type Lane, type Mound, type VehicleState } from '@game/shared';
import { Room } from './room';
import { TRAFFIC_COUNT } from './traffic';
import { PED_COUNT } from './pedestrians';
import { dodgeFor, RUBBLE_LEFT } from './road-rubble';

/** Minutes of simulated world in one test: the 5 s default is too tight on a CI runner. */
const LONG_SIM = 20_000;

beforeAll(() => initPhysics());

const run = (room: Room, ticks: number, each?: () => void) => {
  for (let i = 0; i < ticks; i++) {
    room.step();
    each?.();
  }
};

/** A long block of the city's middle avenue heading north (-Z), with the lane the other way beside it (x = 0 its centre line). */
const northbound = (room: Room): Lane => room.traffic.lanes.find((l) => l.dz === -1 && l.ax === 2.5 && l.turns.length && l.length > 90)!;

const until = (room: Room, group: 0 | 1, light: string) => {
  for (let i = 0; i < 1000 && signalLight(group, room.tick * TICK_DT) !== light; i++) room.step();
};

/** Whether any corner of the car's body (plus `margin`) stands inside a mound's foot. */
const inRubble = (v: VehicleState, m: Mound, margin = 0): boolean => {
  const fx = -Math.sin(v.yaw);
  const fz = -Math.cos(v.yaw);
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      const x = v.x + fx * a * (CHEETAH.halfLength + margin) + fz * b * (CHEETAH.halfWidth + margin);
      const z = v.z + fz * a * (CHEETAH.halfLength + margin) - fx * b * (CHEETAH.halfWidth + margin);
      if (Math.abs(x - m.x) < m.hx + m.spread && Math.abs(z - m.z) < m.hz + m.spread) return true;
    }
  }
  return false;
};

describe('road rubble', () => {
  it('works out how far a car moves to get round a block, or that nothing in the road does', () => {
    // Off to the side: nothing to do.
    expect(dodgeFor(3, 6)).toBe(0);
    expect(dodgeFor(-6, -3)).toBe(0);
    // Poking in from the kerb on the right: edge left, just enough.
    const d = dodgeFor(-5, -0.8);
    expect(d).toBeGreaterThan(0);
    expect(d).toBeLessThan(1.5);
    // Poking in from the left: a small move right toward the kerb.
    expect(dodgeFor(0.9, 4)).toBeLessThan(0);
    // Across the whole road: no way round.
    expect(dodgeFor(-6, 6)).toBeNaN();
    expect(dodgeFor(-5, RUBBLE_LEFT)).toBeNaN();
  });

  it('a heap across the whole road: traffic stops short of it, turns round onto the other lane, and drives through once it is rebuilt', () => {
    const room = new Room(CITY);
    const lane = northbound(room);
    const mid = lane.az + lane.dz * (lane.length * 0.6);
    // Across both lanes of the avenue (x = 0 is its centre line).
    const heap: Mound = { x: 0, y: 0, z: mid, hx: 4.5, hz: 3, h: 2.5, spread: 1.5 };
    room.sim.physics.setMound('test-heap', heap);
    until(room, lane.group, 'green');
    const id = room.traffic.spawn(lane, 2, true);
    let turned = false;
    let inside = false;
    run(room, 30 * 25, () => {
      const v = room.sim.vehicles.get(id);
      const d = room.traffic.drivers.get(id);
      if (!v || !d) return;
      if (inRubble(v, heap)) inside = true;
      if (d.lane !== lane.id && !d.uturn && Math.cos(v.yaw - lane.yaw) < -0.95) turned = true;
    });
    expect(inside, 'drove into the heap').toBe(false);
    expect(turned, 'turned round onto the lane the other way').toBe(true);
    expect(room.traffic.rubble.closed(lane.id)).toBe(true);

    // Rebuilt: the heap goes and the lane opens; the next car drives straight on past where it stood.
    room.sim.physics.setMound('test-heap', null);
    run(room, 1);
    expect(room.traffic.rubble.any).toBe(false);
    expect(room.traffic.rubble.closed(lane.id)).toBe(false);
    until(room, lane.group, 'green');
    const next = room.traffic.spawn(lane, 2, true);
    let passed = false;
    run(room, 30 * 15, () => {
      const v = room.sim.vehicles.get(next);
      if (v && room.traffic.drivers.get(next)?.lane === lane.id && (v.z - mid) * lane.dz > 4) passed = true;
    });
    expect(passed).toBe(true);
  }, LONG_SIM);

  it('a heap spilling over the kerb into the lane: traffic edges round it without touching it, then back into its lane', () => {
    const room = new Room(CITY);
    const lane = northbound(room);
    const mid = lane.az + lane.dz * (lane.length * 0.55);
    // From the east kerb (the northbound lane's right) about a metre and a half into the lane.
    const heap: Mound = { x: 5.3, y: 0, z: mid, hx: 1, hz: 2, h: 1.2, spread: 1 };
    room.sim.physics.setMound('test-spill', heap);
    room.step();
    expect(room.traffic.rubble.closed(lane.id)).toBe(false);
    expect(room.traffic.rubble.blocks[lane.id]!.length).toBe(1);
    until(room, lane.group, 'green');
    const id = room.traffic.spawn(lane, 2, true);
    let inside = false;
    let edged = false;
    let past = false;
    let backIn = false;
    run(room, 30 * 15, () => {
      const v = room.sim.vehicles.get(id);
      const d = room.traffic.drivers.get(id);
      if (!v || !d) return;
      if (inRubble(v, heap)) inside = true;
      if (d.lane === lane.id && d.offset > 0.4) edged = true;
      if (d.lane === lane.id && (v.z - mid) * lane.dz > heap.hz + heap.spread + CHEETAH.halfLength + 8) {
        past = true;
        if (Math.abs(d.offset) < 0.05) backIn = true;
      }
    });
    expect(inside, 'touched the heap').toBe(false);
    expect(edged, 'edged out round it').toBe(true);
    expect(past, 'got past it').toBe(true);
    expect(backIn, 'back into its lane').toBe(true);
  }, LONG_SIM);

  it('a driver whose planned turn leads onto a road rubble closes takes another way', () => {
    const room = new Room(CITY);
    const lane = northbound(room);
    const before = room.traffic.lanes.find((l) => l.turns.some((t) => t.to === lane.id) && l.turns.some((t) => t.to !== lane.id && room.traffic.routable[t.to]))!;
    const id = room.traffic.spawn(before, Math.max(0, before.length - 40), true);
    room.traffic.drivers.get(id)!.next = before.turns.findIndex((t) => t.to === lane.id);
    // Rubble comes down across the lane it meant to take.
    room.sim.physics.setMound('test-heap', { x: 0, y: 0, z: lane.az + lane.dz * (lane.length / 2), hx: 4.5, hz: 3, h: 2.5, spread: 1.5 });
    const lanes = new Set<number>();
    run(room, 30 * 30, () => {
      const d = room.traffic.drivers.get(id);
      if (d) lanes.add(d.lane);
    });
    expect(lanes.size, 'it drove on through the junction').toBeGreaterThan(1);
    expect(lanes.has(lane.id), 'it went onto the closed road').toBe(false);
  }, LONG_SIM);

  it('city traffic never drives into a heap across a busy avenue, and doesn\'t jam up behind it', () => {
    const room = new Room(CITY, { traffic: TRAFFIC_COUNT, seed: 4 });
    const lane = northbound(room);
    const mid = lane.az + lane.dz * (lane.length * 0.5);
    const heap: Mound = { x: 0, y: 0, z: mid, hx: 5, hz: 4, h: 3, spread: 1.5 };
    // Comes down with traffic already on the block: the cars there have to turn round. Cars where it lands are left
    // out (a real collapse crushes them).
    run(room, 30 * 20);
    for (const id of [...room.traffic.drivers.keys()]) if (inRubble(room.sim.vehicles.get(id)!, heap, 1)) room.sim.removeVehicle(id);
    room.sim.physics.setMound('test-heap', heap);
    // Somebody watching, so cars near the heap aren't simply cleared away out of sight.
    const p = room.addPlayer();
    let inside = 0;
    let turned = 0;
    let longest = 0;
    const waiting = new Map<number, number>();
    run(room, 30 * 120, () => {
      room.sim.setPlayer(p.id, { x: 12, y: 0, z: mid, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
      for (const [id, d] of room.traffic.drivers) {
        const v = room.sim.vehicles.get(id)!;
        if (inRubble(v, heap)) inside++;
        if (d.uturn && d.s < 0.2) turned++;
        // Stopped within 30 m of the heap: how long, at most.
        const near = Math.abs(v.z - mid) < 30 && Math.abs(v.x) < 6;
        const w = near && v.speed < 0.1 ? (waiting.get(id) ?? 0) + 1 : 0;
        waiting.set(id, w);
        longest = Math.max(longest, w);
      }
    });
    expect(inside, 'car ticks inside the heap').toBe(0);
    expect(turned, 'cars turned round at it').toBeGreaterThan(0);
    expect(room.traffic.drivers.size, 'traffic kept flowing').toBeGreaterThan(TRAFFIC_COUNT * 0.8);
    expect(longest * TICK_DT, 'longest wait near it (s)').toBeLessThan(30);
  }, LONG_SIM * 2);

  it('a tower toppled across a street closes it to traffic, nobody drives into the field, and it opens again once rebuilt', () => {
    // tower-c2 falls east across the street beside it (tower-floors.test.ts). Rebuilt a minute after it comes down.
    const room = new Room(CITY_WITH_BASE, { traffic: TRAFFIC_COUNT, seed: 2, rebuildAfter: 30 * 60, toppleAt: { building: 'tower-c2', dir: 0, tick: 30 * 10 } });
    const b = room.sim.destruction.buildings.find((x) => x.id === 'tower-c2')!;
    let field: Mound | null = null;
    let closed = 0;
    let inside = 0;
    run(room, 30 * 40, () => {
      field ??= room.sim.destruction.field(b);
      if (!field) return;
      if (!closed) closed = room.traffic.lanes.filter((l) => room.traffic.rubble.closed(l.id)).length;
      for (const id of room.traffic.drivers.keys()) if (inRubble(room.sim.vehicles.get(id)!, field)) inside++;
    });
    expect(field, 'the tower landed and left its field').not.toBeNull();
    expect(closed, 'lanes the field closes').toBeGreaterThan(0);
    expect(inside, 'car ticks inside the field').toBe(0);
    // Nobody near, so it rebuilds; the field goes and every lane opens again.
    run(room, 30 * 60);
    expect(room.sim.destruction.field(b)).toBeNull();
    expect(room.traffic.rubble.any).toBe(false);
  }, LONG_SIM * 2);

  it('pedestrians walk round a debris field across their sidewalk instead of through it', () => {
    const room = new Room(CITY_WITH_BASE, { peds: PED_COUNT * 2, seed: 3, rebuildAfter: 1e9, toppleAt: { building: 'tower-c2', dir: 0, tick: 30 * 5 } });
    const b = room.sim.destruction.buildings.find((x) => x.id === 'tower-c2')!;
    let field: Mound | null = null;
    let landedAt = 0;
    let inside = 0;
    let near = 0;
    run(room, 30 * 120, () => {
      if (!field && (field = room.sim.destruction.field(b))) {
        landedAt = room.tick;
        // People at the corners where the field crosses the sidewalks either side of the avenue (25.5 and 38.5 east).
        const corners = room.peds.nodes.filter((n) => (Math.abs(n.x - 25.5) < 1 || Math.abs(n.x - 38.5) < 1) && (Math.abs(n.z - 33.5) < 1 || Math.abs(n.z - 54.5) < 1));
        expect(corners.length).toBeGreaterThan(0);
        for (let i = 0; i < 6; i++) for (const n of corners) room.peds.spawn(n.id, true);
      }
      // A couple of seconds after it lands for anyone caught at its foot to walk off it.
      if (!field || room.tick - landedAt < 30 * 3) return;
      for (const p of room.peds.targets()) {
        const dx = Math.abs(p.x - field.x) - (field.hx + field.spread);
        const dz = Math.abs(p.z - field.z) - (field.hz + field.spread);
        if (dx < -0.5 && dz < -0.5) inside++;
        else if (dx < 6 && dz < 6) near++;
      }
    });
    expect(field).not.toBeNull();
    expect(near, 'people still walk the streets beside it').toBeGreaterThan(0);
    expect(inside, 'person ticks inside the field').toBe(0);
  }, LONG_SIM * 2);

  it('police route round a road rubble closes', () => {
    const room = new Room(CITY);
    const lane = northbound(room);
    const heap: Mound = { x: 0, y: 0, z: lane.az + lane.dz * (lane.length / 2), hx: 4.5, hz: 3, h: 2.5, spread: 1.5 };
    // A cruiser just south of the lane's start, heading north, routed to a point past the heap.
    const start = room.traffic.lanes.find((l) => l.turns.some((t) => t.to === lane.id) && l.dz === -1)!;
    const plan = (): { x: number; z: number }[] => {
      const v = { id: 0xe123, x: start.ax + start.dx * (start.length - 10), z: start.az + start.dz * (start.length - 10), yaw: start.yaw, speed: 8, siren: false } as VehicleState;
      const c = { id: v.id, path: [] as { x: number; z: number }[], pathAt: 0, nextRoute: 0 };
      (room.pursuit as unknown as { plan(c: unknown, v: VehicleState, x: number, z: number, tick: number): void }).plan(c, v, lane.bx, lane.bz + lane.dz * 2, 0);
      return c.path;
    };
    const through = (path: { x: number; z: number }[]) => path.some((p) => Math.abs(p.x - heap.x) < heap.hx + heap.spread && Math.abs(p.z - heap.z) < heap.hz + heap.spread);
    expect(through(plan()), 'the clear road goes straight up the avenue').toBe(true);
    room.sim.physics.setMound('test-heap', heap);
    room.step();
    expect(through(plan()), 'routed through the rubble').toBe(false);
  });
});
