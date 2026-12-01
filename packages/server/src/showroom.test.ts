import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, carClassIndex, initPhysics, SHOWROOM_CARS, TURNTABLE, TURNTABLES, type InputCommand } from '@game/shared';
import { Room } from './room';
import { SHOWROOM_RETURN_SECONDS } from './showroom';

beforeAll(() => initPhysics());

const T = TURNTABLES[0]!;
const CAR = SHOWROOM_CARS[0]!;

function setup() {
  const room = new Room(undefined, { traffic: 0, peds: 0, startingCash: 0 });
  const id = room.addPlayer().id;
  room.step();
  let seq = 0;
  const send = (input: Omit<InputCommand, 'seq'>, ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(id, [{ ...input, seq: ++seq, view: room.tick }]);
      room.step();
    }
  };
  const put = (x: number, z: number, y = 0) => {
    Object.assign(room.sim.players.get(id)!, { x, y, z, vx: 0, vz: 0, vehicle: 0 });
    room.sim.physics.placeCharacter(id, x, y, z);
  };
  const me = () => room.sim.players.get(id)!;
  return { room, send, put, me };
}

const idle = { moveX: 0, moveZ: 0, yaw: 0, buttons: 0 };

describe('the casino turntable supercars', () => {
  it('are real Cheetahs on the turntables that turn with them while parked', () => {
    const { room, send } = setup();
    for (const c of SHOWROOM_CARS) {
      const v = room.sim.vehicles.get(c.id)!;
      expect(v).toBeDefined();
      expect(carClassIndex(c.id)).toBe(0);
      expect(Math.hypot(v.x - c.x, v.z - c.z)).toBeLessThan(0.5);
    }
    const yaw0 = room.sim.vehicles.get(CAR.id)!.yaw;
    send(idle, 60);
    const v = room.sim.vehicles.get(CAR.id)!;
    // Two seconds at TURNTABLE.spin, standing on the table's top.
    expect(v.yaw - yaw0).toBeCloseTo(TURNTABLE.spin * 2, 1);
    expect(v.y).toBeCloseTo(TURNTABLE.height, 2);
  });

  it('lets a walker step up onto a turntable and carries them round', () => {
    const { send, put, me } = setup();
    // South of the table, walking north onto its rim (the car in the middle sweeps out to about 2.5 m).
    put(T.x, T.z + T.radius + 0.8);
    for (let i = 0; i < 30 && me().z > T.z + 2.8; i++) send({ ...idle, moveZ: -1 });
    expect(me().z).toBeLessThan(T.z + 2.9);
    send(idle, 10);
    expect(me().y).toBeCloseTo(TURNTABLE.height, 1);
    // Standing still, they're carried round the centre: the same radius, a new angle.
    const r0 = Math.hypot(me().x - T.x, me().z - T.z);
    const a0 = Math.atan2(me().z - T.z, me().x - T.x);
    send(idle, 90);
    const r1 = Math.hypot(me().x - T.x, me().z - T.z);
    const a1 = Math.atan2(me().z - T.z, me().x - T.x);
    expect(r1).toBeCloseTo(r0, 1);
    expect(Math.abs(a1 - a0)).toBeGreaterThan(TURNTABLE.spin * 3 * 0.8);
    // Their own speed stays zero (the carry isn't fed back into the walk).
    expect(Math.hypot(me().vx, me().vz)).toBe(0);
  });

  it('can be stolen and driven off the table, and is back on it once left alone', () => {
    const { room, send, put, me } = setup();
    const v0 = room.sim.vehicles.get(CAR.id)!;
    // Beside the car on the table, then get in.
    put(v0.x + Math.cos(v0.yaw) * -1.9, v0.z + Math.sin(v0.yaw) * 1.9, TURNTABLE.height);
    send({ ...idle, buttons: Buttons.Use });
    expect(me().vehicle).toBe(CAR.id);
    send({ ...idle, moveZ: -1 }, 90);
    const v = room.sim.vehicles.get(CAR.id)!;
    expect(Math.hypot(v.x - T.x, v.z - T.z)).toBeGreaterThan(T.radius + 3);
    expect(v.y).toBeCloseTo(0, 1);
    // Out, and far away: after SHOWROOM_RETURN_SECONDS a fresh one stands on the table again.
    send({ ...idle, buttons: Buttons.Use });
    send(idle, 30);
    expect(me().vehicle).toBe(0);
    put(T.x + 300, T.z + 300);
    send(idle, (SHOWROOM_RETURN_SECONDS + 2) * 30);
    const back = room.sim.vehicles.get(CAR.id)!;
    expect(Math.hypot(back.x - CAR.x, back.z - CAR.z)).toBeLessThan(0.5);
  });
});
