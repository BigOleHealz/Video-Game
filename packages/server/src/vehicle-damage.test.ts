import { beforeAll, describe, expect, it } from 'vitest';
import {
  AIM_HEIGHT,
  BURN_TICKS,
  CHEETAH,
  SHOULDER_OFFSET,
  Wheel,
  Buttons,
  CHAIN_DELAY_TICKS,
  Dent,
  createVehicle,
  initPhysics,
  isDead,
  MAINLAND,
  MAX_HEALTH,
  RUNOVER_DAMAGE_PER_MS,
  VEHICLE_HEALTH,
  WEAPONS,
  WRECK_RESPAWN_TICKS,
  type InputCommand,
  PropKind,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** Takes the street's palms and signal poles (shared props.ts) out of a scene that isn't about them. */
function clearPoles(room: Room): void {
  for (const q of room.sim.props.props) if (q.kind === PropKind.Palm || q.kind === PropKind.Signal) room.sim.physics.setPropStanding(q.id, false);
}


const CAR = MAINLAND.vehicles[0]!;
const stand = (room: Room, id: number, x: number, z: number) => room.sim.setPlayer(id, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });

function scene() {
  const room = new Room();
  const a = room.addPlayer();
  const b = room.addPlayer();
  room.step();
  let seq = 0;
  const send = (id: number, input: Omit<InputCommand, 'seq'>, ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(id, [{ ...input, seq: ++seq, view: room.tick }]);
      room.step();
    }
  };
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) room.step();
  };
  const car = (id = 1) => room.sim.vehicles.get(id)!;
  return { room, a, b, send, run, car };
}

describe('vehicle damage', () => {
  it('bullets wear a car down; at zero it burns, then explodes and kills a bystander but not the shooter', () => {
    const { room, a, b, send, run, car } = scene();
    // A stands 12 m behind the parked car (it faces -Z), B close beside it.
    stand(room, a.id, CAR.x - 0.55, CAR.z + 12);
    stand(room, b.id, CAR.x + 3, CAR.z);
    room.step();
    const fire = { moveX: 0, moveZ: 0, yaw: 0, pitch: Math.atan2(0.6 - 1.5, 12 - 2.3), buttons: Buttons.Fire };
    send(a.id, fire);
    expect(car().health).toBeCloseTo(VEHICLE_HEALTH - WEAPONS[0]!.damage);
    send(a.id, fire, WEAPONS[0]!.interval * 12);
    expect(car().health).toBe(0);
    expect(room.combat.burning.has(1)).toBe(true);
    expect(car().wrecked).toBeFalsy();
    run(BURN_TICKS);
    expect(car().wrecked).toBe(true);
    expect(room.combat.takeBlasts()).toHaveLength(1);
    expect(isDead(room.state(b.id)!)).toBe(true);
    expect(room.state(a.id)!.health).toBe(MAX_HEALTH);
    expect(room.snapshotVehicles()[0]).toMatchObject({ id: 1, health: 0, wrecked: true });
  });

  it('a stalled client\'s held trigger fires every round it drew: inputs replayed together after a stall keep their own cadence', () => {
    // Regression: a client rendering a frame every second or two sends its inputs in bursts, and the room replays up to
    // MAX_INPUTS_PER_TICK of them a tick. The trigger's cooldown counted room ticks, so all but one round of each burst
    // was dropped (the spec's shot Cheetah sat at 140 health for 30 s) though the client had fired and drawn every one.
    const shoot = (burst: boolean): number => {
      const { room, a, car } = scene();
      stand(room, a.id, CAR.x - 0.55, CAR.z + 12);
      room.step();
      const fire = { moveX: 0, moveZ: 0, yaw: 0, pitch: Math.atan2(0.6 - 1.5, 12 - 2.3), buttons: Buttons.Fire };
      const inputs = WEAPONS[0]!.interval * 6;
      let seq = 0;
      if (burst) {
        // The client steps these inputs over the stall while none reach the room, then they all arrive at once.
        for (let i = 0; i < inputs; i++) room.step();
        room.receiveInputs(a.id, Array.from({ length: inputs }, () => ({ ...fire, seq: ++seq, view: room.tick })));
        for (let i = 0; i < inputs; i++) room.step();
      } else {
        for (let i = 0; i < inputs; i++) {
          room.receiveInputs(a.id, [{ ...fire, seq: ++seq, view: room.tick }]);
          room.step();
        }
      }
      return VEHICLE_HEALTH - car().health!;
    };
    const steady = shoot(false);
    expect(steady).toBeCloseTo(WEAPONS[0]!.damage * 6);
    expect(shoot(true)).toBeCloseTo(steady);
  });

  it('a round low by a wheel pops that tyre; one through the door pops nothing, and a respawned wreck has whole tyres', () => {
    const { room, a, send, run, car } = scene();
    // A stands 10 m off the car's left side (it faces -Z), level with the front axle, and shoots at the tyre.
    const wheelZ = CAR.z + CHEETAH.axles[0];
    const shootAt = (z: number, height: number) => {
      stand(room, a.id, CAR.x - 10, z - SHOULDER_OFFSET);
      room.step();
      const pitch = Math.atan2(height - AIM_HEIGHT, 10 - CHEETAH.halfWidth);
      send(a.id, { moveX: 0, moveZ: 0, yaw: -Math.PI / 2, pitch, buttons: Buttons.Fire });
      send(a.id, { moveX: 0, moveZ: 0, yaw: -Math.PI / 2, pitch, buttons: 0 }, WEAPONS[0]!.interval + 1);
    };
    shootAt(CAR.z, 0.6);
    expect(car().health).toBeLessThan(VEHICLE_HEALTH);
    expect(car().flats).toBeUndefined();
    shootAt(wheelZ, 0.35);
    expect(car().flats).toBe(Wheel.FrontLeft);
    expect(room.snapshotVehicles()[0]!.flats).toBe(Wheel.FrontLeft);
    // The rear one too.
    shootAt(CAR.z + CHEETAH.axles[1], 0.35);
    expect(car().flats).toBe(Wheel.FrontLeft | Wheel.RearLeft);
    // Burnt out and back at its spot: a fresh car.
    room.combat.damageVehicle(1, VEHICLE_HEALTH, room.tick);
    stand(room, a.id, CAR.x - 30, CAR.z);
    run(BURN_TICKS + WRECK_RESPAWN_TICKS + 2);
    expect(car().wrecked).toBeFalsy();
    expect(car().flats).toBeUndefined();
    expect(car().dents).toBeUndefined();
  });

  it('rolling over a body bumps the car twice, front then rear: a little speed lost and the nose kicked up then down', () => {
    const { room, b, car } = scene();
    // B lies dead 8 m ahead of the parked car (it faces -Z); the car rolls at them at 8 m/s with nobody at the wheel.
    room.sim.setPlayer(b.id, { x: CAR.x + 0.3, y: 0, z: CAR.z - 8, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 0 });
    room.step();
    car().speed = 8;
    const kicks: number[] = [];
    let before = car().pitchRate;
    let lastSpeed = car().speed;
    let lost = 0;
    for (let t = 0; t < 45; t++) {
      room.step();
      const v = car();
      const kick = v.pitchRate - before;
      if (Math.abs(kick) > 0.3) kicks.push(Math.sign(kick));
      // Coasting loses a little each tick; a bump loses a lot more in one.
      if (lastSpeed - v.speed > 0.2) lost += lastSpeed - v.speed;
      before = v.pitchRate;
      lastSpeed = v.speed;
    }
    expect(kicks).toEqual([-1, 1]);
    expect(lost).toBeGreaterThan(0.3);
    expect(lost).toBeLessThan(1.2);
    // Nobody alive was hit: no damage to the car.
    expect(car().health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
  });

  it('kills whoever is still inside, and nobody can get into the wreck', () => {
    const { room, a, b, send, run, car } = scene();
    stand(room, a.id, CAR.x - 2, CAR.z);
    room.step();
    send(a.id, { moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use });
    expect(car().driver).toBe(a.id);
    room.combat.damageVehicle(1, VEHICLE_HEALTH, room.tick);
    run(BURN_TICKS + 1);
    expect(isDead(room.state(a.id)!)).toBe(true);
    expect(room.state(a.id)!.vehicle).toBe(0);
    expect(car()).toMatchObject({ wrecked: true, driver: 0 });
    // B arrives after the blast and tries the door.
    stand(room, b.id, CAR.x - 2, CAR.z);
    room.step();
    send(b.id, { moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use });
    expect(room.state(b.id)!.vehicle).toBe(0);
  });

  it('a damaged car next to a blast catches and goes up straight after (chain reaction)', () => {
    const { room, run, car } = scene();
    room.sim.setVehicle({ ...createVehicle(2, CAR.x - 5, CAR.z, 0), health: 100 });
    room.combat.damageVehicle(1, VEHICLE_HEALTH, room.tick);
    run(BURN_TICKS + 1);
    expect(car(1).wrecked).toBe(true);
    expect(car(2).health).toBe(0);
    expect(car(2).wrecked).toBeFalsy();
    run(CHAIN_DELAY_TICKS);
    expect(car(2).wrecked).toBe(true);
    expect(room.combat.takeBlasts()).toHaveLength(2);
  });

  it('hard crashes damage the car; a slow nudge does not', () => {
    const { room, run, car } = scene();
    const tower = MAINLAND.buildings.find((x) => x.id === 'hero-810')!;
    // Facing east (+X) at the tower's west face from the avenue.
    const at = (speed: number) => room.sim.setVehicle({ ...createVehicle(1, tower.x - tower.w / 2 - 4, tower.z, -Math.PI / 2), speed, health: VEHICLE_HEALTH });
    at(4);
    run(45);
    expect(car().health).toBe(VEHICLE_HEALTH);
    // About 125 km/h into the wall: a fifth of the car or more (a full 200 km/h hit costs about half).
    at(35);
    run(15);
    expect(car().health).toBeLessThan(VEHICLE_HEALTH - 50);
    expect(car().health).toBeGreaterThan(0);
  });

  it('a wall dents the end that hit it, harder the faster it went', () => {
    const { room, run, car } = scene();
    const tower = MAINLAND.buildings.find((x) => x.id === 'hero-810')!;
    const at = (speed: number) => room.sim.setVehicle({ ...createVehicle(1, tower.x - tower.w / 2 - 4, tower.z, -Math.PI / 2), speed, health: VEHICLE_HEALTH });
    at(2);
    run(45);
    expect(car().dents).toBeUndefined();
    at(12);
    run(30);
    const light = car().dents![Dent.Front]!;
    expect(light).toBeGreaterThan(0);
    at(28);
    run(15);
    const [front, rear, left, right, roof] = car().dents!;
    expect(front).toBeGreaterThan(light + 150);
    expect(rear).toBe(0);
    expect(roof).toBe(0);
    // Square on: the sides barely take any of it.
    expect(left! + right!).toBeLessThan(front! / 4);
    // Regression: the dents never went out in the snapshot, so nobody saw a crumpled car.
    expect(room.snapshotVehicles().find((v) => v.id === 1)!.dents).toEqual(car().dents);
  });

  it('a T-bone dents the rammer\'s front and the side of the car it hits', () => {
    const { room, run, car } = scene();
    const tower = MAINLAND.buildings.find((x) => x.id === 'hero-810')!;
    const x = tower.x - tower.w / 2 - 30;
    // Two cars and nothing else: the palms and signal poles at the corner would take part of the hit.
    clearPoles(room);
    // Car 1 heads east (+X); car 2 faces north (-Z) across its path, so its left side faces car 1.
    room.sim.setVehicle({ ...createVehicle(1, x, tower.z, -Math.PI / 2), speed: 20, health: VEHICLE_HEALTH });
    room.sim.setVehicle({ ...createVehicle(2, x + 9, tower.z, 0), health: VEHICLE_HEALTH });
    run(20);
    const rammer = car(1).dents!;
    const struck = car(2).dents!;
    expect(rammer[Dent.Front]).toBeGreaterThan(100);
    expect(struck[Dent.Left]).toBeGreaterThan(100);
    expect(struck[Dent.Right]).toBeLessThan(struck[Dent.Left]! / 4);
    expect(car(1).health).toBeLessThan(VEHICLE_HEALTH);
    expect(car(2).health).toBeLessThan(VEHICLE_HEALTH);
  });

  it('a blast dents the side facing it and the roof', () => {
    const { room, car } = scene();
    const v = car();
    room.sim.setVehicle({ ...createVehicle(1, v.x, v.z, 0), health: VEHICLE_HEALTH });
    // To the car's right (+X when facing -Z).
    room.combat.blast(v.x + 2.5, 1, v.z, room.tick);
    const [front, rear, left, right, roof] = car().dents!;
    expect(right).toBeGreaterThan(60);
    expect(roof).toBeGreaterThan(30);
    expect(left).toBe(0);
    expect(front! + rear!).toBeLessThan(right! / 4);
  });

  it('a fast car hurts a person it drives through, once per pass', () => {
    const { room, b, run, car } = scene();
    stand(room, b.id, CAR.x, CAR.z - 6);
    room.sim.setVehicle({ ...car(), speed: 15 });
    run(25);
    const health = room.state(b.id)!.health!;
    expect(health).toBeLessThan(MAX_HEALTH - 13 * RUNOVER_DAMAGE_PER_MS);
    expect(health).toBeGreaterThan(MAX_HEALTH - 15 * RUNOVER_DAMAGE_PER_MS - 1);
  });

  it('hitting a person costs the car a little speed and a little health, and reports the hit from the front', () => {
    const pass = (person: boolean) => {
      const { room, b, run, car } = scene();
      stand(room, b.id, person ? CAR.x : CAR.x + 40, CAR.z - 6);
      const hits: [number, number, number][] = [];
      room.combat.onPersonHit = (_v, pace, nx, nz) => hits.push([pace, nx, nz]);
      room.sim.setVehicle({ ...car(), speed: 15 });
      run(12);
      return { speed: car().speed, health: car().health ?? VEHICLE_HEALTH, hits, dents: car().dents };
    };
    const clear = pass(false);
    const hit = pass(true);
    expect(clear.hits).toHaveLength(0);
    expect(hit.hits).toHaveLength(1);
    // Slowed by about a metre a second (a person is ~5% of a car's mass), not stopped.
    expect(clear.speed - hit.speed).toBeGreaterThan(0.6);
    expect(clear.speed - hit.speed).toBeLessThan(1.5);
    // Slight damage: a couple of percent.
    expect(hit.health).toBeLessThan(clear.health);
    expect(hit.health).toBeGreaterThan(VEHICLE_HEALTH * 0.95);
    // A small dent in the nose only.
    expect(clear.dents).toBeUndefined();
    expect(hit.dents![Dent.Front]).toBeGreaterThan(5);
    expect(hit.dents![Dent.Front]).toBeLessThan(40);
    expect(hit.dents![Dent.Rear]).toBe(0);
    // The car faces -Z, so the normal pointing at it from a hit on its nose is +Z.
    const [pace, nx, nz] = hit.hits[0]!;
    expect(pace).toBeGreaterThan(13);
    expect(nx).toBeCloseTo(0, 5);
    expect(nz).toBeCloseTo(1, 5);
  });

  it('a wreck respawns at its spawn with full health once nobody stands there', () => {
    const { room, a, run, car } = scene();
    room.combat.damageVehicle(1, VEHICLE_HEALTH, room.tick);
    run(BURN_TICKS + 1);
    // Push the wreck aside, then block the spawn spot.
    room.sim.setVehicle({ ...car(), x: CAR.x - 6 });
    stand(room, a.id, CAR.x, CAR.z);
    run(WRECK_RESPAWN_TICKS + 5);
    expect(car().wrecked).toBe(true);
    stand(room, a.id, CAR.x + 8, CAR.z);
    run(2);
    expect(car()).toMatchObject({ wrecked: false, health: VEHICLE_HEALTH, x: CAR.x, z: CAR.z });
  });
});
