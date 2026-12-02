import { PropKind, STREET_MODEL } from './props';
import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { initPhysics } from './physics';
import { Buttons } from './movement';
import { createRng } from './rng';
import { Simulation } from './sim';
import { CAR_CLASSES, CHEETAH, CRASH_DAMAGE_PER_MS, CRASH_DAMAGE_SPEED, POLICE_CAR, VEHICLE_HEALTH, TRAFFIC_SHARES, carClassIndex, carFootprintExit, carHitSeverity, PERSON_RADIUS, carSpec, breakThroughKeep, coastSpeed, hitPerson, createVehicle, stepVehicle, type DriveInput, type VehicleState } from './vehicle';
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
    // The walls' doing alone: no sidewalk bins, meters, palms or signal poles in the way (props.test.ts covers those).
    for (const p of sim.props.props) if (STREET_MODEL[p.kind] || p.kind === PropKind.Palm || p.kind === PropKind.Signal) sim.physics.setPropStanding(p.id, false);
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
      // A police interceptor: traction control holds its wheels, so this is the wall's doing alone (a floored Cheetah
      // at full lock would spin its wheels and power-oversteer away instead; see the wheelspin tests).
      const w = world({ ...createVehicle(9, wall + CHEETAH.halfWidth + 0.012, t.z + 6, 0.004), speed: 6, police: true });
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
    // A hard crash for the rammer, as hard as the closing speed shared by the two cars' masses (15 m/s between equals).
    expect(w.crashes.some((c) => c > 0.8 * carHitSeverity(15, carSpec({ id: 9 }).mass, carSpec({ id: 10 }).mass))).toBe(true);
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

describe('car classes, wheelspin and power oversteer', () => {
  /** The first car id of each class (the layout's own car, id 1, is the Cheetah). */
  const idOf = (cls: string) => {
    for (let id = 2; id < 1000; id++) if (CAR_CLASSES[carClassIndex(id)]!.id === cls) return id;
    throw new Error(cls);
  };
  const at = (id: number, speed: number, police = false): VehicleState => ({ ...createVehicle(id, 0, 0, 0), speed, police });
  const everyCar = () => [...CAR_CLASSES.map((c) => (c.id === 'cheetah' ? 1 : idOf(c.id))).map((id) => ({ id, police: false })), { id: idOf('sedan'), police: true }];

  it('a head-on wall hit at the fastest car\'s top speed costs about half a car, so one crash never wrecks a healthy one', () => {
    const top = Math.max(...CAR_CLASSES.map((c) => c.maxSpeed), POLICE_CAR.maxSpeed);
    const damage = (top - CRASH_DAMAGE_SPEED) * CRASH_DAMAGE_PER_MS;
    expect(damage).toBeGreaterThan(0.4 * VEHICLE_HEALTH);
    expect(damage).toBeLessThan(0.6 * VEHICLE_HEALTH);
  });

  it('gives each car id a stable class by traffic share; the layout car is the Cheetah and police are interceptors', () => {
    expect(carSpec(createVehicle(1, 0, 0, 0)).id).toBe('cheetah');
    expect(carSpec({ id: 5, police: true })).toBe(POLICE_CAR);
    const counts = CAR_CLASSES.map(() => 0);
    for (let id = 2; id < 6002; id++) counts[carClassIndex(id)]!++;
    const total = TRAFFIC_SHARES.reduce((a, b) => a + b, 0);
    counts.forEach((n, i) => expect(n / 6000).toBeCloseTo(TRAFFIC_SHARES[i]! / total, 1));
    // Only the Cheetah has the power to overpower its tyres.
    for (const c of [...CAR_CLASSES, POLICE_CAR]) expect(Number.isFinite(c.spinAt), c.id).toBe(c.id === 'cheetah');
  });

  it('the supercar is far quicker than the family cars: 0-100 km/h in about 3.5 s and on to 200', () => {
    const timeTo = (id: number, target: number) => {
      const v = at(id, 0);
      for (let t = 0; t < 30; t += TICK_DT) {
        stepVehicle(v, { throttle: 1, steer: 0 }, TICK_DT);
        if (v.speed >= target) return t;
      }
      return Infinity;
    };
    const kmh = (n: number) => n / 3.6;
    const cheetah = timeTo(1, kmh(100));
    expect(cheetah).toBeGreaterThan(2.8);
    expect(cheetah).toBeLessThan(4.2);
    expect(timeTo(1, kmh(195))).toBeLessThan(12);
    expect(CAR_CLASSES[0]!.maxSpeed).toBeGreaterThan(1.5 * Math.max(...CAR_CLASSES.slice(1).map((c) => c.maxSpeed)));
    for (const cls of ['sedan', 'wagon', 'compact', 'pickup', 'taxi']) expect(timeTo(idOf(cls), kmh(100)), cls).toBeGreaterThan(2 * cheetah);
    // A cruiser can't keep up with a supercar flat out.
    expect(POLICE_CAR.maxSpeed).toBeLessThan(CAR_CLASSES[0]!.maxSpeed * 0.8);
  });

  it('the Cheetah peels out from a standstill, straight, and the wheels hook up by ~20 km/h', () => {
    let early = 0;
    let last = 0;
    const v = script(at(1, 0), 3, () => ({ throttle: 1, steer: 0 }), (car, t) => {
      if (t <= 0.3) early = Math.max(early, car.wheelspin ?? 0);
      if ((car.wheelspin ?? 0) > 0) last = t;
    });
    expect(early).toBeGreaterThan(0.8);
    expect(last).toBeGreaterThan(0.4);
    expect(last).toBeLessThan(1.2);
    expect(Math.abs(v.yaw)).toBeLessThan(0.5 * DEG);
    expect(Math.abs(v.lateral)).toBeLessThan(0.01);
    expect(v.wheelspin).toBeUndefined();
  });

  it('floored at full lock on a slow corner, the Cheetah steps out and spins; a family car just turns', () => {
    let turned = 0;
    let worst = 0;
    script(at(1, 8), 2, () => ({ throttle: 1, steer: 1 }), (car) => {
      turned += car.spin * TICK_DT;
      worst = Math.max(worst, Math.abs(slip(car)));
    });
    expect(worst).toBeGreaterThan(60 * DEG);
    expect(turned).toBeGreaterThan(200 * DEG);
    for (const cls of ['sedan', 'wagon', 'compact', 'pickup', 'taxi']) {
      let calm = 0;
      script(at(idOf(cls), 8), 2, () => ({ throttle: 1, steer: 1 }), (car) => (calm = Math.max(calm, Math.abs(slip(car)))));
      expect(calm, cls).toBeLessThan(12 * DEG);
    }
  });

  it('the Cheetah kicks its tail out on the throttle and is caught by lifting and straightening', () => {
    let worst = 0;
    const v = script(at(1, 8), 3, (t) => (t < 0.8 ? { throttle: 1, steer: 1 } : { throttle: 0, steer: 0 }), (car) => (worst = Math.max(worst, Math.abs(slip(car)))));
    expect(worst).toBeGreaterThan(12 * DEG);
    expect(Math.abs(slip(v))).toBeLessThan(2 * DEG);
    expect(Math.abs(v.spin)).toBeLessThan(0.05);
  });

  it('turning at speed stays planted, floored or not, and half lock on a slow exit only chirps the tyres', () => {
    for (const throttle of [1, 0.5]) {
      let worst = 0;
      let spun = 0;
      script(at(1, 20), 3, () => ({ throttle, steer: 1 }), (car) => {
        worst = Math.max(worst, Math.abs(slip(car)));
        spun = Math.max(spun, car.wheelspin ?? 0);
      });
      expect(worst, `throttle ${throttle}`).toBeLessThan(15 * DEG);
      expect(spun).toBe(0);
    }
    let exit = 0;
    script(at(1, 8), 2, () => ({ throttle: 1, steer: 0.5 }), (car) => (exit = Math.max(exit, Math.abs(slip(car)))));
    expect(exit).toBeLessThan(8 * DEG);
  });

  it('every car, police included, has the handbrake: a flick swings the tail out for a sharper turn', () => {
    for (const { id, police } of everyCar()) {
      let tail = 0;
      script(at(id, 16, police), 1.2, (t) => ({ throttle: 0, steer: 1, handbrake: t > 0.1 && t < 0.6 }), (car) => (tail = Math.max(tail, Math.abs(slip(car)))));
      let plain = 0;
      script(at(id, 16, police), 1.2, () => ({ throttle: 0, steer: 1 }), (car) => (plain = Math.max(plain, Math.abs(slip(car)))));
      expect(tail, `${carSpec({ id, police }).id}`).toBeGreaterThan(30 * DEG);
      expect(tail).toBeGreaterThan(plain + 15 * DEG);
    }
  });

  it('hitting a person slows a light car more than a heavy one, and never reverses it', () => {
    const lost = (cls: string) => hitPerson({ ...createVehicle(idOf(cls), 0, 0, 0), speed: 15 }, 15);
    expect(lost('compact')).toBeGreaterThan(lost('pickup') * 1.4);
    expect(lost('cheetah')).toBeGreaterThan(0.7);
    expect(lost('cheetah')).toBeLessThan(1.3);
    const crawl = { ...createVehicle(1, 0, 0, 0), speed: -0.3 };
    hitPerson(crawl, 15);
    expect(crawl.speed).toBe(0);
  });

  it('reports where a car hit another and how hard, the heavier car taking the lighter share', () => {
    const sim = new Simulation(MAINLAND);
    const pickup = idOf('pickup');
    const compact = idOf('compact');
    sim.setVehicle({ ...createVehicle(pickup, 32, 12, 0), speed: 15 });
    sim.setVehicle(createVehicle(compact, 32, 0, 0));
    const crashes: { id: number; incoming: number; x: number; z: number; impulse: number }[] = [];
    const bumps: { closing: number; x: number; z: number; impulse: number }[] = [];
    sim.onCrash = (v, incoming, _nx, _nz, c) => crashes.push({ id: v.id, incoming, ...c });
    sim.onBump = (_v, _o, closing, _nx, _nz, c) => bumps.push({ closing, ...c });
    const before = sim.vehicles.get(compact)!.speed;
    for (let i = 0; i < 24 && !bumps.length; i++) sim.stepUnoccupied(TICK_DT);
    const hit = bumps[0]!;
    // At the compact's rear bumper (it faces -Z, so its tail is at +Z), across the car's width.
    expect(hit.z).toBeGreaterThan(CHEETAH.halfLength - 0.3);
    expect(hit.z).toBeLessThan(CHEETAH.halfLength + 0.3);
    expect(Math.abs(hit.x - 32)).toBeLessThan(CHEETAH.halfWidth + 0.05);
    // The impulse is the momentum the compact picked up.
    const compactMass = carSpec({ id: compact }).mass;
    const gained = (sim.vehicles.get(compact)!.speed - before) * compactMass;
    expect(Math.abs(hit.impulse - gained) / gained).toBeLessThan(0.02);
    // The rammer's own crash is softened by the mass difference; equal cars would match the closing speed.
    const own = crashes.find((c) => c.id === pickup)!;
    expect(own.incoming).toBeLessThan(hit.closing * 0.8);
    expect(carHitSeverity(10, 1500, 1500)).toBe(10);
    expect(carHitSeverity(10, compactMass, carSpec({ id: pickup }).mass)).toBeGreaterThan(12);
  });

  it('a heavy car shoves a light one harder than the other way round', () => {
    const ram = (rammer: string, parked: string) => {
      const sim = new Simulation(MAINLAND);
      sim.setVehicle({ ...createVehicle(idOf(rammer), 32, 12, 0), speed: 15 });
      sim.setVehicle(createVehicle(idOf(parked), 32, 0, 0));
      for (let i = 0; i < 24; i++) sim.stepUnoccupied(TICK_DT);
      return sim.vehicles.get(idOf(parked))!.speed;
    };
    expect(carSpec({ id: idOf('pickup') }).mass).toBeGreaterThan(1.5 * carSpec({ id: idOf('compact') }).mass);
    const truckIntoCompact = ram('pickup', 'compact');
    const compactIntoTruck = ram('compact', 'pickup');
    expect(truckIntoCompact).toBeGreaterThan(6);
    expect(truckIntoCompact).toBeGreaterThan(compactIntoTruck * 1.3);
  });
});

describe('carFootprintExit', () => {
  const car = { x: 0, z: 0, yaw: 0, speed: 10 }; // nose toward -Z
  it('is null clear of the car, and leaves by the end it drives toward or the nearer side, never the trailing end', () => {
    expect(carFootprintExit(car, 0, -CHEETAH.halfLength - PERSON_RADIUS - 0.05)).toBeNull();
    // Half a metre into the bonnet: out ahead of the nose.
    const nose = carFootprintExit(car, 0.2, -CHEETAH.halfLength + 0.5)!;
    expect(nose.x).toBeCloseTo(0, 6);
    expect(nose.z).toBeCloseTo(-0.81, 2);
    // Behind the middle but driving forward: still out the front or a side, not the back.
    const rear = carFootprintExit(car, 0, CHEETAH.halfLength - 0.2)!;
    expect(rear.z).toBeLessThanOrEqual(0);
    // Reversing, the same spot leaves by the back.
    expect(carFootprintExit({ ...car, speed: -3 }, 0, CHEETAH.halfLength - 0.2)!.z).toBeGreaterThan(0);
    // Near the side: out sideways.
    const side = carFootprintExit(car, CHEETAH.halfWidth - 0.1, 0)!;
    expect(side.x).toBeCloseTo(0.41, 2);
    expect(side.z).toBeCloseTo(0, 6);
    // Standing still, either end will do.
    expect(carFootprintExit({ ...car, speed: 0 }, 0, CHEETAH.halfLength - 0.2, PERSON_RADIUS, true)!.z).toBeGreaterThan(0);
  });
});

describe('breaking through a building panel', () => {
  it('costs a light car more speed than a heavy one, and a tank almost none', () => {
    const cheetah = breakThroughKeep(CHEETAH.mass, 30);
    const humvee = breakThroughKeep(2700, 30);
    const tank = breakThroughKeep(60000, 8);
    expect(cheetah).toBeGreaterThan(0.5);
    expect(cheetah).toBeLessThan(0.7);
    expect(humvee).toBeGreaterThan(cheetah + 0.1);
    expect(tank).toBeGreaterThan(0.9);
  });
  it('costs more the slower it goes, never stops it dead', () => {
    expect(breakThroughKeep(CHEETAH.mass, 8)).toBeLessThan(breakThroughKeep(CHEETAH.mass, 30));
    expect(breakThroughKeep(CHEETAH.mass, 6)).toBeGreaterThan(0);
  });
});
