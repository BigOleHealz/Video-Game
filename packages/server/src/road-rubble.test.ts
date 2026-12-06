import { beforeAll, describe, expect, it } from 'vitest';
import { CHEETAH, initPhysics, signalLight, TICK_DT, type Lane, type Mound, type VehicleState } from '@game/shared';
import { Room } from './room';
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

/** A lane on the middle avenue heading north (-Z) that ends at a stop line, long enough to test on (as traffic.test.ts). */
const northbound = (room: Room): Lane => room.traffic.lanes.find((l) => l.dz === -1 && l.ax === 2.5 && l.turns.length && l.length > 20)!;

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
    const room = new Room();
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
    const room = new Room();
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
    const room = new Room();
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

  it('police route round a road rubble closes', () => {
    const room = new Room();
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
