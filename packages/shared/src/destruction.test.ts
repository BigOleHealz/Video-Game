import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { Destruction, fracture } from './destruction';
import { initPhysics } from './physics';
import { Predictor } from './prediction';
import { Simulation } from './sim';
import { SLICE_BLOCK } from './world/block';
import type { InputCommand } from './input';

beforeAll(() => initPhysics());

const cafe = SLICE_BLOCK.buildings.find((b) => b.id === 'cafe')!;

describe('fracture', () => {
  it('splits the café into wall panels and roof tiles that stay inside its footprint', () => {
    const chunks = fracture(cafe, 0);
    expect(chunks.length).toBeGreaterThan(60);
    for (const c of chunks) {
      expect(c.x - c.hx).toBeGreaterThanOrEqual(cafe.x - cafe.w / 2 - 1e-9);
      expect(c.x + c.hx).toBeLessThanOrEqual(cafe.x + cafe.w / 2 + 1e-9);
      expect(c.z - c.hz).toBeGreaterThanOrEqual(cafe.z - cafe.d / 2 - 1e-9);
      expect(c.z + c.hz).toBeLessThanOrEqual(cafe.z + cafe.d / 2 + 1e-9);
      expect(c.y + c.hy).toBeLessThanOrEqual(cafe.h + 1e-9);
    }
    // Same input, same chunks: the ids are the network ids.
    expect(fracture(cafe, 0)).toEqual(chunks);
  });
});

describe('Destruction', () => {
  it('keeps panels that are still held up from the side', () => {
    const d = new Destruction(SLICE_BLOCK);
    const ground = d.chunks.filter((c) => c.y - c.hy < 0.01 && c.hz < 0.2);
    const fallen = d.destroy([ground[0]!.id]);
    expect(fallen).toEqual([ground[0]!.id]);
  });

  it('collapses everything once nothing touches the ground', () => {
    const d = new Destruction(SLICE_BLOCK);
    const ground = d.chunks.filter((c) => c.y - c.hy < 0.01).map((c) => c.id);
    const fallen = d.destroy(ground);
    expect(fallen.length).toBe(d.chunks.length);
    expect(d.chunks.every((c) => !d.isAlive(c.id))).toBe(true);
  });

  it('applies a server list idempotently', () => {
    const d = new Destruction(SLICE_BLOCK);
    expect(d.apply([3, 4, 3])).toEqual([3, 4]);
    expect(d.apply([4, 9999])).toEqual([]);
    expect(d.order).toEqual([3, 4]);
  });
});

/** A car already moving at `speed` toward the café's east wall, driven by player 1. */
function carAtCafe(sim: Simulation, speed: number): void {
  sim.spawnVehicles();
  const v = sim.vehicles.get(1)!;
  sim.setVehicle({ ...v, x: cafe.x + cafe.w / 2 + 3, z: cafe.z, yaw: Math.PI / 2, speed, driver: 1 });
  sim.setPlayer(1, { x: v.x, y: 0, z: v.z, vx: 0, vz: 0, yaw: 0, vehicle: 1 });
}
const throttle = (seq: number): InputCommand => ({ seq, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 });

describe('cars and buildings', () => {
  it('a fast car smashes through the wall and keeps going', () => {
    const sim = new Simulation(SLICE_BLOCK);
    carAtCafe(sim, 15);
    for (let seq = 1; seq <= 20; seq++) sim.applyInput(1, throttle(seq), TICK_DT);
    const v = sim.vehicles.get(1)!;
    expect(sim.destruction.destroyedCount).toBeGreaterThan(2);
    // Past the east wall's outer face, inside the café.
    expect(v.x).toBeLessThan(cafe.x + cafe.w / 2 - 1);
    expect(v.speed).toBeGreaterThan(5);
  });

  it('a slow nudge breaks nothing', () => {
    const sim = new Simulation(SLICE_BLOCK);
    carAtCafe(sim, 3);
    for (let seq = 1; seq <= 40; seq++) sim.applyInput(1, { ...throttle(seq), moveZ: 0 }, TICK_DT);
    expect(sim.destruction.destroyedCount).toBe(0);
  });

  it('the client predicts the crash in step with the server', () => {
    const server = new Simulation(SLICE_BLOCK);
    const client = new Simulation(SLICE_BLOCK);
    carAtCafe(server, 15);
    const predictor = new Predictor(client, 1);
    let sent = 0;
    const sync = (ack: number) => {
      // The server streams chunk losses before the snapshot's state, as the client applies them.
      client.applyDestroyed(server.destruction.order.slice(sent));
      sent = server.destruction.order.length;
      predictor.reconcile({ ...server.players.get(1)! }, [...server.vehicles.values()].map((v) => ({ ...v })), ack);
    };
    sync(0);
    for (let seq = 1; seq <= 30; seq++) {
      predictor.apply(throttle(seq));
      if (seq > 4) {
        server.applyInput(1, throttle(seq - 4), TICK_DT);
        sync(seq - 4);
      }
    }
    for (let seq = 27; seq <= 30; seq++) server.applyInput(1, throttle(seq), TICK_DT);
    expect(client.destruction.order.slice().sort()).toEqual(server.destruction.order.slice().sort());
    const s = server.vehicles.get(1)!;
    const c = client.vehicles.get(1)!;
    expect(Math.hypot(s.x - c.x, s.z - c.z)).toBeLessThan(1e-4);
  });
});
