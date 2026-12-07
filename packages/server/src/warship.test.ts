import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, deckExit, deckTop, fromHull, onDeck, toHull, CITY_WITH_BASE, DESTROYER_ANCHORAGE, DESTROYER_BEAM, DESTROYER_GUN_SEAT, DESTROYER_KEEL, destroyerFloor, FLOOD_BOW, FLOOD_PORT, FLOOD_STARBOARD, FLOOD_STERN, floodSpeedFactor, HEAT_THRESHOLDS, MK38_PORT, MK38_PORT_SEAT, mountRay, NAVAL_SHELL_KIND, PHALANX, PHALANX_SEAT, initPhysics, isNavalShell, MAX_HEALTH, MK45_DRUM, MK45_INTERVAL_TICKS, VEHICLE_HEALTH, VehicleModel, WARSHIP_ID_BASE, WATER_LEVEL, type InputCommand , MISSILE_SEAT, shipPoint, STATION_EYE, isLandMissile, isAirMissile, isTorpedo, rocketAt, RocketKind } from '@game/shared';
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

describe("the destroyer's horn", () => {
  it('sounds while the helm holds Space (the HORN button), and stops on release or leaving the helm', () => {
    const { room, a, ship, send } = aboard();
    expect(ship.driver).toBe(a.id);
    const horn = () => room.snapshotVehicles().find((v) => v.id === ship.id)!.horn;
    send({ buttons: Buttons.Handbrake }, 3);
    expect(horn()).toBe(true);
    send({}, 2);
    expect(horn()).toBe(false);
    // Held as she moves to another station: it stops with no one at the helm.
    send({ buttons: Buttons.Handbrake }, 2);
    expect(horn()).toBe(true);
    send({ buttons: Buttons.Handbrake, select: DESTROYER_GUN_SEAT });
    send({ buttons: Buttons.Handbrake }, 2);
    expect(room.sim.players.get(a.id)!.seat).toBe(DESTROYER_GUN_SEAT);
    expect(horn()).toBe(false);
  });
});

describe("the destroyer's 5-inch gun", () => {
  it('takes her stations by number key and SEAT, the helm included', () => {
    const { room, a, ship, send } = aboard();
    expect(ship.driver).toBe(a.id);
    send({ select: DESTROYER_GUN_SEAT });
    expect(room.sim.players.get(a.id)!.seat).toBe(DESTROYER_GUN_SEAT);
    expect(ship.driver).toBe(0);
    // SEAT round her stations: the Phalanx, the 25 mm mounts, the wings and the missile station, then back to the free helm.
    send({ buttons: Buttons.Switch });
    expect(room.sim.players.get(a.id)!.seat).toBe(PHALANX_SEAT);
    for (let i = 0; i < 6; i++) send({ buttons: Buttons.Switch });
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

  it('keeps her hull and deck solid as a wreck on the bottom: the sub, divers and shots meet her there, not at the surface', () => {
    const room = new Room(CITY_WITH_BASE, { ...quiet, warships: 1 });
    const diver = room.addPlayer();
    room.step();
    const ship = room.sim.vehicles.get(WARSHIP_ID_BASE)!;
    for (let i = 0; i < 15; i++) rpgOnSide(room, i % 2 ? 40 : -40);
    expect(ship.wrecked).toBe(true);
    for (let i = 0; i < 30 * 85; i++) room.step();
    expect(ship.y).toBeLessThan(-30);
    const physics = room.sim.physics;
    // Straight down onto her from above the water: through the empty surface to her deck far below.
    const down = physics.raycast(ship.x, 20, ship.z, 0, -1, 0, 200);
    expect(down?.vehicle).toBe(ship.id);
    expect(20 - down!.t).toBeLessThan(ship.y + 20);
    expect(20 - down!.t).toBeGreaterThan(ship.y - 5);
    // Across where she floated: nothing left there.
    const beam = { x: Math.cos(ship.yaw), z: -Math.sin(ship.yaw) };
    expect(physics.raycast(ship.x - beam.x * 40, 0, ship.z - beam.z * 40, beam.x, 0, beam.z, 80)).toBeNull();
    // A diver swimming at her side, level with her hull, is stopped by it (afloat, swimmers pass under and beside hulls).
    const y = ship.y + 2;
    physics.placeCharacter(diver.id, ship.x - beam.x * 30, y, ship.z - beam.z * 30);
    let at = { x: ship.x - beam.x * 30, z: ship.z - beam.z * 30 };
    for (let i = 0; i < 200; i++) at = physics.moveSwimmer(diver.id, beam.x * 0.3, beam.z * 0.3, y);
    const across = (at.x - ship.x) * beam.x + (at.z - ship.z) * beam.z;
    expect(across).toBeLessThan(-DESTROYER_BEAM / 2 + 3);
  });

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
    // The mount itself turned there (its own pair on the wire), and the Phalanx stayed at rest.
    expect(ship.mounts![2]).toBeCloseTo(Math.PI / 2, 2);
    expect(ship.mounts![3]).toBeCloseTo(pitch, 2);
    expect(room.snapshotVehicles().find((v) => v.id === ship.id)!.mounts![2]).toBeCloseTo(Math.PI / 2, 2);
    expect(ship.mounts![0]).toBeCloseTo(PHALANX.centre, 3);
  });

  it('slews the 25 mm at its own rate rather than snapping to the view', () => {
    const { ship, send } = aboard();
    send({ select: MK38_PORT_SEAT });
    // Fifty degrees aft of the beam: about two thirds of a second at 80 degrees a second.
    const want = Math.PI / 2 + (50 * Math.PI) / 180;
    // Five ticks in it has turned (at most 13 degrees), but it's nowhere near the view yet.
    send({ yaw: ship.yaw + want, pitch: 0 }, 5);
    const first = ship.mounts![2]!;
    expect(first - Math.PI / 2).toBeLessThan(0.24);
    expect(first - Math.PI / 2).toBeGreaterThan(0.05);
    send({ yaw: ship.yaw + want, pitch: 0 }, 30);
    expect(ship.mounts![2]).toBeCloseTo(want, 2);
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

describe("the destroyer's missiles and torpedoes", () => {
  /** Aboard at the missile station. */
  const station = () => {
    const at = aboard();
    at.send({ select: MISSILE_SEAT });
    expect(at.room.sim.players.get(at.a.id)!.seat).toBe(MISSILE_SEAT);
    return at;
  };
  const tap = (send: (input?: Partial<InputCommand>, ticks?: number) => void, input: Partial<InputCommand>): void => {
    send(input);
    send({ ...input, buttons: 0 });
  };

  it('sends a land attack missile up out of its cell, over and down onto the point the view picks, and holds the next for 20 s', () => {
    const { room, ship, send } = station();
    const eye = shipPoint(ship, STATION_EYE);
    // Ahead of her bow, 600 m out on the open sea.
    const pitch = -Math.atan2(eye.y - WATER_LEVEL, 600);
    const goal = room.combat.missileAim(ship, ship.yaw, pitch)!;
    expect(goal).not.toBeNull();
    tap(send, { yaw: ship.yaw, pitch, buttons: Buttons.Fire });
    const missile = room.combat.rocketList().find((r) => isLandMissile(r.kind))!;
    expect(missile).toBeTruthy();
    expect(missile.dy).toBeCloseTo(1, 3);
    // A second press inside 20 s does nothing.
    tap(send, { yaw: ship.yaw, pitch, buttons: Buttons.Fire });
    expect(room.combat.rocketList().filter((r) => isLandMissile(r.kind)).length).toBe(1);
    let peak = 0;
    let blast: { x: number; y: number; z: number } | undefined;
    for (let i = 0; i < 30 * 15 && !blast; i++) {
      const r = room.combat.rocketList().find((k) => isLandMissile(k.kind));
      if (r) peak = Math.max(peak, rocketAt(r, room.tick).y);
      send({ yaw: ship.yaw, pitch });
      blast = room.combat.takeBlasts().find((b) => Math.hypot(b.x - goal.x, b.z - goal.z) < 40);
    }
    expect(peak).toBeGreaterThan(25);
    expect(blast).toBeTruthy();
    expect(Math.hypot(blast!.x - goal.x, blast!.z - goal.z)).toBeLessThan(12);
    expect(room.snapshotVehicles().find((v) => v.id === ship.id)!.magazine!.slice(0, 3)).toEqual([3, 8, 6]);
  });

  it('bursts a land attack missile the way a HIMARS rocket does, and puts its operator at four stars for one ashore', () => {
    const room = new Room(CITY_WITH_BASE, { ...quiet, warships: 1, police: true, policeOn: true });
    const p = room.addPlayer();
    room.step();
    const himars: unknown[] = [];
    const real = room.combat.himarsBurst.bind(room.combat);
    room.combat.himarsBurst = (at, tick, attacker) => {
      himars.push(at);
      real(at, tick, attacker);
    };
    (room.combat as unknown as { burst(r: object, tick: number, at: object): void }).burst({ id: 1, shooter: p.id, x: 0, y: 30, z: 0, dx: 0, dy: -1, dz: 0, tick: room.tick, kind: RocketKind.LandMissile }, room.tick, { x: 0, y: 0.5, z: 0 });
    expect(himars.length).toBe(1);
    expect(room.police.heat(p.id)).toBeGreaterThanOrEqual(HEAT_THRESHOLDS[3]);
  });

  it('cycles land attack, anti-air and torpedo on the reload control; anti-air fires only on a lock, and homes on the aircraft', () => {
    const { room, ship, send } = station();
    tap(send, { yaw: ship.yaw, buttons: Buttons.Reload });
    // The base's Apache, brought to hover 900 m off her bow, 150 m up.
    const fx = -Math.sin(ship.yaw);
    const fz = -Math.cos(ship.yaw);
    const heli = [...room.sim.vehicles.values()].find((k) => k.model === VehicleModel.Apache)!.id;
    room.sim.setVehicle({ ...room.sim.vehicles.get(heli)!, x: ship.x + fx * 900, z: ship.z + fz * 900, y: 150 });
    const v = room.sim.vehicles.get(heli)!;
    const eye = shipPoint(ship, STATION_EYE);
    const aim = { yaw: Math.atan2(-(v.x - eye.x), -(v.z - eye.z)), pitch: Math.atan2(150 + 2 - eye.y, Math.hypot(v.x - eye.x, v.z - eye.z)) };
    // Straight away: no lock yet, nothing goes.
    tap(send, { ...aim, buttons: Buttons.Fire });
    expect(room.combat.rocketList().some((r) => isAirMissile(r.kind))).toBe(false);
    // Hold the aim on it for the lock (held up there: nobody flies it), then fire.
    const hover = (): void => room.sim.setVehicle({ ...room.sim.vehicles.get(heli)!, y: 150, speed: 0, vy: 0 });
    for (let i = 0; i < 30 * 2; i++) {
      hover();
      send(aim);
    }
    hover();
    tap(send, { ...aim, buttons: Buttons.Fire });
    const missile = room.combat.rocketList().find((r) => isAirMissile(r.kind));
    expect(missile?.target).toBe(heli);
    let gone = false;
    for (let i = 0; i < 30 * 10 && !gone; i++) {
      hover();
      send(aim);
      gone = !room.combat.rocketList().some((r) => isAirMissile(r.kind));
    }
    expect(gone).toBe(true);
    expect(room.sim.vehicles.get(heli)!.health ?? VEHICLE_HEALTH).toBeLessThan(VEHICLE_HEALTH);
  });

  it('drops a torpedo from the tube facing the aim, runs it under and homes it onto a boat, which it sinks in one', () => {
    const { room, ship, send } = station();
    tap(send, { yaw: ship.yaw, buttons: Buttons.Reload });
    tap(send, { yaw: ship.yaw, buttons: Buttons.Reload });
    // A RIB 220 m off her port beam, a little forward: the torpedo is aimed off to one side of it, and homes.
    const port = ship.yaw + Math.PI / 2;
    const rib = room.sim.parkVehicle({ x: ship.x - Math.sin(port) * 220 - Math.sin(ship.yaw) * 30, z: ship.z - Math.cos(port) * 220 - Math.cos(ship.yaw) * 30, yaw: 0, model: VehicleModel.Rib });
    tap(send, { yaw: port + 0.12, buttons: Buttons.Fire });
    const torpedo = room.combat.rocketList().find((r) => isTorpedo(r.kind))!;
    expect(torpedo).toBeTruthy();
    // Out of the port tube.
    const side = (torpedo.x - ship.x) * Math.cos(ship.yaw) - (torpedo.z - ship.z) * Math.sin(ship.yaw);
    expect(side).toBeLessThan(0);
    let deepest = 0;
    for (let i = 0; i < 30 * 20 && !room.sim.vehicles.get(rib)!.wrecked; i++) {
      const r = room.combat.rocketList().find((k) => isTorpedo(k.kind));
      if (r) deepest = Math.min(deepest, rocketAt(r, room.tick).y);
      send({ yaw: port });
    }
    expect(deepest).toBeLessThan(WATER_LEVEL - 2.5);
    expect(room.sim.vehicles.get(rib)!.wrecked).toBe(true);
  });

  it('re-arms at her anchorage: stopped within 100 m of it for a minute', () => {
    const { room, ship, send } = station();
    const pitch = -Math.atan2(shipPoint(ship, STATION_EYE).y - WATER_LEVEL, 600);
    tap(send, { yaw: ship.yaw, pitch, buttons: Buttons.Fire });
    expect(room.combat.magazineWire(ship.id).slice(0, 3)).toEqual([3, 8, 6]);
    send({ yaw: ship.yaw }, 30 * 30);
    expect(room.combat.magazineWire(ship.id)[3]).toBeGreaterThan(0.4);
    send({ yaw: ship.yaw }, 30 * 31);
    expect(room.combat.magazineWire(ship.id).slice(0, 3)).toEqual([4, 8, 6]);
  });
});

describe("walking the destroyer's deck", () => {
  const near = (ship: { x: number; z: number; yaw: number }, p: { x: number; z: number }) => toHull(ship, p.x, p.z);

  it('steps off the helm onto the open deck while she lies stopped, and stands there', () => {
    const { room, a, ship, send } = aboard();
    send({ buttons: Buttons.Use });
    send({}, 30);
    const p = room.sim.players.get(a.id)!;
    expect(p.vehicle).toBe(0);
    // On her main deck, over the water, not swimming beside her.
    expect(p.y).toBeGreaterThan(WATER_LEVEL + 2);
    expect(onDeck(ship, p.x, p.y, p.z)).toBe(true);
    // Walking aft along her deck keeps them on it.
    send({ moveZ: 1, yaw: ship.yaw }, 30);
    const q = room.sim.players.get(a.id)!;
    expect(onDeck(ship, q.x, q.y, q.z)).toBe(true);
    expect(Math.abs(q.y - (WATER_LEVEL + deckTop(near(ship, q).x, near(ship, q).z)))).toBeLessThan(0.4);
  });

  it('takes the station they stand by with Use', () => {
    const { room, a, ship, send } = aboard();
    // Off the 5-inch gun's station onto the deck beside it, then Use again: back at the gun, not the helm.
    send({ select: DESTROYER_GUN_SEAT });
    send({ buttons: Buttons.Use });
    send({}, 10);
    expect(room.sim.players.get(a.id)!.vehicle).toBe(0);
    send({ buttons: Buttons.Use });
    send({}, 2);
    expect(room.sim.players.get(a.id)!.seat).toBe(DESTROYER_GUN_SEAT);
    expect(ship.driver).toBe(0);
  });

  it('puts a walker on her deck into a rider\'s place once she gets under way', () => {
    const { room, ship, send } = aboard();
    const b = room.addPlayer();
    room.step();
    // b walks her deck aft of the bridge.
    const spot = deckExit(0, 0)!;
    const at = fromHull(ship, spot.x, spot.z);
    room.sim.setPlayer(b.id, { x: at.x, y: WATER_LEVEL + spot.y, z: at.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    send({}, 5);
    expect(room.sim.players.get(b.id)!.vehicle).toBe(0);
    // Ahead slow.
    send({ moveZ: -1 }, 2);
    send({}, 30 * 4);
    expect(ship.speed).toBeGreaterThan(0);
    const pb = room.sim.players.get(b.id)!;
    expect(pb.vehicle).toBe(ship.id);
    expect(pb.seat).toBeGreaterThan(0);
  });

  it('lands a helicopter on her flight deck and carries it when she sails', () => {
    const { room, ship, send } = aboard();
    const heli = [...room.sim.vehicles.values()].find((v) => v.model === VehicleModel.Apache)!;
    // Over the flight deck, a little up: the empty helicopter settles onto it.
    const pad = fromHull(ship, 0, 67);
    room.sim.setVehicle({ ...heli, x: pad.x, z: pad.z, y: WATER_LEVEL + 6, vy: 0, yaw: ship.yaw, speed: 0, lateral: 0 });
    send({}, 30 * 4);
    const landed = room.sim.vehicles.get(heli.id)!;
    expect(landed.vy).toBeUndefined();
    expect(landed.y).toBeCloseTo(WATER_LEVEL + deckTop(0, 67), 0);
    const before = near(ship, landed);
    send({ moveZ: -1 }, 2);
    send({}, 30 * 20);
    expect(ship.speed).toBeGreaterThan(0.5);
    const after = room.sim.vehicles.get(heli.id)!;
    const l = near(ship, after);
    // Still where it landed on her deck, however far she's gone.
    expect(Math.hypot(l.x - before.x, l.z - before.z)).toBeLessThan(0.2);
    expect(Math.hypot(after.x - pad.x, after.z - pad.z)).toBeGreaterThan(5);
  });
});

describe("the destroyer's flight deck", () => {
  it('lets a pilot climb out of a helicopter on it onto her deck, not into the sea', () => {
    const { room, a, ship, send } = aboard();
    send({ buttons: Buttons.Use });
    send({}, 5);
    const heli = [...room.sim.vehicles.values()].find((v) => v.model === VehicleModel.Apache)!;
    const pad = fromHull(ship, 0, 67);
    room.sim.setVehicle({ ...heli, x: pad.x, z: pad.z, y: WATER_LEVEL + 6, vy: 0, yaw: ship.yaw, speed: 0, lateral: 0 });
    send({}, 30 * 4);
    // Beside it on the deck, then in and out again.
    room.sim.setPlayer(a.id, { x: pad.x, y: WATER_LEVEL + deckTop(3.5, 67), z: pad.z + 3.5, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    send({}, 3);
    send({ buttons: Buttons.Use });
    send({}, 3);
    expect(room.sim.players.get(a.id)!.vehicle).toBe(heli.id);
    send({ buttons: Buttons.Use });
    send({}, 15);
    const p = room.sim.players.get(a.id)!;
    expect(p.vehicle).toBe(0);
    expect(onDeck(ship, p.x, p.y, p.z)).toBe(true);
  });

  it('keeps a walker from stepping off her side where the rail is', () => {
    const { room, a, ship, send } = aboard();
    send({ buttons: Buttons.Use });
    send({}, 5);
    // On her flight deck, walking to port (+Z here) for five seconds.
    const at = fromHull(ship, 0, 64);
    room.sim.setPlayer(a.id, { x: at.x, y: WATER_LEVEL + deckTop(0, 64), z: at.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    send({}, 3);
    send({ moveZ: -1, yaw: ship.yaw + Math.PI / 2 }, 30 * 5);
    const p = room.sim.players.get(a.id)!;
    expect(onDeck(ship, p.x, p.y, p.z)).toBe(true);
    expect(Math.abs(toHull(ship, p.x, p.z).x)).toBeGreaterThan(7);
  });
});
