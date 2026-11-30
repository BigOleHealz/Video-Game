import { beforeAll, expect, it } from 'vitest';
import { Buttons, CAR_CLASSES, carClassIndex, CITY, createVehicle, initPhysics, VEHICLE_HEALTH } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** The first car id of a traffic class. */
const idOf = (cls: string) => {
  for (let id = 500; id < 2000; id++) if (CAR_CLASSES[carClassIndex(id)]!.id === cls) return id;
  throw new Error(cls);
};

// Regression: flat out off the causeway's north end, the Cheetah T-boned a sedan crossing at the first junction
// (z -160) and went from 250 to 0 in one hit, because crash damage was still tuned for a 30 m/s top speed.
it('the Cheetah at full speed T-boning a crossing sedan is badly hurt but not wrecked in one hit', () => {
  const room = new Room(CITY, { traffic: 0, peds: 0, police: false, cruisers: false, drawbridges: false, spawn: { x: 4.5, z: 46, yaw: 0 } });
  const a = room.addPlayer();
  let seq = 0;
  const send = (moveZ: number, buttons = 0) => room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ, yaw: 0, buttons }]);
  for (let t = 0; t < 10; t++) {
    send(0, t === 2 ? Buttons.Use : 0);
    room.step();
  }
  expect(room.sim.players.get(a.id)!.vehicle).toBe(1);
  // Off the causeway's north ramp at 52 m/s, 25 m short of a sedan stopped across the lane.
  room.sim.setVehicle({ ...room.sim.vehicles.get(1)!, x: 2.5, y: room.sim.physics.carGround(2.5, -135).y, z: -135, speed: 52 });
  const car = room.sim.vehicles.get(1)!;
  const sedan = idOf('sedan');
  room.sim.setVehicle(createVehicle(sedan, 2.5, -160, Math.PI / 2));
  let bumped = false;
  const bump = room.sim.onBump;
  room.sim.onBump = (v, other, closing, nx, nz, c) => {
    if (v.id === 1 && other.id === sedan) bumped = true;
    bump?.(v, other, closing, nx, nz, c);
  };
  for (let t = 0; t < 30 && !bumped; t++) {
    send(-1);
    room.step();
  }
  expect(bumped).toBe(true);
  room.step();
  expect(car.health).toBeLessThan(0.75 * VEHICLE_HEALTH);
  expect(car.health).toBeGreaterThan(0);
  expect(car.wrecked).toBeFalsy();
});
