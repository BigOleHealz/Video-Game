import { beforeAll, describe, expect, it } from 'vitest';
import {
  BOAT_ID_BASE,
  Buttons,
  CANNON_RELOAD_TICKS,
  CHEETAH,
  CITY,
  CITY_WITH_BASE,
  createVehicle,
  Crush,
  CRUSH_CELLS,
  crushLevel,
  Dent,
  DENT_FULL,
  shatteredMask,
  initPhysics,
  isDead,
  isHumvee,
  isTank,
  RocketKind,
  TANK,
  VEHICLE_HEALTH,
  VehicleModel,
  type InputCommand,
  type VehicleState,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A military room with nobody else about, one player in the motor pool's tank. */
function inTank() {
  const room = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0, police: false, cruisers: false, drawbridges: false });
  const a = room.addPlayer();
  room.step();
  const tank = [...room.sim.vehicles.values()].find(isTank)!;
  let seq = 0;
  const send = (input: Partial<InputCommand> = {}, ticks = 1): void => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: tank.yaw, view: room.tick, buttons: 0, ...input }]);
      room.step();
    }
  };
  // Beside the hull, then in.
  room.sim.setPlayer(a.id, { x: tank.x, y: tank.y, z: tank.z + 2.6, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100 });
  send({ buttons: Buttons.Use });
  send({}, 3);
  return { room, a, tank, send };
}

/** Moves a vehicle onto the mainland's north road (x 2.5, flat and clear from z 40 to -60), heading north. */
function onRoad(room: Room, v: VehicleState, z: number): VehicleState {
  room.sim.setVehicle({ ...v, x: 2.5, y: room.sim.physics.carGround(2.5, z).y, z, yaw: 0, speed: 0, spin: 0 });
  return room.sim.vehicles.get(v.id)!;
}

describe('motor pool', () => {
  it('parks three Humvees and a tank in military rooms only, with car ids', () => {
    const base = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0, police: false, cruisers: false });
    const parked = [...base.sim.vehicles.values()];
    expect(parked.filter(isHumvee)).toHaveLength(3);
    expect(parked.filter(isTank)).toHaveLength(1);
    for (const v of parked.filter((v) => isHumvee(v) || isTank(v))) expect(v.id).toBeLessThan(BOAT_ID_BASE);
    const city = new Room(CITY, { traffic: 0, peds: 0, police: false, cruisers: false });
    expect([...city.sim.vehicles.values()].some((v) => isHumvee(v) || isTank(v))).toBe(false);
  });
});

describe('tank', () => {
  it('can be boarded, and the turret follows where the driver looks', () => {
    const { room, a, tank, send } = inTank();
    expect(room.sim.players.get(a.id)!.vehicle).toBe(tank.id);
    send({ yaw: tank.yaw + 1, pitch: 0.2 }, 45);
    expect(tank.turret).toBeCloseTo(1, 3);
    expect(tank.gun).toBeCloseTo(0.2, 3);
  });

  // Regression: the snapshot left the turret out, so every client drew it straight ahead and the driver's own
  // prediction was pulled back to it on each snapshot (the turret crawled round and never held its aim).
  it('sends the turret and gun in the snapshot, for tanks, the HIMARS (its pod) and the battery guns only', () => {
    const { room, tank, send } = inTank();
    send({ yaw: tank.yaw + 1, pitch: 0.2 }, 45);
    const wire = room.snapshotVehicles();
    const t = wire.find((v) => v.id === tank.id)!;
    expect(t.turret).toBeCloseTo(1, 3);
    expect(t.gun).toBeCloseTo(0.2, 3);
    expect([...new Set(wire.filter((v) => v.turret !== undefined).map((v) => v.model))].sort()).toEqual([VehicleModel.Tank, VehicleModel.Himars, VehicleModel.CoastalGun].sort());
  });

  it('fires a shell on Fire, then waits out its reload', () => {
    const { room, send } = inTank();
    send({ buttons: Buttons.Fire });
    const shells = room.combat.rocketList().filter((r) => r.kind === RocketKind.Shell);
    expect(shells).toHaveLength(1);
    send({ buttons: Buttons.Fire }, CANNON_RELOAD_TICKS - 2);
    expect(room.combat.rocketList().filter((r) => r.kind === RocketKind.Shell).length).toBeLessThanOrEqual(1);
    send({ buttons: Buttons.Fire }, 3);
    expect(room.combat.rocketList().filter((r) => r.kind === RocketKind.Shell).length).toBeGreaterThanOrEqual(1);
  });

  it('wrecks another tank in a few shells, and shrugs off rifle fire and crashes', () => {
    const { room, tank, send } = inTank();
    const shooter = onRoad(room, tank, 30);
    const target = { ...createVehicle(900, 2.5, -5, 0), model: VehicleModel.Tank, turret: 0, gun: 0 } as VehicleState;
    room.sim.setVehicle({ ...target, y: room.sim.physics.carGround(2.5, -5).y });
    const enemy = room.sim.vehicles.get(900)!;
    room.combat.damageVehicle(900, 100, room.tick, 0, 'bullet');
    room.combat.damageVehicle(900, 100, room.tick, 0, 'crash');
    expect(enemy.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
    let shots = 0;
    for (; shots < 8 && (enemy.health ?? VEHICLE_HEALTH) > 0; shots++) send({ yaw: shooter.yaw, pitch: -0.01, buttons: Buttons.Fire }, CANNON_RELOAD_TICKS + 1);
    // Out of health: it burns, then goes up.
    expect(enemy.health).toBe(0);
    expect(shots).toBeGreaterThanOrEqual(2);
    expect(shots).toBeLessThanOrEqual(4);
  });

  it('rolls over a car it drives into, crushing it and its driver', () => {
    const { room, tank, send } = inTank();
    onRoad(room, tank, 30);
    const car = createVehicle(901, 2.5, 12, 0);
    room.sim.setVehicle({ ...car, y: room.sim.physics.carGround(2.5, 12).y });
    const victim = room.addPlayer();
    room.sim.setPlayer(victim.id, { x: 2.5, y: 0, z: 12, vx: 0, vz: 0, yaw: 0, vehicle: 901, health: 100 });
    room.sim.vehicles.get(901)!.driver = victim.id;
    send({ moveZ: -1 }, 120);
    expect(room.sim.vehicles.get(901)!.health).toBe(0);
    expect(isDead(room.sim.players.get(victim.id)!)).toBe(true);
  });

  it('squashes a car flat without setting it alight, and drives on over it', () => {
    const { room, tank, send } = inTank();
    onRoad(room, tank, 30);
    room.sim.setVehicle({ ...createVehicle(901, 2.5, 12, 0), y: room.sim.physics.carGround(2.5, 12).y, occupant: 3 });
    const car = room.sim.vehicles.get(901)!;
    const ejected: number[] = [];
    const eject = room.peds.eject.bind(room.peds);
    room.peds.eject = (...args) => {
      ejected.push(args[3]);
      return eject(...args);
    };
    let blasts = 0;
    for (let i = 0; i < 150; i++) {
      send({ moveZ: -1 });
      blasts += room.combat.takeBlasts().length;
    }
    expect(car.crushed).toBe(true);
    expect(car.wrecked).toBe(true);
    // The traffic driver died inside: nobody climbed out.
    expect(car.occupant).toBe(0);
    expect(ejected).toEqual([]);
    // It stayed where it was crushed (the tank didn't shove it up the road), and the tank is over it and past.
    expect(Math.abs(car.z - 12)).toBeLessThan(1.5);
    expect(tank.z).toBeLessThan(car.z - 2);
    // On the wire for every client to draw flat.
    expect(room.snapshotVehicles().find((v) => v.id === 901)!.crushed).toBe(true);
    // It never burns and never goes up, however long it lies there.
    for (let i = 0; i < 400; i++) {
      send();
      blasts += room.combat.takeBlasts().length;
    }
    expect(room.combat.burning.has(901)).toBe(false);
    expect(blasts).toBe(0);
  });

  it('crushes a car it crosses side on in two track strips with the roof caved between, bursting tyres and glass', () => {
    const { room, tank, send } = inTank();
    onRoad(room, tank, 30);
    // Parked across the tank's path (facing +X), its middle on the tank's centreline.
    room.sim.setVehicle({ ...createVehicle(902, 2.5, 18, Math.PI / 2), y: room.sim.physics.carGround(2.5, 18).y });
    const car = room.sim.vehicles.get(902)!;
    let blasts = 0;
    for (let i = 0; i < 150; i++) {
      send({ moveZ: -1 });
      blasts += room.combat.takeBlasts().length;
    }
    expect(car.crushed).toBe(true);
    expect(tank.z).toBeLessThan(car.z - 2);
    const levels = Array.from({ length: CRUSH_CELLS }, (_, i) => crushLevel(car.crush, i));
    expect(levels).toContain(Crush.Track);
    expect(levels).toContain(Crush.Belly);
    // The tyres under the tracks burst; the glass over the cabin is gone.
    expect(car.flats).toBeTruthy();
    expect(shatteredMask(car.glass)).not.toBe(0);
    // No more old-style uniform crumple: the dents are where it was hit, not every side caved in.
    expect(car.dents?.[Dent.Roof] ?? 0).toBeLessThan(DENT_FULL);
    expect(room.snapshotVehicles().find((v) => v.id === 902)!.crush).toBe(car.crush);
    expect(blasts).toBe(0);
  });

  it('crushes a car at a crawl, and a burning car without it ever exploding', () => {
    const { room, tank, send } = inTank();
    onRoad(room, tank, 30);
    room.sim.setVehicle({ ...createVehicle(901, 2.5, 21, 0), y: room.sim.physics.carGround(2.5, 21).y });
    const car = room.sim.vehicles.get(901)!;
    // Set alight first: it would go up in a few seconds.
    room.combat.damageVehicle(901, VEHICLE_HEALTH, room.tick);
    expect(room.combat.burning.has(901)).toBe(true);
    let fastest = 0;
    for (let i = 0; i < 150 && !car.crushed; i++) {
      send({ moveZ: -0.15 });
      fastest = Math.max(fastest, Math.abs(tank.speed));
    }
    expect(car.crushed).toBe(true);
    expect(fastest).toBeLessThan(2);
    expect(room.combat.burning.has(901)).toBe(false);
    send({}, 300);
    expect(car.wrecked).toBe(true);
  });

  // Regression (as with lamp posts): stopped against a car, the tank's first tick of throttle closed at under 0.1 m/s,
  // below the crush speed, so the car held it off for good.
  it('crushes a car it has stopped against, from a standstill', () => {
    const { room, tank, send } = inTank();
    onRoad(room, tank, 30);
    // Nose to the car's boot: the tank's half length plus the car's, and a hair.
    const z = 30 - TANK.halfLength - CHEETAH.halfLength - 0.02;
    room.sim.setVehicle({ ...createVehicle(901, 2.5, z, 0), y: room.sim.physics.carGround(2.5, z).y });
    const car = room.sim.vehicles.get(901)!;
    send({}, 5);
    expect(car.crushed).toBeFalsy();
    send({ moveZ: -1 }, 20);
    expect(car.crushed).toBe(true);
  });

  it('flattens a burnt-out wreck it rolls onto', () => {
    const { room, tank, send } = inTank();
    onRoad(room, tank, 30);
    room.sim.setVehicle({ ...createVehicle(901, 2.5, 12, 0), y: room.sim.physics.carGround(2.5, 12).y, wrecked: true, health: 0 });
    const car = room.sim.vehicles.get(901)!;
    send({ moveZ: -1 }, 150);
    expect(car.crushed).toBe(true);
    expect(tank.z).toBeLessThan(car.z - 2);
  });
});

describe('Humvee', () => {
  it('drives on the car physics: heavy off the line, but it gets going', () => {
    const room = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0, police: false, cruisers: false, drawbridges: false });
    const a = room.addPlayer();
    room.step();
    const h = [...room.sim.vehicles.values()].find(isHumvee)!;
    let seq = 0;
    const send = (input: Partial<InputCommand> = {}, ticks = 1): void => {
      for (let i = 0; i < ticks; i++) {
        room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, view: room.tick, buttons: 0, ...input }]);
        room.step();
      }
    };
    room.sim.setPlayer(a.id, { x: h.x, y: h.y, z: h.z + 2, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100 });
    send({ buttons: Buttons.Use });
    send({}, 3);
    expect(room.sim.players.get(a.id)!.vehicle).toBe(h.id);
    const humvee = onRoad(room, h, 35);
    send({ moveZ: -1 }, 90);
    expect(humvee.z).toBeLessThan(20);
    expect(Math.abs(humvee.speed)).toBeGreaterThan(8);
    expect(Math.abs(humvee.speed)).toBeLessThan(20);
  });


  it('takes about a third of a rifle round\'s damage', () => {
    const room = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0, police: false, cruisers: false });
    const h = [...room.sim.vehicles.values()].find(isHumvee)!;
    room.combat.damageVehicle(h.id, 100, room.tick, 0, 'bullet');
    expect(h.health).toBeCloseTo(VEHICLE_HEALTH - 35, 5);
  });
});
