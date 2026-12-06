import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, initPhysics, Simulation, MAINLAND, TICK_DT, type InputCommand } from '@game/shared';
import { relativeCost } from './cpu-calibration';
import { INPUT_CREDIT_CAP, Room } from './room';

beforeAll(() => initPhysics());

const input = (seq: number, buttons = 0): InputCommand => ({ seq, moveX: 0, moveZ: -1, yaw: 0, buttons });

describe('Room', () => {
  it('applies one input per tick and acknowledges it', () => {
    const room = new Room();
    const p = room.addPlayer();
    room.receiveInputs(p.id, [input(1), input(2)]);
    room.step();
    expect(p.ack).toBe(1);
    room.step();
    expect(p.ack).toBe(2);
  });

  it('ignores duplicate inputs from redundant sends', () => {
    const room = new Room();
    const p = room.addPlayer();
    room.receiveInputs(p.id, [input(1), input(2)]);
    room.receiveInputs(p.id, [input(1), input(2)]);
    expect(p.queue.map((i) => i.seq)).toEqual([1, 2]);
    room.step();
    room.receiveInputs(p.id, [input(1), input(2), input(3)]);
    expect(p.queue.map((i) => i.seq)).toEqual([2, 3]);
  });

  it('catches up on a backlog instead of dropping it (regression for old #470)', () => {
    const room = new Room();
    const p = room.addPlayer();
    const start = { ...room.state(p.id)! };
    const inputs = Array.from({ length: 20 }, (_, i) => input(i + 1));
    room.receiveInputs(p.id, inputs);
    let ticks = 0;
    while (p.queue.length) {
      room.step();
      ticks++;
    }
    expect(p.ack).toBe(20);
    expect(ticks).toBeLessThan(20);
    // Every input was applied once, in order: the result equals a fresh simulation of the same inputs.
    const check = new Simulation(MAINLAND);
    check.spawnVehicles();
    check.setPlayer(1, start);
    for (const i of inputs) check.applyInput(1, i, TICK_DT);
    expect(room.state(p.id)).toEqual(check.players.get(1));
  });

  it('holds a client that sends faster than the tick rate to one input a tick once its bank is spent (speed hack)', () => {
    const room = new Room();
    const p = room.addPlayer();
    let seq = 0;
    let applied = 0;
    const apply = room.sim.applyInput.bind(room.sim);
    room.sim.applyInput = (id, cmd, dt) => {
      if (id === p.id) applied++;
      return apply(id, cmd, dt);
    };
    // Two inputs per tick, for 20 s: a backlog the old catch-up would have drained at up to 4 a tick, forever.
    for (let t = 0; t < 600; t++) {
      room.receiveInputs(p.id, [input(++seq), input(++seq)]);
      room.step();
    }
    // One per tick plus the bank, never the 1200 sent (the rest waits, then falls off the queue).
    expect(applied).toBeLessThanOrEqual(600 + INPUT_CREDIT_CAP);
    expect(applied).toBeGreaterThanOrEqual(600);
  });

  it('keeps an honest client\u2019s stall catch-up exactly as before, again and again', () => {
    const room = new Room();
    const p = room.addPlayer();
    let seq = 0;
    for (let round = 0; round < 20; round++) {
      // 30 steady ticks, then a 1 s stall whose 30 inputs all land at once.
      for (let t = 0; t < 30; t++) {
        room.receiveInputs(p.id, [input(++seq)]);
        room.step();
      }
      for (let t = 0; t < 30; t++) room.step();
      room.receiveInputs(p.id, Array.from({ length: 30 }, () => input(++seq)));
      for (let t = 0; t < 12; t++) {
        room.receiveInputs(p.id, [input(++seq)]);
        room.step();
      }
      // Caught up within 12 ticks every round: the bank refills while the stall's ticks pass.
      expect(p.queue.length).toBeLessThanOrEqual(2);
    }
  });

  it('credits ticks the server skipped after a stall, so that backlog drains too', () => {
    const room = new Room();
    const p = room.addPlayer();
    let seq = 0;
    for (let t = 0; t < 30; t++) {
      room.receiveInputs(p.id, [input(++seq)]);
      room.step();
    }
    // The server forgave 80 ticks of debt; the client sent an input for each, with no idle tick to refill the bank.
    room.receiveInputs(p.id, Array.from({ length: 80 }, () => input(++seq)));
    room.creditSkippedTicks(80);
    for (let t = 0; t < 60; t++) {
      room.receiveInputs(p.id, [input(++seq)]);
      room.step();
    }
    expect(p.queue.length).toBeLessThanOrEqual(2);
    // And a second stall straight after drains as well.
    room.receiveInputs(p.id, Array.from({ length: 80 }, () => input(++seq)));
    room.creditSkippedTicks(80);
    for (let t = 0; t < 60; t++) {
      room.receiveInputs(p.id, [input(++seq)]);
      room.step();
    }
    expect(p.queue.length).toBeLessThanOrEqual(2);
  });

  it('does not move a player whose input is late', () => {
    const room = new Room();
    const p = room.addPlayer();
    const before = { ...room.state(p.id)! };
    room.step();
    room.step();
    expect(room.state(p.id)).toEqual(before);
  });

  it('spawns players apart and removes them', () => {
    const room = new Room();
    const a = room.addPlayer();
    const b = room.addPlayer();
    const sa = room.state(a.id)!;
    const sb = room.state(b.id)!;
    expect(Math.hypot(sa.x - sb.x, sa.z - sb.z)).toBeGreaterThan(1);
    room.removePlayer(a.id);
    expect(room.snapshotPlayers().map((s) => s.id)).toEqual([b.id]);
  });

  it('caps a runaway queue', () => {
    const room = new Room();
    const p = room.addPlayer();
    room.receiveInputs(p.id, Array.from({ length: 500 }, (_, i) => input(i + 1)));
    expect(p.queue.length).toBeLessThanOrEqual(90);
    expect(p.queue.at(-1)?.seq).toBe(500);
  });

  it('lets a player get into the parked car and frees it when they leave the room', () => {
    const room = new Room();
    const p = room.addPlayer();
    const car = room.sim.vehicles.get(1)!;
    const s = room.state(p.id)!;
    // Stand next to the car and press use.
    room.sim.setPlayer(p.id, { ...s, x: car.x - 2, z: car.z });
    room.receiveInputs(p.id, [input(1, Buttons.Use)]);
    room.step();
    expect(room.state(p.id)!.vehicle).toBe(car.id);
    expect(car.driver).toBe(p.id);
    room.removePlayer(p.id);
    expect(car.driver).toBe(0);
  });

  it('burns the driven car\'s fuel on the server and sends the tank in the snapshot', () => {
    const room = new Room();
    const p = room.addPlayer();
    const car = room.sim.vehicles.get(1)!;
    room.sim.setPlayer(p.id, { ...room.state(p.id)!, x: car.x - 2, z: car.z });
    room.receiveInputs(p.id, [input(1, Buttons.Use)]);
    room.step();
    expect(room.snapshotVehicles().find((v) => v.id === 1)!.fuel).toBeGreaterThan(99.99);
    room.receiveInputs(p.id, Array.from({ length: 150 }, (_, i) => input(i + 2)));
    // Until all 150 are applied (a backlog goes MAX_INPUTS_PER_TICK a tick); after that the driver has gone quiet.
    for (let i = 0; i < 150 && p.queue.length; i++) room.step();
    const fuel = room.snapshotVehicles().find((v) => v.id === 1)!.fuel;
    expect(fuel).toBeLessThan(100);
    expect(fuel).toBeGreaterThan(99);
    // Nobody else's car burns.
    expect(room.snapshotVehicles().filter((v) => v.id !== 1).every((v) => v.fuel === 100)).toBe(true);
  });

  it('keeps a mean tick under budget with 16 players walking (0.5 CPU target: < 4 ms)', () => {
    const room = new Room();
    const players = Array.from({ length: 16 }, () => room.addPlayer());
    let seq = 0;
    const tick = (t: number) => {
      seq++;
      for (const p of players) room.receiveInputs(p.id, [{ seq, moveX: Math.sin(t / 20), moveZ: -1, yaw: p.id, buttons: 0 }]);
      room.step();
    };
    for (let t = 0; t < 60; t++) tick(t); // warm up the JIT
    // Timed against a fixed workload run beside it, not the wall clock, so a busy runner (other test files, typecheck
    // and lint on the same cores) slows both sides and doesn't fail the test. A tick costs about 1.4 calibration runs
    // (1.2 to 2.0 with every core busy); 4 runs is about 1 ms on a fast machine and 2 ms on a CI runner, the old
    // wall-clock limit, which keeps a 2x margin on the 4 ms target at Render's 0.5 CPU. The perf job's server check
    // measures the real tick at production limits.
    expect(relativeCost(tick)).toBeLessThan(4);
  });

  it('dispose frees the physics world, and rooms that come and go leak nothing', () => {
    setFlagsFromString('--expose_gc');
    const gc = runInNewContext('gc') as () => void;
    const options = { traffic: 40, peds: 60, police: true, marine: true };
    const cycle = (): void => {
      const room = new Room(undefined, options);
      const p = room.addPlayer();
      for (let i = 1; i <= 30; i++) {
        room.receiveInputs(p.id, [input(i, Buttons.Sprint)]);
        room.step();
      }
      room.dispose();
      expect(room.players.size).toBe(0);
      // The Rapier world is gone: using it now throws instead of touching freed memory.
      expect(() => room.sim.physics.world.step()).toThrow();
    };
    // Warm up the JIT and the WASM allocator first.
    for (let i = 0; i < 4; i++) cycle();
    gc();
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < 12; i++) cycle();
    gc();
    // A leaked room holds megabytes (its simulation, NPCs and maps); measured noise is about 0.1 MB.
    expect(process.memoryUsage().heapUsed - before).toBeLessThan(2_000_000);
  });
});
