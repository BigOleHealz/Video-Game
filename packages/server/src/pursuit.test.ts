import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, CASINO_ARRIVE, CHEETAH, ESCAPE_TICKS, initPhysics, JACK_APPROACH_TICKS, JACK_TICKS, MAINLAND, MAX_HEALTH, POLICE_LOOK, TICK_DT, CAR_CLASSES, createVehicle, stepVehicle, type VehicleState, PropKind } from '@game/shared';
import { Room } from './room';
import { CHASE_SPEED, CRUISER_ID_BASE, FLAT_CHASE_SHARE, flatChaseSpeed, ROADBLOCK_STARS } from './pursuit';

beforeAll(() => initPhysics());

/** Takes the street's palms and signal poles (shared props.ts) out of a scene that isn't about them. */
function clearPoles(room: Room): void {
  for (const q of room.sim.props.props) if (q.kind === PropKind.Palm || q.kind === PropKind.Signal) room.sim.physics.setPropStanding(q.id, false);
}


let seq = 1;
const run = (room: Room, ticks: number, each?: () => void) => {
  for (let i = 0; i < ticks; i++) {
    room.step();
    each?.();
  }
};

/** A wanted player at the wheel of the layout's car (id 1, on the middle avenue facing north). */
function suspect(heat: 'theft' | 'defeat' = 'theft', times = 1) {
  const room = new Room(MAINLAND, { police: true });
  const p = room.addPlayer();
  const car = room.sim.vehicles.get(1)!;
  room.sim.setPlayer(p.id, { x: car.x - 2, y: 0, z: car.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.step();
  room.receiveInputs(p.id, [{ seq: seq++, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }]);
  room.step();
  expect(room.state(p.id)!.vehicle).toBe(1);
  for (let i = 0; i < times; i++) room.police.record(p.id, heat, room.tick);
  return { room, p, car };
}

/** Holds the suspect's car near `speed` (m/s) going straight, steering by `steer`. */
const drive = (room: Room, id: number, car: VehicleState, speed: number, steer = 0) => {
  room.receiveInputs(id, [{ seq: seq++, moveX: steer, moveZ: car.speed < speed ? -1 : car.speed > speed + 1 ? 1 : 0, yaw: 0, buttons: 0 }]);
};

const cruisers = (room: Room) => [...room.sim.vehicles.values()].filter((v) => v.id >= CRUISER_ID_BASE && v.police);
const onRoad = (x: number, z: number, slack = 3) => MAINLAND.roads.some((r) => Math.abs((r.axis === 'ns' ? x : z) - r.at) <= r.width / 2 + slack && (r.axis === 'ns' ? z : x) >= r.from - 2 && (r.axis === 'ns' ? z : x) <= r.to + 2);

describe('police pursuit', () => {
  it('sends a cruiser with lights, siren and an officer at the wheel, from out of sight, and it closes in on the roads', () => {
    const { room, p } = suspect();
    let first: VehicleState | undefined;
    for (let i = 0; i < 30 * 2 && !first; i++) {
      room.step();
      first = cruisers(room)[0];
    }
    expect(first).toBeDefined();
    const me = room.state(p.id)!;
    expect(Math.hypot(first!.x - me.x, first!.z - me.z)).toBeGreaterThanOrEqual(44);
    const snap = room.snapshotVehicles().find((v) => v.id === first!.id)!;
    expect(snap).toMatchObject({ police: true, siren: true });
    expect(snap.occupant).toBeGreaterThan(POLICE_LOOK);
    // It finds the (stationary) suspect on the road network.
    let closest = Infinity;
    let offRoad = 0;
    run(room, 30 * 15, () => {
      const v = room.sim.vehicles.get(first!.id);
      if (!v) return;
      closest = Math.min(closest, Math.hypot(v.x - me.x, v.z - me.z));
      if (!onRoad(v.x, v.z)) offRoad++;
    });
    expect(closest).toBeLessThan(15);
    expect(offRoad).toBe(0);
  });

  it('pulls up by a stopped suspect and an officer gets out; they get back in when the suspect drives off', () => {
    const { room, p, car } = suspect();
    let parked = false;
    run(room, 30 * 25, () => {
      if (!parked) parked = [...room.pursuit.cruisers.values()].some((c) => c.mode === 'parked');
    });
    expect(parked).toBe(true);
    const c = [...room.pursuit.cruisers.values()].find((x) => x.mode === 'parked')!;
    // At one star one officer is on foot; a corner unit got there first and is in view, so one gets out
    // (there is always one) and the other stays at the wheel.
    expect(c.out.length).toBe(1);
    expect(c.crew.length).toBe(1);
    expect(room.police.crewSize(p.id)).toBe(2);
    const v = room.sim.vehicles.get(c.id)!;
    expect(v.occupant).toBe(1 + POLICE_LOOK + c.crew[0]!);
    for (const id of c.out) {
      const o = room.police.officer(id)!;
      expect(Math.hypot(o.x - v.x, o.z - v.z)).toBeLessThan(4);
    }
    // Drive away north at speed: the officers run back and climb in, and the chase resumes.
    let resumed = false;
    run(room, 30 * 8, () => {
      drive(room, p.id, car, 18);
      if (room.pursuit.cruisers.get(c.id)?.mode === 'chase') resumed = true;
    });
    expect(resumed).toBe(true);
  });

  it('at two stars, a cruiser catches a fleeing car and rams it', () => {
    const { room, p, car } = suspect('defeat', 2);
    expect(room.police.view(p.id, room.tick).stars).toBe(2);
    // North up the middle avenue at a steady 9 m/s, stopping before its end.
    let rammed = 0;
    const prev = room.sim.onBump;
    room.sim.onBump = (v, other, closing, nx, nz, contact) => {
      prev?.(v, other, closing, nx, nz, contact);
      if ((v.id === 1 && other.police) || (other.id === 1 && v.police)) rammed++;
    };
    run(room, 30 * 14, () => drive(room, p.id, car, car.z < -40 ? 0 : 9));
    expect(rammed).toBeGreaterThan(0);
  });

  it('sees a driver down a clear avenue, beyond earshot: their own car does not hide them', () => {
    const { room, p, car } = suspect();
    run(room, 30 * 3);
    const v = cruisers(room)[0]!;
    // Behind the suspect on the same avenue, 30 m back, well past hearing range and nothing in between.
    v.x = car.x;
    v.z = car.z + 30;
    v.yaw = 0;
    v.speed = 0;
    let seen = false;
    run(room, 12, () => {
      drive(room, p.id, car, 0);
      if (room.pursuit.cruisers.get(v.id)!.seen) seen = true;
    });
    expect(Math.hypot(v.x - car.x, v.z - car.z)).toBeGreaterThan(20);
    expect(seen).toBe(true);
  });

  it('a cruiser with tyres shot out chases slower, and slower again with each one', () => {
    expect(flatChaseSpeed(1)).toBeCloseTo(CHASE_SPEED * FLAT_CHASE_SHARE);
    expect(flatChaseSpeed(1 | 4)).toBeLessThan(flatChaseSpeed(1));
    expect(flatChaseSpeed(15)).toBeGreaterThan(0);
    // The physics agrees: flat out on one flat, it can't reach its full chase speed anyway.
    const v = { ...createVehicle(CRUISER_ID_BASE, 0, 0, 0), police: true, flats: 1 };
    for (let i = 0; i < 30 * 20; i++) stepVehicle(v, { throttle: 1, steer: 0 }, TICK_DT);
    expect(Math.abs(v.speed)).toBeLessThan(CHASE_SPEED);
  });

  it('loses the suspect once they are out of sight long enough: a star drops and the cruisers leave', () => {
    const { room, p } = suspect();
    run(room, 30 * 6);
    expect(cruisers(room).length).toBeGreaterThan(0);
    // Out of the car and into the walled gaming room: no cruiser can see in.
    room.receiveInputs(p.id, [{ seq: seq++, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }]);
    room.step();
    run(room, ESCAPE_TICKS + 60, () => room.sim.setPlayer(p.id, { ...room.state(p.id)!, x: CASINO_ARRIVE.x, z: CASINO_ARRIVE.z, vx: 0, vz: 0 }));
    expect(room.police.view(p.id, room.tick).stars).toBe(0);
    // Unwanted, they drive off and are gone once nobody can see them.
    run(room, 30 * 30, () => room.sim.setPlayer(p.id, { ...room.state(p.id)!, x: CASINO_ARRIVE.x, z: CASINO_ARRIVE.z, vx: 0, vz: 0 }));
    expect(cruisers(room).length).toBe(0);
  });

  it(`sets a roadblock across the road ahead of a fleeing car at ${ROADBLOCK_STARS} stars`, () => {
    const { room, p, car } = suspect('defeat', 5);
    // Belted: the flight up the avenue can end in the roadblock hard enough to throw an unbelted driver out (ejections.ts).
    room.ejections.setBelt(p.id, true);
    expect(room.police.view(p.id, room.tick).stars).toBeGreaterThanOrEqual(ROADBLOCK_STARS);
    // Flee north up the middle avenue, the longest straight road.
    let block: VehicleState[] = [];
    run(room, 30 * 8, () => {
      drive(room, p.id, car, car.z < -45 ? 0 : 16);
      if (!block.length) block = [...room.pursuit.cruisers.values()].filter((c) => c.mode === 'roadblock').map((c) => room.sim.vehicles.get(c.id)!);
    });
    expect(block.length).toBe(2);
    for (const v of block) {
      // Across the road, not along it.
      expect(onRoad(v.x, v.z, 0)).toBe(true);
      expect(v.siren).toBe(true);
    }
    expect(room.police.crewSize(p.id)).toBeGreaterThanOrEqual(2);
  });

  it('taking a cruiser pulls its officers out onto the ground, and it is theft', () => {
    const room = new Room(MAINLAND, { police: true });
    const p = room.addPlayer();
    room.police.record(p.id, 'theft', room.tick);
    let c: VehicleState | undefined;
    // Wait for a cruiser with its crew aboard, then step up to its driver's door.
    for (let i = 0; i < 30 * 20 && !c; i++) {
      room.step();
      c = cruisers(room).find((v) => (v.occupant ?? 0) > 0);
    }
    room.sim.setPlayer(p.id, { ...room.state(p.id)!, x: c!.x + Math.cos(c!.yaw) * -(CHEETAH.halfWidth + 1), z: c!.z + Math.sin(c!.yaw) * (CHEETAH.halfWidth + 1), vx: 0, vz: 0 });
    expect(c).toBeDefined();
    const before = room.police.heat(p.id);
    room.receiveInputs(p.id, [{ seq: seq++, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }]);
    room.step();
    // While the door is pulled the crew may send one out to deal with it; whoever is still aboard at the haul gets dragged out.
    let aboard = 0;
    for (let i = 0; i < JACK_TICKS + JACK_APPROACH_TICKS && !room.state(p.id)!.vehicle; i++) {
      if (room.sim.vehicles.get(c!.id)!.occupant) aboard = room.pursuit.cruisers.get(c!.id)?.crew.length ?? 0;
      room.receiveInputs(p.id, [{ seq: seq++, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }]);
      room.step();
    }
    expect(room.state(p.id)!.vehicle).toBe(c!.id);
    expect(room.police.heat(p.id)).toBeGreaterThan(before);
    expect(aboard).toBeGreaterThanOrEqual(1);
    room.step();
    const down = room.snapshotPeds().filter((o) => o.look >= POLICE_LOOK && o.down && Math.hypot(o.x - c!.x, o.z - c!.z) < 5);
    expect(down.length).toBe(aboard);
    expect(room.snapshotVehicles().find((v) => v.id === c!.id)).toMatchObject({ siren: false, occupant: 0 });
  });

  it('has police patrols in the traffic, and the nearest answers a call first', () => {
    const room = new Room(MAINLAND, { police: true, traffic: 10 });
    const patrols = () => room.traffic.patrolCars();
    expect(patrols().length).toBe(2);
    for (const v of patrols()) expect(v).toMatchObject({ police: true });
    for (const v of patrols()) expect(v.siren).toBeFalsy();
    for (const v of patrols()) expect(v.occupant).toBeGreaterThan(POLICE_LOOK);
    const p = room.addPlayer();
    run(room, 30 * 5);
    room.police.record(p.id, 'theft', room.tick);
    let called: number | undefined;
    for (let i = 0; i < 30 * 3 && called === undefined; i++) {
      room.step();
      called = [...room.pursuit.cruisers.keys()][0];
    }
    // The responding unit is a patrol from the traffic (a traffic id), lights and siren on.
    expect(called).toBeDefined();
    expect(called!).toBeLessThan(CRUISER_ID_BASE);
    expect(room.sim.vehicles.get(called!)).toMatchObject({ police: true, siren: true });
    expect(room.traffic.drivers.has(called!)).toBe(false);
    // Traffic tops its patrols back up.
    run(room, 30 * 20);
    expect(patrols().length).toBe(2);
  });

  it('taking a patrol car pulls its two officers out, and it is theft', () => {
    const room = new Room(MAINLAND, { police: true, traffic: 10 });
    const p = room.addPlayer();
    const v = room.traffic.patrolCars()[0]!;
    room.sim.setPlayer(p.id, { ...room.state(p.id)!, x: v.x + Math.cos(v.yaw) * -(CHEETAH.halfWidth + 1), z: v.z + Math.sin(v.yaw) * (CHEETAH.halfWidth + 1), vx: 0, vz: 0 });
    room.receiveInputs(p.id, [{ seq: seq++, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }]);
    room.step();
    for (let i = 0; i < JACK_TICKS + JACK_APPROACH_TICKS && !room.state(p.id)!.vehicle; i++) {
      room.receiveInputs(p.id, [{ seq: seq++, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }]);
      room.step();
    }
    expect(room.state(p.id)!.vehicle).toBe(v.id);
    expect(room.police.heat(p.id)).toBeGreaterThan(0);
    room.step();
    const down = room.snapshotPeds().filter((o) => o.look >= POLICE_LOOK && o.down && Math.hypot(o.x - v.x, o.z - v.z) < 6);
    expect(down.length).toBe(2);
  });

  it('picks a cruiser spawn with a handful of sight rays, not one per road spot', () => {
    // Regression: every spot on every lane within reach cast a ray from each player, about 2 to 3 ms in the tick that
    // spawned a cruiser, the server perf run's worst ticks. Only spots that could still win are checked now.
    const { room } = suspect();
    const physics = room.sim.physics;
    const cast = physics.raycast.bind(physics);
    let rays = 0;
    let spawnRays = -1;
    physics.raycast = (...args: Parameters<typeof cast>) => {
      rays++;
      return cast(...args);
    };
    for (let i = 0; i < 30 * 2 && spawnRays < 0; i++) {
      rays = 0;
      room.step();
      if (cruisers(room).length) spawnRays = rays;
    }
    physics.raycast = cast;
    expect(spawnRays).toBeGreaterThanOrEqual(0);
    expect(spawnRays).toBeLessThan(10);
  });

  it('on an open road a cruiser runs down a family car flat out, but not a supercar', () => {
    // The cruiser's pedal law (steerAt) on its own interceptor, straight down an empty road.
    const v = { ...createVehicle(CRUISER_ID_BASE, 0, 0, 0), police: true };
    let at30 = Infinity;
    for (let i = 0; i < 30 * 20; i++) {
      stepVehicle(v, { throttle: Math.max(-1, Math.min(1, (CHASE_SPEED - v.speed) * 0.35)), steer: 0 }, TICK_DT);
      if (v.speed > 30 && at30 === Infinity) at30 = i * TICK_DT;
    }
    expect(at30).toBeLessThan(10);
    expect(v.speed).toBeGreaterThan(Math.max(...CAR_CLASSES.slice(1).map((c) => c.maxSpeed)) * 0.97);
    expect(v.speed).toBeLessThan(CHEETAH.maxSpeed * 0.7);
  });

  it('keeps chase speed sane and a tick of three cruisers cheap', () => {
    const { room, p, car } = suspect('defeat', 2);
    let fastest = 0;
    const t0 = performance.now();
    run(room, 30 * 20, () => {
      drive(room, p.id, car, car.z < -40 ? 0 : 8);
      for (const v of cruisers(room)) fastest = Math.max(fastest, v.speed);
    });
    const perTick = (performance.now() - t0) / (30 * 20);
    expect(cruisers(room).length).toBeGreaterThanOrEqual(2);
    expect(fastest).toBeLessThanOrEqual(CHASE_SPEED * 1.1);
    // The whole room tick, on a dev machine: well inside the 33 ms tick at 0.5 CPU.
    expect(perTick).toBeLessThan(4);
  });
  it('a cruiser stops for someone on foot in its path instead of running them over', () => {
    const { room, p, car } = suspect();
    let id = 0;
    for (let i = 0; i < 30 * 4 && !id; i++) {
      room.step();
      id = cruisers(room)[0]?.id ?? 0;
    }
    expect(id).not.toBe(0);
    // Nobody is wanted any more: it drives off. Put it on the open middle avenue beside the layout's car, heading
    // north at 12 m/s on a straight route, with a bystander standing in the road 16 m ahead.
    const x = car.x + 3;
    // That puts its kerb side over the curb, where the palms and signal poles stand: this is about the bystander.
    clearPoles(room);
    room.sim.setPlayer(p.id, { x: car.x - 6, y: 0, z: car.z + 40, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.setVehicle({ ...room.sim.vehicles.get(id)!, x, z: car.z, yaw: 0, speed: 12, lateral: 0, spin: 0 });
    room.sim.physics.placeBox(id, x, car.z, 0);
    const by = room.addPlayer();
    room.police.setEnabled(by.id, false);
    room.sim.setPlayer(by.id, { x, y: 0, z: car.z - 16, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.police.setEnabled(p.id, false);
    room.step();
    const c = room.pursuit.cruisers.get(id)!;
    expect(c.mode).toBe('leave');
    c.path = Array.from({ length: 40 }, (_, k) => ({ x, z: car.z - 2 * k }));
    c.pathAt = 0;
    c.nextRoute = room.tick + 1e6;
    let lowest = MAX_HEALTH;
    let closest = Infinity;
    run(room, 30 * 4, () => {
      const b = room.state(by.id)!;
      const v = room.sim.vehicles.get(id)!;
      lowest = Math.min(lowest, b.health ?? MAX_HEALTH);
      closest = Math.min(closest, Math.hypot(b.x - v.x, b.z - v.z));
    });
    expect(lowest).toBe(MAX_HEALTH);
    // It stops short, nose a metre or two from them.
    expect(closest).toBeGreaterThan(CHEETAH.halfLength + 0.8);
    expect(Math.abs(room.sim.vehicles.get(id)!.speed)).toBeLessThan(0.5);
  });
});
