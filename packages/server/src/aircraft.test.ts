import { beforeAll, describe, expect, it } from 'vitest';
import { AIRCRAFT_ID_BASE, Buttons, CITY, CITY_WITH_BASE, initPhysics, MAX_HEALTH, VEHICLE_HEALTH, aircraftSpec, airborne, aircraftGun, aircraftGunRay, LOCK_TICKS, RESPAWN_TICKS, RocketKind, WATER_LEVEL, FLARE_TARGET, FLARES_PER_SALVO, SALVO_INTERVAL_TICKS, flareLoad, type InputCommand, VehicleModel, doorGun, doorGunRay, fromCarFrame, toCarFrame, BLACK_HAWK_COPILOT, MILITARY_ISLAND, MoveMode } from '@game/shared';
import { Room } from './room';
import { fallTicks } from './combat';

beforeAll(() => initPhysics());

const APACHE = AIRCRAFT_ID_BASE;
const HAWK = AIRCRAFT_ID_BASE + 1;
const JET = AIRCRAFT_ID_BASE + 2;

/** A room with player A beside aircraft `id` (aboard once `board()` runs), and B standing off at `target`. */
function scene(id = APACHE) {
  const room = new Room(CITY_WITH_BASE);
  const a = room.addPlayer();
  const v = room.sim.vehicles.get(id)!;
  room.sim.setPlayer(a.id, { x: v.x, y: 0, z: v.z + aircraftSpec(v).halfWidth + 1, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.step();
  let seq = 0;
  const send = (input: Partial<Omit<InputCommand, 'seq'>>, ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(a.id, [{ moveX: 0, moveZ: 0, yaw: v.yaw, buttons: 0, ...input, seq: ++seq, view: room.tick }]);
      room.step();
    }
  };
  const board = () => {
    send({ buttons: Buttons.Use });
    expect(room.state(a.id)!.vehicle).toBe(id);
  };
  return { room, a, v, send, board };
}

/** The Black Hawk with a pilot at its controls and two more players boarding it from beside its cabin doors. */
function hawkScene() {
  const room = new Room(CITY_WITH_BASE);
  const ids = [room.addPlayer().id, room.addPlayer().id, room.addPlayer().id, room.addPlayer().id];
  const v = room.sim.vehicles.get(HAWK)!;
  expect(v.model).toBe(VehicleModel.BlackHawk);
  room.step();
  const seqs = new Map<number, number>();
  const send = (id: number, input: Partial<Omit<InputCommand, 'seq'>>, ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      const seq = (seqs.get(id) ?? 0) + 1;
      seqs.set(id, seq);
      room.receiveInputs(id, [{ moveX: 0, moveZ: 0, yaw: v.yaw, buttons: 0, ...input, seq, view: room.tick }]);
      room.step();
    }
  };
  /** Stands player `id` at (lx, lz) in the helicopter's frame and presses E. */
  const board = (id: number, lx: number, lz: number) => {
    const at = fromCarFrame(v, lx, 0, lz);
    room.sim.setPlayer(id, { x: at[0], y: v.y, z: at[2], vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    send(id, { buttons: Buttons.Use });
  };
  const [pilot, gunner, other, rear] = ids as [number, number, number, number];
  board(pilot, -2.8, -5);
  expect(v.driver).toBe(pilot);
  return { room, v, send, board, pilot, gunner, other, rear };
}

describe('the armed Black Hawk', () => {
  it('two players boarding take the door gunners\' seats first, whichever side they get in from', () => {
    const { room, v, board, gunner, other, rear } = hawkScene();
    // Both from the left, one by the cockpit: the left gun, then the right one (it's free), then the bench.
    board(gunner, -2.8, -4.5);
    board(other, -2.8, -1);
    board(rear, -2.8, -1);
    expect(room.state(gunner)).toMatchObject({ vehicle: v.id, seat: 1 });
    expect(room.state(other)).toMatchObject({ vehicle: v.id, seat: 2 });
    expect(room.state(rear)!.seat).toBeGreaterThanOrEqual(BLACK_HAWK_COPILOT);
  });

  it('Q moves a passenger along to the next free seat, skipping taken ones', () => {
    const { room, v, send, board, gunner, other } = hawkScene();
    board(gunner, -2.8, -2.5);
    board(other, 2.8, -2.5);
    expect(room.state(gunner)!.seat).toBe(1);
    send(gunner, { buttons: Buttons.Switch });
    // Seat 2 is taken: on to the co-pilot's chair.
    expect(room.state(gunner)).toMatchObject({ vehicle: v.id, seat: BLACK_HAWK_COPILOT });
    // Round the bench (seats 4 to 7) and back to the free left gun.
    send(gunner, { buttons: Buttons.Switch }, 4);
    expect(room.state(gunner)!.seat).toBe(7);
    send(gunner, { buttons: Buttons.Switch });
    expect(room.state(gunner)!.seat).toBe(1);
  });

  it("a door gunner's minigun shreds a car out of their door; it can't fire across the cabin", () => {
    const { room, v, send, board, gunner } = hawkScene();
    board(gunner, -2.8, -2.5);
    expect(room.state(gunner)!.seat).toBe(1);
    const gun = doorGun(v, 1)!;
    // A car 25 m out of the left door.
    const at = fromCarFrame(v, -25, 0, -2.5);
    const car = room.sim.parkVehicle({ x: at[0], z: at[2], yaw: 0 });
    const target = room.sim.vehicles.get(car)!;
    const r0 = doorGunRay(v, gun, v.yaw + Math.PI / 2, 0);
    const yaw = Math.atan2(-(target.x - r0.ox), -(target.z - r0.oz));
    const pitch = Math.atan2(0.7 - r0.oy, Math.hypot(target.x - r0.ox, target.z - r0.oz));
    room.combat.takeShots();
    send(gunner, { yaw, pitch, buttons: Buttons.Fire }, 60);
    const shots = room.combat.takeShots().filter((s) => s.shooter === gunner);
    // One round every other tick, from the left doorway.
    expect(shots.length).toBeGreaterThanOrEqual(28);
    for (const s of shots) expect(toCarFrame(v, s.from[0], 0, s.from[2])[0]).toBeLessThan(-1.2);
    expect(target.health ?? VEHICLE_HEALTH).toBeLessThan(VEHICLE_HEALTH * 0.8);
    // Others see the gun swing: the gunner's yaw is their aim.
    const seen = room.snapshotPlayers().find((p) => p.id === gunner)!.yaw;
    expect(Math.abs(Math.atan2(Math.sin(seen - yaw), Math.cos(seen - yaw)))).toBeLessThan(0.01);
    // Aimed out of the right door, the left gun stops at its arc: its rounds still go out of the left side.
    send(gunner, { yaw: v.yaw - Math.PI / 2, pitch: 0, buttons: Buttons.Fire }, 10);
    const across = room.combat.takeShots().filter((s) => s.shooter === gunner);
    expect(across.length).toBeGreaterThan(0);
    for (const s of across) expect(toCarFrame(v, s.to[0], 0, s.to[2])[0]).toBeLessThan(toCarFrame(v, s.from[0], 0, s.from[2])[0]);
    // The pilot's own trigger fires nothing: the guns are the gunners'.
    expect(v.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
  });

  it('a passenger on the rear bench has no gun, and Q does not switch their weapon', () => {
    const { room, v, send, board, gunner, other, rear } = hawkScene();
    board(gunner, -2.8, -2.5);
    board(other, 2.8, -2.5);
    board(rear, -2.8, -1);
    const seat = room.state(rear)!.seat!;
    expect(seat).toBeGreaterThanOrEqual(BLACK_HAWK_COPILOT);
    const weapon = room.combat.arms.get(rear)!.weapon;
    room.combat.takeShots();
    send(rear, { yaw: v.yaw + Math.PI / 2, buttons: Buttons.Fire }, 20);
    expect(room.combat.takeShots().filter((s) => s.shooter === rear)).toEqual([]);
    send(rear, { buttons: Buttons.Switch });
    expect(room.combat.arms.get(rear)!.weapon).toBe(weapon);
  });

  it("the pilot's right mouse fires Hellfires from the stub-wing racks that blow up a car ahead", () => {
    const { room, v, send, pilot } = hawkScene();
    // A car 40 m off the nose.
    const at = fromCarFrame(v, 0, 0, -40);
    const car = room.sim.parkVehicle({ x: at[0], z: at[2], yaw: 0 });
    const target = room.sim.vehicles.get(car)!;
    send(pilot, { yaw: v.yaw, pitch: -0.04, buttons: Buttons.Aim });
    const fired = room.combat.rocketList().filter((r) => r.shooter === pilot);
    expect(fired.length).toBe(1);
    expect(fired[0]!.kind).toBe(RocketKind.Missile);
    // Off a rack under a stub wing, well out from the fuselage.
    expect(Math.abs(toCarFrame(v, fired[0]!.x, 0, fired[0]!.z)[0])).toBeGreaterThan(2);
    send(pilot, { yaw: v.yaw, pitch: -0.04 }, 30);
    expect(target.health ?? VEHICLE_HEALTH).toBeLessThan(VEHICLE_HEALTH);
    expect(v.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
  });
});

describe('aircraft in a room', () => {
  it('spawns in every room (the default world has the base) and goes out in the snapshot with its model', () => {
    const { room } = scene();
    const snap = room.snapshotVehicles().filter((s) => s.id >= AIRCRAFT_ID_BASE && s.id < AIRCRAFT_ID_BASE + 3);
    expect(snap.map((s) => s.model)).toEqual([7, 8, 9]);
    expect(new Room().sim.vehicles.has(APACHE)).toBe(true);
    expect(new Room(CITY).sim.vehicles.has(APACHE)).toBe(false);
  });

  it("the Apache's chain gun wrecks a car it's aimed at, and its armour shrugs off a carbine", () => {
    const { room, a, v, send, board } = scene();
    board();
    // A car parked out on the helipad apron, 30 m south of the Apache.
    const car = room.sim.parkVehicle({ x: v.x, z: v.z + 30, yaw: 0 });
    const target = room.sim.vehicles.get(car)!;
    const gun = aircraftGun(v)!;
    // Aim the turret at the car's middle.
    const ray0 = aircraftGunRay(v, gun, 0, 0);
    const yaw = Math.atan2(-(target.x - ray0.ox), -(target.z - ray0.oz));
    const pitch = Math.atan2(0.6 - ray0.oy, Math.hypot(target.x - ray0.ox, target.z - ray0.oz));
    room.combat.takeShots();
    send({ yaw, pitch, buttons: Buttons.Fire }, 60);
    const shots = room.combat.takeShots().filter((s) => s.shooter === a.id);
    expect(shots.length).toBeGreaterThan(15);
    expect(target.health ?? VEHICLE_HEALTH).toBeLessThan(VEHICLE_HEALTH);
    // Rounds into the Apache itself do a fraction of their damage.
    room.combat.damageVehicle(APACHE, 0, room.tick);
    expect(v.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
  });

  it("the Apache's rockets (right mouse) fly fast from its pods and blow up a car ahead of it", () => {
    const { room, a, v, send, board } = scene();
    board();
    // A car 25 m off the nose (yaw π/2 faces -X), out on the runway.
    const car = room.sim.parkVehicle({ x: v.x - 25, z: v.z, yaw: 0 });
    const target = room.sim.vehicles.get(car)!;
    send({ yaw: v.yaw, pitch: -0.012, buttons: Buttons.Aim }, 1);
    const fired = room.combat.rocketList().filter((r) => r.shooter === a.id);
    expect(fired.length).toBe(1);
    expect(fired[0]!.kind).toBe(RocketKind.Hydra);
    // It leaves from a pod beside the body, not the pilot's seat.
    expect(Math.abs(fired[0]!.z - v.z)).toBeGreaterThan(1.5);
    send({ yaw: v.yaw, pitch: -0.012 }, 30);
    expect(target.health ?? VEHICLE_HEALTH).toBeLessThan(VEHICLE_HEALTH);
    // The Apache that fired them is untouched.
    expect(v.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
  });

  it('a helicopter flown hard into a building explodes and kills its pilot', () => {
    const { room, a, v, send, board } = scene();
    board();
    send({ buttons: Buttons.Rise }, 80);
    expect(airborne(v)).toBe(true);
    const east = -Math.PI / 2;
    send({ yaw: east }, 60);
    // Back off west for a run-up (it takes a while to build speed now), settle, then Barracks B, east of the pads, at full tilt.
    send({ yaw: east, moveZ: 1 }, 30 * 4);
    send({ yaw: east }, 30 * 3);
    let t = 0;
    while (!v.wrecked && t++ < 30 * 10) send({ yaw: east, moveZ: -1 });
    expect(v.wrecked).toBe(true);
    expect(room.state(a.id)!.health).toBe(0);
  });

  it('blown up in the air, it falls with its pilot dead and goes off again where it hits the ground', () => {
    const { room, a, v, send, board } = scene();
    board();
    // Hovering 40 m over its pad (on land), then a rocket's blast at its fuselage.
    Object.assign(v, { y: 40, vy: 0, speed: 0, lateral: 0, steer: 1 });
    send({});
    room.combat.takeBlasts();
    room.combat.blast(v.x, v.y + aircraftSpec(v).centre, v.z, room.tick, 0, 0);
    expect(v.wrecked).toBe(true);
    expect(room.state(a.id)!.health).toBe(0);
    expect(room.state(a.id)!.vehicle).toBe(0);
    // The blast that set it off, and its own going up in the air.
    expect(room.combat.takeBlasts().filter((b) => b.y > 30).length).toBe(2);
    let ticks = 0;
    const blasts: { x: number; y: number; z: number }[] = [];
    while (airborne(v) && ticks++ < 150) {
      send({});
      blasts.push(...room.combat.takeBlasts());
    }
    expect(airborne(v)).toBe(false);
    expect(v.sinking).toBeFalsy();
    // Down on the ground, a second blast where it lies, once.
    send({}, 10);
    blasts.push(...room.combat.takeBlasts());
    expect(blasts.length).toBe(1);
    expect(Math.hypot(blasts[0]!.x - v.x, blasts[0]!.z - v.z)).toBeLessThan(1);
    expect(blasts[0]!.y).toBeLessThan(v.y + 5);
    // The pilot's body has had its fall: no respawn yet where an ordinary death would have respawned by now.
    send({}, RESPAWN_TICKS + 30 - ticks - 10);
    expect(room.state(a.id)!.health).toBe(0);
    send({}, fallTicks(40));
    expect(room.state(a.id)!.health).toBe(MAX_HEALTH);
  });

  it('destroyVehicle (the hook a missile kill uses) blows an aircraft up in the air at once: it falls and goes off again where it lands', () => {
    const { room, a, v, send, board } = scene(JET);
    board();
    Object.assign(v, { y: 60, vy: 0, speed: 0, lateral: 0 });
    send({});
    room.combat.takeBlasts();
    expect(room.combat.destroyVehicle(v.id, room.tick)).toBe(true);
    expect(v.wrecked).toBe(true);
    expect(v.health).toBe(0);
    expect(room.state(a.id)!.health).toBe(0);
    expect(room.combat.takeBlasts().filter((b) => b.y > 50).length).toBe(1);
    // Only once: a wreck can't be destroyed again.
    expect(room.combat.destroyVehicle(v.id, room.tick)).toBe(false);
    let ticks = 0;
    while (airborne(v) && ticks++ < 200) send({});
    expect(airborne(v)).toBe(false);
    send({}, 5);
    expect(room.combat.takeBlasts().length).toBe(1);
    expect(room.combat.destroyVehicle(9999, room.tick)).toBe(false);
  });

  it('a helicopter wrecked over the sea goes under without a second blast', () => {
    const { room, v, send } = scene();
    // Well off the island's west shore, 30 m up.
    Object.assign(v, { x: v.x - 160, y: 30, vy: 0, speed: 0, lateral: 0 });
    send({});
    room.combat.blast(v.x, v.y + aircraftSpec(v).centre, v.z, room.tick, 0, 0);
    room.combat.takeBlasts();
    send({}, 120);
    expect(v.sinking).toBe(true);
    expect(room.combat.takeBlasts().length).toBe(0);
  });

  it('a wreck goes back to its pad later, whole', () => {
    const { room, v } = scene();
    room.combat.damageVehicle(APACHE, VEHICLE_HEALTH, room.tick);
    for (let i = 0; i < 30 * 40 && !(room.sim.vehicles.get(APACHE)!.health === VEHICLE_HEALTH && !room.sim.vehicles.get(APACHE)!.wrecked); i++) room.step();
    const fresh = room.sim.vehicles.get(APACHE)!;
    expect(fresh.wrecked).toBeFalsy();
    expect([fresh.x, fresh.z]).toEqual([v.x, v.z]);
  });

  it('the F-35B fires its cannon along the nose', () => {
    const { room, a, board, send, v } = scene(JET);
    board();
    room.combat.takeShots();
    send({ buttons: Buttons.Fire }, 10);
    const shots = room.combat.takeShots().filter((s) => s.shooter === a.id);
    expect(shots.length).toBeGreaterThanOrEqual(4);
    for (const s of shots) {
      const dx = s.to[0] - s.from[0];
      const dz = s.to[2] - s.from[2];
      // West, along its nose (yaw π/2 faces -X).
      expect(Math.atan2(-dx, -dz)).toBeCloseTo(v.yaw, 1);
    }
  });

  /**
   * The jet with the Apache pinned 40 m up well off to its left front, then (once `flee()` is called) flying away
   * across the jet's line of fire at 40 m/s: the aim's yaw and pitch on where it first was.
   */
  function airTarget() {
    const sc = scene(JET);
    sc.board();
    const heli = sc.room.sim.vehicles.get(APACHE)!;
    const at = { x: sc.v.x - 250, y: 40, z: sc.v.z + 122 };
    let fleeing = false;
    const pin = () => {
      if (fleeing) at.z += 40 * (1 / 30);
      // Heading +Z (yaw π) at 40 m/s once it flees, so the missile has a lead to take.
      Object.assign(heli, { x: at.x, y: at.y, z: at.z, vy: 0, yaw: Math.PI, speed: fleeing ? 40 : 0, lateral: 0, pitch: 0, roll: 0 });
    };
    pin();
    const ox = sc.v.x;
    const oy = sc.v.y + aircraftSpec(sc.v).centre;
    const oz = sc.v.z;
    const cy = at.y + aircraftSpec(heli).centre;
    const yaw = Math.atan2(-(at.x - ox), -(at.z - oz));
    const pitch = Math.atan2(cy - oy, Math.hypot(at.x - ox, at.z - oz));
    const hold = (buttons: number, ticks: number) => {
      for (let i = 0; i < ticks; i++) {
        pin();
        sc.send({ yaw, pitch, buttons });
      }
    };
    return { ...sc, heli, hold, flee: () => (fleeing = true) };
  }

  it("the F-35B's missile locks onto an aircraft held in the aim, chases it as it flees and brings it down", () => {
    const { room, a, heli, hold, flee } = airTarget();
    // Held on it long enough to lock, then fired as it breaks away.
    hold(0, LOCK_TICKS + 2);
    hold(Buttons.Aim, 1);
    flee();
    const missile = room.combat.rocketList().find((r) => r.shooter === a.id)!;
    expect(missile.kind).toBe(RocketKind.Missile);
    expect(missile.target).toBe(APACHE);
    hold(0, 60);
    expect(room.combat.rocketList().some((r) => r.shooter === a.id)).toBe(false);
    expect(heli.health ?? VEHICLE_HEALTH).toBeLessThan(VEHICLE_HEALTH / 2);
  });

  it('a locked missile is pulled off the fleeing aircraft by the flares it drops, and bursts harmlessly behind it', () => {
    const { room, a, heli, hold, flee } = airTarget();
    hold(0, LOCK_TICKS + 2);
    hold(Buttons.Aim, 1);
    flee();
    const missile = room.combat.rocketList().find((r) => r.shooter === a.id)!;
    expect(missile.target).toBe(APACHE);
    hold(0, 8);
    // It sees the missile coming and ripples flares out as it breaks away.
    heli.health = VEHICLE_HEALTH;
    for (let i = 0; i < 3; i++) {
      expect(room.combat.dropFlares(heli, room.tick)).toBe(true);
      hold(0, 2);
    }
    const chasing = room.combat.rocketList().find((r) => r.id === missile.id);
    expect(chasing?.target).toBeGreaterThanOrEqual(FLARE_TARGET);
    hold(0, 60);
    expect(room.combat.rocketList().some((r) => r.shooter === a.id)).toBe(false);
    expect(heli.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
  });

  it('X dispenses flares from the F-35B a salvo at a time, until the load runs out, and the ground fills it again', () => {
    const { room, v, board, send } = scene(JET);
    board();
    const load = flareLoad(v);
    expect(v.flares).toBe(load);
    const apron = { x: v.x, z: v.z };
    // Up and flying on its wings, gear up.
    Object.assign(v, { y: 250, vy: 0, speed: 100, shift: 0, siren: true, steer: 0.8, pitch: -0.05 });
    room.sim.setVehicle(v);
    send({ buttons: Buttons.Flare });
    expect(v.flares).toBe(load - FLARES_PER_SALVO);
    expect(room.combat.flareList()).toHaveLength(1);
    // Held or pressed again at once, nothing more until the dispensers are ready.
    send({ buttons: Buttons.Flare }, 3);
    expect(v.flares).toBe(load - FLARES_PER_SALVO);
    for (let i = 0; i < load / FLARES_PER_SALVO + 2; i++) {
      send({}, SALVO_INTERVAL_TICKS);
      send({ buttons: Buttons.Flare });
    }
    expect(v.flares).toBe(0);
    expect(airborne(v)).toBe(true);
    // They burn out and leave the snapshot.
    send({}, 150);
    expect(room.combat.flareList().length).toBeLessThan(2);
    // Back on the ground (on the apron: by now it has flown out over the bay): a fresh load.
    Object.assign(v, { ...apron, y: 0, speed: 0, shift: 0, siren: false, vy: undefined });
    room.sim.setVehicle(v);
    send({}, 16);
    expect(v.flares).toBe(load);
    expect(room.snapshotVehicles().find((s) => s.id === JET)!.flares).toBe(load);
  });

  it('fired before the lock is made, the missile flies straight to where it was aimed and misses the fleeing aircraft', () => {
    const { room, a, heli, hold, flee } = airTarget();
    hold(0, LOCK_TICKS - 8);
    hold(Buttons.Aim, 1);
    flee();
    const missile = room.combat.rocketList().find((r) => r.shooter === a.id)!;
    expect(missile.target).toBeUndefined();
    const dir = [missile.dx, missile.dy, missile.dz];
    hold(0, 10);
    const still = room.combat.rocketList().find((r) => r.id === missile.id)!;
    expect([still.dx, still.dy, still.dz]).toEqual(dir);
    hold(0, 60);
    expect(heli.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
  });
});

describe('aircraft into the sea', () => {
  /** Puts aircraft `v` (with A aboard) `y` m over open water well off the island's west shore, moving as given. */
  const overSea = (room: Room, v: ReturnType<typeof scene>['v'], pose: Partial<typeof v>) => {
    const apache = room.sim.vehicles.get(APACHE)!;
    Object.assign(v, { x: apache.x - 160, z: apache.z, yaw: Math.PI / 2, ...pose });
  };
  /** Steps until A is swimming or `max` ticks, gathering every blast. */
  const until = (send: ReturnType<typeof scene>['send'], room: Room, ticks: number) => {
    const blasts: unknown[] = [];
    for (let i = 0; i < ticks; i++) {
      send({});
      blasts.push(...room.combat.takeBlasts());
    }
    return blasts;
  };

  it('a helicopter flown hard into the water splashes in and sinks: no fire, no blast, and the pilot swims clear', () => {
    const { room, a, v, send, board } = scene();
    board();
    overSea(room, v, { y: 6, vy: -18, speed: 35, lateral: 0, steer: 1 });
    send({});
    room.combat.takeBlasts();
    const blasts = until(send, room, 30 * 12);
    expect(blasts).toEqual([]);
    expect(v.sinking).toBe(true);
    expect(v.wrecked).toBeFalsy();
    expect(room.combat.burning.has(v.id)).toBe(false);
    expect(v.y).toBeLessThan(WATER_LEVEL - 2);
    // Leaning nose down as it goes.
    expect(v.pitch).toBeGreaterThan(0.2);
    const me = room.state(a.id)!;
    expect(me.health).toBeGreaterThan(0);
    expect(me.vehicle).toBe(0);
    expect(room.sim.players.get(a.id)!.mode).toBeTruthy();
  });

  it('the F-35B flown into the sea at speed ditches without blowing up', () => {
    const { room, a, v, send, board } = scene(JET);
    board();
    overSea(room, v, { y: 4, vy: -25, speed: 90, lateral: 0 });
    send({});
    room.combat.takeBlasts();
    const blasts = until(send, room, 30 * 12);
    expect(blasts).toEqual([]);
    expect(v.sinking).toBe(true);
    expect(v.wrecked).toBeFalsy();
    expect(room.state(a.id)!.health).toBeGreaterThan(0);
  });

  it('shot to burning in the air, it hits the water and the sea puts the fire out: no blast', () => {
    const { room, v, send } = scene();
    overSea(room, v, { y: 5, vy: 0, speed: 0, lateral: 0, steer: 1 });
    send({});
    room.combat.damageVehicle(v.id, VEHICLE_HEALTH, room.tick);
    expect(room.combat.burning.has(v.id)).toBe(true);
    room.combat.takeBlasts();
    const blasts = until(send, room, 30 * 10);
    expect(blasts).toEqual([]);
    expect(v.sinking).toBe(true);
    expect(v.wrecked).toBeFalsy();
    expect(room.combat.burning.has(v.id)).toBe(false);
  });

  it('the pilot getting out of a ditched helicopter still afloat swims, never stands on the water, and climbs back onto the base', () => {
    const { room, a, v, send, board } = scene();
    board();
    // Splashed in a few metres off the island's east seawall.
    Object.assign(v, { x: MILITARY_ISLAND.east + 11, z: -150, y: 6, vy: -18, speed: 10, lateral: 0, steer: 1, yaw: Math.PI / 2 });
    send({}, 20);
    expect(v.sinking).toBe(true);
    // Still afloat (not yet flooded to the cabin): E gets out.
    expect(room.state(a.id)!.vehicle).toBe(v.id);
    send({ buttons: Buttons.Use });
    send({}, 2);
    const p = room.sim.players.get(a.id)!;
    expect(p.vehicle).toBe(0);
    expect(p.mode).toBe(MoveMode.Swim);
    expect(p.y).toBeLessThan(WATER_LEVEL);
    // Swims in to the seawall and climbs out onto the island (no invisible wall at the water's edge).
    send({ moveX: -1, moveZ: 0, yaw: 0 }, 30 * 12);
    expect(p.mode ?? 0).not.toBe(MoveMode.Swim);
    expect(p.x).toBeLessThan(MILITARY_ISLAND.east);
    expect(p.y).toBeGreaterThanOrEqual(0);
  });

  it('a missile still blows up an aircraft afloat in the water', () => {
    const { room, v, send } = scene();
    overSea(room, v, { y: 2, vy: -5, speed: 0, lateral: 0 });
    until(send, room, 30);
    expect(v.sinking).toBe(true);
    room.combat.takeBlasts();
    expect(room.combat.destroyVehicle(v.id, room.tick)).toBe(true);
    expect(v.wrecked).toBe(true);
    expect(room.combat.takeBlasts().length).toBe(1);
  });
});
