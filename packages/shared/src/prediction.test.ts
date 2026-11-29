import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { Buttons } from './movement';
import { initPhysics } from './physics';
import { Predictor } from './prediction';
import { Simulation, type SimPlayer } from './sim';
import { SLICE_BLOCK } from './world/block';
import type { InputCommand } from './input';

beforeAll(() => initPhysics());

const walk = (seq: number, buttons = 0): InputCommand => ({ seq, moveX: 0.3, moveZ: -1, yaw: 0.2, buttons });
const start = (): SimPlayer => ({ x: SLICE_BLOCK.spawn.x, y: 0, z: SLICE_BLOCK.spawn.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });

/** A server and a client simulation of the same world. */
function pair() {
  const server = new Simulation(SLICE_BLOCK);
  const client = new Simulation(SLICE_BLOCK);
  server.spawnVehicles();
  server.setPlayer(1, start());
  const predictor = new Predictor(client, 1);
  const sync = (ack: number) => predictor.reconcile({ ...server.players.get(1)! }, [...server.vehicles.values()].map((v) => ({ ...v })), ack);
  sync(0);
  return { server, predictor, sync };
}

describe('Predictor', () => {
  it('matches the server exactly with latency, with no visible correction', () => {
    const { server, predictor, sync } = pair();
    for (let seq = 1; seq <= 60; seq++) {
      predictor.apply(walk(seq));
      if (seq > 5) {
        server.applyInput(1, walk(seq - 5), TICK_DT);
        sync(seq - 5);
      }
    }
    expect(predictor.pendingCount).toBe(5);
    const visual = predictor.visual;
    expect(visual.x).toBeCloseTo(predictor.state!.x, 6);
    expect(visual.z).toBeCloseTo(predictor.state!.z, 6);
  });

  it('predicts getting into the car and driving, in step with the server', () => {
    const { server, predictor, sync } = pair();
    // Walk to the car (it is a few metres up the avenue from the spawn), then get in and drive.
    const car = SLICE_BLOCK.vehicles[0]!;
    const inputs: InputCommand[] = [];
    let seq = 0;
    // Face the car and walk toward it.
    const yaw = Math.atan2(-(car.x - SLICE_BLOCK.spawn.x), -(car.z - SLICE_BLOCK.spawn.z));
    for (let i = 0; i < 60; i++) inputs.push({ seq: ++seq, moveX: 0, moveZ: -1, yaw, buttons: 0 });
    inputs.push({ seq: ++seq, moveX: 0, moveZ: 0, yaw, buttons: Buttons.Use });
    for (let i = 0; i < 60; i++) inputs.push({ seq: ++seq, moveX: i > 30 ? 0.5 : 0, moveZ: -1, yaw, buttons: 0 });
    for (const [i, input] of inputs.entries()) {
      predictor.apply(input);
      if (i >= 4) {
        server.applyInput(1, inputs[i - 4]!, TICK_DT);
        sync(inputs[i - 4]!.seq);
      }
    }
    expect(server.players.get(1)!.vehicle).toBe(1);
    expect(predictor.state!.vehicle).toBe(1);
    // The car has moved off and the client agrees with the server once it catches up.
    for (let i = inputs.length - 4; i < inputs.length; i++) server.applyInput(1, inputs[i]!, TICK_DT);
    sync(inputs.at(-1)!.seq);
    const v = server.vehicles.get(1)!;
    expect(Math.hypot(v.x - car.x, v.z - car.z)).toBeGreaterThan(5);
    expect(predictor.vehicle!.x).toBeCloseTo(v.x, 6);
    expect(predictor.vehicle!.z).toBeCloseTo(v.z, 6);
  });

  it('blends a correction out over time instead of snapping', () => {
    const { server, predictor, sync } = pair();
    for (let seq = 1; seq <= 10; seq++) predictor.apply(walk(seq));
    const shown = predictor.visual;
    // The server disagrees by half a metre (say, a shove the client didn't predict).
    for (let seq = 1; seq <= 10; seq++) server.applyInput(1, walk(seq), TICK_DT);
    const p = server.players.get(1)!;
    p.x += 0.5;
    sync(10);
    expect(predictor.visual.x).toBeCloseTo(shown.x, 6);
    for (let i = 0; i < 40; i++) predictor.decay(1 / 60);
    expect(predictor.visual.x).toBeCloseTo(p.x, 3);
  });

  it('snaps on a teleport', () => {
    const { server, predictor, sync } = pair();
    predictor.apply(walk(1));
    const p = server.players.get(1)!;
    p.x = 0;
    p.z = 50;
    sync(1);
    expect(predictor.visual.x).toBeCloseTo(0, 6);
    expect(predictor.visual.z).toBeCloseTo(50, 6);
  });

  it('handles sequence wrap-around', () => {
    const { predictor, sync } = pair();
    predictor.apply(walk(0xfffffffe));
    predictor.apply(walk(0xffffffff));
    predictor.apply(walk(0));
    sync(0xffffffff);
    expect(predictor.pendingCount).toBe(1);
  });
});
