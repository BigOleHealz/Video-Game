import { beforeAll, describe, expect, it } from 'vitest';
import { AIM_HEIGHT, aimRay, Buttons, initPhysics, MAINLAND, MAX_HEALTH, Weapon, type InputCommand } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const CAR = MAINLAND.vehicles[0]!;

/** A standing 2 m west of the parked car with the carbine, facing -Z. */
function scene() {
  const room = new Room();
  const a = room.addPlayer();
  room.sim.setPlayer(a.id, { x: CAR.x - 2, y: 0, z: CAR.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.step();
  let seq = 0;
  const send = (input: Omit<InputCommand, 'seq'>, ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(a.id, [{ ...input, seq: ++seq, view: room.tick }]);
      room.step();
    }
  };
  const me = () => room.snapshotPlayers().find((p) => p.id === a.id)!;
  return { room, a, send, me };
}

describe('aiming down the sights', () => {
  it('tells everyone a player is aiming down the sights, and stops when they let go', () => {
    const { send, me } = scene();
    send({ moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: Buttons.Aim | Buttons.Sights });
    expect(me().sights).toBe(true);
    send({ moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: Buttons.Aim });
    expect(me().sights).toBeUndefined();
  });

  it('fires from the eye down the sights, from over the shoulder otherwise', () => {
    const { room, a, send } = scene();
    room.combat.takeShots();
    const yaw = Math.PI / 2;
    send({ moveX: 0, moveZ: 0, yaw, pitch: 0, buttons: Buttons.Aim | Buttons.Sights | Buttons.Fire });
    const [eyeShot] = room.combat.takeShots();
    const p = room.state(a.id)!;
    const eye = aimRay(p.x, p.y, p.z, yaw, 0, AIM_HEIGHT, true);
    expect(eyeShot!.from[0]).toBeCloseTo(eye.ox, 3);
    expect(eyeShot!.from[1]).toBeCloseTo(eye.oy, 3);
    expect(eyeShot!.from[2]).toBeCloseTo(eye.oz, 3);
    send({ moveX: 0, moveZ: 0, yaw, pitch: 0, buttons: 0 }, 10);
    room.combat.takeShots();
    send({ moveX: 0, moveZ: 0, yaw, pitch: 0, buttons: Buttons.Fire });
    const [hipShot] = room.combat.takeShots();
    const q = room.state(a.id)!;
    const hip = aimRay(q.x, q.y, q.z, yaw, 0, AIM_HEIGHT);
    expect(hipShot!.from[0]).toBeCloseTo(hip.ox, 3);
    expect(hipShot!.from[2]).toBeCloseTo(hip.oz, 3);
  });

  it('means nothing with fists, or at the wheel where the right mouse is the drive-by', () => {
    const { room, send, me } = scene();
    send({ moveX: 0, moveZ: 0, yaw: 0, pitch: 0, select: Weapon.Fists, buttons: 0 }, 20);
    send({ moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: Buttons.Aim | Buttons.Sights });
    expect(me().sights).toBeUndefined();
    send({ moveX: 0, moveZ: 0, yaw: 0, pitch: 0, select: Weapon.Carbine, buttons: 0 }, 20);
    send({ moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons: Buttons.Use });
    expect(room.state(me().id)!.vehicle).toBe(1);
    send({ moveX: 0, moveZ: 0, yaw: 1.2, pitch: 0, buttons: Buttons.Aim | Buttons.Sights });
    expect(me().sights).toBeUndefined();
    expect(me().driveBy).toBeCloseTo(1.2, 6);
  });
});
