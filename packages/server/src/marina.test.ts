import { beforeAll, describe, expect, it } from 'vitest';
import { BOAT_ID_BASE, boatSpec, Buttons, CITY, FUEL_DOCK, FUEL_FULL, fuelOf, fuelSiteAt, initPhysics, MARINA_BERTHS, MAX_HEALTH, onLandOrWall, PUMP_RATE, RENTAL_BERTHS, RENTAL_DEPOSIT, RENTAL_FEE, VehicleModel, type Mooring } from '@game/shared';
import { Room } from './room';
import { RETURN_SECONDS } from './marina';

beforeAll(() => initPhysics());

/** The first club boat id (the marina's berths follow the two free moorings in CITY.boats). */
const CLUB = BOAT_ID_BASE + CITY.boats!.findIndex((b) => b.x === MARINA_BERTHS[0]!.x && b.z === MARINA_BERTHS[0]!.z);

/** A player standing on finger A, beside the club boat on its south side (berth 1), police heat on. */
function onFinger() {
  const room = new Room(CITY, { police: true, traffic: 0, peds: 0, cruisers: false });
  const p = room.addPlayer();
  const berth = MARINA_BERTHS[1]!;
  room.sim.setPlayer(p.id, { x: berth.x, y: 0, z: -464 + 0.9, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.step();
  let seq = 1;
  const use = () => {
    room.receiveInputs(p.id, [{ seq: seq++, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }]);
    room.step();
    room.receiveInputs(p.id, [{ seq: seq++, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }]);
    room.step();
  };
  return { room, p, use, boat: CLUB + 1 };
}

describe('East Quay marina', () => {
  it('moors a yacht-club cruiser either side of each finger, afloat and clear of each other', () => {
    expect(MARINA_BERTHS.length).toBe(6);
    const room = new Room(CITY, { traffic: 0, peds: 0 });
    for (let i = 0; i < MARINA_BERTHS.length; i++) {
      const v = room.sim.vehicles.get(CLUB + i)!;
      expect(v).toBeDefined();
      const spec = boatSpec(v);
      const c = Math.cos(v.yaw);
      const s = Math.sin(v.yaw);
      for (const [a, b] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) {
        // Corners of the hull: right is (cos, -sin), forward is (-sin, -cos).
        const x = v.x + c * a * spec.halfWidth - s * b * spec.halfLength;
        const z = v.z - s * a * spec.halfWidth - c * b * spec.halfLength;
        expect(onLandOrWall(CITY.lands, x, z)).toBe(false);
      }
      for (let j = 0; j < i; j++) {
        const o = room.sim.vehicles.get(CLUB + j)!;
        expect(Math.hypot(o.x - v.x, o.z - v.z)).toBeGreaterThan(spec.halfWidth * 2 + 0.5);
      }
    }
    expect(room.marina.clubBoats.size).toBe(6);
    expect(room.marina.dockmasterId).toBeGreaterThan(0);
  });

  it('reports a club boat taken in the dockmaster’s sight as theft, once', () => {
    const { room, p, use, boat } = onFinger();
    expect(room.marina.witnessed(boat)).toBe(true);
    use();
    expect(room.state(p.id)!.vehicle).toBe(boat);
    expect(room.police.heat(p.id)).toBe(1);
    // Stepping off and back on is the same theft.
    use();
    use();
    expect(room.state(p.id)!.vehicle).toBe(boat);
    expect(room.police.heat(p.id)).toBe(1);
  });

  it('says nothing when the dockmaster is down', () => {
    const { room, p, use, boat } = onFinger();
    room.peds.peds.get(room.marina.dockmasterId)!.health = 0;
    room.step();
    use();
    expect(room.state(p.id)!.vehicle).toBe(boat);
    expect(room.police.heat(p.id)).toBe(0);
  });

  it('puts an abandoned boat back at its berth once nobody is around', () => {
    const { room, p, use, boat } = onFinger();
    room.police.setEnabled(p.id, false);
    use();
    const berth = room.sim.spawns.get(boat)!;
    // Out of the berth, then gone: the player is put back on the mainland.
    const v = room.sim.vehicles.get(boat)!;
    room.sim.exitVehicle(p.id);
    room.sim.setVehicle({ ...v, x: berth.x + 20, z: berth.z + 25, driver: 0 });
    room.sim.setPlayer(p.id, { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    for (let i = 0; i < 30 * (RETURN_SECONDS - 5); i++) room.step();
    expect(Math.hypot(v.x - berth.x, v.z - berth.z)).toBeGreaterThan(10);
    for (let i = 0; i < 30 * 10; i++) room.step();
    expect(Math.hypot(v.x - berth.x, v.z - berth.z)).toBeLessThan(0.01);
    expect(v.yaw).toBe(berth.yaw);
  });
});

/** A player on the jetty beside rental berth 0 with `cash` in their wallet, police heat on. */
function atRentals(cash: number) {
  const room = new Room(CITY, { police: true, traffic: 0, peds: 0, cruisers: false });
  const p = room.addPlayer();
  if (cash) room.economy.give(p.id, cash, 'test');
  const berth = RENTAL_BERTHS[0]!;
  room.sim.setPlayer(p.id, { x: berth.x, y: 0, z: -424.5 - 0.4, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.step();
  let seq = 1;
  const press = (buttons: number, moveZ = 0) => {
    room.receiveInputs(p.id, [{ seq: seq++, moveX: 0, moveZ, yaw: 0, buttons }]);
    room.step();
  };
  const use = () => {
    press(Buttons.Use);
    press(0);
  };
  const boat = [...room.marina.rentalBoats].find((id) => room.sim.spawns.get(id)!.x === berth.x)!;
  return { room, p, use, press, boat };
}

describe('East Quay rental dock and fuel dock', () => {
  it('moors two rental boats afloat and clear of the club boats, with room at the fuel dock', () => {
    const room = new Room(CITY, { traffic: 0, peds: 0 });
    expect(room.marina.rentalBoats.size).toBe(RENTAL_BERTHS.length);
    expect(room.marina.attendantId).toBeGreaterThan(0);
    // Every moored hull at its own size, and a cruiser (the longest hull) lying at the fuel dock bow west, as boxes.
    const boxes: Mooring[] = [...MARINA_BERTHS, ...RENTAL_BERTHS, { x: FUEL_DOCK.x, z: FUEL_DOCK.z, yaw: Math.PI / 2, model: VehicleModel.Paloma }];
    for (const b of [...MARINA_BERTHS, ...RENTAL_BERTHS]) {
      const moored = [...room.sim.vehicles.values()].find((v) => v.x === b.x && v.z === b.z)!;
      expect(moored.model).toBe(b.model);
    }
    const corners = (b: Mooring) => {
      const spec = boatSpec(b);
      const c = Math.cos(b.yaw);
      const s = Math.sin(b.yaw);
      return ([[-1, -1], [-1, 1], [1, -1], [1, 1]] as const).map(([a, f]) => ({ x: b.x + c * a * spec.halfWidth - s * f * spec.halfLength, z: b.z - s * a * spec.halfWidth - c * f * spec.halfLength }));
    };
    for (const b of boxes) for (const q of corners(b)) expect(onLandOrWall(CITY.lands, q.x, q.z)).toBe(false);
    // Axis-aligned hulls here (yaw a multiple of π/2): clear when their x or z extents part by 0.5 m.
    const extent = (b: Mooring) => {
      const spec = boatSpec(b);
      const along = Math.abs(Math.sin(b.yaw)) > 0.5;
      return { hx: along ? spec.halfLength : spec.halfWidth, hz: along ? spec.halfWidth : spec.halfLength };
    };
    for (let i = 0; i < boxes.length; i++) {
      for (let j = 0; j < i; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const ea = extent(a);
        const eb = extent(b);
        const gap = Math.max(Math.abs(a.x - b.x) - ea.hx - eb.hx, Math.abs(a.z - b.z) - ea.hz - eb.hz);
        expect(gap).toBeGreaterThan(0.5);
      }
    }
  });

  it('hires a boat to a player who can pay, and returns the deposit when they bring it back', () => {
    const { room, p, use, boat } = atRentals(300);
    use();
    expect(room.state(p.id)!.vehicle).toBe(boat);
    expect(room.economy.cash(p.id)).toBe(300 - RENTAL_FEE - RENTAL_DEPOSIT);
    expect(room.marina.hirer(boat)).toBe(p.id);
    expect(room.police.heat(p.id)).toBe(0);
    // Off and on again at the berth: the deposit back, then a fresh hire.
    use();
    expect(room.state(p.id)!.vehicle).toBe(0);
    expect(room.economy.cash(p.id)).toBe(300 - RENTAL_FEE);
    expect(room.marina.hirer(boat)).toBe(0);
  });

  it('keeps the deposit for a boat left out on the water', () => {
    const { room, p, use, boat } = atRentals(300);
    use();
    const v = room.sim.vehicles.get(boat)!;
    const berth = room.sim.spawns.get(boat)!;
    room.sim.setVehicle({ ...v, x: berth.x + 15, z: berth.z + 20, driver: p.id });
    use();
    expect(room.state(p.id)!.vehicle).toBe(0);
    expect(room.economy.cash(p.id)).toBe(300 - RENTAL_FEE - RENTAL_DEPOSIT);
    expect(room.marina.hirer(boat)).toBe(p.id);
  });

  it('reports a rental taken without paying, in the attendant’s sight, as theft', () => {
    const { room, p, use, boat } = atRentals(RENTAL_FEE + RENTAL_DEPOSIT - 1);
    expect(room.marina.witnessed(boat)).toBe(true);
    use();
    expect(room.state(p.id)!.vehicle).toBe(boat);
    expect(room.economy.cash(p.id)).toBe(RENTAL_FEE + RENTAL_DEPOSIT - 1);
    expect(room.marina.hirer(boat)).toBe(0);
    expect(room.police.heat(p.id)).toBe(1);
  });

  it('burns a boat’s fuel under way, leaves it adrift when empty, and fills it at the fuel dock', () => {
    const { room, use, press, boat } = atRentals(300);
    use();
    const v = room.sim.vehicles.get(boat)!;
    for (let i = 0; i < 30 * 10; i++) press(0, -1);
    expect(fuelOf(v)).toBeLessThan(FUEL_FULL);
    expect(fuelOf(v)).toBeGreaterThan(FUEL_FULL - 3);
    // Run dry out in the bay: full throttle no longer drives her.
    room.sim.setVehicle({ ...v, x: 120, z: -398, yaw: 0, speed: 0, lateral: 0, spin: 0, fuel: 0 });
    const dry = room.sim.vehicles.get(boat)!;
    for (let i = 0; i < 30 * 3; i++) press(0, -1);
    expect(Math.hypot(dry.x - 120, dry.z + 398)).toBeLessThan(0.05);
    // Alongside the fuel dock, stopped: she fills at PUMP_RATE.
    room.sim.setVehicle({ ...dry, x: FUEL_DOCK.x, z: FUEL_DOCK.z, yaw: Math.PI / 2, speed: 0, lateral: 0, spin: 0, fuel: 10 });
    const fill = room.sim.vehicles.get(boat)!;
    for (let i = 0; i < 30 * 4; i++) press(0);
    expect(fuelSiteAt(fill, true)?.name).toBe('East Quay Fuel');
    expect(fuelOf(fill)).toBeGreaterThan(10 + PUMP_RATE * 3.5);
  });
});
