import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { Destruction, fracture, RUBBLE_HEIGHT } from './destruction';
import { initPhysics } from './physics';
import { Predictor } from './prediction';
import { Simulation } from './sim';
import { MAINLAND } from './world/mainland';
import type { InputCommand } from './input';

beforeAll(() => initPhysics());

const cafe = MAINLAND.buildings.find((b) => b.id === 'cafe')!;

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
    const d = new Destruction(MAINLAND);
    const ground = d.chunks.filter((c) => c.y - c.hy < 0.01 && c.hz < 0.2);
    const fallen = d.destroy([ground[0]!.id]);
    expect(fallen).toEqual([ground[0]!.id]);
  });

  it('collapses everything once nothing touches the ground', () => {
    const d = new Destruction(MAINLAND);
    const ground = d.chunks.filter((c) => c.y - c.hy < 0.01).map((c) => c.id);
    const fallen = d.destroy(ground);
    expect(fallen.length).toBe(d.chunks.length);
    expect(d.chunks.every((c) => !d.isAlive(c.id))).toBe(true);
  });

  it('applies a server list idempotently', () => {
    const d = new Destruction(MAINLAND);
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
    const sim = new Simulation(MAINLAND);
    carAtCafe(sim, 15);
    for (let seq = 1; seq <= 20; seq++) sim.applyInput(1, throttle(seq), TICK_DT);
    const v = sim.vehicles.get(1)!;
    expect(sim.destruction.destroyedCount).toBeGreaterThan(2);
    // Past the east wall's outer face, inside the café.
    expect(v.x).toBeLessThan(cafe.x + cafe.w / 2 - 1);
    expect(v.speed).toBeGreaterThan(5);
  });

  it('a slow nudge breaks nothing', () => {
    const sim = new Simulation(MAINLAND);
    carAtCafe(sim, 3);
    for (let seq = 1; seq <= 40; seq++) sim.applyInput(1, { ...throttle(seq), moveZ: 0 }, TICK_DT);
    expect(sim.destruction.destroyedCount).toBe(0);
  });

  it('the client predicts the crash in step with the server', () => {
    const server = new Simulation(MAINLAND);
    const client = new Simulation(MAINLAND);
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
    // 26 ticks: through the east wall and across the café, stopping short of its west wall (that
    // second crash would land in the last unacknowledged ticks, which the next snapshot corrects).
    for (let seq = 1; seq <= 26; seq++) {
      predictor.apply(throttle(seq));
      if (seq > 4) {
        server.applyInput(1, throttle(seq - 4), TICK_DT);
        sync(seq - 4);
      }
    }
    for (let seq = 23; seq <= 26; seq++) server.applyInput(1, throttle(seq), TICK_DT);
    expect(client.destruction.order.slice().sort()).toEqual(server.destruction.order.slice().sort());
    const s = server.vehicles.get(1)!;
    const c = client.vehicles.get(1)!;
    expect(Math.hypot(s.x - c.x, s.z - c.z)).toBeLessThan(1e-4);
  });
});

describe('rubble', () => {
  /** The ground-row panel in the middle of the café's east wall. */
  const eastPanel = (sim: Simulation) =>
    sim.destruction.chunks.find((c) => c.hx < c.hz && c.x > cafe.x && c.y - c.hy < 0.1 && Math.abs(c.z - cafe.z) < c.hz)!;
  const walkWest = (seq: number): InputCommand => ({ seq, moveX: 0, moveZ: -1, yaw: Math.PI / 2, buttons: 0 });

  it('a player walks up onto the rubble a fallen wall leaves', () => {
    const sim = new Simulation(MAINLAND);
    const panel = eastPanel(sim);
    // The panel and the one above it, as a car's impact breaks them: the gap is then full height.
    const above = sim.destruction.chunks.find((c) => c.x === panel.x && c.z === panel.z && c.y > panel.y)!;
    sim.breakChunks([panel.id, above.id]);
    sim.setPlayer(1, { x: panel.x + 4, y: 0, z: panel.z, vx: 0, vz: 0, yaw: Math.PI / 2, vehicle: 0 });
    let peak = 0;
    for (let seq = 1; seq <= 75; seq++) {
      sim.applyInput(1, walkWest(seq), TICK_DT);
      peak = Math.max(peak, sim.players.get(1)!.y);
    }
    const p = sim.players.get(1)!;
    expect(peak).toBeCloseTo(RUBBLE_HEIGHT, 1);
    // Through the gap and into the café.
    expect(p.x).toBeLessThan(panel.x - 1);
  });

  it('a standing wall still blocks, so the rubble is what lets the player through', () => {
    const sim = new Simulation(MAINLAND);
    const panel = eastPanel(sim);
    sim.setPlayer(1, { x: panel.x + 4, y: 0, z: panel.z, vx: 0, vz: 0, yaw: Math.PI / 2, vehicle: 0 });
    for (let seq = 1; seq <= 75; seq++) sim.applyInput(1, walkWest(seq), TICK_DT);
    expect(sim.players.get(1)!.x).toBeGreaterThan(panel.x);
  });

  it('cars roll over rubble without stopping', () => {
    const sim = new Simulation(MAINLAND);
    carAtCafe(sim, 15);
    for (let seq = 1; seq <= 20; seq++) sim.applyInput(1, throttle(seq), TICK_DT);
    // Back out east over the rubble the crash left, then drive in again: rubble never stops the car.
    const v = sim.vehicles.get(1)!;
    // Teleported, so the body is settled and the car isn't still turning from the crash.
    sim.setVehicle({ ...v, x: cafe.x + cafe.w / 2 + 3, z: cafe.z, yaw: Math.PI / 2, speed: 4, lateral: 0, spin: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0 });
    // The car never slows on the way in (traction-limited launch, so a second longer than a wall-free sprint test).
    let slowest = Infinity;
    for (let seq = 21; seq <= 50; seq++) {
      sim.applyInput(1, throttle(seq), TICK_DT);
      slowest = Math.min(slowest, sim.vehicles.get(1)!.speed);
    }
    expect(slowest).toBeGreaterThan(4);
    expect(sim.vehicles.get(1)!.x).toBeLessThan(cafe.x + cafe.w / 2 - 2);
  });
});
