import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { quantizeInput } from './net/codec';
import { CITY } from './world/city';
import { FOUNTAIN, FOUNTAIN_POOL } from './casino/geometry';

let sim: Simulation;
beforeAll(async () => {
  await initPhysics();
  sim = new Simulation(CITY);
});
afterAll(() => sim.dispose());

// Regression: the pool was one solid box with a green lid at the kerb's height, so players stood on a flat green
// "water" surface. Now it is a kerb round a sunken floor you can stand in, with the bowls' column solid in the middle.
describe('casino fountain pool', () => {
  it('has a kerb all the way round, with no gaps between its boxes, at the drawn inner face', () => {
    for (let i = 0; i < 360; i++) {
      const a = (i / 360) * Math.PI * 2;
      const [dx, dz] = [Math.cos(a), Math.sin(a)];
      const r0 = 5;
      const hit = sim.physics.raycast(FOUNTAIN.x + dx * r0, 0.3, FOUNTAIN.z + dz * r0, dx, 0, dz, 6);
      expect(hit, `${i} degrees`).not.toBeNull();
      expect(r0 + hit!.t, `${i} degrees`).toBeGreaterThan(FOUNTAIN_POOL.inner - 0.12);
      expect(r0 + hit!.t, `${i} degrees`).toBeLessThan(FOUNTAIN_POOL.inner + 0.02);
    }
  });

  it('is open above the water between the kerb and the column, and the column is solid', () => {
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2;
      const [dx, dz] = [Math.cos(a), Math.sin(a)];
      // Looking down from above the kerb's top onto the floor between the column and the kerb: nothing in the way.
      for (const r of [FOUNTAIN_POOL.column + 0.2, 5.5, FOUNTAIN_POOL.inner - 0.3]) {
        expect(sim.physics.raycast(FOUNTAIN.x + dx * r, FOUNTAIN_POOL.wallTop + 0.3, FOUNTAIN.z + dz * r, 0, -1, 0, FOUNTAIN_POOL.wallTop + 0.2), `${i} at ${r}`).toBeNull();
      }
      // Walking in toward the middle meets the column at its edge.
      const hit = sim.physics.raycast(FOUNTAIN.x + dx * 6, 1, FOUNTAIN.z + dz * 6, -dx, 0, -dz, 6);
      expect(6 - hit!.t, `${i}`).toBeGreaterThan(FOUNTAIN_POOL.column - 0.1);
      expect(6 - hit!.t, `${i}`).toBeLessThan(FOUNTAIN_POOL.column + 0.1);
    }
  });

  it('has a drum you can stand on, brimming with water, and a solid pedestal on it', () => {
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const [dx, dz] = [Math.cos(a), Math.sin(a)];
      // Looking down onto the drum's table between the pedestal and its edge: the table's top, where its water film is.
      for (const r of [FOUNTAIN_POOL.pedestal + 0.3, 2.5, FOUNTAIN_POOL.column - 0.25]) {
        const hit = sim.physics.raycast(FOUNTAIN.x + dx * r, 3, FOUNTAIN.z + dz * r, 0, -1, 0, 3);
        expect(3 - hit!.t, `${i} at ${r}`).toBeCloseTo(FOUNTAIN_POOL.drumTop, 1);
      }
      // Walking in across the table meets the pedestal at its edge.
      const hit = sim.physics.raycast(FOUNTAIN.x + dx * 3, FOUNTAIN_POOL.drumTop + 1, FOUNTAIN.z + dz * 3, -dx, 0, -dz, 3);
      expect(3 - hit!.t, `${i}`).toBeGreaterThan(FOUNTAIN_POOL.pedestal - 0.1);
      expect(3 - hit!.t, `${i}`).toBeLessThan(FOUNTAIN_POOL.pedestal + 0.1);
    }
  });

  it('lets a player stand on its floor and keeps them in until they jump out', () => {
    const x0 = FOUNTAIN.x + 5.5;
    sim.setPlayer(1, { x: x0, y: 0, z: FOUNTAIN.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    // Walk east (yaw 0 faces -Z, so strafe right: +X) into the kerb for two seconds.
    for (let i = 1; i < 60; i++) sim.applyInput(1, quantizeInput({ seq: i, moveX: 1, moveZ: 0, yaw: 0, buttons: 0 }), TICK_DT);
    const p = sim.players.get(1)!;
    expect(p.y).toBeLessThan(0.1);
    expect(p.x - FOUNTAIN.x).toBeGreaterThan(6.5);
    expect(p.x - FOUNTAIN.x).toBeLessThan(FOUNTAIN_POOL.inner);
  });
});
