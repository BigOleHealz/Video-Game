import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, CITY_WITH_BASE, DESTROYER_ANCHORAGE, DESTROYER_GUN_SEAT, initPhysics, isNavalShell, MAX_HEALTH, MK45_DRUM, MK45_INTERVAL_TICKS, VehicleModel, WARSHIP_ID_BASE, type InputCommand } from '@game/shared';
import { Room } from './room';
import { RETURN_SECONDS } from './marina';

beforeAll(() => initPhysics());

const quiet = { traffic: 0, peds: 0, police: false, cruisers: false } as const;

describe('warships in a room', () => {
  it('puts the destroyer at her anchorage in a Free Roam room that asks for one', () => {
    const room = new Room(CITY_WITH_BASE, { ...quiet, warships: 1 });
    const v = room.sim.vehicles.get(WARSHIP_ID_BASE)!;
    expect(v.model).toBe(VehicleModel.Destroyer);
    expect([v.x, v.z, v.yaw]).toEqual([DESTROYER_ANCHORAGE.x, DESTROYER_ANCHORAGE.z, DESTROYER_ANCHORAGE.yaw]);
    expect(room.snapshotVehicles().some((s) => s.id === WARSHIP_ID_BASE && s.model === VehicleModel.Destroyer)).toBe(true);
  });

  it('has none by default, and none in a Zombie Survival room', () => {
    expect(new Room(CITY_WITH_BASE, quiet).sim.vehicles.has(WARSHIP_ID_BASE)).toBe(false);
    expect(new Room(CITY_WITH_BASE, { ...quiet, warships: 1, mode: 'zombies' }).sim.vehicles.has(WARSHIP_ID_BASE)).toBe(false);
  });

  it('brings an abandoned ship back to her anchorage', () => {
    const room = new Room(CITY_WITH_BASE, { ...quiet, warships: 1 });
    const p = room.addPlayer();
    room.sim.setPlayer(p.id, { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    const v = room.sim.vehicles.get(WARSHIP_ID_BASE)!;
    room.sim.setVehicle({ ...v, x: 3900, z: -400 });
    for (let i = 0; i < 30 * (RETURN_SECONDS + 20); i++) room.step();
    const back = room.sim.vehicles.get(WARSHIP_ID_BASE)!;
    expect(Math.hypot(back.x - DESTROYER_ANCHORAGE.x, back.z - DESTROYER_ANCHORAGE.z)).toBeLessThan(0.5);
  });
});

/** A room with the destroyer, and player `a` at her helm (boarded from the water beside her). */
function aboard() {
  const room = new Room(CITY_WITH_BASE, { ...quiet, warships: 1, drawbridges: false });
  const a = room.addPlayer();
  room.step();
  const ship = room.sim.vehicles.get(WARSHIP_ID_BASE)!;
  let seq = 0;
  const send = (input: Partial<InputCommand> = {}, ticks = 1): void => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: ship.yaw, view: room.tick, buttons: 0, ...input }]);
      room.step();
    }
  };
  // In the water off her starboard side amidships, then aboard.
  room.sim.setPlayer(a.id, { x: ship.x - Math.cos(ship.yaw) * 12, y: -0.5, z: ship.z + Math.sin(ship.yaw) * 12, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  send({ buttons: Buttons.Use });
  send({}, 2);
  return { room, a, ship, send };
}

describe("the destroyer's 5-inch gun", () => {
  it('takes her stations by number key and SEAT, the helm included', () => {
    const { room, a, ship, send } = aboard();
    expect(ship.driver).toBe(a.id);
    send({ select: DESTROYER_GUN_SEAT });
    expect(room.sim.players.get(a.id)!.seat).toBe(DESTROYER_GUN_SEAT);
    expect(ship.driver).toBe(0);
    // SEAT round her stations: the wings, then back to the free helm.
    send({ buttons: Buttons.Switch });
    expect(room.sim.players.get(a.id)!.seat).toBe(2);
    send({ buttons: Buttons.Switch });
    send({ buttons: Buttons.Switch });
    expect(room.sim.players.get(a.id)!.seat ?? 0).toBe(0);
    expect(ship.driver).toBe(a.id);
  });

  it('trains the mount on the gunner\'s view, sends it on the wire, and fires 5-inch shells on the drum\'s clock', () => {
    const { room, a, ship, send } = aboard();
    send({ select: DESTROYER_GUN_SEAT });
    // Abeam to port and a little up: the mount slews there.
    send({ yaw: ship.yaw + Math.PI / 2, pitch: 0.1 }, 30 * 5);
    expect(ship.turret).toBeCloseTo(Math.PI / 2, 2);
    expect(ship.gun).toBeCloseTo(0.1, 2);
    expect(room.snapshotVehicles().find((v) => v.id === ship.id)?.turret).toBeCloseTo(Math.PI / 2, 2);
    const before = room.combat.rocketList().filter((r) => isNavalShell(r.kind)).length;
    send({ yaw: ship.yaw + Math.PI / 2, pitch: 0.1, buttons: Buttons.Fire });
    const shells = room.combat.rocketList().filter((r) => isNavalShell(r.kind));
    expect(shells.length).toBe(before + 1);
    expect(shells[0]!.shooter).toBe(a.id);
    // Held, the next round comes 3 s later; the drum's count goes down by one each.
    send({ yaw: ship.yaw + Math.PI / 2, pitch: 0.1, buttons: Buttons.Fire }, MK45_INTERVAL_TICKS);
    expect(room.combat.mk45State(ship.id, room.tick)?.rounds).toBe(MK45_DRUM - 2);
  });

  it('leaves the helm alone: her helmsman steers, and the trigger there fires nothing', () => {
    const { room, send } = aboard();
    send({ buttons: Buttons.Fire }, 10);
    expect(room.combat.rocketList().filter((r) => isNavalShell(r.kind))).toHaveLength(0);
  });

  it("bursts a shell in the sea off her bow, never on her own hull", () => {
    const { room, ship, send } = aboard();
    send({ select: DESTROYER_GUN_SEAT });
    send({ yaw: ship.yaw, pitch: -0.05 }, 30 * 2);
    send({ yaw: ship.yaw, pitch: -0.05, buttons: Buttons.Fire });
    const hp = ship.health ?? 0;
    for (let i = 0; i < 30 * 8 && room.combat.rocketList().some((r) => isNavalShell(r.kind)); i++) send({ yaw: ship.yaw, pitch: -0.05 });
    expect(room.combat.rocketList().filter((r) => isNavalShell(r.kind))).toHaveLength(0);
    expect(ship.health ?? 0).toBe(hp);
  });
});
