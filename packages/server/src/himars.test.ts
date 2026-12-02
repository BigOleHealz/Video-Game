import { beforeAll, describe, expect, it } from 'vitest';
import {
  BOAT_ID_BASE, Buttons, CITY, CITY_WITH_BASE, HIMARS_RELOAD_TICKS, himarsSpot, initPhysics, isDead, isHimars, isHimarsRocket, isHumvee, MAX_HEALTH,
  mortarImpact, POD_CLEAR, rocketSpeed, salvoRocket, SALVO_PATTERN, SALVO_RIPPLE_TICKS, SALVO_ROCKETS, VehicleModel, WATER_LEVEL, type InputCommand,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A military room with nobody else about, one player at the wheel of the motor pool's HIMARS. */
function inHimars() {
  const room = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0, police: false, cruisers: false, drawbridges: false });
  const a = room.addPlayer();
  room.step();
  const truck = [...room.sim.vehicles.values()].find(isHimars)!;
  let seq = 0;
  const send = (input: Partial<InputCommand> = {}, ticks = 1): void => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: truck.yaw, view: room.tick, buttons: 0, ...input }]);
      room.step();
    }
  };
  // Beside the cab (its left, the driver's door), then in.
  room.sim.setPlayer(a.id, { x: truck.x + Math.cos(truck.yaw) * -2, y: truck.y, z: truck.z - Math.sin(truck.yaw) * -2, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100 });
  send({ buttons: Buttons.Use });
  send({}, 3);
  return { room, a, truck, send };
}

describe('HIMARS', () => {
  it('parks in the motor pool of rooms with the base only, between the Humvees, clear of them', () => {
    const base = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0, police: false, cruisers: false });
    const parked = [...base.sim.vehicles.values()];
    const trucks = parked.filter(isHimars);
    expect(trucks).toHaveLength(1);
    expect(trucks[0]!.id).toBeLessThan(BOAT_ID_BASE);
    expect(trucks[0]!.model).toBe(VehicleModel.Himars);
    for (const h of parked.filter(isHumvee)) expect(Math.abs(h.z - trucks[0]!.z)).toBeGreaterThan(3.5);
    const city = new Room(CITY, { traffic: 0, peds: 0, police: false, cruisers: false });
    expect([...city.sim.vehicles.values()].some(isHimars)).toBe(false);
  });

  it('can be boarded and driven out of the motor pool onto the spine road', () => {
    const { room, a, truck, send } = inHimars();
    expect(room.sim.players.get(a.id)!.vehicle).toBe(truck.id);
    const x0 = truck.x;
    // Nose east to the road: drive out between the Humvees.
    send({ moveZ: -1, yaw: truck.yaw }, 100);
    expect(truck.x).toBeGreaterThan(x0 + 12);
    expect(truck.speed).toBeGreaterThan(4);
    expect(truck.wrecked).toBeFalsy();
  });

  it('raises and lays its pod on the sights, sits on its brakes meanwhile, and sends the pod in the snapshot', () => {
    const { room, truck, send } = inHimars();
    const aim = truck.yaw + 1.2;
    send({ buttons: Buttons.Sights, yaw: aim, pitch: 0 }, 30 * 14);
    expect(truck.gun!).toBeGreaterThan(POD_CLEAR);
    expect(truck.turret!).toBeCloseTo(1.2, 2);
    // Throttle does nothing with the pod up.
    const x0 = truck.x;
    const z0 = truck.z;
    send({ buttons: Buttons.Sights, moveZ: -1, yaw: aim, pitch: 0 }, 60);
    expect(Math.hypot(truck.x - x0, truck.z - z0)).toBeLessThan(0.05);
    const wire = room.snapshotVehicles().find((v) => v.id === truck.id)!;
    expect(wire.turret).toBeCloseTo(truck.turret!, 6);
    expect(wire.gun).toBeCloseTo(truck.gun!, 6);
  });

  it('stows the pod when the driver lets go of the sights, or gets out', () => {
    const { a, room, truck, send } = inHimars();
    send({ buttons: Buttons.Sights, yaw: truck.yaw - 0.8, pitch: 0.2 }, 30 * 14);
    expect(truck.gun!).toBeGreaterThan(0.5);
    // Out of the cab: the pod comes home and down by itself.
    send({ buttons: Buttons.Use });
    send({}, 3);
    expect(room.sim.players.get(a.id)!.vehicle).toBe(0);
    for (let i = 0; i < 30 * 30; i++) room.step();
    expect(truck.gun).toBe(0);
    expect(truck.turret).toBe(0);
  });

  /** Drives the truck out of the motor pool into the open and lays the pod on a bearing and range. */
  function laid(yawOff: number, pitch: number) {
    const t = inHimars();
    t.send({ moveZ: -1, yaw: t.truck.yaw }, 100);
    t.send({}, 60);
    const aim = t.truck.yaw + yawOff;
    t.send({ buttons: Buttons.Sights, yaw: aim, pitch }, 30 * 14);
    return { ...t, aim, pitch };
  }

  it('will not loose a salvo under the motor pool canopy', () => {
    const { room, truck, send } = inHimars();
    send({ buttons: Buttons.Sights, yaw: truck.yaw, pitch: 0 }, 30 * 14);
    send({ buttons: Buttons.Sights | Buttons.Fire, yaw: truck.yaw, pitch: 0 }, 30);
    expect(room.combat.rocketList().filter((r) => isHimarsRocket(r.kind))).toHaveLength(0);
  });

  it('ripples six rockets out of the pod in the open, reloads before the next salvo, and lands them round the marked spot', () => {
    const { room, a, truck, send, aim, pitch } = laid(0.6, 0);
    const spot = himarsSpot(truck, aim, pitch, (x, z) => room.combat.mortarGround(x, z));
    const fired = room.tick;
    // Holding the trigger ripples the whole pod.
    for (let i = 0; i < SALVO_ROCKETS * SALVO_RIPPLE_TICKS; i++) send({ buttons: Buttons.Sights | Buttons.Fire, yaw: aim, pitch });
    const out = room.combat.rocketList().filter((r) => isHimarsRocket(r.kind));
    expect(out.length).toBeGreaterThanOrEqual(SALVO_ROCKETS - 1);
    expect(out.every((r) => r.shooter === a.id)).toBe(true);
    // Up, not along the ground.
    expect(out.every((r) => r.dy > 0.6)).toBe(true);
    // The trigger again inside the reload does nothing.
    room.combat.takeBlasts();
    let blasts = [];
    for (let i = 0; i < 30 * 15; i++) {
      send({ buttons: Buttons.Sights | (i % 2 ? Buttons.Fire : 0), yaw: aim, pitch });
      blasts.push(...room.combat.takeBlasts());
      if (room.tick - fired > 30 * 12 && !room.combat.rocketList().length) break;
    }
    expect(room.tick - fired).toBeLessThan(HIMARS_RELOAD_TICKS);
    expect(room.combat.rocketList()).toHaveLength(0);
    blasts = blasts.filter((b) => Math.hypot(b.x - spot.x, b.z - spot.z) < 40);
    expect(blasts).toHaveLength(SALVO_ROCKETS);
    for (const b of blasts) expect(Math.hypot(b.x - spot.x, b.z - spot.z)).toBeLessThan(9);
  });

  it("the marker (mortarImpact on the first rocket) is where that rocket goes off, as the mortar's", () => {
    const { room, truck, send, aim, pitch } = laid(0.6, 0);
    const physics = room.sim.physics;
    const spot = himarsSpot(truck, aim, pitch, (x, z) => room.combat.mortarGround(x, z));
    const r0 = salvoRocket(truck, 0, spot);
    const land = mortarImpact(r0, Math.atan2(-r0.dx, -r0.dz), r0.kind, Math.asin(r0.dy), r0.flight, spot, (ox, oy, oz, dx, dy, dz, length) => physics.raycast(ox, oy, oz, dx, dy, dz, length, truck.id)?.t ?? null, rocketSpeed(r0));
    send({ buttons: Buttons.Sights | Buttons.Fire, yaw: aim, pitch });
    const blasts = [];
    for (let i = 0; i < 30 * 15 && (i < 10 || room.combat.rocketList().length); i++) {
      send({ buttons: Buttons.Sights, yaw: aim, pitch });
      blasts.push(...room.combat.takeBlasts());
    }
    const nearest = Math.min(...blasts.map((b) => Math.hypot(b.x - land.x, b.y - land.y, b.z - land.z)));
    expect(nearest).toBeLessThan(1.5);
  });

  it('looses one rocket per tap, keeps the count, and reloads only once the pod is empty', () => {
    const { room, send, aim, pitch } = laid(0.6, 0);
    const out = () => room.combat.rocketList().filter((r) => isHimarsRocket(r.kind));
    send({ buttons: Buttons.Sights | Buttons.Fire, yaw: aim, pitch });
    send({ buttons: Buttons.Sights, yaw: aim, pitch }, SALVO_RIPPLE_TICKS);
    expect(out()).toHaveLength(1);
    // A second tap after the cycle delay looses a second, not the rest.
    send({ buttons: Buttons.Sights | Buttons.Fire, yaw: aim, pitch });
    send({ buttons: Buttons.Sights, yaw: aim, pitch }, SALVO_RIPPLE_TICKS);
    expect(out()).toHaveLength(2);
    // Taps inside the cycle delay do nothing extra.
    send({ buttons: Buttons.Sights | Buttons.Fire, yaw: aim, pitch });
    send({ buttons: Buttons.Sights | Buttons.Fire, yaw: aim, pitch });
    expect(out()).toHaveLength(3);
    // Empty the pod: the sixth starts the reload.
    for (let i = 0; i < 3; i++) {
      send({ buttons: Buttons.Sights, yaw: aim, pitch }, SALVO_RIPPLE_TICKS);
      send({ buttons: Buttons.Sights | Buttons.Fire, yaw: aim, pitch });
    }
    send({ buttons: Buttons.Sights, yaw: aim, pitch }, SALVO_RIPPLE_TICKS);
    send({ buttons: Buttons.Sights | Buttons.Fire, yaw: aim, pitch });
    expect(out().length).toBeGreaterThanOrEqual(6);
    const before = out().length;
    send({ buttons: Buttons.Sights | Buttons.Fire, yaw: aim, pitch }, 30 * 5);
    expect(out().length).toBeLessThanOrEqual(before);
    expect(room.combat.rocketList().filter((r) => isHimarsRocket(r.kind) && r.tick > room.tick - 30 * 5)).toHaveLength(0);
  });

  it('kills a player caught at the spot, not the crew', () => {
    // A spot on dry land (over the bay the rockets plunge in like every other rocket).
    const { room, a, truck, send, aim, pitch } = laid(0.6, 0);
    const spot = himarsSpot(truck, aim, pitch, (x, z) => room.combat.mortarGround(x, z));
    expect(spot.y).toBeGreaterThan(WATER_LEVEL + 0.5);
    const b = room.addPlayer();
    room.step();
    room.sim.setPlayer(b.id, { x: spot.x + 1, y: spot.y, z: spot.z + 1, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    send({ buttons: Buttons.Sights | Buttons.Fire, yaw: aim, pitch });
    // Watch for the death (they respawn a few seconds after it).
    let killed = false;
    for (let i = 0; i < 30 * 15 && !killed; i++) {
      send({ buttons: Buttons.Sights, yaw: aim, pitch });
      killed = isDead(room.state(b.id)!);
      expect(isDead(room.state(a.id)!)).toBe(false);
    }
    expect(killed).toBe(true);
  });

  // The owner's rule (2026-12-02): one rocket does a lot of damage but doesn't level a building; the HIMARS is still
  // for blowing buildings up, so a salvo brings a small one down and two salvos level the bigger low-rise ones (a taller one to its ground floor).
  const quiet = () => new Room(CITY, { traffic: 0, peds: 0, police: false, cruisers: false, drawbridges: false });
  const standing = (room: Room, b: { first: number; count: number }, kinds: string[]) => {
    let n = 0;
    for (let id = b.first; id < b.first + b.count; id++) if (room.sim.destruction.isAlive(id) && kinds.includes(room.sim.destruction.chunks[id]!.kind)) n++;
    return n;
  };
  /** The walk-in low-rise buildings the owner's rule is about (towers' upper floors and the mansions are tested apart). */
  // (Not the bank: its vault's block and the walls over it never fall, so it can't be levelled.)
  const lowRise = (room: Room) => room.sim.destruction.buildings.filter((b) => b.ground === 0 && !b.house && b.bespoke !== 'bank');

  it('blows a big hole in a destructible building with one rocket, on its roof or a wall, but never levels it', () => {
    for (const where of ['roof', 'wall'] as const) {
      const room = quiet();
      const d = room.sim.destruction;
      for (const bld of lowRise(room)) {
        const f = bld.footprint;
        room.combat.himarsBurst(where === 'roof' ? { x: f.x, y: f.h + 0.2, z: f.z } : { x: f.x, y: 1, z: f.z + f.d / 2 + 0.3 }, room.tick, 0);
        const down = d.downIn(bld);
        expect(down, `${where} ${bld.id}`).toBeGreaterThanOrEqual(5);
        expect(down / bld.count, `${where} ${bld.id}`).toBeLessThan(0.65);
        expect(standing(room, bld, ['wall']), `${where} ${bld.id}`).toBeGreaterThan(0);
      }
    }
  });

  it('brings a small building down with one salvo, and levels the bigger low-rise ones with two', () => {
    const one = quiet();
    for (const bld of lowRise(one)) {
      const f = bld.footprint;
      if (f.w * f.d > 170 || f.h > 8) continue;
      for (const p of SALVO_PATTERN) one.combat.himarsBurst({ x: f.x + p.across, y: f.h + 0.2, z: f.z + p.along }, one.tick, 0);
      // Its floors and roof are down: only stubs of wall stand.
      expect(standing(one, bld, ['roof', 'slab']), bld.id).toBe(0);
    }
    const two = quiet();
    for (const bld of lowRise(two)) {
      const f = bld.footprint;
      const long = f.d > f.w;
      for (const side of [-1, 1]) {
        const off = (side * (long ? f.d : f.w)) / 4;
        for (const p of SALVO_PATTERN) two.combat.himarsBurst({ x: f.x + p.across + (long ? 0 : off), y: f.h + 0.2, z: f.z + p.along + (long ? off : 0) }, two.tick, 0);
      }
      if (f.h <= 12) expect(two.sim.destruction.downIn(bld) / bld.count, bld.id).toBeGreaterThan(0.9);
      else {
        // A taller walk-in (the four-storey Biscayne Mutual Tower) comes down to its ground floor: the roof and the
        // storeys over it gone, the street storey left for another salvo.
        expect(standing(two, bld, ['roof']), bld.id).toBe(0);
        expect(two.sim.destruction.downIn(bld) / bld.count, bld.id).toBeGreaterThan(0.7);
      }
    }
  });

  it("breaks a tower's upper floors or a mansion where a rocket lands on its roof, without levelling it", () => {
    const room = quiet();
    const d = room.sim.destruction;
    const others = d.buildings.filter((b) => b.ground > 0 || b.house || b.bespoke === 'bank');
    expect(others.length).toBeGreaterThan(0);
    for (const bld of others) {
      const f = bld.footprint;
      const before = d.downIn(bld);
      room.combat.himarsBurst({ x: f.x, y: f.h + 0.2, z: f.z }, room.tick, 0);
      const down = d.downIn(bld) - before;
      expect(down, bld.id).toBeGreaterThan(0);
      expect(d.downIn(bld) / bld.count, bld.id).toBeLessThan(0.65);
    }
  });
});
