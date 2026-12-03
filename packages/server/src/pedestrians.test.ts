import { beforeAll, describe, expect, it } from 'vitest';
import { BANK_PEOPLE, Buttons, LUCERO_PEOPLE, carFootprintExit, initPhysics, KNOCKDOWN_BLAST_FRACTION, KNOCKDOWN_TICKS, BLAST_RADIUS, MAINLAND, MAX_HEALTH, PED_HEALTH, PED_WALK_SPEED, signalLight, TICK_DT, VEHICLE_HEALTH, PropKind, shopClerks } from '@game/shared';
import { Room } from './room';
import { HONK_AFTER_TICKS } from './traffic';
import { CALL_TICKS, COWER_CHANCE, LOITER_MIN_TICKS } from './pedestrians';

/** Minutes of simulated world in one test: ~2.5 s here, about twice that on a CI runner, so the 5 s default is too tight. */
const LONG_SIM = 20_000;

beforeAll(() => initPhysics());

/** The mainland's bank, Club Lucero and shops are staffed by posted people (server/bank.ts, server/club-lucero.ts, server/shop-clerks.ts), who are in every count of the room's pedestrians. */
const STAFFED = BANK_PEOPLE.length + LUCERO_PEOPLE.length + shopClerks(MAINLAND).length;

/** Takes the street's palms and signal poles (shared props.ts) out of a scene that isn't about them. */
function clearPoles(room: Room): void {
  for (const q of room.sim.props.props) if (q.kind === PropKind.Palm || q.kind === PropKind.Signal) room.sim.physics.setPropStanding(q.id, false);
}


const run = (room: Room, ticks: number, each?: () => void) => {
  for (let i = 0; i < ticks; i++) {
    room.step();
    each?.();
  }
};

describe('pedestrians', () => {
  it("stand the room's pedAt civilian at their post, unafraid, where a test can shoot them", () => {
    const room = new Room(MAINLAND, { peds: 4, pedAt: { x: 20, z: 20, yaw: 1 } });
    const civilian = [...room.peds.peds.values()].find((p) => p.posted && p.x === 20 && p.z === 20)!;
    expect(civilian).toMatchObject({ yaw: 1, health: PED_HEALTH });
    expect(civilian.look).toBeLessThan(128);
    room.peds.alarm(20, 20, 30, room.tick);
    run(room, 5 * 30);
    expect(room.peds.peds.get(civilian.id)).toMatchObject({ x: 20, z: 20, health: PED_HEALTH });
  });

  it('keep posted people (shopkeepers) where they stand, unafraid, and out of the walker count', () => {
    const room = new Room(MAINLAND, { peds: 4 });
    const id = room.peds.post(20, 20, 1, 3);
    expect(room.peds.peds.size).toBe(5 + STAFFED);
    room.peds.alarm(20, 20, 30, room.tick);
    run(room, 5 * 30);
    expect(room.peds.peds.get(id)).toMatchObject({ x: 20, z: 20, yaw: 1, health: PED_HEALTH });
    // Knocked flying, they slide, get up and go back to their post.
    room.peds.knockDown(id, room.tick, 6, 0);
    run(room, 10);
    expect(room.peds.peds.get(id)!.x).toBeGreaterThan(20.5);
    run(room, 5 * 30);
    expect(room.peds.peds.get(id)).toMatchObject({ x: 20, z: 20 });
    // Killed, they lie and are cleared like anyone, and the walkers top back up to 4 regardless.
    room.peds.damage(id, 1000, room.tick);
    run(room, 25 * 30);
    expect(room.peds.peds.has(id)).toBe(false);
    expect(room.peds.peds.size).toBe(4 + STAFFED);
  });

  it('calm walkers stop at corners to idle for a few seconds, and gunfire sends them running', () => {
    const room = new Room(MAINLAND, { peds: 12 });
    let paused: { id: number; x: number; z: number } | undefined;
    for (let i = 0; i < 90 * 30 && !paused; i++) {
      room.step();
      for (const p of room.peds.peds.values()) if (p.pauseUntil) paused ??= { id: p.id, x: p.x, z: p.z };
    }
    expect(paused).toBeDefined();
    // They stay put for the wait...
    run(room, LOITER_MIN_TICKS - 2);
    const idler = room.peds.peds.get(paused!.id)!;
    expect(idler.pauseUntil).toBeGreaterThan(0);
    expect(Math.hypot(idler.x - paused!.x, idler.z - paused!.z)).toBeLessThan(0.01);
    // ...unless something frightens them.
    room.peds.alarm(idler.x, idler.z, 30, room.tick);
    run(room, 8 * 30);
    expect(idler.pauseUntil).toBe(0);
    expect(Math.hypot(idler.x - paused!.x, idler.z - paused!.z)).toBeGreaterThan(2);
  });

  it('walk the sidewalks at walking pace and stay off the buildings', () => {
    const room = new Room(MAINLAND, { peds: 16 });
    expect(room.peds.peds.size).toBe(16 + STAFFED);
    const start = new Map([...room.peds.peds.values()].map((p) => [p.id, { x: p.x, z: p.z }]));
    run(room, 30 * 60, () => {
      for (const p of room.peds.peds.values()) {
        if (p.posted) continue;
        for (const b of MAINLAND.buildings) expect(Math.abs(p.x - b.x) < b.w / 2 - 0.2 && Math.abs(p.z - b.z) < b.d / 2 - 0.2).toBe(false);
      }
    });
    const moved = [...room.peds.peds.values()].filter((p) => {
      const s = start.get(p.id);
      return !p.posted && s && Math.hypot(p.x - s.x, p.z - s.z) > 5;
    });
    expect(moved.length).toBeGreaterThan(10);
    for (const p of room.peds.peds.values()) expect(p.speed).toBeLessThan(PED_WALK_SPEED * 1.2);
  }, LONG_SIM);

  it('wait at the kerb until the traffic they cross has a red light', () => {
    const room = new Room();
    // A crosswalk over an east-west road: walk only while group 1 is red.
    const node = room.peds.nodes.find((n) => n.edges.some((e) => e.cross === 1))!;
    const edge = node.edges.find((e) => e.cross === 1)!;
    for (let i = 0; i < 1000 && signalLight(1, room.tick * TICK_DT) !== 'green'; i++) room.step();
    const id = room.peds.spawn(node.id, true);
    const ped = room.peds.peds.get(id)!;
    ped.to = edge.to;
    ped.s = 0;
    run(room, 30 * 5);
    expect(ped.s).toBe(0);
    for (let i = 0; i < 1000 && signalLight(1, room.tick * TICK_DT) !== 'red'; i++) room.step();
    run(room, 30 * 2);
    expect(ped.s > 0 || ped.from === edge.to).toBe(true);
  });

  it('can be shot, run from gunfire, and the body is cleared later', () => {
    const room = new Room(MAINLAND, { peds: 16 });
    const a = room.addPlayer();
    const [victim, bystander] = [...room.peds.peds.values()];
    // Stand A 8 m behind the victim, facing them, and fire at the chest.
    room.sim.setPlayer(a.id, { x: victim!.x, y: 0, z: victim!.z + 8, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    bystander!.x = victim!.x + 6;
    bystander!.z = victim!.z;
    victim!.speed = 0;
    const yaw = Math.atan2(-(victim!.x - (victim!.x + 0.55)), -(victim!.z - (victim!.z + 8)));
    let seq = 0;
    for (let i = 0; i < 6 && victim!.health > 0; i++) {
      victim!.speed = 0;
      room.receiveInputs(a.id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw, pitch: Math.atan2(1 - 1.5, 8), view: room.tick, buttons: Buttons.Fire }]);
      room.step();
      run(room, 3);
    }
    expect(victim!.health).toBe(0);
    expect(room.peds.snapshot().find((p) => p.id === victim!.id)!.health).toBe(0);
    // Others nearby were frightened and run.
    expect(bystander!.fleeUntil).toBeGreaterThan(room.tick);
    expect(room.peds.snapshot().find((p) => p.id === bystander!.id)!.running).toBe(true);
    run(room, 30 * 21);
    expect(room.peds.peds.has(victim!.id)).toBe(false);
  });

  it('a shot lands on a fleeing pedestrian where the shooter saw them (lag compensation)', () => {
    // Regression: peds were traced where they stood on the server, so a client drawing 100 ms
    // behind missed anyone running from gunfire, and the police e2e never got its kill.
    const room = new Room(MAINLAND, { peds: 16 });
    const a = room.addPlayer();
    // Someone on a north-south sidewalk, so a sideways step takes them out of the line of fire.
    const node = (i: number) => room.peds.nodes[i]!;
    const victim = [...room.peds.peds.values()].find((p) => Math.abs(node(p.to).z - node(p.from).z) > Math.abs(node(p.to).x - node(p.from).x))!;
    victim.speed = 0;
    room.step();
    room.sim.setPlayer(a.id, { x: victim.x, y: 0, z: victim.z + 8, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.step();
    const sawTick = room.tick;
    const yaw = Math.atan2(-(victim.x - (victim.x + 0.55)), -(victim.z - (victim.z + 8)));
    // The victim is 1.5 m further on by the time the shot arrives.
    const before = victim.x;
    victim.lane += 1.5;
    room.step();
    room.step();
    expect(Math.abs(victim.x - before)).toBeGreaterThan(1.2);
    room.receiveInputs(a.id, [{ seq: 1, moveX: 0, moveZ: 0, yaw, pitch: Math.atan2(1 - 1.5, 8), view: sawTick, buttons: Buttons.Fire }]);
    room.step();
    expect(room.combat.takeShots().at(-1)!.target).toBe(victim.id);
    expect(victim.health).toBeLessThan(PED_HEALTH);
  });

  it('a car running someone over hurts them, an explosion kills them', () => {
    const room = new Room();
    const node = room.peds.nodes[0]!;
    const id = room.peds.spawn(node.id, true);
    const ped = room.peds.peds.get(id)!;
    ped.speed = 0;
    // A scene about the hit, not the street: the palms and signal poles along the curb would stop the car first.
    clearPoles(room);
    const car = room.sim.vehicles.get(1)!;
    room.sim.setVehicle({ ...car, x: ped.x, z: ped.z + 6, yaw: 0, speed: 12 });
    run(room, 20, () => (ped.speed = 0));
    expect(ped.health).toBeLessThan(PED_HEALTH);
    // The hit itself dents the car a little; the blast, far from it, doesn't touch it.
    const dented = room.sim.vehicles.get(1)!.health ?? VEHICLE_HEALTH;
    expect(dented).toBeGreaterThan(VEHICLE_HEALTH * 0.95);
    const other = room.peds.peds.get(room.peds.spawn(room.peds.nodes[5]!.id, true))!;
    room.combat.blast(other.x + 2, 0.7, other.z, room.tick);
    expect(other.health).toBe(0);
    expect(room.sim.vehicles.get(1)!.health ?? VEHICLE_HEALTH).toBe(dented);
  });

  it('traffic brakes for a pedestrian in the road', () => {
    const room = new Room();
    const lane = room.traffic.lanes.find((l) => l.dz === -1 && l.ax === 2.5 && l.turns.length && l.length > 20)!;
    for (let i = 0; i < 1000 && signalLight(lane.group, room.tick * TICK_DT) !== 'green'; i++) room.step();
    const ped = room.peds.peds.get(room.peds.spawn(room.peds.nodes[0]!.id, true))!;
    const at = { x: lane.ax, z: lane.az + lane.dz * (lane.length - 2) };
    const car = room.traffic.spawn(lane, 1, true);
    run(room, 30 * 6, () => {
      ped.x = at.x;
      ped.z = at.z;
      ped.speed = 0;
    });
    expect(room.sim.vehicles.get(car)!.speed).toBeLessThan(0.1);
    expect(ped.health).toBe(PED_HEALTH);
  });

  it('a car knocks a surviving pedestrian down: still, hittable, then up and running', () => {
    const room = new Room();
    const id = room.peds.spawn(room.peds.nodes[0]!.id, true);
    const ped = room.peds.peds.get(id)!;
    ped.speed = 0;
    // A scene about the hit, not the street: the palms and signal poles along the curb would stop the car first.
    clearPoles(room);
    const car = room.sim.vehicles.get(1)!;
    room.sim.setVehicle({ ...car, x: ped.x, z: ped.z + 6, yaw: 0, speed: 8 });
    let hitTick = 0;
    run(room, 20, () => {
      ped.speed = ped.downUntil ? ped.speed : 0;
      if (ped.downUntil && !hitTick) hitTick = room.tick;
    });
    expect(ped.health).toBeGreaterThan(0);
    expect(hitTick).toBeGreaterThan(0);
    expect(room.snapshotPeds().find((p) => p.id === id)!.down).toBe(true);
    const at = { x: ped.x, z: ped.z };
    run(room, 30);
    expect({ x: ped.x, z: ped.z }).toEqual(at);
    expect(room.combat.hurt(id, 1, room.tick)).toBe(false);
    expect(ped.health).toBeLessThan(PED_HEALTH);
    run(room, KNOCKDOWN_TICKS + 40);
    expect(room.snapshotPeds().find((p) => p.id === id)!.down).toBe(false);
    expect(ped.fleeUntil).toBeGreaterThan(room.tick);
  });

  it('nobody stands inside a car: someone walking, cowering or getting up in one is eased out of its body', () => {
    const room = new Room();
    clearPoles(room);
    const ped = room.peds.peds.get(room.peds.spawn(room.peds.nodes[0]!.id, true))!;
    // A car stopped with its bonnet over where they stand (the screenshot: a man cowering inside a Cheetah's nose).
    const car = room.sim.vehicles.get(1)!;
    room.sim.setVehicle({ ...car, x: ped.x, z: ped.z + 1.6, yaw: 0, speed: 0 });
    ped.cowerUntil = room.tick + 90;
    ped.speed = 0;
    const was = { x: ped.x, z: ped.z };
    const v = room.sim.vehicles.get(1)!;
    run(room, 2);
    // Eased out a step at a time, not snapped.
    expect(Math.hypot(ped.x - was.x, ped.z - was.z)).toBeLessThan(0.35);
    run(room, 20);
    expect(carFootprintExit(v, ped.x, ped.z)).toBeNull();
    expect(ped.downUntil).toBe(0);
    // Knocked down under it, they're left lying (the cars roll over bodies); up again, they're eased out.
    room.sim.setVehicle({ ...v, x: ped.x + 0.5, z: ped.z, speed: 0 });
    room.peds.knockDown(ped.id, room.tick);
    run(room, 10);
    expect(carFootprintExit(room.sim.vehicles.get(1)!, ped.x, ped.z)).not.toBeNull();
    run(room, KNOCKDOWN_TICKS + 20);
    expect(carFootprintExit(room.sim.vehicles.get(1)!, ped.x, ped.z)).toBeNull();
  });

  it('a fatal hit is dead, not down; a blast knocks down only the near survivor', () => {
    const room = new Room();
    const near = room.peds.peds.get(room.peds.spawn(room.peds.nodes[0]!.id, true))!;
    const far = room.peds.peds.get(room.peds.spawn(room.peds.nodes[5]!.id, true))!;
    near.health = far.health = 1000;
    room.combat.blast(near.x + 1, 0.7, near.z, room.tick);
    expect(near.downUntil).toBeGreaterThan(0);
    room.combat.blast(far.x + BLAST_RADIUS * KNOCKDOWN_BLAST_FRACTION + 0.5, 0.7, far.z, room.tick);
    expect(far.health).toBeLessThan(1000);
    expect(far.downUntil).toBe(0);
    const dead = room.peds.peds.get(room.peds.spawn(room.peds.nodes[8]!.id, true))!;
    room.combat.blast(dead.x + 1, 0.7, dead.z, room.tick);
    expect(dead.health).toBe(0);
    expect(room.snapshotPeds().find((p) => p.id === dead.id)!.down).toBe(false);
  });
  it('a driver held up by someone standing in the road sounds the horn after a moment, in short blasts', () => {
    const room = new Room();
    const lane = room.traffic.lanes.find((l) => l.dz === -1 && l.ax === 2.5 && l.turns.length && l.length > 20)!;
    for (let i = 0; i < 1000 && signalLight(lane.group, room.tick * TICK_DT) !== 'green'; i++) room.step();
    const ped = room.peds.peds.get(room.peds.spawn(room.peds.nodes[0]!.id, true))!;
    const at = { x: lane.ax, z: lane.az + lane.dz * (lane.length - 2) };
    const car = room.traffic.spawn(lane, 1, true);
    const horn = () => room.snapshotVehicles().find((v) => v.id === car)!.horn;
    let stoppedAt = -1;
    let firstHorn = -1;
    const blasts: number[] = [];
    let was = false;
    run(room, 30 * 16, () => {
      ped.x = at.x;
      ped.z = at.z;
      ped.speed = 0;
      const v = room.sim.vehicles.get(car)!;
      if (stoppedAt < 0 && v.speed < 0.1) stoppedAt = room.tick;
      const h = !!horn();
      if (h && firstHorn < 0) firstHorn = room.tick;
      if (h && !was) blasts.push(room.tick);
      was = h;
    });
    expect(ped.health).toBe(PED_HEALTH);
    expect(stoppedAt).toBeGreaterThan(0);
    // Not straight away: after the driver has waited, and more than once (but not leaning on it).
    expect(firstHorn - stoppedAt).toBeGreaterThanOrEqual(HONK_AFTER_TICKS);
    expect(blasts.length).toBeGreaterThanOrEqual(2);
    expect(blasts.length).toBeLessThanOrEqual(4);
  });

  it('nobody honks while waiting in a queue at a red light', () => {
    const room = new Room(undefined, { traffic: 10 });
    let honks = 0;
    run(room, 30 * 60, () => {
      honks += room.snapshotVehicles().filter((v) => v.horn).length;
    });
    expect(honks).toBe(0);
  });

  it('some people close to gunfire cower where they stand for a few seconds, then run', () => {
    const room = new Room(MAINLAND, { peds: 16 });
    const people = [...room.peds.peds.values()].filter((p) => !p.posted);
    const at = { x: people[0]!.x, z: people[0]!.z };
    room.peds.alarm(at.x, at.z, 30, room.tick);
    room.step();
    const near = people.filter((p) => Math.hypot(p.x - at.x, p.z - at.z) < 9);
    const snap = () => new Map(room.peds.snapshot().map((q) => [q.id, q]));
    const cowering = people.filter((p) => snap().get(p.id)?.cower);
    // Only the near ones, and not all of them.
    expect(cowering.every((p) => near.includes(p))).toBe(true);
    expect(people.filter((p) => Math.hypot(p.x - at.x, p.z - at.z) >= 9 && Math.hypot(p.x - at.x, p.z - at.z) < 30).every((p) => p.fleeUntil > room.tick && !snap().get(p.id)!.cower)).toBe(true);
    // Force the case: a crowd standing right by the shot.
    for (const p of people) {
      p.x = at.x + (p.id % 4) - 1.5;
      p.z = at.z + Math.floor((p.id % 16) / 4) - 1.5;
      p.fleeUntil = 0;
      p.cowerUntil = 0;
    }
    room.peds.alarm(at.x, at.z, 30, room.tick);
    const down = people.filter((p) => (p.cowerUntil ?? 0) > room.tick);
    expect(down.length).toBeGreaterThan(16 * COWER_CHANCE * 0.4);
    expect(down.length).toBeLessThan(16 * Math.min(1, COWER_CHANCE * 2));
    const where = new Map(down.map((p) => [p.id, { x: p.x, z: p.z }]));
    run(room, 60);
    for (const p of down) {
      expect(Math.hypot(p.x - where.get(p.id)!.x, p.z - where.get(p.id)!.z)).toBeLessThan(0.05);
      expect(snap().get(p.id)).toMatchObject({ cower: true, running: false });
    }
    // Shot while cowering: up and running at once.
    room.peds.damage(down[0]!.id, 10, room.tick);
    room.step();
    expect(snap().get(down[0]!.id)).toMatchObject({ cower: false, running: true });
    run(room, 6 * 30);
    for (const p of down.slice(1)) expect(snap().get(p.id)!.cower).toBe(false);
    expect(down.slice(1).some((p) => Math.hypot(p.x - where.get(p.id)!.x, p.z - where.get(p.id)!.z) > 5)).toBe(true);
  });

  /** A in clear view of the first pedestrian, 8 m behind them, firing into the air. */
  const shootNear = () => {
    const room = new Room(MAINLAND, { peds: 16, police: true });
    const a = room.addPlayer();
    const witness = [...room.peds.peds.values()][0]!;
    room.sim.setPlayer(a.id, { x: witness.x, y: 0, z: witness.z + 8, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.receiveInputs(a.id, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, pitch: 1.2, view: room.tick, buttons: Buttons.Fire }]);
    room.step();
    room.receiveInputs(a.id, [{ seq: 2, moveX: 0, moveZ: 0, yaw: 0, pitch: 1.2, view: room.tick, buttons: 0 }]);
    return { room, a, witness };
  };

  it('a witness to a shooting phones the police: a star once the call gets through', () => {
    const { room, a, witness } = shootNear();
    expect(room.peds.callers()).toEqual([witness.id]);
    run(room, CALL_TICKS - 10);
    expect(room.police.view(a.id, room.tick).stars).toBe(0);
    run(room, 15);
    expect(room.police.view(a.id, room.tick).stars).toBe(1);
    expect(room.peds.callers()).toEqual([]);
  });

  it('a witness knocked down before getting through never calls, and nobody calls about shooting out of sight', () => {
    const { room, a, witness } = shootNear();
    run(room, 30);
    room.peds.knockDown(witness.id, room.tick);
    run(room, CALL_TICKS + 30);
    expect(room.police.view(a.id, room.tick).stars).toBe(0);
    // Far from everyone: no witness.
    const lone = new Room(MAINLAND, { peds: 16, police: true });
    const b = lone.addPlayer();
    for (const p of lone.peds.peds.values()) p.x += 500;
    lone.step();
    lone.receiveInputs(b.id, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, pitch: 1.2, view: lone.tick, buttons: Buttons.Fire }]);
    lone.step();
    expect(lone.peds.callers()).toEqual([]);
  });
});
