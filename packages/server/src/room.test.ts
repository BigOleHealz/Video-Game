import { describe, expect, it } from 'vitest';
import { createPlayerState, stepPlayer, TICK_DT, type InputCommand } from '@game/shared';
import { Room } from './room';

const input = (seq: number): InputCommand => ({ seq, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 });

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
    const start = { ...p.state };
    const inputs = Array.from({ length: 20 }, (_, i) => input(i + 1));
    room.receiveInputs(p.id, inputs);
    let ticks = 0;
    while (p.queue.length) {
      room.step();
      ticks++;
    }
    expect(p.ack).toBe(20);
    expect(ticks).toBeLessThan(20);
    // Every input was applied once, in order: the result equals the client's own prediction.
    let expected = start;
    for (const i of inputs) expected = stepPlayer(expected, i, TICK_DT);
    expect(p.state).toEqual(expected);
  });

  it('does not move a player whose input is late', () => {
    const room = new Room();
    const p = room.addPlayer();
    const before = { ...p.state };
    room.step();
    room.step();
    expect(p.state).toEqual(before);
  });

  it('spawns players apart and removes them', () => {
    const room = new Room();
    const a = room.addPlayer();
    const b = room.addPlayer();
    expect(Math.hypot(a.state.x - b.state.x, a.state.z - b.state.z)).toBeGreaterThan(1);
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

  it('starts players on the ground', () => {
    expect(new Room().addPlayer().state.y).toBe(createPlayerState().y);
  });
});
