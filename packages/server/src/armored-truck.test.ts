import { beforeAll, describe, expect, it } from 'vitest';
import {
  ARMORED_TRUCK_CLASS,
  atTruckBack,
  carClassIndex,
  Buttons,
  ChargeHold,
  GUARD_LOOK,
  isGuardLook,
  HEAT_POINTS,
  initPhysics,
  isArmoredTruckId,
  TRUCK_BAG_VALUE,
  TRUCK_BAGS,
  TRUCK_GRAB_SECONDS,
  TRUCK_GUARDS,
  TRUCK_STOPS,
  TRUCK_TYRE_HITS,
  truckDoors,
  TruckActionCode,
  TruckPhase,
  VEHICLE_HEALTH,
  Weapon,
  Wheel,
  type VehicleState,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const S = 30;

function setup() {
  const room = new Room(undefined, { police: true, policeOn: true, truck: true, truckFirstSeconds: 1 });
  const truck = room.truck!;
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) room.step();
  };
  /** Teleports a player (feet on the street), as if they had walked there. */
  const put = (id: number, x: number, z: number) => {
    const p = room.sim.players.get(id)!;
    const y = room.sim.physics.roadAt(x, z);
    Object.assign(p, { x, y, z, vx: 0, vz: 0, vehicle: 0 });
    room.sim.physics.placeCharacter(id, x, y, z);
  };
  /** A spot behind the truck's doors. */
  const back = (v: VehicleState) => ({ x: v.x + Math.sin(v.yaw) * 3.8, z: v.z + Math.cos(v.yaw) * 3.8 });
  const depart = () => {
    run(2 * S);
    const v = truck.truck();
    expect(v).toBeDefined();
    return v!;
  };
  return { room, truck, run, put, back, depart };
}

describe('armored truck', () => {
  it('is a pickup underneath, with ids of its own', () => {
    expect(isArmoredTruckId(0xec00)).toBe(true);
    expect(isArmoredTruckId(100)).toBe(false);
    expect(carClassIndex(0xec03)).toBe(ARMORED_TRUCK_CLASS);
  });

  it('leaves the bank on time, locked, and drives toward its first stop', () => {
    const { room, truck, run, depart } = setup();
    room.addPlayer();
    expect(truck.phase).toBe(TruckPhase.Idle);
    const v = depart();
    expect(truck.phase).toBe(TruckPhase.Driving);
    expect(truck.bags).toBe(TRUCK_BAGS);
    expect(room.sim.locked.has(v.id)).toBe(true);
    const home = TRUCK_STOPS[0]!;
    expect(Math.hypot(v.x - home.x, v.z - home.z)).toBeLessThan(15);
    // The first stop is round the block: it's made within a minute, and the truck drives on to the next.
    for (let t = 0; t < 60 && truck.stop === 1; t++) run(S);
    expect(truck.stop).toBe(2);
    expect(truck.phase).toBe(TruckPhase.Driving);
  });

  it('drives its whole round of stops and goes home', () => {
    const { room, truck, run, depart } = setup();
    // Nobody in the room to watch it: it ends the run at the bank rather than drive round again.
    depart();
    const seen = new Set<number>();
    for (let t = 0; t < 400 * S && truck.phase === TruckPhase.Driving; t += S) {
      run(S);
      seen.add(truck.stop);
    }
    expect(truck.phase).toBe(TruckPhase.Idle);
    expect([...seen].sort()).toEqual([0, 1, 2, 3]);
    expect(room.sim.vehicles.has(0xec00)).toBe(false);
  });

  it("can't be boarded while it's out", () => {
    const { room, put, depart } = setup();
    const id = room.addPlayer().id;
    const v = depart();
    v.speed = 0;
    put(id, v.x + 2, v.z);
    expect(room.sim.boardableVehicle(room.sim.players.get(id)!)?.id).not.toBe(v.id);
  });

  it('takes several rounds per tyre, and two flats stop it with its guards out', () => {
    const { room, truck, run, put, depart } = setup();
    const shooter = room.addPlayer().id;
    const v = depart();
    put(shooter, v.x + 12, v.z);
    for (let i = 1; i < TRUCK_TYRE_HITS; i++) expect(truck.tyre(v.id, Wheel.RearLeft)).toBe(false);
    expect(truck.tyre(v.id, Wheel.RearLeft)).toBe(true);
    // A car's tyre goes at the first round.
    expect(truck.tyre(123, Wheel.RearLeft)).toBe(true);
    v.flats = Wheel.RearLeft | Wheel.RearRight;
    room.combat.damageVehicle(v.id, 1, room.tick, shooter);
    run(S);
    expect(truck.phase).toBe(TruckPhase.Stopped);
    const guards = [...room.police.officers.values()].filter((o) => o.guard && o.health > 0);
    expect(guards).toHaveLength(TRUCK_GUARDS);
    expect(truck.foe(v.x, v.z)).toBe(shooter);
  });

  it('dresses its driver and guards as the firm\'s guards on the wire, not as police', () => {
    const { room, truck, run, depart } = setup();
    room.addPlayer();
    const v = depart();
    expect(v.occupant).toBe(1 + GUARD_LOOK);
    v.flats = Wheel.RearLeft | Wheel.RearRight;
    run(S);
    expect(truck.phase).toBe(TruckPhase.Stopped);
    const sent = room.police.snapshot();
    const guards = sent.filter((p) => room.police.officers.get(p.id)?.guard);
    expect(guards).toHaveLength(TRUCK_GUARDS);
    for (const g of guards) expect(isGuardLook(g.look)).toBe(true);
    // One of each uniform, not twins.
    expect(new Set(guards.map((g) => g.look)).size).toBe(TRUCK_GUARDS);
    // With nobody to fight they stand by the truck facing the street, not its side.
    run(3 * S);
    for (const g of guards) {
      const o = room.police.officers.get(g.id)!;
      const out = { x: o.x - v.x, z: o.z - v.z };
      expect(-Math.sin(o.yaw) * out.x - Math.cos(o.yaw) * out.z).toBeGreaterThan(0.5 * Math.hypot(out.x, out.z));
    }
    // A patrol officer still wears the police uniform.
    const cop = room.police.deploy(0, v.x + 30, v.z, 0, room.tick);
    expect(isGuardLook(room.police.snapshot().find((p) => p.id === cop)!.look)).toBe(false);
  });

  it('shrugs off most gunfire and puts the attacker on the police record', () => {
    const { room, depart } = setup();
    const id = room.addPlayer().id;
    const v = depart();
    const before = v.health!;
    room.combat.damageVehicle(v.id, 100, room.tick, id, 'bullet');
    expect(before - v.health!).toBeCloseTo(30);
    expect(room.police.heat(id)).toBe(HEAT_POINTS.truckHit);
    // Only once a run.
    room.combat.damageVehicle(v.id, 10, room.tick, id, 'bullet');
    expect(room.police.heat(id)).toBe(HEAT_POINTS.truckHit);
  });

  it('opens only to a blast at the back doors', () => {
    const { room, truck, run, depart } = setup();
    const id = room.addPlayer().id;
    const v = depart();
    // A blast by the cab leaves the doors shut.
    room.combat.blast(v.x - Math.sin(v.yaw) * 3, v.y + 1, v.z - Math.cos(v.yaw) * 3, room.tick, 0, id);
    expect(truck.phase).not.toBe(TruckPhase.Open);
    const d = truckDoors(v);
    room.combat.blast(d.x, d.y, d.z, room.tick, 0, id);
    expect(truck.phase).toBe(TruckPhase.Open);
    expect(room.police.heat(id)).toBeGreaterThanOrEqual(HEAT_POINTS.truckHit + HEAT_POINTS.truckBreach);
    run(S);
    expect(v.wrecked).toBeFalsy();
  });

  it('a C4 charge stuck on the back doors blows them open and leaves the truck whole', () => {
    // The bug: a charge on the doors did the stuck-charge damage plus the blast's to the truck, and two of them set it
    // burning and blew the whole truck up. Now the blast at the doors is spent on them.
    const { room, truck, run, put, depart } = setup();
    const id = room.addPlayer().id;
    const v = depart();
    // Pulled over by someone else, so its guards aren't after the player yet.
    v.flats = Wheel.RearLeft | Wheel.RearRight;
    room.combat.damageVehicle(v.id, 1, room.tick, 0, 'bullet');
    run(3 * S);
    expect(truck.phase).toBe(TruckPhase.Stopped);
    v.speed = 0;
    const health = v.health!;
    // Five metres behind the doors, facing them, C4 in hand.
    const d = truckDoors(v);
    const sx = d.x + Math.sin(v.yaw) * 5;
    const sz = d.z + Math.cos(v.yaw) * 5;
    put(id, sx, sz);
    const yaw = Math.atan2(-(d.x - sx), -(d.z - sz));
    let seq = 0;
    const send = (buttons: number, extra: Record<string, number> = {}, ticks = 1): void => {
      for (let i = 0; i < ticks; i++) {
        room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw, view: room.tick, buttons, ...extra }]);
        room.step();
      }
    };
    send(0, { select: Weapon.C4 }, 10);
    send(Buttons.Fire, { pitch: 0.05 });
    send(0, {}, 30);
    const charge = room.combat.charges.snapshot()[0]!;
    expect(charge.hold).toBe(ChargeHold.Vehicle);
    expect(charge.target).toBe(v.id);
    // Stuck on the doors, not the roof or a side.
    expect(Math.hypot(charge.x - d.x, charge.y - d.y, charge.z - d.z)).toBeLessThan(1.2);
    send(Buttons.Detonate);
    run(10 * S);
    expect(truck.phase).toBe(TruckPhase.Open);
    expect(v.wrecked).toBeFalsy();
    expect(room.sim.vehicles.get(v.id)?.health).toBe(health);
    expect(truck.bags).toBe(TRUCK_BAGS);
    // A second charge on the open doors does no more to it.
    const at = truckDoors(v);
    room.combat.blast(at.x, at.y, at.z, room.tick, 0, id);
    run(10 * S);
    expect(v.wrecked).toBeFalsy();
    expect(v.health).toBe(health);
  });

  it('elsewhere a blast still hurts it, through its armour', () => {
    const { room, depart } = setup();
    const v = depart();
    room.combat.blast(v.x - Math.sin(v.yaw) * 3, v.y + 1, v.z - Math.cos(v.yaw) * 3, room.tick, 0, 0);
    expect(v.health!).toBeLessThan(VEHICLE_HEALTH);
  });

  it('pays each bag the moment it is grabbed: no drop-off', () => {
    const { room, truck, run, put, back, depart } = setup();
    const id = room.addPlayer().id;
    const v = depart();
    const d = truckDoors(v);
    room.combat.blast(d.x, d.y, d.z, room.tick, 0, 0);
    run(3 * S);
    const at = back(v);
    put(id, at.x, at.z);
    expect(atTruckBack(v, at.x, at.z)).toBe(true);
    const cash = room.economy.cash(id);
    truck.action(id, TruckActionCode.Grab, room.tick);
    run(Math.ceil(TRUCK_GRAB_SECONDS * S) + 2);
    expect(truck.bags).toBe(TRUCK_BAGS - 1);
    expect(room.economy.cash(id)).toBe(cash + TRUCK_BAG_VALUE);
    // And the next, straight away, without going anywhere.
    truck.action(id, TruckActionCode.Grab, room.tick);
    run(Math.ceil(TRUCK_GRAB_SECONDS * S) + 2);
    expect(truck.bags).toBe(TRUCK_BAGS - 2);
    expect(room.economy.cash(id)).toBe(cash + 2 * TRUCK_BAG_VALUE);
    // A grab takes its time: pressing again mid-grab doesn't take two.
    truck.action(id, TruckActionCode.Grab, room.tick);
    truck.action(id, TruckActionCode.Grab, room.tick);
    run(Math.ceil(TRUCK_GRAB_SECONDS * S) + 2);
    expect(truck.bags).toBe(TRUCK_BAGS - 3);
  });

  it('a grab is lost by walking away', () => {
    const { room, truck, run, put, back, depart } = setup();
    const id = room.addPlayer().id;
    const v = depart();
    const d = truckDoors(v);
    room.combat.blast(d.x, d.y, d.z, room.tick, 0, 0);
    run(3 * S);
    const at = back(v);
    put(id, at.x, at.z);
    truck.action(id, TruckActionCode.Grab, room.tick);
    run(5);
    put(id, at.x + 10, at.z + 10);
    const cash = room.economy.cash(id);
    run(Math.ceil(TRUCK_GRAB_SECONDS * S));
    expect(room.economy.cash(id)).toBe(cash);
    expect(truck.bags).toBe(TRUCK_BAGS);
  });

  it('tells each player the run and their own part', () => {
    const { room, truck, depart } = setup();
    const id = room.addPlayer().id;
    const v = depart();
    const sent: { id: number; vehicle: number; carrying: number }[] = [];
    truck.flush((to, m) => sent.push({ id: to, vehicle: m.vehicle, carrying: m.you.carrying }));
    expect(sent).toEqual([{ id, vehicle: v.id, carrying: 0 }]);
    sent.length = 0;
    truck.flush((to, m) => sent.push({ id: to, vehicle: m.vehicle, carrying: m.you.carrying }));
    expect(sent).toHaveLength(0);
  });

  it('is gone with the room', () => {
    const { room, truck, depart } = setup();
    const v = depart();
    room.dispose();
    expect(truck.phase).toBe(TruckPhase.Idle);
    expect(room.sim.locked.has(v.id)).toBe(false);
  });

  it('runs only in rooms that ask for it, never in zombie rooms', () => {
    expect(new Room(undefined, { traffic: 4 }).truck).toBeNull();
    expect(new Room(undefined, { truck: true, mode: 'zombies' }).truck).toBeNull();
  });
});
