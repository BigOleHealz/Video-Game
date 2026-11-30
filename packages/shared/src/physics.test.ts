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
function slide(between: (sim: Simulation, tick: number) => void): { x: number; y: number; z: number; stalls: number; highest: number } {
  const sim = new Simulation(CITY);
  sim.spawnVehicles();
  sim.setPlayer(1, { x: 42, y: 0, z: 20, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  let stalls = 0;
  let highest = 0;
  for (let i = 1; i < 420; i++) {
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
    expect(run.z).toBeLessThan(-19);
    // Pressed against the wall the controller lifts the feet by up to its 2 cm skin, tick to tick (the same on
    // both sides). What must not happen is riding up the face: that was a step of 30 cm or more.
    expect(run.highest).toBeLessThan(0.05);
  });
});
