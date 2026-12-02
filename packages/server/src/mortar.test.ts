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
  mortarImpact,
  LOADOUTS,
  MAX_HEALTH,
  mortarPitchFor,
  mortarShot,
  MORTAR_TUBE_FORWARD,
  MORTAR_DEPLOY_TICKS,
  mortarAimAt,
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
  /** Sets the mortar down (Sights held) and waits out the set-up. */
  const deploy = (extra: Partial<InputCommand> = {}): void => send(a.id, Buttons.Sights, extra, MORTAR_DEPLOY_TICKS + 1);
  return { room, a, b, send, deploy };
}

/** The trigger with the mortar laid. */
const FIRE = Buttons.Fire | Buttons.Sights;

describe('mortar', () => {
  it('nobody starts with one; two lie on the military base', () => {
    for (const l of Object.values(LOADOUTS)) expect(l.owned & weaponBit(Weapon.Mortar)).toBe(0);
    expect(BASE_PICKUP_SPOTS.filter((k) => k.weapon === Weapon.Mortar)).toHaveLength(2);
    const room = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0 });
    expect(room.pickups.list().filter((k) => k.weapon === Weapon.Mortar)).toHaveLength(2);
    expect(new Room(CITY).pickups.list().some((k) => k.weapon === Weapon.Mortar)).toBe(false);
  });

  it('lobs one shell up a high arc onto the spot the pitch picks, then reloads', () => {
    const { room, a, send, deploy } = range(60);
    deploy();
    send(a.id, FIRE, { pitch: mortarPitchFor(60) });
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
    send(a.id, FIRE, { pitch: mortarPitchFor(60) }, 5);
    expect(room.combat.rocketList()).toHaveLength(1);
    send(a.id, Buttons.Sights, {}, WEAPONS[Weapon.Mortar]!.reloadTicks);
    expect(arms.ammo[Weapon.Mortar]).toBe(1);
  });

  it('the shell comes down on the spot after its flight time and kills whoever is standing there, not the crew', () => {
    const { room, a, b, send, deploy } = range(60);
    const flight = mortarShot(0.85, 60, 0).flight;
    deploy();
    send(a.id, FIRE, { pitch: mortarPitchFor(60) });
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
    const { room, a, send, deploy } = range(60);
    // West of the café's west wall (x 9), facing east over it.
    room.sim.setPlayer(a.id, { ...room.state(a.id)!, x: 1, z: 16 });
    room.step();
    deploy({ yaw: -Math.PI / 2 });
    const yaw = -Math.PI / 2;
    const tubeX = 1 + MORTAR_TUBE_FORWARD;
    const gap = 30;
    // A straight shot from the tube to the spot would hit the café.
    expect(room.sim.physics.raycast(tubeX, 0.85, 16, 1, 0, 0, gap)).not.toBeNull();
    send(a.id, FIRE, { yaw, pitch: mortarPitchFor(gap) });
    expect(room.combat.rocketList()).toHaveLength(1);
    for (let i = 0; i < 20 / TICK_DT && room.combat.rocketList().length; i++) send(a.id, 0, { yaw });
    const blasts = room.combat.takeBlasts();
    expect(blasts).toHaveLength(1);
    expect(blasts[0]!.x).toBeGreaterThan(tubeX + gap - 1.5);
  });

  it('the landing marker (mortarImpact) is where the shell really goes off: short of the café, on its wall, on its roof, and past it', () => {
    const yaw = -Math.PI / 2;
    const tubeX = 1 + MORTAR_TUBE_FORWARD;
    const seen = new Set<string>();
    for (const gap of [4, 9, 14, 20, 24, 30]) {
      const { room, a, send, deploy } = range(60);
      // West of the café's west wall (x 9), facing east over it, as above.
      room.sim.setPlayer(a.id, { ...room.state(a.id)!, x: 1, z: 16 });
      room.step();
      deploy({ yaw });
      const physics = room.sim.physics;
      const ground = (x: number, z: number): number => physics.carGround(x, z).y;
      const aim = mortarAim(1, room.state(a.id)!.y, 16, yaw, mortarPitchFor(gap), ground);
      const land = mortarImpact(aim.tube, yaw, aim.kind, aim.pitch, aim.flight, aim.spot, (ox, oy, oz, dx, dy, dz, length) => physics.raycast(ox, oy, oz, dx, dy, dz, length)?.t ?? null);
      seen.add(!land.struck ? 'ground' : Math.abs(land.dy) > 0.9 || land.y > 3 ? 'building' : 'low');
      send(a.id, FIRE, { yaw, pitch: mortarPitchFor(gap) });
      expect(room.combat.rocketList(), `gap ${gap}`).toHaveLength(1);
      for (let i = 0; i < 20 / TICK_DT && room.combat.rocketList().length; i++) send(a.id, Buttons.Sights, { yaw, pitch: mortarPitchFor(gap) });
      const blasts = room.combat.takeBlasts();
      expect(blasts, `gap ${gap}`).toHaveLength(1);
      const b = blasts[0]!;
      expect(Math.hypot(b.x - land.x, b.y - land.y, b.z - land.z), `gap ${gap}: marker (${land.x.toFixed(1)}, ${land.y.toFixed(1)}, ${land.z.toFixed(1)}) blast (${b.x.toFixed(1)}, ${b.y.toFixed(1)}, ${b.z.toFixed(1)})`).toBeLessThan(1);
      expect(tubeX).toBeLessThan(b.x);
    }
    // The sweep crosses the café: some shots land on the ground and some on the building.
    expect(seen.has('ground')).toBe(true);
    expect(seen.has('building')).toBe(true);
  });

  it("won't fire under a roof: no shell, the round stays in the tube (regression: the motor pool canopy blew the crew up)", () => {
    const { room, a, send, deploy } = range(60, CITY_WITH_BASE);
    // Under the motor pool's canopy, facing north.
    room.sim.setPlayer(a.id, { ...room.state(a.id)!, x: -197, y: 0, z: -160 });
    room.step();
    deploy();
    send(a.id, FIRE, { pitch: mortarPitchFor(60) }, 3);
    expect(room.combat.rocketList()).toHaveLength(0);
    expect(room.combat.arms.get(a.id)!.ammo[Weapon.Mortar]).toBe(1);
    expect(isDead(room.state(a.id)!)).toBe(false);
  });

  it("won't fire from the shoulder: only once it's been set down and the set-up time has passed", () => {
    const { room, a, send } = range(60);
    // Carried (no Sights): the trigger does nothing.
    send(a.id, Buttons.Fire, { pitch: mortarPitchFor(60) }, 10);
    expect(room.combat.rocketList()).toHaveLength(0);
    expect(room.combat.arms.get(a.id)!.ammo[Weapon.Mortar]).toBe(1);
    // Set down, but still setting up.
    send(a.id, FIRE, { pitch: mortarPitchFor(60) }, MORTAR_DEPLOY_TICKS - 2);
    expect(room.combat.rocketList()).toHaveLength(0);
    send(a.id, FIRE, { pitch: mortarPitchFor(60) }, 4);
    expect(room.combat.rocketList()).toHaveLength(1);
  });

  it('walking off packs it away: the set-up starts over where they stop', () => {
    const { room, a, send, deploy } = range(60);
    deploy();
    room.sim.setPlayer(a.id, { ...room.state(a.id)!, x: room.state(a.id)!.x + 3 });
    send(a.id, FIRE, { pitch: mortarPitchFor(60) }, 3);
    expect(room.combat.rocketList()).toHaveLength(0);
    send(a.id, FIRE, { pitch: mortarPitchFor(60) }, MORTAR_DEPLOY_TICKS);
    expect(room.combat.rocketList()).toHaveLength(1);
  });

  it('a spot picked on the ground (mortarAimAt) lands where it was picked, off the line it faced', () => {
    const { room, a, deploy, send } = range(60);
    const me = room.state(a.id)!;
    const tx = me.x + 5;
    const tz = me.z - 60;
    const aim = mortarAimAt(me.x, me.z, tx, tz);
    deploy({ yaw: aim.yaw, pitch: aim.pitch });
    send(a.id, FIRE, { yaw: aim.yaw, pitch: aim.pitch });
    expect(room.combat.rocketList()).toHaveLength(1);
    for (let i = 0; i < 20 / TICK_DT && room.combat.rocketList().length; i++) send(a.id, Buttons.Sights, { yaw: aim.yaw, pitch: aim.pitch });
    const blasts = room.combat.takeBlasts();
    expect(blasts).toHaveLength(1);
    expect(Math.hypot(blasts[0]!.x - tx, blasts[0]!.z - tz)).toBeLessThan(1.5);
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
