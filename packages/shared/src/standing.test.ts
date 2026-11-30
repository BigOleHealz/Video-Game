import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { ESTATES } from './estates/geometry';
import { CITY } from './world/city';

beforeAll(() => initPhysics());

/** Runs at (tx, tz) for `run` ticks, then lets go of the stick for `rest` ticks; returns where the player came to rest and where they ended. */
function runThenRest(x: number, z: number, tx: number, tz: number, run: number, rest: number) {
  const sim = new Simulation(CITY);
  sim.setPlayer(1, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  let seq = 0;
  const yaw = Math.atan2(-(tx - x), -(tz - z));
  for (let i = 0; i < run; i++) sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw, buttons: 0 }, TICK_DT);
  // A second to stop.
  for (let i = 0; i < 30; i++) sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: 0, yaw, buttons: 0 }, TICK_DT);
  const stopped = { ...sim.players.get(1)! };
  for (let i = 0; i < rest; i++) sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: 0, yaw, buttons: 0 }, TICK_DT);
  const end = sim.players.get(1)!;
  return { stopped, end };
}

describe('standing still', () => {
  it('stays put on open ground once the stick is let go', () => {
    const { stopped, end } = runThenRest(20, 32, 30, 32, 20, 60 * 30);
    expect(Math.hypot(end.x - stopped.x, end.z - stopped.z)).toBeLessThan(0.01);
    expect(end.vx).toBe(0);
    expect(end.vz).toBe(0);
  });

  it('does not creep along a wall it ran into (the estate safe dial)', () => {
    const casa = ESTATES[1]!;
    const pad = casa.safe.pad;
    // Into the study's west wall at a slant, as a player overshooting the dial does.
    const { stopped, end } = runThenRest(pad.x + 3, pad.z + 3, pad.x - 2, pad.z - 1, 45, 60 * 30);
    expect(Math.hypot(end.x - stopped.x, end.z - stopped.z)).toBeLessThan(0.01);
  });
});
