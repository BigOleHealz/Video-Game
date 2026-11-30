import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { initPhysics } from './physics';
import { Buttons } from './movement';
import { createRng } from './rng';
import { Simulation } from './sim';
import { CHEETAH, coastSpeed, createVehicle, stepVehicle, type DriveInput, type VehicleState } from './vehicle';
import { MAINLAND } from './world/mainland';

beforeAll(() => initPhysics());

const drive = (ticks: number, throttle: number, steer = 0, v = createVehicle(1, 0, 0, 0)) => {
  for (let i = 0; i < ticks; i++) stepVehicle(v, { throttle, steer }, TICK_DT);
  return v;
};

describe('vehicle handling (Cheetah longitudinal tuning, ported)', () => {
  it('accelerates forward (-Z at yaw 0) and tops out at max speed', () => {
    const v = drive(30 * 20, 1);
    expect(v.speed).toBeCloseTo(CHEETAH.maxSpeed, 1);
    expect(v.z).toBeLessThan(-100);
    expect(Math.abs(v.x)).toBeLessThan(1e-6);
  });

  it('reaches 100 km/h in a supercar-ish time', () => {
    const v = createVehicle(1, 0, 0, 0);
    let ticks = 0;
    while (v.speed < 27.8 && ticks < 600) {
      stepVehicle(v, { throttle: 1, steer: 0 }, TICK_DT);
      ticks++;
    }
    expect(ticks * TICK_DT).toBeGreaterThan(2);
    expect(ticks * TICK_DT).toBeLessThan(6);
  });

  it('brakes to a stop before reversing', () => {
    const v = drive(60, 1);
    let ticks = 0;
    while (v.speed > 0 && ticks < 300) {
      stepVehicle(v, { throttle: -1, steer: 0 }, TICK_DT);
      ticks++;
    }
    expect(v.speed).toBe(0);
    stepVehicle(v, { throttle: -1, steer: 0 }, TICK_DT);
    expect(v.speed).toBe(0);
    drive(30, -1, 0, v);
    expect(v.speed).toBeLessThan(0);
    expect(v.speed).toBeGreaterThanOrEqual(-CHEETAH.reverseSpeed);
  });

  it('steers right with positive steer', () => {
    const v = drive(30, 1);
    drive(30, 1, 1, v);
    expect(v.x).toBeGreaterThan(0.5);
    expect(v.yaw).toBeLessThan(0);
  });

  it('coasts to a stop', () => {
    let s = 20;
    for (let i = 0; i < 30 * 60; i++) s = coastSpeed(s, TICK_DT);
    expect(s).toBe(0);
  });

  it('stops at a building instead of driving through it', () => {
    const sim = new Simulation(MAINLAND);
    // Aim the car west from avenue 32, straight at 810 Brickell's east face.
    const tower = MAINLAND.buildings.find((b) => b.id === 'hero-810')!;
    const wall = tower.x + tower.w / 2;
    const v = createVehicle(9, 32, tower.z, Math.PI / 2);
    sim.setVehicle(v);
    const car = sim.vehicles.get(9)!;
    for (let i = 0; i < 30 * 5; i++) stepVehicle(car, { throttle: 1, steer: 0 }, TICK_DT, sim.physics);
    expect(car.x - CHEETAH.halfLength).toBeGreaterThanOrEqual(wall - 0.05);
    expect(car.x).toBeLessThan(wall + 5);
  });

  it('is deterministic', () => {
    const a = drive(200, 1, 0.4);
    const b = drive(200, 1, 0.4);
    expect(a).toEqual(b);
  });
});

/** Runs a scripted drive (input by time in seconds) and reports each tick's state to `watch`. */
function script(v: VehicleState, seconds: number, input: (t: number) => DriveInput, watch?: (v: VehicleState, t: number) => void): VehicleState {
  for (let i = 0; i < Math.round(seconds / TICK_DT); i++) {
    stepVehicle(v, input(i * TICK_DT), TICK_DT);
    watch?.(v, (i + 1) * TICK_DT);
  }
  return v;
}
const moving = (speed: number, yaw = 0): VehicleState => ({ ...createVehicle(1, 0, 0, yaw), speed });
/** Body slip angle: how far the car points away from where it's going. */
const slip = (v: VehicleState) => Math.atan2(v.lateral, Math.max(Math.abs(v.speed), 0.5));
const DEG = Math.PI / 180;

describe('tyres, weight transfer and suspension', () => {
  it('brakes at about 1.6 g with ABS, and the nose dives', () => {
    const v = moving(30);
    let dive = 0;
    let ticks = 0;
    while (v.speed > 0 && ticks < 300) {
      stepVehicle(v, { throttle: -1, steer: 0 }, TICK_DT);
      dive = Math.max(dive, v.pitch);
      ticks++;
    }
    const distance = -v.z;
    // v² / 2a: 1.6 g from 30 m/s stops in about 29 m (the old car stopped in 15).
    expect(distance).toBeGreaterThan(25);
    expect(distance).toBeLessThan(34);
    expect(dive).toBeGreaterThan(2 * DEG);
    expect(dive).toBeLessThan(5 * DEG);
  });

  it('squats under power, and settles level at a steady speed', () => {
    let squat = 0;
    const v = script(createVehicle(1, 0, 0, 0), 2, () => ({ throttle: 1, steer: 0 }), (car) => (squat = Math.min(squat, car.pitch)));
    expect(squat).toBeLessThan(-1 * DEG);
    script(v, 6, () => ({ throttle: 1, steer: 0 }));
    expect(Math.abs(v.pitch)).toBeLessThan(0.1 * DEG);
  });

  it('corners at about 1.5 g and the body rolls to the outside', () => {
    const v = script(moving(18), 3, () => ({ throttle: 0.6, steer: 1 }));
    const lateralG = (Math.abs(v.speed) * Math.abs(v.spin)) / 9.81;
    expect(lateralG).toBeGreaterThan(1.3);
    expect(lateralG).toBeLessThan(1.8);
    // A right turn throws the body left: roll is positive leaning right.
    expect(v.roll).toBeLessThan(-2 * DEG);
    expect(v.roll).toBeGreaterThan(-6 * DEG);
  });

  it('turns tighter at a crawl than flat out (speed-sensitive steering)', () => {
    const slow = script(moving(5), 1, () => ({ throttle: 0.2, steer: 1 }));
    const fast = script(moving(28), 1, () => ({ throttle: 1, steer: 1 }));
    expect(Math.abs(slow.spin)).toBeGreaterThan(1);
    expect(Math.abs(fast.spin)).toBeLessThan(0.75);
  });

  it('a handbrake flick kicks the tail out and takes a corner in less road', () => {
    let tail = 0;
    // How far up the road the car has gone by the time it's turned 60°: a city corner's worth.
    const reach = (handbrake: boolean) => {
      let at = Infinity;
      script(moving(18), 2, (t) => ({ throttle: 0, steer: 1, handbrake: handbrake && t > 0.05 && t < 0.35 }), (car) => {
        if (handbrake) tail = Math.min(tail, slip(car));
        if (at === Infinity && Math.abs(car.yaw) > 60 * DEG) at = -car.z;
      });
      return at;
    };
    const plain = reach(false);
    const flick = reach(true);
    expect(tail).toBeLessThan(-12 * DEG);
    expect(flick).toBeLessThan(plain - 2);
  });

  it('a held drift can be powered through, and straightens up once you let go', () => {
    let tail = 0;
    const v = script(moving(18), 1.6, (t) => ({ throttle: t > 0.45 ? 1 : 0, steer: 1, handbrake: t > 0.15 && t < 0.45 }), (car) => (tail = Math.min(tail, slip(car))));
    expect(tail).toBeLessThan(-18 * DEG);
    script(v, 2, () => ({ throttle: 0.4, steer: 0 }));
    expect(Math.abs(slip(v))).toBeLessThan(2 * DEG);
    expect(Math.abs(v.spin)).toBeLessThan(0.1);
  });

  it('lifting off mid-corner tightens the line but the stability assist stops a spin', () => {
    let worst = 0;
    script(moving(20), 3, (t) => ({ throttle: t < 1 ? 1 : 0, steer: 1 }), (car) => (worst = Math.max(worst, Math.abs(slip(car)))));
    expect(worst).toBeLessThan(15 * DEG);
  });

  it('lets a slide carry on while the handbrake is held (assists off)', () => {
    let tail = 0;
    script(moving(18), 1, (t) => ({ throttle: 0, steer: 1, handbrake: t > 0.1 }), (car) => (tail = Math.min(tail, slip(car))));
    expect(tail).toBeLessThan(-45 * DEG);
  });

  it('holds still on the handbrake', () => {
    const v = script(moving(2), 2, () => ({ throttle: 0, steer: 1, handbrake: true }));
    expect(v.speed).toBe(0);
    expect(Math.hypot(v.x, v.z)).toBeLessThan(2);
  });

  it('comes to rest with a level body and no motion left over', () => {
    const v = script(moving(20), 2, () => ({ throttle: 0, steer: 1 }));
    script(v, 20, () => ({ throttle: 0, steer: 0 }));
    expect([v.speed, v.lateral, v.spin, v.pitch, v.roll, v.pitchRate, v.rollRate]).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it('is deterministic through slides and the handbrake', () => {
    const run = () => script(moving(22), 4, (t) => ({ throttle: Math.sin(t * 3), steer: Math.cos(t * 2), handbrake: t > 1 && t < 1.4 }));
    expect(run()).toEqual(run());
  });
});

describe('impacts', () => {
  const tower = () => MAINLAND.buildings.find((b) => b.id === 'hero-810')!;

  /** A sim with car 9 placed, plus any extra cars. Each tick steps every moving car through the Simulation hooks. */
  function world(car: VehicleState, ...others: VehicleState[]) {
    const sim = new Simulation(MAINLAND);
    for (const v of [car, ...others]) sim.setVehicle(v);
    const crashes: number[] = [];
    sim.onCrash = (_v, incoming) => crashes.push(incoming);
    const step = (input: DriveInput) => {
      const me = sim.vehicles.get(car.id)!;
      me.driver = 1;
      sim.setPlayer(1, { x: me.x, y: 0, z: me.z, vx: 0, vz: 0, yaw: me.yaw, vehicle: car.id });
      sim.applyInput(1, { seq: 0, moveX: input.steer, moveZ: -input.throttle, yaw: 0, buttons: input.handbrake ? Buttons.Handbrake : 0 }, TICK_DT);
      sim.stepUnoccupied(TICK_DT);
      // The box never ends a step inside a wall or another car (beyond 2 cm of contact slop).
      if (sim.physics.boxBlocked(car.id, me.x, me.z, me.yaw, 0.02)) throw new Error(`car ${car.id} inside something at (${me.x.toFixed(3)}, ${me.z.toFixed(3)}) yaw ${me.yaw.toFixed(4)} input ${JSON.stringify(input)}`);
    };
    return { sim, crashes, step, car: () => sim.vehicles.get(car.id)! };
  }

  it('a glancing hit swings the car straight along the wall and keeps most of its speed', () => {
    const t = tower();
    const wall = t.x + t.w / 2;
    const w = world({ ...createVehicle(9, wall + 5, t.z + 14, 20 * DEG), speed: 20 });
    for (let i = 0; i < 48; i++) w.step({ throttle: 0, steer: 0 });
    const v = w.car();
    expect(w.crashes.length).toBeGreaterThan(0);
    expect(Math.abs(v.yaw)).toBeLessThan(10 * DEG);
    expect(v.speed).toBeGreaterThan(12);
    // Slid along the whole face, past the tower's far end.
    expect(v.z).toBeLessThan(t.z - t.d / 2);
  });

  it('clipping a building corner with a headlight spins the car', () => {
    const t = tower();
    const w = world({ ...createVehicle(9, t.x + t.w / 2 + 10, t.z + t.d / 2 + 0.5, Math.PI / 2), speed: 15 });
    for (let i = 0; i < 30; i++) w.step({ throttle: 0, steer: 0 });
    expect(Math.abs(w.car().yaw - Math.PI / 2)).toBeGreaterThan(5 * DEG);
  });

  it('a car flush against a wall drives away from it and along it (no sticking)', () => {
    const t = tower();
    const wall = t.x + t.w / 2;
    for (const steer of [1, -1, 0]) {
      const w = world({ ...createVehicle(9, wall + CHEETAH.halfWidth + 0.012, t.z + 6, 0.004), speed: 6 });
      for (let i = 0; i < 30; i++) w.step({ throttle: 1, steer });
      // A second of throttle covers well over the 6 m it would at a constant 6 m/s.
      expect(Math.hypot(w.car().x - (wall + 1), w.car().z - (t.z + 6))).toBeGreaterThan(7);
    }
  });

  it('backs off a wall it hit nose-first', () => {
    const t = tower();
    const wall = t.x + t.w / 2;
    const w = world(createVehicle(9, wall + CHEETAH.halfLength + 0.012, t.z, Math.PI / 2));
    for (let i = 0; i < 45; i++) w.step({ throttle: -1, steer: 1 });
    expect(w.car().x).toBeGreaterThan(wall + CHEETAH.halfLength + 2);
  });

  it('rear-ending a parked car shoves it on and slows the rammer, sharing the momentum', () => {
    const w = world({ ...createVehicle(9, 32, 12, 0), speed: 15 }, createVehicle(10, 32, 0, 0));
    for (let i = 0; i < 24; i++) w.step({ throttle: 0, steer: 0 });
    const hit = w.sim.vehicles.get(10)!;
    expect(hit.speed).toBeGreaterThan(6);
    expect(w.car().speed).toBeGreaterThan(3);
    expect(w.car().speed).toBeLessThan(hit.speed);
    expect(w.crashes.some((c) => c > 12)).toBe(true);
  });

  it('an offset hit on a rear corner turns both cars', () => {
    const w = world({ ...createVehicle(9, 33.3, 12, 0), speed: 15 }, createVehicle(10, 32, 0, 0));
    for (let i = 0; i < 24; i++) w.step({ throttle: 0, steer: 0 });
    expect(Math.abs(w.car().yaw)).toBeGreaterThan(3 * DEG);
    expect(Math.abs(w.sim.vehicles.get(10)!.yaw)).toBeGreaterThan(3 * DEG);
  });

  it('a T-bone slides the struck car sideways on its tyres', () => {
    const w = world({ ...createVehicle(9, 32, 12, 0), speed: 15 }, createVehicle(10, 32, 0, Math.PI / 2));
    for (let i = 0; i < 40; i++) w.step({ throttle: 0, steer: 0 });
    const hit = w.sim.vehicles.get(10)!;
    expect(hit.z).toBeLessThan(-1.5);
    expect(hit.z).toBeGreaterThan(-6);
  });

  it('survives a minute of random driving round the block without tunnelling or blowing up', () => {
    const rng = createRng(7);
    const w = world(createVehicle(9, 6, 36, 0), createVehicle(10, 2.5, 46, 0), createVehicle(11, 12, 40, 1));
    let input: DriveInput = { throttle: 1, steer: 0 };
    for (let i = 0; i < 30 * 60; i++) {
      if (i % 20 === 0) input = { throttle: rng.next() * 2 - 0.6, steer: rng.next() * 2 - 1, handbrake: rng.next() < 0.15 };
      w.step(input);
      for (const v of w.sim.vehicles.values()) {
        expect(Number.isFinite(v.x + v.z + v.yaw + v.speed + v.lateral + v.spin + v.pitch + v.roll)).toBe(true);
        expect(Math.hypot(v.speed, v.lateral)).toBeLessThan(CHEETAH.maxSpeed + 3);
        expect(Math.abs(v.spin)).toBeLessThan(8);
      }
    }
  });
});
