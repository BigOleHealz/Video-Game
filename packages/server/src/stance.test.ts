import { beforeAll, describe, expect, it } from 'vitest';
import { AIM_HEIGHTS, Buttons, initPhysics, LEDGE_TICKS, MAX_HEALTH, MoveMode, PRONE_DOWN_TICKS, Stance, WEAPONS, type InputCommand } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** Two players in the avenue, B standing 12 m north (-Z) of A. */
function duel() {
  const room = new Room();
  const a = room.addPlayer();
  const b = room.addPlayer();
  room.sim.setPlayer(a.id, { x: -2, y: 0, z: 10, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.sim.setPlayer(b.id, { x: -2, y: 0, z: -2, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.step();
  let seq = 0;
  /** A aims at B, `dy` over B's feet, from A's own aim height. */
  const aimAt = (dy: number, buttons = Buttons.Fire): InputCommand => {
    const sa = room.state(a.id)!;
    const sb = room.state(b.id)!;
    const ox = sa.x + 0.55;
    const yaw = Math.atan2(-(sb.x - ox), -(sb.z - sa.z));
    const from = sa.y + AIM_HEIGHTS[sa.stance ?? 0]!;
    const pitch = Math.atan2(sb.y + dy - from, Math.hypot(sb.x - ox, sb.z - sa.z));
    return { seq: 0, moveX: 0, moveZ: 0, yaw, pitch, buttons };
  };
  const send = (id: number, input: InputCommand, ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(id, [{ ...input, seq: ++seq, view: room.tick }]);
      room.step();
    }
  };
  return { room, a, b, aimAt, send };
}

const idle = (buttons = 0): InputCommand => ({ seq: 0, moveX: 0, moveZ: 0, yaw: 0, buttons });

describe('crouch and prone in a fight', () => {
  it('a crouched target ducks under a shot at standing chest height, but not one aimed low', () => {
    const { room, a, b, aimAt, send } = duel();
    send(b.id, idle(Buttons.Crouch));
    expect(room.snapshotPlayers().find((p) => p.id === b.id)?.stance).toBe(Stance.Crouch);
    send(a.id, aimAt(1.3));
    expect(room.combat.takeShots().at(-1)).toMatchObject({ target: 0 });
    expect(room.state(b.id)!.health).toBe(MAX_HEALTH);
    send(a.id, idle(), WEAPONS[0]!.interval);
    send(a.id, aimAt(0.6));
    expect(room.combat.takeShots().at(-1)).toMatchObject({ target: b.id });
  });

  it('can\'t fire while getting down onto the belly; once down, shots leave from low', () => {
    const { room, a, aimAt, send } = duel();
    send(a.id, idle(Buttons.Prone));
    room.combat.takeShots();
    send(a.id, aimAt(0.3), PRONE_DOWN_TICKS - 2);
    expect(room.combat.takeShots()).toHaveLength(0);
    send(a.id, idle(), 4);
    send(a.id, aimAt(0.3));
    const shot = room.combat.takeShots().at(-1);
    expect(shot).toBeDefined();
    expect(shot!.from[1]).toBeCloseTo(room.state(a.id)!.y + AIM_HEIGHTS[2], 3);
  });

  it('can\'t fire with both hands on a ledge', () => {
    const { room, a, aimAt, send } = duel();
    const sa = room.state(a.id)!;
    // Partway up a 1.2 m wall just behind them (south), as a jump at it would start.
    Object.assign(sa, { mode: MoveMode.Ledge, move: 0, side: 0, yaw: Math.PI, ledge: { x: sa.x, z: sa.z + 0.8, top: 1.2, reach: 0.45 } });
    room.combat.takeShots();
    send(a.id, aimAt(1), LEDGE_TICKS[0] - 2);
    expect(room.combat.takeShots()).toHaveLength(0);
  });
});
