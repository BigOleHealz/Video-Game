import { beforeAll, describe, expect, it } from 'vitest';
import {
  BASE_PICKUP_SPOTS,
  Buttons,
  CITY,
  CITY_WITH_BASE,
  initPhysics,
  isDead,
  isMortar,
  mortarAim,
  mortarClear,
  LOADOUTS,
  MAX_HEALTH,
  mortarPitchFor,
  mortarShot,
  MORTAR_TUBE_FORWARD,
  TICK_DT,
  Weapon,
  weaponBit,
  WEAPONS,
  type InputCommand,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A at (-2, 10) facing north up the street with a mortar in hand, B `gap` metres beyond the tube. No traffic or police. */
function range(gap: number, world = CITY) {
  const room = new Room(world, { police: false, cruisers: false, traffic: 0, peds: 0 });
  const a = room.addPlayer();
  const b = room.addPlayer();
  room.sim.setPlayer(a.id, { x: -2, y: 0, z: 10, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.sim.setPlayer(b.id, { x: -2, y: 0, z: 10 - MORTAR_TUBE_FORWARD - gap, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  let seq = 0;
  const send = (id: number, buttons = 0, extra: Partial<InputCommand> = {}, ticks = 1): void => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, view: room.tick, buttons, ...extra }]);
      room.step();
    }
  };
  room.step();
  expect(room.combat.give(a.id, Weapon.Mortar, room.tick)).toBe(true);
  send(a.id, 0, { select: Weapon.Mortar });
  for (let i = 0; i < 10; i++) room.step();
  room.combat.takeBlasts();
  return { room, a, b, send };
}

describe('mortar', () => {
  it('nobody starts with one; two lie on the military base', () => {
    for (const l of Object.values(LOADOUTS)) expect(l.owned & weaponBit(Weapon.Mortar)).toBe(0);
    expect(BASE_PICKUP_SPOTS.filter((k) => k.weapon === Weapon.Mortar)).toHaveLength(2);
    const room = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0 });
    expect(room.pickups.list().filter((k) => k.weapon === Weapon.Mortar)).toHaveLength(2);
    expect(new Room(CITY).pickups.list().some((k) => k.weapon === Weapon.Mortar)).toBe(false);
  });

  it('lobs one shell up a high arc onto the spot the pitch picks, then reloads', () => {
    const { room, a, send } = range(60);
    send(a.id, Buttons.Fire, { pitch: mortarPitchFor(60) });
    const rockets = room.combat.rocketList();
    expect(rockets).toHaveLength(1);
    const r = rockets[0]!;
    expect(isMortar(r.kind)).toBe(true);
    // Laid at the high angle, from the tube on the ground in front of A.
    expect(r.dy).toBeGreaterThan(Math.sin(Math.PI / 4));
    expect(r.z).toBeCloseTo(10 - MORTAR_TUBE_FORWARD, 3);
    const arms = room.combat.arms.get(a.id)!;
    expect(arms.ammo[Weapon.Mortar]).toBe(0);
    expect(arms.reloadUntil).toBeGreaterThan(room.tick);
    send(a.id, Buttons.Fire, { pitch: mortarPitchFor(60) }, 5);
    expect(room.combat.rocketList()).toHaveLength(1);
    send(a.id, 0, {}, WEAPONS[Weapon.Mortar]!.reloadTicks);
    expect(arms.ammo[Weapon.Mortar]).toBe(1);
  });

  it('the shell comes down on the spot after its flight time and kills whoever is standing there, not the crew', () => {
    const { room, a, b, send } = range(60);
    const flight = mortarShot(0.85, 60, 0).flight;
    send(a.id, Buttons.Fire, { pitch: mortarPitchFor(60) });
    const fired = room.tick;
    for (let i = 0; i < flight / TICK_DT + 30 && room.combat.rocketList().length; i++) room.step();
    expect(room.combat.rocketList()).toHaveLength(0);
    // Down within a couple of ticks of the flight time.
    expect(Math.abs((room.tick - fired) * TICK_DT - flight)).toBeLessThan(0.2);
    const blasts = room.combat.takeBlasts();
    expect(blasts).toHaveLength(1);
    expect(Math.hypot(blasts[0]!.x - -2, blasts[0]!.z - (10 - MORTAR_TUBE_FORWARD - 60))).toBeLessThan(1.5);
    expect(blasts[0]!.y).toBeGreaterThan(-0.05);
    expect(isDead(room.state(b.id)!)).toBe(true);
    expect(isDead(room.state(a.id)!)).toBe(false);
  });

  it('drops its shell over a building onto the far side (indirect fire)', () => {
    const { room, a, send } = range(60);
    // West of the café's west wall (x 9), facing east over it.
    room.sim.setPlayer(a.id, { ...room.state(a.id)!, x: 1, z: 16 });
    room.step();
    const yaw = -Math.PI / 2;
    const tubeX = 1 + MORTAR_TUBE_FORWARD;
    const gap = 30;
    // A straight shot from the tube to the spot would hit the café.
    expect(room.sim.physics.raycast(tubeX, 0.85, 16, 1, 0, 0, gap)).not.toBeNull();
    send(a.id, Buttons.Fire, { yaw, pitch: mortarPitchFor(gap) });
    expect(room.combat.rocketList()).toHaveLength(1);
    for (let i = 0; i < 20 / TICK_DT && room.combat.rocketList().length; i++) send(a.id, 0, { yaw });
    const blasts = room.combat.takeBlasts();
    expect(blasts).toHaveLength(1);
    expect(blasts[0]!.x).toBeGreaterThan(tubeX + gap - 1.5);
  });

  it("won't fire under a roof: no shell, the round stays in the tube (regression: the motor pool canopy blew the crew up)", () => {
    const { room, a, send } = range(60, CITY_WITH_BASE);
    // Under the motor pool's canopy, facing north.
    room.sim.setPlayer(a.id, { ...room.state(a.id)!, x: -197, y: 0, z: -160 });
    room.step();
    send(a.id, Buttons.Fire, { pitch: mortarPitchFor(60) }, 3);
    expect(room.combat.rocketList()).toHaveLength(0);
    expect(room.combat.arms.get(a.id)!.ammo[Weapon.Mortar]).toBe(1);
    expect(isDead(room.state(a.id)!)).toBe(false);
  });

  it('both base mortars lie in the open: picked up and fired where they lie, every bearing and range is clear', () => {
    const room = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0 });
    const physics = room.sim.physics;
    const ground = (x: number, z: number): number => physics.carGround(x, z).y;
    const hit = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, length: number): boolean => physics.raycast(ox, oy, oz, dx, dy, dz, length) !== null;
    for (const k of BASE_PICKUP_SPOTS.filter((s) => s.weapon === Weapon.Mortar)) {
      for (let i = 0; i < 8; i++) {
        const yaw = (i / 8) * Math.PI * 2;
        for (const pitch of [-0.9, 0, 0.5]) {
          const aim = mortarAim(k.x, ground(k.x, k.z), k.z, yaw, pitch, ground);
          expect(mortarClear(aim.tube, yaw, aim.kind, aim.pitch, hit), `spot (${k.x}, ${k.z}) yaw ${yaw.toFixed(2)} pitch ${pitch}`).toBe(true);
        }
      }
    }
  });
});
