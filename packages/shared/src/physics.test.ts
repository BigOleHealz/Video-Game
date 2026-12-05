import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { quantizeInput } from './net/codec';
import { CITY } from './world/city';

beforeAll(() => initPhysics());

/**
 * Walks player 1 north-east along the mainland's east seawall for 14 s, pressed against it but not straight on.
 * `between` runs before every input. Returns where they end up and how many ticks they stalled.
 */
function slide(between: (sim: Simulation, tick: number) => void, ticks = 150): { x: number; y: number; z: number; stalls: number; highest: number } {
  const sim = new Simulation(CITY);
  sim.spawnVehicles();
  // Up the east promenade towards the highway's mouth (the seawall opens for it over z -21..3), stopping short of it.
  sim.setPlayer(1, { x: 42, y: 0, z: 20, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  let stalls = 0;
  let highest = 0;
  for (let i = 1; i < ticks; i++) {
    between(sim, i);
    const z = sim.players.get(1)!.z;
    sim.applyInput(1, quantizeInput({ seq: i, moveX: 0.6, moveZ: -1, yaw: 0, buttons: 0 }), TICK_DT);
    if (i > 10 && Math.abs(sim.players.get(1)!.z - z) < 0.05) stalls++;
    highest = Math.max(highest, sim.players.get(1)!.y);
  }
  const p = sim.players.get(1)!;
  sim.dispose();
  return { x: p.x, y: p.y, z: p.z, stalls, highest };
}

describe('characters against the seawall', () => {
  // Regression: a sweep along the seawall met the parapet and the rail over it (two flush faces) in an order that
  // depended on the broad phase's history: how many world steps had run since the walker last moved. A client
  // replaying from a snapshot re-places its player and steps the world, the server doesn't, so the two slid and
  // stalled differently and the prediction-wire test saw 3 to 25 cm corrections after an unrelated map change.
  it('slide the same however many world steps run between moves', () => {
    const plain = slide(() => {});
    expect(slide((sim) => sim.physics.refresh())).toEqual(plain);
    // What a replaying client does: re-place the player and re-set every vehicle from a snapshot.
    expect(
      slide((sim, tick) => {
        if (tick % 2) return;
        const p = sim.players.get(1)!;
        sim.setPlayer(1, { ...p });
        for (const v of [...sim.vehicles.values()]) sim.setVehicle({ ...v });
      }),
    ).toEqual(plain);
    // Another player somewhere else changes nothing either.
    expect(slide((sim, tick) => tick === 1 && sim.setPlayer(2, { x: 2.5, y: 0, z: 40, vx: 0, vz: 0, yaw: 0, vehicle: 0 }))).toEqual(plain);
  });

  it('slide without stalling on the parapet', () => {
    const run = slide(() => {});
    expect(run.stalls).toBe(0);
    expect(run.z).toBeLessThan(12);
    expect(run.z).toBeGreaterThan(3.1);
    expect(run.x).toBeLessThan(43);
    // Pressed against the wall the controller lifts the feet by up to its 2 cm skin, tick to tick (the same on
    // both sides). What must not happen is riding up the face: that was a step of 30 cm or more.
    expect(run.highest).toBeLessThan(0.05);
  });
});

describe('refreshing the query structures', () => {
  it('sees moved, added and removed colliders, and skips the soft-body wrapping pass', () => {
    const sim = new Simulation(CITY);
    sim.spawnVehicles();
    const physics = sim.physics;
    const world = (physics as unknown as { world: { mapNewSoftBodies(): void } }).world;
    let wraps = 0;
    const wrap = world.mapNewSoftBodies.bind(world);
    world.mapNewSoftBodies = () => {
      wraps++;
      wrap();
    };
    // A car moved onto an open stretch of the plaza is what a ray down the street meets now, not where it was.
    const v = [...sim.vehicles.values()][0]!;
    const down = (x: number, z: number) => physics.raycast(x, 0.6, z + 12, 0, 0, -1, 24);
    physics.placeBox(v.id, 30, -216, 0);
    expect(down(30, -216)?.vehicle).toBe(v.id);
    physics.placeBox(v.id, 30, -260, 0);
    expect(down(30, -216)?.vehicle).toBeUndefined();
    expect(down(30, -260)?.vehicle).toBe(v.id);
    // A wall chunk added is hit; removed, it's gone.
    physics.addChunk({ id: 9_999_001, building: 'test', x: 30, y: 1, z: -230, hx: 2, hy: 1, hz: 0.2, kind: 'wall' as const, storey: 0 });
    expect(physics.raycast(30, 0.6, -220, 0, 0, -1, 20)?.chunk).toBe(9_999_001);
    physics.removeChunk(9_999_001);
    expect(physics.raycast(30, 0.6, -220, 0, 0, -1, 20)?.chunk).toBeUndefined();
    expect(wraps).toBe(0);
    sim.dispose();
  });
});

describe('placeBox', () => {
  // placeBox skips a box put back exactly where it already is (traffic waiting at a light): the queries must still see
  // it there after anything else has moved it, a flight (placeBoxAt) or a lift off the road.
  it('puts a box back after placeBoxAt or a lift moved it, even to the pose it had before', () => {
    const sim = new Simulation(CITY);
    sim.spawnVehicles();
    const physics = sim.physics;
    const v = [...sim.vehicles.values()][0]!;
    const down = () => physics.raycast(30, 0.6, -204, 0, 0, -1, 24)?.vehicle;
    physics.placeBox(v.id, 30, -216, 0);
    physics.placeBox(v.id, 30, -216, 0);
    expect(down()).toBe(v.id);
    physics.placeBoxAt(v.id, 30, 40, -216, { x: 0, y: 0, z: 0, w: 1 });
    expect(down()).toBeUndefined();
    physics.placeBox(v.id, 30, -216, 0);
    expect(down()).toBe(v.id);
    physics.setBoxLift(v.id, 30);
    physics.placeBox(v.id, 30, -216, 0);
    expect(down()).toBeUndefined();
    physics.setBoxLift(v.id, 0);
    physics.placeBox(v.id, 30, -216, 0);
    expect(down()).toBe(v.id);
    sim.dispose();
  });
});

describe('surfaceRay', () => {
  // Regression: blood cast down onto whatever was there landed on a car's roof (or started inside its box and stuck at
  // the ray's start), then hung in the air once the car moved. Blood only ever lands on the fixed world.
  it('passes through cars to the ground, reports the ground facing up, and says when it starts inside something', () => {
    const sim = new Simulation(CITY);
    sim.spawnVehicles();
    const physics = sim.physics;
    const v = [...sim.vehicles.values()][0]!;
    physics.placeBox(v.id, 30, -216, 0);
    expect(physics.raycast(30, 3, -216, 0, -1, 0, 5)?.vehicle).toBe(v.id);
    const down = physics.surfaceRay(30, 3, -216, 0, -1, 0, 5)!;
    const open = physics.surfaceRay(30, 3, -260, 0, -1, 0, 5)!;
    expect(down.t).toBeCloseTo(open.t, 2);
    expect(down.ny).toBeGreaterThan(0.9);
    physics.addChunk({ id: 9_999_002, building: 'test', x: 30, y: 1, z: -240, hx: 2, hy: 1, hz: 0.5, kind: 'wall' as const, storey: 0 });
    expect(physics.surfaceRay(30, 1, -240, 0, -1, 0, 5)?.t).toBe(0);
    sim.dispose();
  });
});
