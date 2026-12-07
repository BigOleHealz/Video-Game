import { beforeAll, describe, expect, it } from 'vitest';
import {
  aimHeight,
  aimRay,
  boatSpec,
  Buttons,
  carCabin,
  cabinHead,
  fromCarFrame,
  toCarFrame,
  initPhysics,
  isBoat,
  MAX_HEALTH,
  Pane,
  paneLevel,
  SHATTERED,
  SEATED_HEAD,
  seatCount,
  seatPoint,
  seatWorld,
  VehicleModel,
  VEHICLE_HEALTH,
  Weapon,
  WEAPONS,
  type InputCommand,
  CITY_WITH_BASE,
  type VehicleState,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A room with a four-door car parked on the street and three players (A the shooter, B the driver, C riding along). */
function scene() {
  const room = new Room();
  const cheetah = room.sim.vehicles.get(1)!;
  // Park cars a little up the street from the Cheetah until one is a four-seater.
  const at = fromCarFrame(cheetah, 0, 0, -9);
  let car: VehicleState | undefined;
  for (let i = 0; i < 12 && !car; i++) {
    const v = room.sim.vehicles.get(room.sim.parkVehicle({ x: at[0], z: at[2], yaw: cheetah.yaw }))!;
    if (seatCount(v) === 4) car = v;
    else room.sim.removeVehicle(v.id);
  }
  if (!car) throw new Error('no four-seater');
  const a = room.addPlayer();
  const b = room.addPlayer();
  const c = room.addPlayer();
  const away = (id: number, dx: number) => room.sim.setPlayer(id, { x: car.x + dx, y: 0, z: car.z + 30, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  away(a.id, 20);
  away(b.id, 24);
  away(c.id, 28);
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
  const idle = (id: number, ticks = 1) => send(id, { moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }, ticks);
  /** Walks `id` to just outside the car at car-frame (lx, lz) and presses E. */
  const getIn = (id: number, lx: number, lz = 0) => {
    const v = room.sim.vehicles.get(car.id)!;
    const p = fromCarFrame(v, lx, 0, lz);
    room.sim.setPlayer(id, { x: p[0], y: 0, z: p[2], vx: 0, vz: 0, yaw: v.yaw, vehicle: 0, health: MAX_HEALTH });
    send(id, { moveX: 0, moveZ: 0, yaw: v.yaw, buttons: Buttons.Use });
  };
  /** A on foot at car-frame (lx, lz). */
  const stand = (lx: number, lz: number) => {
    const v = room.sim.vehicles.get(car.id)!;
    const p = fromCarFrame(v, lx, 0, lz);
    room.sim.setPlayer(a.id, { x: p[0], y: 0, z: p[2], vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
  };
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
  /** The head of whoever sits in `seat` of the car, in the world. */
  const headIn = (seat: number) => {
    const v = room.sim.vehicles.get(car.id)!;
    return fromCarFrame(v, ...cabinHead(carCabin(v), seat));
  };
  return { room, car, a, b, c, send, idle, getIn, stand, shoot, headIn };
}

describe('passenger seats', () => {
  it('E beside a car someone is driving gets in beside them, in the seat nearest; they ride along as it drives', () => {
    const { room, car, b, c, send, getIn } = scene();
    getIn(b.id, -1.6);
    expect(room.state(b.id)!.vehicle).toBe(car.id);
    expect(room.state(b.id)!.seat).toBeUndefined();
    expect(car.driver).toBe(b.id);
    // From the right-hand side: the front passenger seat.
    getIn(c.id, 1.6);
    expect(room.state(c.id)!.vehicle).toBe(car.id);
    expect(room.state(c.id)!.seat).toBe(1);
    expect(car.driver).toBe(b.id);
    // B drives off; C goes with the car, on their seat.
    send(b.id, { moveX: 0, moveZ: -1, yaw: car.yaw, buttons: 0 }, 45);
    const at = seatWorld(car, 1);
    expect(Math.hypot(car.x - at.x, car.z - at.z)).toBeGreaterThan(0.3);
    expect(room.state(c.id)!.x).toBeCloseTo(at.x, 2);
    expect(room.state(c.id)!.z).toBeCloseTo(at.z, 2);
    expect(Math.hypot(room.state(c.id)!.vx, room.state(c.id)!.vz)).toBeGreaterThan(3);
    // The wire says which seat.
    expect(room.snapshotPlayers().find((p) => p.id === c.id)).toMatchObject({ vehicle: car.id, seat: 1 });
  });

  it('a passenger gets out on their own side; the driver keeps the car', () => {
    const { room, car, b, c, getIn, idle } = scene();
    getIn(b.id, -1.6);
    getIn(c.id, 1.6, 0.8);
    expect(room.state(c.id)!.seat).toBe(3);
    const before = { ...room.state(c.id)! };
    // E again: out of the rear right door.
    room.receiveInputs(c.id, [{ seq: 100, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use, view: room.tick }]);
    room.step();
    idle(b.id);
    const out = room.state(c.id)!;
    expect(out.vehicle).toBe(0);
    expect(out.seat).toBeUndefined();
    expect(car.driver).toBe(b.id);
    // Out to the right of the car (+X in its frame), level with their seat.
    const dx = out.x - car.x;
    const dz = out.z - car.z;
    const right = dx * Math.cos(car.yaw) - dz * Math.sin(car.yaw);
    expect(right).toBeGreaterThan(1);
    expect(Math.hypot(out.x - before.x, out.z - before.z)).toBeLessThan(2.5);
  });

  it('an empty car still puts whoever gets in at the wheel, and a full one takes nobody else', () => {
    const { room, car, a, b, c, getIn } = scene();
    getIn(c.id, 1.6);
    expect(room.state(c.id)!.seat).toBeUndefined();
    expect(car.driver).toBe(c.id);
    getIn(b.id, -1.6, 0.8);
    getIn(a.id, 1.6, 0.8);
    expect(room.state(b.id)!.seat).toBe(2);
    expect(room.state(a.id)!.seat).toBe(3);
    const d = room.addPlayer();
    getIn(d.id, -1.6);
    expect(room.state(d.id)!.seat).toBe(1);
    const e = room.addPlayer();
    getIn(e.id, -1.6);
    expect(room.state(e.id)!.vehicle).not.toBe(car.id);
  });

  it('getting in beside a driver is no theft and starts no carjack', () => {
    const { room, b, c, getIn } = scene();
    getIn(b.id, -1.6);
    getIn(c.id, 1.6);
    expect(room.state(c.id)!.jack ?? 0).toBe(0);
    expect(room.police.view(c.id, room.tick).stars).toBe(0);
  });
});

describe('Humvee, tank and aircraft passengers', () => {
  /** The base's vehicle of `model` (motor pool or flight line), B at its wheel and C walked up to car-frame (lx, lz) pressing E. */
  function armorScene(model: number, lx: number, lz: number) {
    const room = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0, police: false, cruisers: false, drawbridges: false });
    const b = room.addPlayer();
    const c = room.addPlayer();
    room.step();
    const v = [...room.sim.vehicles.values()].find((u) => u.model === model)!;
    const seqs = new Map<number, number>();
    const send = (id: number, input: Omit<InputCommand, 'seq' | 'view'>, ticks = 1) => {
      for (let i = 0; i < ticks; i++) {
        const seq = (seqs.get(id) ?? 0) + 1;
        seqs.set(id, seq);
        room.receiveInputs(id, [{ ...input, seq, view: room.tick }]);
        room.step();
      }
    };
    const board = (id: number, x: number, z: number) => {
      const p = fromCarFrame(v, x, 0, z);
      room.sim.setPlayer(id, { x: p[0], y: v.y, z: p[2], vx: 0, vz: 0, yaw: v.yaw, vehicle: 0, health: MAX_HEALTH });
      send(id, { moveX: 0, moveZ: 0, yaw: v.yaw, buttons: Buttons.Use });
    };
    board(b.id, -2.6, 0);
    expect(v.driver).toBe(b.id);
    board(c.id, lx, lz);
    return { room, v, b, c, send };
  }

  it('a Humvee takes three passengers: one in behind the driver rides along and gets out on their side', () => {
    const { room, v, b, c, send } = armorScene(VehicleModel.Humvee, -2.6, 1.2);
    expect(room.state(c.id)).toMatchObject({ vehicle: v.id, seat: 2 });
    send(b.id, { moveX: 0, moveZ: -1, yaw: v.yaw, buttons: 0 }, 45);
    const seat = seatWorld(v, 2);
    expect(room.state(c.id)!.x).toBeCloseTo(seat.x, 2);
    expect(room.state(c.id)!.z).toBeCloseTo(seat.z, 2);
    send(b.id, { moveX: 0, moveZ: 0, yaw: v.yaw, buttons: 0 }, 60);
    room.receiveInputs(c.id, [{ seq: 100, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use, view: room.tick }]);
    room.step();
    const out = room.state(c.id)!;
    expect(out.vehicle).toBe(0);
    expect(v.driver).toBe(b.id);
    // Out on the left, clear of the Humvee's flank.
    const [lx] = toCarFrame(v, out.x, 0, out.z);
    expect(lx).toBeLessThan(-1.2);
  });

  it('nobody rides in a tank but its commander', () => {
    const { room, v, c } = armorScene(VehicleModel.Tank, 2.8, 0);
    expect(room.state(c.id)!.vehicle).not.toBe(v.id);
  });

  it('a Black Hawk passenger (in the left door gunner\'s seat) rides up with the pilot and, jumping out in the air, falls from beside the cabin door', () => {
    const { room, v, b, c, send } = armorScene(VehicleModel.BlackHawk, -2.8, -3.1);
    expect(room.state(c.id)).toMatchObject({ vehicle: v.id, seat: 1 });
    const ground = v.y;
    // Spool up and climb.
    send(b.id, { moveX: 0, moveZ: 0, yaw: v.yaw, buttons: Buttons.Rise }, 150);
    expect(v.y).toBeGreaterThan(ground + 8);
    const seat = seatWorld(v, 1);
    expect(room.state(c.id)).toMatchObject({ vehicle: v.id, seat: 1 });
    expect(room.state(c.id)!.y).toBeCloseTo(v.y, 3);
    expect(room.state(c.id)!.x).toBeCloseTo(seat.x, 2);
    expect(room.state(c.id)!.z).toBeCloseTo(seat.z, 2);
    room.receiveInputs(c.id, [{ seq: 100, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use, view: room.tick }]);
    room.step();
    const out = room.state(c.id)!;
    expect(out.vehicle).toBe(0);
    expect(v.driver).toBe(b.id);
    // Out of the left cabin door, clear of the fuselage, and falling from the height she was at.
    const [lx] = toCarFrame(v, out.x, 0, out.z);
    expect(lx).toBeLessThan(-1.6);
    expect(out.y).toBeGreaterThan(ground + 6);
  });

  it('nobody rides in an Apache but its pilot', () => {
    const { room, v, c } = armorScene(VehicleModel.Apache, -2.8, -2);
    expect(room.state(c.id)!.vehicle).not.toBe(v.id);
  });
});

describe('Black Hawk seats by number key', () => {
  /** The flight line's Black Hawk and four players standing off: E boards them, number keys (select = key - 1) move them. */
  function crewScene() {
    const room = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0, police: false, cruisers: false, drawbridges: false });
    const ids = [room.addPlayer().id, room.addPlayer().id, room.addPlayer().id, room.addPlayer().id];
    room.step();
    const v = [...room.sim.vehicles.values()].find((u) => u.model === VehicleModel.BlackHawk)!;
    const seqs = new Map<number, number>();
    const send = (id: number, input: Omit<InputCommand, 'seq' | 'view'>, ticks = 1) => {
      for (let i = 0; i < ticks; i++) {
        const seq = (seqs.get(id) ?? 0) + 1;
        seqs.set(id, seq);
        room.receiveInputs(id, [{ ...input, seq, view: room.tick }]);
        room.step();
      }
    };
    const board = (id: number, x: number, z: number) => {
      const p = fromCarFrame(v, x, 0, z);
      room.sim.setPlayer(id, { x: p[0], y: v.y, z: p[2], vx: 0, vz: 0, yaw: v.yaw, vehicle: 0, health: MAX_HEALTH });
      send(id, { moveX: 0, moveZ: 0, yaw: v.yaw, buttons: Buttons.Use });
    };
    const key = (id: number, n: number) => send(id, { moveX: 0, moveZ: 0, yaw: v.yaw, buttons: 0, select: n - 1 });
    const seatOf = (id: number) => {
      const s = room.state(id)!;
      if (s.vehicle !== v.id) return -1;
      return s.seat ?? (v.driver === id ? 0 : -1);
    };
    return { room, v, ids, board, key, seatOf, send };
  }

  it('the first one in takes the controls from any door, the next two the door guns, and two more ride in the cabin', () => {
    const { v, ids, board, seatOf } = crewScene();
    const [a, b, c, d] = ids as [number, number, number, number];
    // A walks up to the rear of the cabin, not the cockpit: still the pilot's seat while it's free.
    board(a, -2.8, -0.9);
    expect(v.driver).toBe(a);
    expect(seatOf(a)).toBe(0);
    // B and C board by the cabin's back corner: the door guns go first, then the cabin.
    board(b, 2.8, -0.9);
    board(c, 2.8, -0.9);
    expect(new Set([seatOf(b), seatOf(c)])).toEqual(new Set([1, 2]));
    board(d, 2.8, -0.9);
    expect(seatOf(d)).toBeGreaterThanOrEqual(3);
  });

  it('number keys move to a free seat: 1 the pilot\'s, 2 and 3 the door guns; a taken seat refuses', () => {
    const { room, v, ids, board, key, seatOf } = crewScene();
    const [a, b, c, d] = ids as [number, number, number, number];
    board(a, -2.8, -3.1);
    board(b, -2.8, -3.1);
    board(c, 2.8, -3.1);
    board(d, 2.8, -0.9);
    expect([seatOf(a), seatOf(b), seatOf(c)]).toEqual([0, 1, 2]);
    const cabin = seatOf(d);
    // D asks for the pilot's and both gunners' seats: all taken, D stays put.
    key(d, 1);
    key(d, 2);
    key(d, 3);
    expect(seatOf(d)).toBe(cabin);
    expect(v.driver).toBe(a);
    const weapons = ids.map((id) => room.combat.arms.get(id)?.weapon);
    // The pilot moves back to the co-pilot's chair (4): the controls are free, and D takes them with 1.
    key(a, 4);
    expect(seatOf(a)).toBe(3);
    expect(v.driver).toBe(0);
    key(d, 1);
    expect(v.driver).toBe(d);
    expect(seatOf(d)).toBe(0);
    // The left gunner moves to a cabin seat (5), and the right gunner swaps over to the left door gun (2).
    key(b, 5);
    expect(seatOf(b)).toBe(4);
    key(c, 2);
    expect(seatOf(c)).toBe(1);
    // No such seat: nothing happens.
    key(c, 9);
    expect(seatOf(c)).toBe(1);
    // The number keys didn't switch anybody's weapon.
    expect(ids.map((id) => room.combat.arms.get(id)?.weapon)).toEqual(weapons);
  });

  it('a pilot who moves back in the air leaves the cockpit empty, and a passenger can climb forward and fly on', () => {
    const { v, ids, board, key, send, seatOf } = crewScene();
    const [a, b] = ids as [number, number];
    board(a, -2.8, -3.1);
    board(b, -2.8, -3.1);
    send(a, { moveX: 0, moveZ: 0, yaw: v.yaw, buttons: Buttons.Rise }, 150);
    const high = v.y;
    expect(high).toBeGreaterThan(8);
    key(a, 3);
    expect(seatOf(a)).toBe(2);
    expect(v.driver).toBe(0);
    key(b, 1);
    expect(v.driver).toBe(b);
    send(b, { moveX: 0, moveZ: 0, yaw: v.yaw, buttons: Buttons.Rise }, 30);
    expect(v.y).toBeGreaterThan(high - 3);
    // A rode along through it all, in the right door.
    expect(seatOf(a)).toBe(2);
  });
});

describe('shooting passengers', () => {
  it('a round through the front passenger window hits the passenger, not the driver', () => {
    const { room, b, c, getIn, stand, shoot, headIn } = scene();
    getIn(b.id, -1.6);
    getIn(c.id, 1.6);
    stand(4.5, 0);
    const [shot] = shoot(headIn(1));
    expect(shot).toMatchObject({ target: c.id, seated: true, head: true });
    expect(room.state(c.id)!.health).toBeLessThan(MAX_HEALTH);
    expect(room.state(b.id)!.health).toBe(MAX_HEALTH);
  });

  it('a round through a rear side window hits whoever sits behind it', () => {
    const { room, b, c, getIn, stand, shoot, headIn } = scene();
    getIn(b.id, -1.6);
    getIn(c.id, -1.6, 0.8);
    expect(room.state(c.id)!.seat).toBe(2);
    stand(-4.5, 0.8);
    const [shot] = shoot(headIn(2));
    expect(shot).toMatchObject({ target: c.id, seated: true });
    expect(room.state(c.id)!.health).toBeLessThan(MAX_HEALTH);
  });

  it('the near passenger shields the driver behind them from a round across the car', () => {
    const { room, b, c, getIn, stand, shoot, headIn } = scene();
    getIn(b.id, -1.6);
    getIn(c.id, 1.6);
    // A little aft, so the round from the shooter's shoulder runs through both heads.
    stand(4.5, 0.6);
    // At the driver's head, from the passenger's side: the passenger's head is in the way.
    const [shot] = shoot(headIn(0));
    expect(shot!.target).toBe(c.id);
    expect(room.state(b.id)!.health).toBe(MAX_HEALTH);
  });

  it('a passenger killed in their seat rides on slumped with the car, then respawns on foot', () => {
    const { room, car, b, c, send, getIn, stand, shoot, headIn } = scene();
    getIn(b.id, -1.6);
    getIn(c.id, 1.6);
    stand(4.5, 0);
    room.state(c.id)!.health = 1;
    shoot(headIn(1), Weapon.Carbine);
    const dead = room.state(c.id)!;
    expect(dead.health).toBe(0);
    expect(dead.vehicle).toBe(car.id);
    expect(dead.seat).toBe(1);
    expect(car.driver).toBe(b.id);
    send(b.id, { moveX: 0, moveZ: -1, yaw: car.yaw, buttons: 0 }, 30);
    const at = seatWorld(car, 1);
    expect(room.state(c.id)!.x).toBeCloseTo(at.x, 2);
    // The seat stays theirs while they're there: nobody else is put on their lap.
    expect(room.sim.freeSeat(car, at.x, at.z)).not.toBe(1);
    for (let i = 0; i < 400 && (room.state(c.id)!.health ?? 0) <= 0; i++) send(b.id, { moveX: 0, moveZ: 0, yaw: 0, buttons: 0 });
    expect(room.state(c.id)!.health).toBeGreaterThan(0);
    expect(room.state(c.id)!.vehicle).toBe(0);
    expect(room.state(c.id)!.seat).toBeUndefined();
  });

  it('a car blowing up kills its passengers and throws them clear', () => {
    const { room, car, b, c, getIn, idle } = scene();
    getIn(b.id, -1.6);
    getIn(c.id, 1.6);
    room.combat.damageVehicle(car.id, VEHICLE_HEALTH, room.tick);
    for (let i = 0; i < 300 && !car.wrecked; i++) idle(b.id);
    expect(car.wrecked).toBe(true);
    expect(room.state(c.id)!.health).toBe(0);
    expect(room.state(c.id)!.vehicle).toBe(0);
    expect(room.state(c.id)!.seat).toBeUndefined();
  });

  it('a passenger can shoot out of their window', () => {
    const { room, b, c, getIn, send } = scene();
    getIn(b.id, -1.6);
    getIn(c.id, 1.6);
    const v = room.sim.vehicles.get(room.state(c.id)!.vehicle)!;
    room.combat.takeShots();
    // Out to the right, square to the car.
    send(c.id, { moveX: 0, moveZ: 0, yaw: v.yaw - Math.PI / 2, pitch: 0, buttons: Buttons.Aim | Buttons.Fire });
    const shots = room.combat.takeShots().filter((s) => s.shooter === c.id);
    expect(shots).toHaveLength(1);
    expect(room.snapshotPlayers().find((p) => p.id === c.id)!.driveBy).toBeDefined();
  });

  it('per-seat arcs (#778): the driver never shoots through the passenger beside them; a rear passenger fires back, not forward', () => {
    const { room, a, b, c, getIn, send } = scene();
    getIn(b.id, -1.6);
    getIn(c.id, 1.6);
    const v = room.sim.vehicles.get(room.state(c.id)!.vehicle)!;
    const fire = (id: number, yaw: number, ticks = 1) => {
      const arms = room.combat.arms.get(id)!;
      arms.nextShot = 0;
      room.combat.takeShots();
      send(id, { moveX: 0, moveZ: 0, yaw, pitch: 0.02, buttons: Buttons.Aim | Buttons.Fire }, ticks);
      return room.combat.takeShots().filter((s) => s.shooter === id);
    };
    // Across the cabin to the right: C sits in the way, so nothing fires and C is unhurt; nor is the far pane broken.
    expect(fire(b.id, v.yaw - Math.PI / 2)).toHaveLength(0);
    expect(room.state(c.id)!.health).toBe(MAX_HEALTH);
    expect(paneLevel(v.glass, Pane.FrontRight)).toBe(0);
    // A in the right rear seat: forward is into the front seats.
    room.sim.setPlayer(a.id, { x: v.x, y: v.y, z: v.z, vx: 0, vz: 0, yaw: v.yaw, vehicle: v.id, seat: 3, health: MAX_HEALTH });
    room.step();
    expect(fire(a.id, v.yaw)).toHaveLength(0);
    expect(paneLevel(v.glass, Pane.Windscreen)).toBe(0);
    // Back through the rear glass: it goes, and shatters it for everyone, without hurting the car.
    expect(fire(a.id, v.yaw + Math.PI).length).toBeGreaterThan(0);
    expect(paneLevel(v.glass, Pane.Rear)).toBe(SHATTERED);
    expect(v.health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
    // Out to the left across the empty rear seat: the far rear window goes.
    expect(fire(a.id, v.yaw + Math.PI / 2).length).toBeGreaterThan(0);
    expect(paneLevel(v.glass, Pane.RearLeft)).toBe(SHATTERED);
    expect(room.state(b.id)!.health).toBe(MAX_HEALTH);
  });
});

describe('boat passengers', () => {
  /**
   * B at the helm of a boat of `model` brought onto the street 8 m up from where A stands (off the Cheetah's left),
   * turned across the street so A is off her port side; C in seat `seat`.
   */
  function aboard(model: number, seat: number) {
    const s = scene();
    const { room, b, c } = s;
    const cheetah = room.sim.vehicles.get(1)!;
    const v = [...room.sim.vehicles.values()].find((u) => isBoat(u) && u.model === model && !u.police)!;
    const at = fromCarFrame(cheetah, -7, 0, -8);
    const shooter = fromCarFrame(cheetah, -7, 0, 0);
    v.x = at[0];
    v.z = at[2];
    v.yaw = cheetah.yaw + Math.PI / 2;
    if (toCarFrame(v, shooter[0], 0, shooter[2])[0] > 0) v.yaw = cheetah.yaw - Math.PI / 2;
    room.sim.setPlayer(b.id, { x: v.x, y: v.y, z: v.z, vx: 0, vz: 0, yaw: v.yaw, vehicle: v.id, health: MAX_HEALTH });
    v.driver = b.id;
    room.sim.setPlayer(c.id, { x: v.x, y: v.y, z: v.z, vx: 0, vz: 0, yaw: v.yaw, vehicle: v.id, seat, health: MAX_HEALTH });
    room.step();
    /** A point about C's seat, in the world. */
    const about = (dy: number, dz = 0) => {
      const u = room.sim.vehicles.get(v.id)!;
      const [x, y, z] = seatPoint(u, seat).at;
      return fromCarFrame(u, x, y + dy, z + dz);
    };
    room.sim.setPlayer(s.a.id, { x: shooter[0], y: 0, z: shooter[2], vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
    return { ...s, v, about };
  }

  // The hull's cover itself (a round in through her side stops there) is car-glass.test.ts in shared: on the street a
  // seated passenger's lower half is under the road.
  it('a seated passenger\'s head over the gunwale is open, and they are hit there', () => {
    const { room, c, shoot, about } = aboard(VehicleModel.Speedboat, 2);
    const [shot] = shoot(about(SEATED_HEAD[1], SEATED_HEAD[2]));
    expect(shot).toMatchObject({ target: c.id, seated: true, head: true });
    expect(room.state(c.id)!.health).toBeLessThan(MAX_HEALTH);
  });

  it('a jet ski pillion has no cover to speak of', () => {
    const { room, c, shoot, about } = aboard(VehicleModel.JetSki, 1);
    const [shot] = shoot(about(0.3));
    expect(shot!.target).toBe(c.id);
    expect(room.state(c.id)!.health).toBeLessThan(MAX_HEALTH);
  });
});

describe('a boat afloat takes as many as she has seats', () => {
  /** A room with one more hull of `model` parked afloat in the bay off the east promenade (CAR_AT's boat form). */
  function bay(model: number) {
    const room = new Room(CITY_WITH_BASE, { carAt: { x: 60, z: 10, yaw: 0, model } });
    const v = [...room.sim.vehicles.values()].find((u) => isBoat(u) && u.model === model && Math.hypot(u.x - 60, u.z - 10) < 0.01)!;
    const seq = new Map<number, number>();
    const send = (id: number, buttons: number, throttle = 0) => {
      const n = (seq.get(id) ?? 0) + 1;
      seq.set(id, n);
      room.receiveInputs(id, [{ seq: n, moveX: 0, moveZ: throttle, yaw: 0, buttons, view: room.tick }]);
      room.step();
      // Use is an edge: let go before the next press.
      if (buttons & Buttons.Use) {
        seq.set(id, n + 1);
        room.receiveInputs(id, [{ seq: n + 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, view: room.tick }]);
        room.step();
      }
    };
    /** A new player swimming beside her starboard side, pressing E. */
    const swimIn = () => {
      const p = room.addPlayer();
      room.sim.setPlayer(p.id, { x: v.x + boatSpec(v).halfWidth + 0.8, y: -2.15, z: v.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, mode: 1, health: MAX_HEALTH });
      send(p.id, Buttons.Use);
      return p.id;
    };
    return { room, v, send, swimIn };
  }

  it('the speedboat: one at the helm, three passengers, and a fifth stays in the water', () => {
    const { room, v, swimIn } = bay(VehicleModel.Speedboat);
    expect(isBoat(v)).toBe(true);
    expect(seatCount(v)).toBe(4);
    const helm = swimIn();
    expect(v.driver).toBe(helm);
    const riders = [swimIn(), swimIn(), swimIn()];
    for (const id of riders) expect(room.state(id)!.vehicle).toBe(v.id);
    expect(new Set(riders.map((id) => room.state(id)!.seat)).size).toBe(3);
    const late = swimIn();
    expect(room.state(late)!.vehicle).toBe(0);
  });

  it('a pillion rides the jet ski with its rider, and goes with her when she blows up', () => {
    const { room, v, send, swimIn } = bay(VehicleModel.JetSki);
    const rider = swimIn();
    const pillion = swimIn();
    expect(v.driver).toBe(rider);
    expect(room.state(pillion)!.seat).toBe(1);
    for (let i = 0; i < 60; i++) send(rider, 0, -1);
    const ski = room.sim.vehicles.get(v.id)!;
    expect(Math.hypot(ski.x - 60, ski.z - 10)).toBeGreaterThan(5);
    const at = seatWorld(ski, 1);
    expect(Math.hypot(room.state(pillion)!.x - at.x, room.state(pillion)!.z - at.z)).toBeLessThan(0.05);
    room.combat.damageVehicle(ski.id, VEHICLE_HEALTH * 4, room.tick);
    for (let i = 0; i < 300 && !ski.wrecked; i++) send(rider, 0);
    expect(ski.wrecked).toBe(true);
    expect(room.state(pillion)!.health).toBe(0);
    expect(room.state(pillion)!.vehicle).toBe(0);
    expect(room.state(rider)!.vehicle).toBe(0);
  });
});
