import { beforeAll, describe, expect, it } from 'vitest';
import {
  aimHeight,
  aimRay,
  Buttons,
  boatRider,
  carCabin,
  isBoat,
  VehicleModel,
  fromCarFrame,
  initPhysics,
  MAINLAND,
  MAX_HEALTH,
  Pane,
  POLICE_LOOK,
  paneLevel,
  SEATED_HEAD,
  SEATED_TORSO,
  SHATTERED,
  VEHICLE_HEALTH,
  Weapon,
  WEAPONS,
  type InputCommand,
} from '@game/shared';
import { Room } from './room';
import { crashPane } from './combat';

beforeAll(() => initPhysics());

const CAR = MAINLAND.vehicles[0]!;

/**
 * A on foot `side` metres off the parked car's flank (it faces -Z: -X is its left, the driver's side), B and C spare.
 * The car is the Cheetah (id 1).
 */
function scene(side = -7) {
  const room = new Room();
  const a = room.addPlayer();
  const b = room.addPlayer();
  const v = room.sim.vehicles.get(1)!;
  const left = fromCarFrame(v, side, 0, 0);
  room.sim.setPlayer(a.id, { x: left[0], y: 0, z: left[2], vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  // B well out of the way until they're needed.
  room.sim.setPlayer(b.id, { x: CAR.x + 30, y: 0, z: CAR.z + 30, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.step();
  const seqs = new Map<number, number>();
  const send = (id: number, input: Omit<InputCommand, 'seq'>, ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      const seq = (seqs.get(id) ?? 0) + 1;
      seqs.set(id, seq);
      room.receiveInputs(id, [{ ...input, seq, view: room.tick }]);
      room.step();
    }
  };
  /** The yaw and pitch that put A's crosshair on a world point. */
  const aimAt = (x: number, y: number, z: number): { yaw: number; pitch: number } => {
    const p = room.state(a.id)!;
    let yaw = Math.atan2(-(x - p.x), -(z - p.z));
    let pitch = 0;
    for (let k = 0; k < 6; k++) {
      const r = aimRay(p.x, p.y, p.z, yaw, pitch, aimHeight(p));
      yaw = Math.atan2(-(x - r.ox), -(z - r.oz));
      pitch = Math.atan2(y - r.oy, Math.hypot(x - r.ox, z - r.oz));
    }
    return { yaw, pitch };
  };
  /** A point in the car's frame, in the world. */
  const inCar = (lx: number, ly: number, lz: number) => fromCarFrame(room.sim.vehicles.get(1)!, lx, ly, lz);
  const cabin = carCabin(v);
  const head = () => {
    const c = carCabin(room.sim.vehicles.get(1)!);
    return inCar(c.seat[0] + SEATED_HEAD[0], c.seat[1] + SEATED_HEAD[1], c.seat[2] + SEATED_HEAD[2]);
  };
  const chest = () => inCar(cabin.seat[0] + SEATED_TORSO[1]![0], cabin.seat[1] + SEATED_TORSO[1]![1], cabin.seat[2] + SEATED_TORSO[1]![2]);
  /** One round from A at a world point, with the sidearm. */
  const shoot = (at: readonly [number, number, number], weapon: number = Weapon.Sidearm) => {
    const arms = room.combat.arms.get(a.id)!;
    arms.weapon = weapon;
    arms.nextShot = 0;
    arms.ammo[weapon] = WEAPONS[weapon]!.magazine;
    room.combat.takeShots();
    send(a.id, { moveX: 0, moveZ: 0, ...aimAt(...at), buttons: Buttons.Fire, select: weapon });
    send(a.id, { moveX: 0, moveZ: 0, ...aimAt(...at), buttons: 0, select: weapon }, 12);
    return room.combat.takeShots().filter((s) => s.shooter === a.id);
  };
  return { room, a, b, send, shoot, head, chest, inCar, cabin };
}

/** Puts B at the wheel of car 1. */
function seat(room: Room, id: number, send: (id: number, input: Omit<InputCommand, 'seq'>, ticks?: number) => void) {
  const v = room.sim.vehicles.get(1)!;
  const door = fromCarFrame(v, -1.6, 0, 0);
  room.sim.setPlayer(id, { x: door[0], y: 0, z: door[2], vx: 0, vz: 0, yaw: v.yaw, vehicle: 0, health: MAX_HEALTH });
  send(id, { moveX: 0, moveZ: 0, yaw: v.yaw, buttons: Buttons.Use });
  // Getting someone out (even a dead driver) takes the door pull.
  for (let i = 0; i < 200 && room.state(id)?.jack; i++) send(id, { moveX: 0, moveZ: 0, yaw: v.yaw, buttons: 0 });
  expect(room.state(id)!.vehicle).toBe(1);
}

describe('shooting through car glass', () => {
  it('a round through the side window hits the player at the wheel, and holes the pane', () => {
    const { room, b, send, shoot, head } = scene();
    seat(room, b.id, send);
    const [shot] = shoot(head());
    expect(shot).toMatchObject({ target: b.id, seated: true, head: true, car: 1 });
    expect(room.state(b.id)!.health).toBeLessThan(MAX_HEALTH - WEAPONS[Weapon.Sidearm]!.damage);
    expect(paneLevel(room.sim.vehicles.get(1)!.glass, Pane.FrontLeft)).toBe(1);
  });

  it('a player killed at the wheel stays slumped in the seat while the car rolls on, until someone takes it or they respawn', () => {
    const { room, b, send, shoot, head } = scene();
    seat(room, b.id, send);
    const v = room.sim.vehicles.get(1)!;
    room.state(b.id)!.health = 1;
    shoot(head(), Weapon.Carbine);
    const dead = room.state(b.id)!;
    expect(dead.health).toBe(0);
    expect(dead.vehicle).toBe(1);
    expect(v.driver).toBe(0);
    expect(v.corpse).toBe(b.id);
    expect(v.horn).toBe(true);
    expect(room.snapshotPlayers().find((p) => p.id === b.id)!.vehicle).toBe(1);
    // The car rolls (pushed here): the body goes with it.
    v.x += 1;
    send(b.id, { moveX: 0, moveZ: 0, yaw: 0, buttons: 0 });
    expect(room.state(b.id)!.x).toBeCloseTo(v.x, 3);
    // Someone else gets in: the body comes out by the door.
    const c = room.addPlayer();
    seat(room, c.id, send);
    send(c.id, { moveX: 0, moveZ: 0, yaw: 0, buttons: 0 });
    expect(room.state(b.id)!.vehicle).toBe(0);
    expect(v.corpse).toBeUndefined();
    expect(Math.hypot(room.state(b.id)!.x - v.x, room.state(b.id)!.z - v.z)).toBeGreaterThan(1);
  });

  it('a player killed at the wheel respawns on foot, and the car forgets them', () => {
    const { room, b, send, shoot, head } = scene();
    seat(room, b.id, send);
    room.state(b.id)!.health = 1;
    shoot(head(), Weapon.Carbine);
    expect(room.sim.vehicles.get(1)!.corpse).toBe(b.id);
    for (let i = 0; i < 400 && (room.state(b.id)!.health ?? 0) <= 0; i++) send(b.id, { moveX: 0, moveZ: 0, yaw: 0, buttons: 0 });
    expect(room.state(b.id)!.health).toBeGreaterThan(0);
    expect(room.state(b.id)!.vehicle).toBe(0);
    expect(room.sim.vehicles.get(1)!.corpse).toBeUndefined();
  });

  it('the door stops it: the car takes the round, not the driver', () => {
    const { room, b, send, shoot, inCar, cabin } = scene();
    seat(room, b.id, send);
    const [shot] = shoot(inCar(-cabin.bodyHalfWidth, 0.5, cabin.seat[2]));
    expect(shot!.target).toBe(0);
    expect(shot!.seated).toBeUndefined();
    expect(room.state(b.id)!.health).toBe(MAX_HEALTH);
    expect(room.sim.vehicles.get(1)!.health).toBeLessThan(VEHICLE_HEALTH);
    expect(room.sim.vehicles.get(1)!.glass ?? 0).toBe(0);
  });

  it('kills a traffic driver at the wheel: slumped on the horn, the car left to roll', () => {
    const { room, shoot, head } = scene();
    const v = room.sim.vehicles.get(1)!;
    v.occupant = 1 + 3;
    v.ai = true;
    const [shot] = shoot(head(), Weapon.Carbine);
    expect(shot).toMatchObject({ target: 0, seated: true, head: true, car: 1 });
    expect(v.slumped).toBe(true);
    expect(v.ai).toBe(false);
    expect(v.horn).toBe(true);
    // The snapshot carries the dead driver and the holed glass.
    const snap = room.snapshotVehicles().find((s) => s.id === 1)!;
    expect(snap.slumped).toBe(true);
    expect(snap.glass).toBeGreaterThan(0);
  });

  it('kills the officer at a patrol car\'s wheel: their partner gets out after the shooter', () => {
    const { room, a, shoot, head } = scene();
    const v = room.sim.vehicles.get(1)!;
    v.police = true;
    v.occupant = 1 + POLICE_LOOK;
    const before = room.police.officers.size;
    shoot(head(), Weapon.Carbine);
    expect(v.slumped).toBe(true);
    expect(v.siren).toBe(false);
    expect(room.police.officers.size).toBe(before + 1);
    const partner = [...room.police.officers.values()].at(-1)!;
    expect(Math.hypot(partner.x - v.x, partner.z - v.z)).toBeLessThan(4);
    expect(room.police.sessions.get(a.id)?.heat ?? 0).toBeGreaterThanOrEqual(0);
  });

  it('a body comes out when someone takes the car from a dead driver', () => {
    const { room, b, send, shoot, head } = scene();
    const v = room.sim.vehicles.get(1)!;
    v.occupant = 1 + 3;
    shoot(head(), Weapon.Carbine);
    expect(v.slumped).toBe(true);
    const before = new Set(room.peds.peds.keys());
    seat(room, b.id, send);
    expect(v.occupant).toBe(0);
    expect(v.slumped).toBeFalsy();
    const body = [...room.peds.peds.values()].find((p) => !before.has(p.id));
    expect(body?.health).toBe(0);
  });

  it('a pane holes, spider-webs, then goes; a round through both side windows carries on out of the far side', () => {
    // Far enough out that a round dropping from shoulder height stays in the Cheetah's low glass across the car.
    const { room, shoot, inCar, cabin } = scene(-12);
    const v = room.sim.vehicles.get(1)!;
    for (let n = 1; n <= 3; n++) {
      const [shot] = shoot(inCar(cabin.halfWidth, cabin.belt + 0.1, cabin.seat[2] + 0.3));
      expect(shot!.car).toBe(1);
      expect(paneLevel(v.glass, Pane.FrontLeft)).toBe(n);
      // Whatever it struck, it went out through the far side's window first.
      expect(paneLevel(v.glass, Pane.FrontRight)).toBe(n);
      const local = shot!.to;
      expect(Math.hypot(local[0] - v.x, local[2] - v.z)).toBeGreaterThan(cabin.halfWidth);
    }
    expect(paneLevel(v.glass, Pane.FrontLeft)).toBe(SHATTERED);
  });

  it('a car is shot where the shooter saw it, not where it is now', () => {
    const { room, b, send, a, head } = scene();
    seat(room, b.id, send);
    const at = head();
    const arms = room.combat.arms.get(a.id)!;
    arms.weapon = Weapon.Sidearm;
    arms.nextShot = 0;
    const view = room.tick;
    // The car moves 2 m on before the shot arrives (drawn 100 ms behind at 20 m/s).
    const v = room.sim.vehicles.get(1)!;
    v.x += -Math.sin(v.yaw) * 2;
    v.z += -Math.cos(v.yaw) * 2;
    room.combat.takeShots();
    const p = room.state(a.id)!;
    let yaw = Math.atan2(-(at[0] - p.x), -(at[2] - p.z));
    let pitch = 0;
    for (let k = 0; k < 6; k++) {
      const r = aimRay(p.x, p.y, p.z, yaw, pitch, aimHeight(p));
      yaw = Math.atan2(-(at[0] - r.ox), -(at[2] - r.oz));
      pitch = Math.atan2(at[1] - r.oy, Math.hypot(at[0] - r.ox, at[2] - r.oz));
    }
    room.receiveInputs(a.id, [{ seq: 1000, moveX: 0, moveZ: 0, yaw, pitch, buttons: Buttons.Fire, select: Weapon.Sidearm, view }]);
    room.step();
    const [shot] = room.combat.takeShots().filter((s) => s.shooter === a.id);
    expect(shot).toMatchObject({ target: b.id, seated: true });
  });

  it('a crash takes out the window on the side that hit', () => {
    // Facing -Z (yaw 0): a hit from ahead, behind, its right (+X) and its left.
    expect(crashPane(0, 0, -1)).toBe(Pane.Windscreen);
    expect(crashPane(0, 0, 1)).toBe(Pane.Rear);
    expect(crashPane(0, 1, 0)).toBe(Pane.FrontRight);
    expect(crashPane(0, -1, 0)).toBe(Pane.FrontLeft);
    // Turned to face +X (yaw -pi/2): its nose is +X.
    expect(crashPane(-Math.PI / 2, 1, 0)).toBe(Pane.Windscreen);
  });
});

describe('shooting people on boats', () => {
  /**
   * B at the helm of the first boat of `model`, brought round to sit 8 m up the road from A (on the street: nothing
   * between them but the hull, which is what's being tested).
   */
  function onBoat(model: number) {
    const { room, a, b, send, shoot } = scene();
    const v = [...room.sim.vehicles.values()].find((u) => isBoat(u) && u.model === model && !u.police)!;
    const at = fromCarFrame(room.sim.vehicles.get(1)!, -7, 0, -8);
    v.x = at[0];
    v.z = at[2];
    v.yaw = room.sim.vehicles.get(1)!.yaw;
    room.sim.setPlayer(b.id, { x: v.x, y: v.y, z: v.z, vx: 0, vz: 0, yaw: v.yaw, vehicle: v.id, health: MAX_HEALTH });
    v.driver = b.id;
    room.step();
    const rider = boatRider(v);
    const head = () => {
      const u = room.sim.vehicles.get(v.id)!;
      const h = rider.kind === 'stand' ? [0, 1.62, 0] : rider.kind === 'straddle' ? [0, 0.66, -0.14] : SEATED_HEAD;
      return fromCarFrame(u, rider.at[0] + h[0]!, rider.at[1] + h[1]!, rider.at[2] + h[2]!);
    };
    /** The rider's upper chest. */
    const chest = () => {
      const u = room.sim.vehicles.get(v.id)!;
      return fromCarFrame(u, rider.at[0], rider.at[1] + (rider.kind === 'stand' ? 1.22 : 0.47), rider.at[2]);
    };
    return { room, a, b, v, send, shoot, head, chest };
  }

  it('a round hits the rider of a jet ski, head and all', () => {
    const { room, b, shoot, head } = onBoat(VehicleModel.JetSki);
    const [shot] = shoot(head());
    expect(shot).toMatchObject({ target: b.id, seated: true, head: true });
    expect(room.state(b.id)!.health).toBeLessThan(MAX_HEALTH);
  });

  it('a round hits the helmsman standing at a RIB console, in the head or low behind the tubes', () => {
    const { room, b, shoot, head, chest } = onBoat(VehicleModel.Rib);
    expect(shoot(head())[0]).toMatchObject({ target: b.id, seated: true, head: true });
    const [shot] = shoot(chest());
    expect(shot).toMatchObject({ target: b.id, seated: true, head: false });
    expect(room.state(b.id)!.health).toBeLessThan(MAX_HEALTH);
  });

  it('a rider killed at the helm goes into the water', () => {
    const { room, b, shoot, head } = onBoat(VehicleModel.JetSki);
    for (let i = 0; i < 8 && room.state(b.id)!.health! > 0; i++) shoot(head());
    expect(room.state(b.id)!.health).toBe(0);
    expect(room.state(b.id)!.vehicle).toBe(0);
  });
});
