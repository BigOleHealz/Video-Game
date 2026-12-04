import { beforeAll, describe, expect, it } from 'vitest';
import {
  ARMORED_TRUCK_CLASS,
  atTruckBack,
  carClassIndex,
  DROP_OFFS,
  HEAT_POINTS,
  initPhysics,
  isArmoredTruckId,
  LOOSE_BAG_SECONDS,
  TRUCK_BAG_VALUE,
  TRUCK_BAGS,
  TRUCK_GRAB_SECONDS,
  TRUCK_GUARDS,
  TRUCK_STOPS,
  TRUCK_TYRE_HITS,
  truckDoors,
  TruckActionCode,
  TruckPhase,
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
  const back = (v: VehicleState) => ({ x: v.x + Math.sin(v.yaw) * 3, z: v.z + Math.cos(v.yaw) * 3 });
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

  it('gives one bag per grab, one at a time, and pays it at a drop-off', () => {
    const { room, truck, run, put, back, depart } = setup();
    const id = room.addPlayer().id;
    const v = depart();
    const d = truckDoors(v);
    room.combat.blast(d.x, d.y, d.z, room.tick, 0, 0);
    run(3 * S);
    const at = back(v);
    put(id, at.x, at.z);
    expect(atTruckBack(v, at.x, at.z)).toBe(true);
    truck.action(id, TruckActionCode.Grab, room.tick);
    run(Math.ceil(TRUCK_GRAB_SECONDS * S) + 2);
    expect(truck.carry.carrying(id)).toBe(TRUCK_BAG_VALUE);
    expect(truck.bags).toBe(TRUCK_BAGS - 1);
    // Hands full: a second grab does nothing.
    truck.action(id, TruckActionCode.Grab, room.tick);
    run(Math.ceil(TRUCK_GRAB_SECONDS * S) + 2);
    expect(truck.bags).toBe(TRUCK_BAGS - 1);
    const cash = room.economy.cash(id);
    put(id, DROP_OFFS[0]!.x, DROP_OFFS[0]!.z);
    run(10);
    expect(truck.carry.carrying(id)).toBe(0);
    expect(room.economy.cash(id)).toBe(cash + TRUCK_BAG_VALUE);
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
    run(Math.ceil(TRUCK_GRAB_SECONDS * S));
    expect(truck.carry.carrying(id)).toBe(0);
    expect(truck.bags).toBe(TRUCK_BAGS);
  });

  it('a dead carrier drops the bag, and anyone can pick it up', () => {
    const { room, truck, run, put, depart } = setup();
    const a = room.addPlayer().id;
    const b = room.addPlayer().id;
    depart();
    put(a, 0, 30);
    put(b, 0, 40);
    truck.carry.pickUp(a, TRUCK_BAG_VALUE);
    room.combat.hurt(a, 1000, room.tick, b);
    run(2);
    expect(truck.carry.carrying(a)).toBe(0);
    expect(truck.carry.loose).toHaveLength(1);
    put(b, 0, 30);
    run(10);
    expect(truck.carry.carrying(b)).toBe(TRUCK_BAG_VALUE);
    expect(truck.carry.loose).toHaveLength(0);
  });

  it('dropped bags are gone after a while', () => {
    const { room, truck, run } = setup();
    truck.carry.loose.push({ x: 0, y: 0, z: 30, value: TRUCK_BAG_VALUE, until: room.tick + LOOSE_BAG_SECONDS * S });
    run(LOOSE_BAG_SECONDS * S + 10);
    expect(truck.carry.loose).toHaveLength(0);
  });

  it('tells each player the run and their own part', () => {
    const { room, truck, run, depart } = setup();
    const id = room.addPlayer().id;
    const v = depart();
    const sent: { id: number; vehicle: number; carrying: number }[] = [];
    truck.flush((to, m) => sent.push({ id: to, vehicle: m.vehicle, carrying: m.you.carrying }));
    expect(sent).toEqual([{ id, vehicle: v.id, carrying: 0 }]);
    sent.length = 0;
    truck.flush((to, m) => sent.push({ id: to, vehicle: m.vehicle, carrying: m.you.carrying }));
    expect(sent).toHaveLength(0);
    truck.carry.pickUp(id, TRUCK_BAG_VALUE);
    run(1);
    truck.flush((to, m) => sent.push({ id: to, vehicle: m.vehicle, carrying: m.you.carrying }));
    expect(sent).toEqual([{ id, vehicle: v.id, carrying: TRUCK_BAG_VALUE }]);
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
