import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, CITY_WITH_BASE, DESTROYER_ANCHORAGE, DESTROYER_BEAM, DESTROYER_GUN_SEAT, DESTROYER_KEEL, destroyerFloor, FLOOD_BOW, FLOOD_PORT, FLOOD_STARBOARD, FLOOD_STERN, floodSpeedFactor, HEAT_THRESHOLDS, MK38_PORT, MK38_PORT_SEAT, mountRay, NAVAL_SHELL_KIND, PHALANX, PHALANX_SEAT, initPhysics, isNavalShell, MAX_HEALTH, MK45_DRUM, MK45_INTERVAL_TICKS, VEHICLE_HEALTH, VehicleModel, WARSHIP_ID_BASE, WATER_LEVEL, type InputCommand } from '@game/shared';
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
    // SEAT round her stations: the Phalanx, the 25 mm mounts and the wings, then back to the free helm.
    send({ buttons: Buttons.Switch });
    expect(room.sim.players.get(a.id)!.seat).toBe(PHALANX_SEAT);
    for (let i = 0; i < 5; i++) send({ buttons: Buttons.Switch });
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

describe("the destroyer's damage and sinking", () => {
  /** An RPG bursting `along` metres aft of her middle (negative forward), 3 m up her starboard side. */
  const rpgOnSide = (room: Room, along: number): void => {
    const ship = room.sim.vehicles.get(WARSHIP_ID_BASE)!;
    const c = Math.cos(ship.yaw);
    const s = Math.sin(ship.yaw);
    room.combat.blast(ship.x + DESTROYER_BEAM / 2 * c + along * s, 3, ship.z - DESTROYER_BEAM / 2 * s + along * c, room.tick);
  };

  it('takes about fifteen rockets to sink, wherever along her they burst, and floods the zone and side they hit', () => {
    const room = new Room(CITY_WITH_BASE, { ...quiet, warships: 1 });
    room.step();
    rpgOnSide(room, -60);
    const ship = room.sim.vehicles.get(WARSHIP_ID_BASE)!;
    expect(ship.health).toBeCloseTo(VEHICLE_HEALTH * (14 / 15), 3);
    expect(ship.dents![FLOOD_BOW]).toBeGreaterThan(0);
    expect(ship.dents![FLOOD_STERN]).toBe(0);
    expect(ship.dents![FLOOD_STARBOARD]).toBeGreaterThan(0);
    expect(ship.dents![FLOOD_PORT]).toBe(0);
    for (let i = 0; i < 13; i++) rpgOnSide(room, 60);
    expect(ship.wrecked).toBeFalsy();
    rpgOnSide(room, 0);
    expect(ship.wrecked).toBe(true);
  });

  it('settles by the flooded end and side afloat, and slows with two zones under', () => {
    const room = new Room(CITY_WITH_BASE, { ...quiet, warships: 1 });
    room.step();
    for (let i = 0; i < 6; i++) rpgOnSide(room, -60);
    const ship = room.sim.vehicles.get(WARSHIP_ID_BASE)!;
    for (let i = 0; i < 30 * 20; i++) room.step();
    expect(ship.pitch).toBeGreaterThan(0.01); // bow down
    expect(ship.roll).toBeGreaterThan(0.03); // to starboard
    expect(floodSpeedFactor([255, 255, 0, 0, 0])).toBeCloseTo(0.6, 5);
    expect(floodSpeedFactor(undefined)).toBe(1);
  });

  it('puts her crew in the water, goes down over 75 s, lies on the bottom, and comes back fresh after 10 minutes', () => {
    const { room, a, ship, send } = aboard();
    expect(ship.driver).toBe(a.id);
    for (let i = 0; i < 15; i++) rpgOnSide(room, i % 2 ? 40 : -40);
    expect(ship.wrecked).toBe(true);
    send({}, 2);
    const p = room.sim.players.get(a.id)!;
    expect(p.vehicle).toBe(0);
    expect(ship.driver).toBe(0);
    // Nobody can take a wreck's helm.
    send({ buttons: Buttons.Use });
    expect(room.sim.players.get(a.id)!.vehicle).toBe(0);
    send({}, 30 * 30);
    expect(ship.y).toBeLessThan(-3);
    send({}, 30 * 50);
    const floor = destroyerFloor(room.sim.physics.lands, ship.x, ship.z, ship.yaw, DESTROYER_BEAM / 2, 72);
    expect(ship.y).toBeLessThan(-10);
    expect(ship.y - DESTROYER_KEEL).toBeLessThan(floor + DESTROYER_KEEL);
    expect(Math.abs(ship.roll)).toBeGreaterThan(0.3);
    send({}, 30 * 60 * 9);
    const fresh = room.sim.vehicles.get(WARSHIP_ID_BASE)!;
    expect(fresh.wrecked).toBeFalsy();
    expect(fresh.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
    expect([fresh.x, fresh.z, fresh.y]).toEqual([DESTROYER_ANCHORAGE.x, DESTROYER_ANCHORAGE.z, WATER_LEVEL]);
    expect(fresh.dents).toBeUndefined();
  });

  it('shrugs off rifle fire', () => {
    const room = new Room(CITY_WITH_BASE, { ...quiet, warships: 1 });
    room.step();
    room.combat.damageVehicle(WARSHIP_ID_BASE, 500, room.tick, 0, 'bullet');
    expect(room.sim.vehicles.get(WARSHIP_ID_BASE)!.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
  });
});

describe("the destroyer's Phalanx and 25 mm guns", () => {
  it('slews the Phalanx after its gunner, sends its aim on the wire, and overheats under a long burst', () => {
    const { room, a, ship, send } = aboard();
    send({ select: PHALANX_SEAT });
    expect(room.sim.players.get(a.id)!.seat).toBe(PHALANX_SEAT);
    // Aft and up: well inside its arc.
    send({ yaw: ship.yaw + Math.PI - 0.4, pitch: 0.3 }, 60);
    expect(ship.mounts![0]).toBeCloseTo(Math.PI - 0.4, 2);
    expect(ship.mounts![1]).toBeCloseTo(0.3, 2);
    expect(room.snapshotVehicles().find((v) => v.id === ship.id)!.mounts![1]).toBeCloseTo(0.3, 2);
    // Straight ahead is over the superstructure: it stops at its arc's edge.
    send({ yaw: ship.yaw, pitch: 0.3 }, 90);
    expect(Math.abs(Math.abs(ship.mounts![0]!) - (Math.PI - PHALANX.arc))).toBeLessThan(0.01);
    // A long burst: a round a tick, until the barrels lock out.
    send({ yaw: ship.yaw + Math.PI, pitch: 0.3 }, 30);
    let rounds = 0;
    for (let i = 0; i < 200; i++) {
      send({ yaw: ship.yaw + Math.PI, pitch: 0.3, buttons: Buttons.Fire });
      rounds += room.combat.takeShots().filter((s) => s.shooter === a.id).length;
    }
    expect(rounds).toBeGreaterThan(100);
    expect(rounds).toBeLessThan(140);
  });

  it("bursts a rocket flying into the Phalanx's stream before it reaches her", () => {
    const { room, ship, send } = aboard();
    send({ select: PHALANX_SEAT });
    const aimYaw = ship.yaw + Math.PI;
    send({ yaw: aimYaw, pitch: 0.12 }, 60);
    const ray = mountRay(ship, PHALANX, ship.mounts![0]!, ship.mounts![1]!);
    // An RPG coming straight down the stream from 400 m out.
    const at = { x: ray.ox + ray.dx * 400, y: ray.oy + ray.dy * 400, z: ray.oz + ray.dz * 400 };
    (room.combat as unknown as { addRocket(r: object, tick: number): void }).addRocket({ id: 0, shooter: 0, ...at, dx: -ray.dx, dy: -ray.dy, dz: -ray.dz, tick: room.tick }, room.tick);
    const before = ship.health ?? VEHICLE_HEALTH;
    for (let i = 0; i < 90; i++) send({ yaw: aimYaw, pitch: 0.12, buttons: Buttons.Fire });
    expect(room.combat.rocketList().length).toBe(0);
    expect(ship.health ?? VEHICLE_HEALTH).toBe(before);
  });

  it('fires the 25 mm where its gunner looks, inside its arc, and bursts on a boat it hits', () => {
    const { room, a, ship, send } = aboard();
    send({ select: MK38_PORT_SEAT });
    expect(room.sim.players.get(a.id)!.seat).toBe(MK38_PORT_SEAT);
    // A RIB 120 m off her port beam, level with the mount.
    const port = ship.yaw + Math.PI / 2;
    const ray = mountRay(ship, MK38_PORT, Math.PI / 2, 0);
    const rib = room.sim.parkVehicle({ x: ray.ox - Math.sin(port) * 120, z: ray.oz - Math.cos(port) * 120, yaw: 0, model: VehicleModel.Rib });
    const pitch = Math.atan2(WATER_LEVEL + 0.8 - ray.oy, 120);
    let rounds = 0;
    for (let i = 0; i < 60; i++) {
      send({ yaw: port, pitch, buttons: Buttons.Fire });
      rounds += room.combat.takeShots().filter((s) => s.shooter === a.id).length;
    }
    expect(rounds).toBeGreaterThanOrEqual(9);
    expect(rounds).toBeLessThanOrEqual(11);
    expect(room.sim.vehicles.get(rib)!.health ?? VEHICLE_HEALTH).toBeLessThan(VEHICLE_HEALTH);
  });

  it("puts the 5-inch gunner at four stars for a shell ashore, but not for one into the sea", () => {
    const room = new Room(CITY_WITH_BASE, { ...quiet, warships: 1, police: true, policeOn: true });
    const p = room.addPlayer();
    room.step();
    const burst = (x: number, z: number): void => (room.combat as unknown as { burst(r: object, tick: number, at: object): void }).burst({ id: 1, shooter: p.id, x, y: 2, z, dx: 1, dy: 0, dz: 0, tick: room.tick, kind: NAVAL_SHELL_KIND }, room.tick, { x, y: 0.5, z });
    burst(3300, 420);
    expect(room.police.heat(p.id)).toBe(0);
    burst(0, 0);
    expect(room.police.heat(p.id)).toBeGreaterThanOrEqual(HEAT_THRESHOLDS[3]);
  });
});
