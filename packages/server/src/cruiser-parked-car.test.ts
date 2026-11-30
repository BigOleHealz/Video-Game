import { beforeAll, expect, it } from 'vitest';
import { CITY, initPhysics } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

// Regression: a cruiser pulling up on a suspect standing by the spawn drove into the Cheetah parked in the lane and kept
// pushing, shoving it 8 m down the road into the middle of it, where it held up the traffic both ways.
it('a cruiser pulling up on a suspect stops at a parked car instead of shoving it down the road', () => {
  const room = new Room(CITY, { seed: 1, police: true });
  for (let t = 0; t < 30 * 3; t++) room.step();
  const a = room.addPlayer();
  const p = room.sim.players.get(a.id)!;
  room.sim.setPlayer(a.id, { ...p, x: 6.5, z: 40 });
  const parked = { ...room.sim.vehicles.get(1)! };
  let touched = false;
  const bump = room.sim.onBump;
  room.sim.onBump = (v, other, closing, nx, nz, c) => {
    if (v.police && other.id === 1) touched = true;
    bump?.(v, other, closing, nx, nz, c);
  };
  room.police.record(a.id, 'defeat', room.tick);
  for (let t = 0; t < 30 * 50; t++) {
    room.receiveInputs(a.id, [{ seq: t + 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }]);
    room.step();
  }
  // The scene this guards: a cruiser did come up against the parked car.
  expect(touched).toBe(true);
  const car = room.sim.vehicles.get(1)!;
  expect(Math.hypot(car.x - parked.x, car.z - parked.z)).toBeLessThan(1);
}, 60_000);
