import { beforeAll, describe, expect, it } from 'vitest';
import {
  BLAST_VEHICLE_DAMAGE,
  Buttons,
  CITY,
  COASTAL_GUN_ARC,
  COASTAL_GUN_HIGH,
  COASTAL_GUN_ID_BASE,
  COASTAL_GUN_INTERVAL_TICKS,
  COASTAL_GUN_RACK,
  COASTAL_GUN_REFILL_TICKS,
  batteryGuns,
  initPhysics,
  isCoastalGun,
  RocketKind,
  rocketAt,
  VEHICLE_HEALTH,
  type InputCommand,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A quiet room with one player manning the battery's first gun (coastal-guns.ts). */
function atGun() {
  const room = new Room(CITY, { traffic: 0, peds: 0, police: false, cruisers: false, drawbridges: false });
  const a = room.addPlayer();
  room.step();
  const gun = room.sim.vehicles.get(COASTAL_GUN_ID_BASE)!;
  let seq = 0;
  const send = (input: Partial<InputCommand> = {}, ticks = 1): void => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: gun.yaw, view: room.tick, buttons: 0, ...input }]);
      room.step();
    }
  };
  // At the breech (behind the gun, landward), then on.
  const back = { x: gun.x + Math.sin(gun.yaw) * 1.6, z: gun.z + Math.cos(gun.yaw) * 1.6 };
  room.sim.setPlayer(a.id, { x: back.x, y: gun.y, z: back.z, vx: 0, vz: 0, yaw: gun.yaw, vehicle: 0, health: 100 });
  send({ buttons: Buttons.Use });
  send({}, 3);
  return { room, a, gun, send };
}

const shells = (room: Room) => room.combat.rocketList().filter((r) => r.kind === RocketKind.NavalShell);

describe('Turtle Rocks battery guns', () => {
  it('stands one gun in each pit, on its floor, facing the channel', () => {
    const room = new Room(CITY, { traffic: 0, peds: 0, police: false, cruisers: false, drawbridges: false });
    const guns = [...room.sim.vehicles.values()].filter(isCoastalGun);
    const pits = batteryGuns();
    expect(guns).toHaveLength(pits.length);
    guns.forEach((g, i) => {
      expect(g.x).toBeCloseTo(pits[i]!.x, 3);
      expect(g.z).toBeCloseTo(pits[i]!.z, 3);
      expect(g.y).toBeCloseTo(pits[i]!.y, 3);
      // Muzzle east (the channel is east of the key).
      expect(-Math.sin(g.yaw)).toBeCloseTo(1, 3);
    });
  });

  it('is manned with Use, and turns after the gunner\'s view at its own rate, inside its arc', () => {
    const { room, a, gun, send } = atGun();
    expect(room.sim.players.get(a.id)!.vehicle).toBe(gun.id);
    send({ yaw: gun.yaw + 0.5, pitch: 0.1 }, 3);
    // Handwheels: not there yet after a tenth of a second.
    expect(gun.turret!).toBeLessThan(0.2);
    send({ yaw: gun.yaw + 0.5, pitch: 0.1 }, 90);
    expect(gun.turret).toBeCloseTo(0.5, 3);
    expect(gun.gun).toBeCloseTo(0.1, 3);
    // Asked past the arc and over the top: it stops at their edges.
    send({ yaw: gun.yaw + 2.5, pitch: 1 }, 150);
    expect(gun.turret).toBeCloseTo(COASTAL_GUN_ARC, 3);
    expect(gun.gun).toBeCloseTo(COASTAL_GUN_HIGH, 3);
    // It never moved off its pedestal.
    const pit = batteryGuns()[0]!;
    expect(Math.hypot(gun.x - pit.x, gun.z - pit.z)).toBeLessThan(1e-6);
  });

  it('fires a shell on the trigger once every interval, and refills its rack once it is empty', () => {
    const { room, send } = atGun();
    send({ buttons: Buttons.Fire });
    expect(shells(room)).toHaveLength(1);
    expect(room.combat.coastalRounds(COASTAL_GUN_ID_BASE, room.tick)).toBe(COASTAL_GUN_RACK - 1);
    // Held: the next waits out the interval.
    send({ buttons: Buttons.Fire }, COASTAL_GUN_INTERVAL_TICKS - 2);
    expect(room.combat.coastalRounds(COASTAL_GUN_ID_BASE, room.tick)).toBe(COASTAL_GUN_RACK - 1);
    // Empty the rack, then it's dry until the refill.
    send({ buttons: Buttons.Fire }, COASTAL_GUN_INTERVAL_TICKS * COASTAL_GUN_RACK);
    expect(room.combat.coastalRounds(COASTAL_GUN_ID_BASE, room.tick)).toBe(0);
    send({}, COASTAL_GUN_REFILL_TICKS + 2);
    expect(room.combat.coastalRounds(COASTAL_GUN_ID_BASE, room.tick)).toBe(COASTAL_GUN_RACK);
  });

  it('sends its shell out over the parapet toward the channel', () => {
    const { room, gun, send } = atGun();
    send({ buttons: Buttons.Fire });
    const s = shells(room)[0]!;
    // Out past the parapet (east of the gun) and above the pit's floor.
    expect(s.x).toBeGreaterThan(gun.x + 3.5);
    expect(s.y).toBeGreaterThan(gun.y + 1.2);
    send({}, 15);
    const later = shells(room)[0];
    // Still flying half a second on (it didn't burst on the battery's own walls), well out over the water.
    expect(later).toBeDefined();
    expect(rocketAt(later!, room.tick).x).toBeGreaterThan(gun.x + 50);
  });

  it('takes no harm from a blast', () => {
    const { room, gun } = atGun();
    room.combat.damageVehicle(gun.id, BLAST_VEHICLE_DAMAGE * 5, room.tick, 0, 'blast');
    expect(gun.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
    expect(gun.wrecked).toBeFalsy();
  });

  it('lets the gunner off onto the pit floor beside it', () => {
    const { room, a, gun, send } = atGun();
    send({ buttons: Buttons.Use });
    send({}, 5);
    const p = room.sim.players.get(a.id)!;
    expect(p.vehicle).toBeFalsy();
    expect(Math.abs(p.y - gun.y)).toBeLessThan(0.3);
    expect(Math.hypot(p.x - gun.x, p.z - gun.z)).toBeLessThan(3);
  });
});
