import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, initPhysics, MAX_HEALTH, MoveMode } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/**
 * A client whose tab is hidden (alt-tabbed to a chat app, a phone locked) stops sending inputs: the browser stops
 * drawing frames, and inputs are sampled per frame. The server used to step a player only on their inputs, so whoever
 * went quiet mid-jump or mid-fall hung in the air where everyone else could see them until they came back.
 */
describe('a player whose client goes quiet', () => {
  function setup() {
    const room = new Room();
    const a = room.addPlayer();
    room.step();
    const at = room.spawnPoint(a.id);
    room.sim.setPlayer(a.id, { x: at.x, y: 0, z: at.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    let seq = 0;
    const send = (buttons = 0) => {
      room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, buttons, view: room.tick }]);
      room.step();
    };
    return { room, id: a.id, send, seq: () => seq };
  }

  it('mid-jump, comes down to the floor instead of hanging in the air', () => {
    const { room, id, send } = setup();
    send(Buttons.Jump);
    for (let i = 0; i < 6; i++) send();
    const up = room.sim.players.get(id)!;
    expect(up.y).toBeGreaterThan(0.5);
    // The tab is hidden: nothing more arrives.
    for (let i = 0; i < 90; i++) room.step();
    const p = room.sim.players.get(id)!;
    expect(p.y).toBeLessThan(0.05);
    expect(p.mode ?? MoveMode.Walk).toBe(MoveMode.Walk);
  });

  it('falling, lands', () => {
    const { room, id } = setup();
    const p0 = room.sim.players.get(id)!;
    room.sim.setPlayer(id, { ...p0, y: 6, mode: MoveMode.Fall, move: 0, side: 0 });
    for (let i = 0; i < 120; i++) room.step();
    expect(room.sim.players.get(id)!.y).toBeLessThan(0.05);
  });

  it('a short stall does nothing on its own: the late inputs are applied as the client predicted them', () => {
    const { room, id, send } = setup();
    send(Buttons.Jump);
    send();
    const y = room.sim.players.get(id)!.y;
    for (let i = 0; i < 10; i++) room.step();
    expect(room.sim.players.get(id)!.y).toBe(y);
  });

  it('the stand-in steps never acknowledge an input, so the client replays everything it sent when it comes back', () => {
    const { room, id, send, seq } = setup();
    send(Buttons.Jump);
    for (let i = 0; i < 90; i++) room.step();
    expect(room.players.get(id)!.ack).toBe(seq());
  });
});
