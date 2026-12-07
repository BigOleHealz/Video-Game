import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, DRIVE_BY_WEAPON, driveByRay, initPhysics, MAINLAND, MAX_HEALTH, Pane, paneLevel, SHATTERED, ThrownKind, VEHICLE_HEALTH, Weapon, WEAPONS, type InputCommand } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const CAR = MAINLAND.vehicles[0]!;

/** A at the wheel of the parked car (it faces -Z), B standing `side` metres off its flank (+X right, -X left). */
function scene(side: number) {
  const room = new Room();
  const a = room.addPlayer();
  const b = room.addPlayer();
  room.sim.setPlayer(a.id, { x: CAR.x - 2, y: 0, z: CAR.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.sim.setPlayer(b.id, { x: CAR.x + side, y: 0, z: CAR.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.step();
  let seq = 0;
  const send = (input: Omit<InputCommand, 'seq'>, ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(a.id, [{ ...input, seq: ++seq, view: room.tick }]);
      room.step();
    }
  };
  send({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use });
  expect(room.state(a.id)!.vehicle).toBe(1);
  /** The yaw and pitch that put A's drive-by ray through B's chest. */
  const aimAtB = (): { yaw: number; pitch: number } => {
    const p = room.state(a.id)!;
    const car = room.sim.vehicles.get(1)!;
    const t = room.state(b.id)!;
    let yaw = Math.atan2(-(t.x - p.x), -(t.z - p.z));
    for (let k = 0; k < 4; k++) {
      const r = driveByRay(p.x, p.y, p.z, car, yaw, 0, 0)!;
      yaw = Math.atan2(-(t.x - r.ox), -(t.z - r.oz));
    }
    const r = driveByRay(p.x, p.y, p.z, car, yaw, 0, 0)!;
    return { yaw, pitch: Math.atan2(t.y + 1 - r.oy, Math.hypot(t.x - r.ox, t.z - r.oz)) };
  };
  return { room, a, b, send, aimAtB };
}

describe('drive-by', () => {
  // (On the passenger side something solid stands 5.5 m out of this parking spot, so B stands nearer.)
  for (const side of [-9, 4.5]) {
    it(`a driver aiming out of the ${side < 0 ? 'driver' : 'passenger'}-side window shoots the sidearm through it, not into their own car`, () => {
      const { room, a, b, send, aimAtB } = scene(side);
      room.combat.takeShots();
      send({ moveX: 0, moveZ: 0, ...aimAtB(), buttons: Buttons.Aim | Buttons.Fire });
      const [shot] = room.combat.takeShots();
      expect(shot).toMatchObject({ shooter: a.id, target: b.id });
      expect(room.state(b.id)!.health).toBeCloseTo(MAX_HEALTH - WEAPONS[DRIVE_BY_WEAPON]!.damage);
      expect(room.sim.vehicles.get(1)!.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
      // It's the sidearm's magazine that empties, whatever was in hand on foot.
      const arms = room.combat.arms.get(a.id)!;
      expect(arms.ammo[Weapon.Sidearm]).toBe(WEAPONS[Weapon.Sidearm]!.magazine - 1);
      expect(arms.ammo[Weapon.Carbine]).toBe(WEAPONS[Weapon.Carbine]!.magazine);
    });
  }

  it('needs the aim held to fire', () => {
    const { room, b, send, aimAtB } = scene(-9);
    room.combat.takeShots();
    send({ moveX: 0, moveZ: 0, ...aimAtB(), buttons: Buttons.Fire }, 10);
    expect(room.combat.takeShots()).toHaveLength(0);
    expect(room.state(b.id)!.health).toBe(MAX_HEALTH);
  });

  it('fires forward through the windscreen, shattering it for everyone; a side shot breaks nothing', () => {
    const { room, send, aimAtB } = scene(-9);
    const car = room.sim.vehicles.get(1)!;
    send({ moveX: 0, moveZ: 0, ...aimAtB(), buttons: Buttons.Aim | Buttons.Fire });
    expect(paneLevel(car.glass, Pane.Windscreen)).toBe(0);
    room.combat.takeShots();
    // The car faces -Z: yaw 0 is straight ahead.
    send({ moveX: 0, moveZ: 0, yaw: 0, pitch: 0.02, buttons: Buttons.Aim | Buttons.Fire }, 10);
    expect(room.combat.takeShots().length).toBeGreaterThan(0);
    expect(paneLevel(car.glass, Pane.Windscreen)).toBe(SHATTERED);
    expect(paneLevel(car.glass, Pane.Rear)).toBe(0);
    expect(room.snapshotVehicles().find((v) => v.id === 1)?.glass ?? 0).toBeGreaterThan(0);
  });

  it('fires back through the rear glass', () => {
    const { room, send } = scene(-9);
    const car = room.sim.vehicles.get(1)!;
    send({ moveX: 0, moveZ: 0, yaw: Math.PI, pitch: 0.02, buttons: Buttons.Aim | Buttons.Fire }, 10);
    expect(paneLevel(car.glass, Pane.Rear)).toBe(SHATTERED);
    expect(paneLevel(car.glass, Pane.Windscreen)).toBe(0);
  });

  it('tells everyone a driver has the sidearm out and where it points, and stops when the aim drops', () => {
    const { room, a, send } = scene(-9);
    send({ moveX: 0, moveZ: 0, yaw: 1.2, pitch: 0.1, buttons: Buttons.Aim });
    const me = room.snapshotPlayers().find((p) => p.id === a.id)!;
    expect(me.driveBy).toBeCloseTo(1.2, 6);
    expect(me.weapon).toBe(DRIVE_BY_WEAPON);
    send({ moveX: 0, moveZ: 0, yaw: 1.2, pitch: 0.1, buttons: 0 });
    expect(room.snapshotPlayers().find((p) => p.id === a.id)!.driveBy).toBeUndefined();
  });

  it('reloads the sidearm at the wheel, not the gun that was in hand', () => {
    const { room, a, send, aimAtB } = scene(-9);
    const w = WEAPONS[DRIVE_BY_WEAPON]!;
    send({ moveX: 0, moveZ: 0, ...aimAtB(), buttons: Buttons.Aim | Buttons.Fire }, w.interval * w.magazine + 2);
    const arms = room.combat.arms.get(a.id)!;
    expect(arms.reloadUntil).toBeGreaterThan(0);
    send({ moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }, w.reloadTicks + 1);
    expect(arms.ammo[DRIVE_BY_WEAPON]).toBe(w.magazine);
    expect(arms.weapon).toBe(Weapon.Carbine);
  });

  it('lobs a grenade or Molotov out of the window the aim points out of, never the windscreen, and the car never catches it', () => {
    for (const [weapon, kind] of [[Weapon.Grenade, ThrownKind.Grenade], [Weapon.Molotov, ThrownKind.Molotov]] as const) {
      const { room, a, send } = scene(-9);
      const car = room.sim.vehicles.get(1)!;
      send({ moveX: 0, moveZ: 0, yaw: 1.5, pitch: 0, buttons: 0, select: weapon });
      // Held ready while aiming and Fire, not thrown yet; the driver's snapshot shows what's out.
      send({ moveX: 0, moveZ: 0, yaw: 1.5, pitch: 0, buttons: Buttons.Aim | Buttons.Fire }, 12);
      expect(room.combat.windingList()).toEqual([a.id]);
      expect(room.snapshotPlayers().find((p) => p.id === a.id)!.weapon).toBe(weapon);
      send({ moveX: 0, moveZ: 0, yaw: 1.5, pitch: 0, buttons: Buttons.Aim });
      const [t] = room.combat.throwables.thrownList();
      expect(t).toBeDefined();
      expect(t!.kind).toBe(kind);
      expect(t!.clear).toBe(1);
      // It left the left window (the aim, yaw 1.5, points to -X) and flies away from the car, which is never hit.
      expect(t!.x).toBeLessThan(car.x - 0.8);
      expect(t!.vx).toBeLessThan(-5);
      send({ moveX: 0, moveZ: 0, yaw: 1.5, pitch: 0, buttons: Buttons.Aim }, 30);
      expect(car.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
    }
  });

  it('puts a held-ready throw away rather than throwing it into the windscreen', () => {
    const { room, a, send } = scene(-9);
    send({ moveX: 0, moveZ: 0, yaw: 0.1, pitch: 0, buttons: 0, select: Weapon.Grenade });
    send({ moveX: 0, moveZ: 0, yaw: 0.1, pitch: 0, buttons: Buttons.Aim | Buttons.Fire }, 12);
    expect(room.combat.windingList()).toEqual([]);
    expect(room.combat.arms.get(a.id)!.cook).toBeUndefined();
    expect(room.combat.throwables.thrownList()).toHaveLength(0);
  });

  it('a long gun in hand still fires the sidearm out of the window', () => {
    const { room, a, send } = scene(-9);
    send({ moveX: 0, moveZ: 0, yaw: 1.5, pitch: 0, buttons: Buttons.Aim });
    expect(room.snapshotPlayers().find((p) => p.id === a.id)!.weapon).toBe(DRIVE_BY_WEAPON);
  });
});
