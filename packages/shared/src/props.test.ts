import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { initPhysics } from './physics';
import { Simulation, tankPush } from './sim';
import { VehicleModel } from './boat';
import { TANK } from './armor';
import { CHEETAH, createVehicle } from './vehicle';
import { CITY } from './world/city';
import { HOUSES, houseStatics } from './estates/houses';
import { BANK_LAYOUT, bankStatics } from './bank/building';
import { CASINO_BOUNDS, CASINO_STATICS } from './casino/geometry';
import { CITY_WITH_BASE } from './world/military';
import { groundPalmPoses, PROMENADE_BENCH_INSET, promenadeBenchPoses } from './world/ground-zones';
import { shoreEdges } from './world/block';
import { onLand } from './world/block';
import { LUCERO_INTERIOR, LUCERO_LOOSE } from './world/club-interior';
import { Buttons } from './movement';
import { MAINLAND } from './world/mainland';
import { BEACH_SETS } from './leisure/beach';
import { CLUB_DECK, CLUB_LOOSE } from './leisure/beach-club';
import { bridgeSurface, bridgesOf } from './bridge';
import { palmTrees, signalPoses } from './world/trees';
import { knockableProps, knockDamage, looseSeats, isSeatKind, streetLamps, knockPush, propColliders, STREET_MODEL, streetFurniture, PROP_KINDS, PROP_MAX_LAUNCH, PropField, PropKind, propGround, simulateKnock, simulateTumble, tumbleLength, tumblePose, type KnockableProp, type PropPose } from './props';

beforeAll(() => initPhysics());

/** A car `back` metres west of a prop, heading east (+X) at `speed`. */
function carAt(sim: Simulation, prop: KnockableProp, back: number, speed: number) {
  const v = createVehicle(1, prop.x - back, prop.z, -Math.PI / 2);
  v.speed = speed;
  sim.setVehicle(v);
  return sim.vehicles.get(1)!;
}

const ground = (x: number, z: number) => propGround(CITY.lands, x, z);
const pose = (): PropPose => ({ x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 });
/** The prop's up axis in the world for a rotation. */
const upY = (p: PropPose) => 1 - 2 * (p.qx * p.qx + p.qz * p.qz);
/** Where the point `h` up the prop's axis is, for a pose. */
const topOf = (p: PropPose, h: number) => ({ x: p.x + h * 2 * (p.qx * p.qy - p.qw * p.qz), y: p.y + h * upY(p), z: p.z + h * 2 * (p.qy * p.qz + p.qw * p.qx) });

describe('knockable props', () => {
  it('are the beach sunbeds (two loungers and an umbrella a set), the hoop, the net, the club furniture and every street lamp, ids in order', () => {
    const props = knockableProps(CITY);
    expect(props).toHaveLength(BEACH_SETS.length * 3 + 2 + CLUB_LOOSE.length + streetLamps(CITY).length + streetFurniture(CITY).length + signalPoses(CITY).length + palmTrees(CITY).length + looseSeats(CITY).length + promenadeBenchPoses(CITY).length);
    expect(CLUB_LOOSE.length).toBe(4 + 3 + 4 + 1 + 5 + 1 + 2 + 3); // stools, daybeds, sofas, the bar-side table, planters, the DJ booth, its speakers, cabanas
    props.forEach((p, i) => expect(p.id).toBe(i));
    expect(props.filter((p) => p.kind === PropKind.Umbrella)).toHaveLength(BEACH_SETS.length);
    expect(props.filter((p) => p.kind === PropKind.Hoop)).toHaveLength(1);
    expect(props.filter((p) => p.kind === PropKind.VolleyNet)).toHaveLength(1);
    // The mainland has lamps, street furniture, signals and palms but no beach.
    const street = (k: PropKind) => k === PropKind.LampPost || k === PropKind.Signal || k === PropKind.Palm || !!STREET_MODEL[k] || isSeatKind(k);
    expect(knockableProps(MAINLAND).every((p) => street(p.kind))).toBe(true);
    expect(knockableProps(MAINLAND)).toHaveLength(streetLamps(MAINLAND).length + streetFurniture(MAINLAND).length + signalPoses(MAINLAND).length + palmTrees(MAINLAND).length + looseSeats(MAINLAND).length + promenadeBenchPoses(MAINLAND).length);
  });

  it('the lamp props are the street lamps the client draws, in its order, with none over a bridge', () => {
    // The client draws streetLamps(CITY) and indexes them by prop id minus the first lamp's: with a bridge's lamps
    // counted here too, knocking a lamp past the first bridge felled a different one and left the hit one standing.
    const lamps = knockableProps(CITY).filter((p) => p.kind === PropKind.LampPost);
    const drawn = streetLamps(CITY);
    expect(lamps.length).toBe(drawn.length);
    expect(drawn.length).toBeLessThan(CITY.lamps.length); // the city does have lamps over its bridges
    const first = lamps[0]!.id;
    for (const p of lamps) expect([p.x, p.z, p.yaw]).toEqual([drawn[p.id - first]!.x, drawn[p.id - first]!.z, drawn[p.id - first]!.yaw]);
    lamps.forEach((p, i) => expect(p.id).toBe(first + i));
    const bridges = bridgesOf(CITY.lands);
    for (const p of lamps) expect(bridgeSurface(bridges, p.x, p.z)).toBeUndefined();
  });

  it('damage grows with speed: twice as fast, twice the damage, with no cap', () => {
    expect(knockDamage(PropKind.LampPost, 30)).toBeCloseTo(2 * knockDamage(PropKind.LampPost, 15), 6);
    expect(knockDamage(PropKind.LampPost, 55)).toBeGreaterThan(40);
    expect(knockDamage(PropKind.LampPost, 5)).toBeGreaterThan(3);
    expect(knockDamage(PropKind.Lounger, 40)).toBe(0);
  });

  it('a car drives through a sunbed set, knocks it flying and keeps most of its speed', () => {
    const sim = new Simulation(CITY);
    const knocks: number[] = [];
    sim.onKnock = (id) => knocks.push(id);
    const lounger = sim.props.props[0]!;
    const v = carAt(sim, lounger, 6, 14);
    for (let i = 0; i < 30; i++) sim.driveAI(v, { throttle: 0, steer: 0 }, TICK_DT);
    expect(knocks).toContain(0);
    expect(sim.props.isStanding(0)).toBe(false);
    // Through and well past it, having lost only a little speed to it (the rest is the sand's drag).
    expect(v.x).toBeGreaterThan(lounger.x + 3);
    // Against the same run over the sand with nothing in the way.
    const clear = new Simulation(CITY);
    for (const p of clear.props.props) {
      clear.props.knock(p.id, { at: 0, vx: 0, vz: 0 });
      clear.physics.setPropStanding(p.id, false);
    }
    const free = carAt(clear, lounger, 6, 14);
    for (let i = 0; i < 30; i++) clear.driveAI(free, { throttle: 0, steer: 0 }, TICK_DT);
    expect(v.speed / free.speed).toBeGreaterThan(0.8);
    expect(v.health ?? 100).toBe(100);
    // The push is along the car's travel, capped.
    const k = sim.props.knocked.get(0)!;
    expect(k.vx).toBeGreaterThan(10);
    expect(k.vx).toBeLessThanOrEqual(PROP_MAX_LAUNCH);
  });

  it('a car creeping into a lounger still tips it over rather than being stopped by it', () => {
    const sim = new Simulation(CITY);
    const lounger = sim.props.props[0]!;
    const v = carAt(sim, lounger, 3.2, 1.5);
    for (let i = 0; i < 60; i++) sim.driveAI(v, { throttle: 0.3, steer: 0 }, TICK_DT);
    expect(sim.props.isStanding(0)).toBe(false);
    expect(v.x).toBeGreaterThan(lounger.x);
  });

  it('a knocked prop has no collision until it stands again', () => {
    const sim = new Simulation(CITY);
    const lounger = sim.props.props[0]!;
    sim.props.knock(0, { at: 1, vx: 5, vz: 0 });
    sim.physics.setPropStanding(0, false);
    const k = PROP_KINDS[PropKind.Lounger].colliders[0]!;
    const hit = sim.physics.raycast(lounger.x - 3, k.y, lounger.z, 1, 0, 0, 6);
    // Nothing at the lounger now (the ray may still reach the umbrella pole or the other lounger beyond it).
    expect(!hit || hit.t > 3 + k.hx).toBe(true);
    expect(sim.restoreProp(0)).toBe(true);
    const back = sim.physics.raycast(lounger.x - 3, k.y, lounger.z, 1, 0, 0, 6);
    expect(back!.t).toBeLessThan(3);
  });

  it('pushes round to the wire grid and cap their speed', () => {
    const p = knockPush(PropKind.Umbrella, 30, 0, -1, 0, 30);
    expect(Math.hypot(p.vx, p.vz)).toBeLessThanOrEqual(PROP_MAX_LAUNCH + 0.01);
    expect(p.vx * 100).toBeCloseTo(Math.round(p.vx * 100), 6);
  });
});

/** A car on the road `back` metres out from a street lamp, driving straight at it (against its arm) at `speed`. */
function carAtLamp(sim: Simulation, lamp: KnockableProp, back: number, speed: number) {
  const [ax, az] = [-Math.sin(lamp.yaw), -Math.cos(lamp.yaw)]; // the arm, over the road
  const v = createVehicle(1, lamp.x + ax * back, lamp.z + az * back, lamp.yaw + Math.PI);
  v.speed = speed;
  sim.setVehicle(v);
  return sim.vehicles.get(1)!;
}

describe('heavy props', () => {
  const lampOf = (sim: Simulation) => sim.props.props.find((p) => p.kind === PropKind.LampPost)!;

  it('a car hitting a lamp post properly bends it over, losing a good share of its speed', () => {
    const sim = new Simulation(CITY);
    const knocks: { id: number; incoming: number }[] = [];
    sim.onKnock = (id, _k, _v, incoming) => knocks.push({ id, incoming });
    const lamp = lampOf(sim);
    const v = carAtLamp(sim, lamp, 4, 14);
    let before = v.speed;
    for (let i = 0; i < 15 && sim.props.isStanding(lamp.id); i++) {
      before = v.speed;
      sim.driveAI(v, { throttle: 0, steer: 0 }, TICK_DT);
    }
    expect(sim.props.isStanding(lamp.id)).toBe(false);
    expect(knocks.map((k) => k.id)).toEqual([lamp.id]);
    // A lamp post costs far more than a sunbed's tenth, and dents the car (the server applies it).
    expect(v.speed / before).toBeLessThan(0.75);
    expect(v.speed).toBeGreaterThan(0);
    expect(knockDamage(PropKind.LampPost, knocks[0]!.incoming)).toBeGreaterThan(3);
    expect(knockDamage(PropKind.Lounger, 20)).toBe(0);
  });

  it('a car creeping into a lamp post just stops against it', () => {
    const sim = new Simulation(CITY);
    const lamp = lampOf(sim);
    const v = carAtLamp(sim, lamp, 3.2, 3);
    let closest = Infinity;
    for (let i = 0; i < 45; i++) {
      sim.driveAI(v, { throttle: 0, steer: 0 }, TICK_DT);
      closest = Math.min(closest, Math.hypot(v.x - lamp.x, v.z - lamp.z));
    }
    expect(sim.props.isStanding(lamp.id)).toBe(true);
    // It got there (nose against the pole) and no further.
    expect(closest).toBeLessThan(2.6);
    expect(closest).toBeGreaterThan(1.5);
    expect(Math.abs(v.speed)).toBeLessThan(0.5);
  });

  it('the tank knocks a lamp post right over at a crawl, without slowing', () => {
    const sim = new Simulation(CITY);
    const lamp = lampOf(sim);
    const [ax, az] = [-Math.sin(lamp.yaw), -Math.cos(lamp.yaw)];
    sim.setVehicle({ ...createVehicle(1, lamp.x + ax * 6, lamp.z + az * 6, lamp.yaw + Math.PI), model: VehicleModel.Tank, turret: 0, gun: 0 });
    const tank = sim.vehicles.get(1)!;
    let before = 0;
    let after = 0;
    for (let i = 0; i < 150 && sim.props.isStanding(lamp.id); i++) {
      before = Math.abs(tank.speed);
      sim.driveAI(tank, { throttle: 0.12, steer: 0 }, TICK_DT);
      after = Math.abs(tank.speed);
    }
    expect(sim.props.isStanding(lamp.id)).toBe(false);
    // A walking pace, and next to nothing lost to the pole.
    expect(before).toBeLessThan(2);
    expect(after / before).toBeGreaterThan(0.9);
    // Driven all the way over (short of snapping off and flying), not left leaning.
    const rest = tumblePose(simulateKnock(lamp, sim.props.knocked.get(lamp.id)!, ground), 99, pose());
    expect(Math.acos(upY(rest))).toBeGreaterThan(1.2);
    expect(Math.hypot(rest.x - lamp.x, rest.z - lamp.z)).toBeLessThan(1e-3);
  });

  // Regression: from a standstill nose to the pole, the tank's first tick of throttle met it at under 0.1 m/s, below
  // the knock speed, and the pole stopped it dead every tick: it could never get going and sat against it for good.
  it('the tank pushes over a lamp post it has stopped against', () => {
    const sim = new Simulation(CITY);
    const lamp = lampOf(sim);
    const [ax, az] = [-Math.sin(lamp.yaw), -Math.cos(lamp.yaw)];
    // Creeping up to the pole on a whisker of throttle until it's nose to it and stopped (the knock speed set out of
    // reach, so it can't go over on the way in).
    const at = (gap: number) => ({ ...createVehicle(1, lamp.x + ax * gap, lamp.z + az * gap, lamp.yaw + Math.PI), model: VehicleModel.Tank, turret: 0, gun: 0 });
    sim.setVehicle(at(TANK.halfLength + 1));
    const tank = sim.vehicles.get(1)!;
    sim.snapsTrees = () => false;
    for (let i = 0; i < 90; i++) sim.driveAI(tank, { throttle: 0.05, steer: 0 }, TICK_DT);
    for (let i = 0; i < 30; i++) sim.driveAI(tank, { throttle: 0, steer: 0 }, TICK_DT);
    expect(sim.props.isStanding(lamp.id)).toBe(true);
    expect(Math.abs(tank.speed)).toBeLessThan(0.05);
    expect(Math.hypot(tank.x - lamp.x, tank.z - lamp.z)).toBeLessThan(TANK.halfLength + 0.3);
    // Now the tank again, from a standstill: full throttle.
    sim.snapsTrees = () => true;
    for (let i = 0; i < 30; i++) sim.driveAI(tank, { throttle: 1, steer: 0 }, TICK_DT);
    expect(sim.props.isStanding(lamp.id)).toBe(false);
    expect(Math.abs(tank.speed)).toBeGreaterThan(1);
  });

  it('the tank pushes every kind of street prop over at walking pace, however heavy', () => {
    for (const kind of [PropKind.LampPost, PropKind.Signal, PropKind.Palm, PropKind.Hydrant, PropKind.Meter, PropKind.Bench, PropKind.Bin]) {
      const push = tankPush(kind, 0, -1, 0, 1, 1);
      const spec = PROP_KINDS[kind];
      if (spec.hinge) {
        // At least enough to lean it to its full lean, or as far as it goes short of snapping off.
        expect(Math.hypot(push.vx, push.vz)).toBeGreaterThanOrEqual(Math.min((spec.hinge.maxLean - spec.hinge.minLean) / 0.1, spec.hinge.snap - 0.05) - 0.01);
        expect(Math.hypot(push.vx, push.vz)).toBeLessThan(spec.hinge.snap);
      } else expect(Math.hypot(push.vx, push.vz)).toBeGreaterThanOrEqual(3);
      // Away from the tank, along its travel.
      expect(push.vz).toBeLessThan(0);
    }
  });

  it('a gentle knock bends a lamp over at its foot; a hard one snaps it off and it tumbles away', () => {
    const lamp = knockableProps(CITY).find((p) => p.kind === PropKind.LampPost)!;
    const bent = simulateKnock(lamp, { at: 9, vx: 6, vz: 0 }, ground);
    const rest = tumblePose(bent, 99, pose());
    // The foot stays put and the pole leans over towards the push, well short of lying flat.
    expect(Math.hypot(rest.x - lamp.x, rest.z - lamp.z)).toBeLessThan(1e-4);
    expect(Math.acos(upY(rest))).toBeCloseTo(Math.min(1.3, 0.25 + 0.6), 1);
    const top = topOf(rest, PROP_KINDS[PropKind.LampPost].colliders[0]!.hy * 2);
    expect(top.x).toBeGreaterThan(lamp.x + 3);
    expect(tumbleLength(bent)).toBeLessThan(5);
    // On the way over it never swings past where it ends.
    for (let t = 0; t < tumbleLength(bent); t += 1 / 30) expect(upY(tumblePose(bent, t, pose()))).toBeGreaterThan(upY(rest) - 0.05);
    const snapped = tumblePose(simulateKnock(lamp, { at: 9, vx: 11, vz: 0 }, ground), 99, pose());
    expect(snapped.x).toBeGreaterThan(lamp.x + 1);
    expect(upY(snapped)).toBeLessThan(0.5);
  });

  it('the volleyball net folds over to whichever side it was hit from, along the net', () => {
    const net = knockableProps(CITY).find((p) => p.kind === PropKind.VolleyNet)!;
    for (const side of [-1, 1]) {
      const rest = tumblePose(simulateKnock(net, { at: 3, vx: 2, vz: side * 4 }, ground), 99, pose());
      expect(upY(rest)).toBeLessThan(0.35);
      expect(Math.sign(topOf(rest, 2).z - net.z)).toBe(side);
      expect(Math.abs(topOf(rest, 2).x - net.x)).toBeLessThan(1e-3);
    }
  });

  it('the hoop and the net stand up again for the next point, unless a car is parked on the spot', () => {
    const sim = new Simulation(CITY);
    const hoop = sim.props.props.find((p) => p.kind === PropKind.Hoop)!;
    sim.props.knock(hoop.id, { at: 1, vx: 4, vz: 0 });
    sim.physics.setPropStanding(hoop.id, false);
    const v = createVehicle(1, hoop.x + 1, hoop.z, 0);
    sim.setVehicle(v);
    expect(sim.restoreKind(PropKind.Hoop)).toEqual([]);
    sim.vehicles.get(1)!.x += 10;
    expect(sim.restoreKind(PropKind.Hoop)).toEqual([hoop.id]);
    expect(sim.props.isStanding(hoop.id)).toBe(true);
  });
});

describe('the Beach Club', () => {
  it('a car drives up onto the deck, through a sofa and on across the dance floor', () => {
    const sim = new Simulation(CITY);
    const sofa = sim.props.props.find((p) => p.kind === PropKind.Sofa)!; // the sunset lounge's, by the deck's east edge
    // From the sand east of the deck, heading west.
    const v = createVehicle(1, CLUB_DECK.x + CLUB_DECK.w / 2 + 4, sofa.z, Math.PI / 2);
    v.speed = 9;
    sim.setVehicle(v);
    const car = sim.vehicles.get(1)!;
    for (let i = 0; i < 40; i++) sim.driveAI(car, { throttle: 0.3, steer: 0 }, TICK_DT);
    expect(sim.props.isStanding(sofa.id)).toBe(false);
    expect(car.x).toBeLessThan(sofa.x - 2);
    expect(car.y).toBeCloseTo(CLUB_DECK.y, 3);
    expect(car.speed).toBeGreaterThan(5);
  });

  it('knocked furniture tumbles from the deck and comes to rest on it, or in the pool', () => {
    const stool = knockableProps(CITY).find((p) => p.kind === PropKind.Stool)!;
    const k = PROP_KINDS[PropKind.Stool].colliders[0]!;
    expect(propColliders(stool)[0]!.y).toBeCloseTo(CLUB_DECK.y + k.y, 5);
    // Along the bar: it lands on the deck.
    const frames = simulateKnock(stool, { at: 4, vx: 0, vz: -5 }, ground);
    expect(frames[1]).toBeCloseTo(CLUB_DECK.y, 4); // the foot starts on the deck
    const rest = tumblePose(frames, 99, pose());
    expect(rest.z).toBeLessThan(stool.z - 0.5);
    expect(rest.y).toBeGreaterThan(CLUB_DECK.y - 0.5);
    expect(rest.y).toBeLessThan(CLUB_DECK.y + 0.6);
    // Out over the pool: it ends up in the water, down on the pool's floor side.
    const wet = tumblePose(simulateKnock(stool, { at: 4, vx: 6, vz: 0 }, ground), 99, pose());
    expect(wet.y).toBeLessThan(0);
  });
});

describe('the Beach Club, smashed up', () => {
  const kinds = (sim: Simulation, k: PropKind) => sim.props.props.filter((p) => p.kind === k);

  it('a car rolls up the stage step and knocks the DJ booth and a speaker', () => {
    const sim = new Simulation(CITY);
    const booth = kinds(sim, PropKind.Booth)[0]!;
    const v = createVehicle(1, booth.x, booth.z + 7, 0); // facing -Z, north across the dance floor
    v.speed = 8;
    sim.setVehicle(v);
    const car = sim.vehicles.get(1)!;
    let onStage = 0;
    for (let i = 0; i < 90; i++) {
      sim.driveAI(car, { throttle: 0.3, steer: 0 }, TICK_DT);
      onStage = Math.max(onStage, car.y);
    }
    expect(onStage).toBeGreaterThan(CLUB_DECK.y + 0.2); // it climbed onto the stage, which is no longer a wall
    expect(sim.props.isStanding(booth.id)).toBe(false);
  });

  it('a car knocks a planter at the deck edge, but only at a real push', () => {
    for (const [speed, down] of [[1.5, false], [9, true]] as const) {
      const sim = new Simulation(CITY);
      const planter = kinds(sim, PropKind.Planter)[1]!;
      const v = createVehicle(1, planter.x, planter.z + 8, 0);
      v.speed = speed;
      sim.setVehicle(v);
      const car = sim.vehicles.get(1)!;
      for (let i = 0; i < 50; i++) sim.driveAI(car, { throttle: speed > 5 ? 0.3 : 0, steer: 0 }, TICK_DT);
      expect(sim.props.isStanding(planter.id)).toBe(!down);
    }
  });

  it('a cabana comes down whole under a hit, and the tank brings it down at a crawl', () => {
    for (const [tank, speed, down] of [[false, 2, false], [false, 12, true], [true, 1, true]] as const) {
      const sim = new Simulation(CITY);
      const cabana = kinds(sim, PropKind.Cabana)[0]!;
      const v = createVehicle(1, cabana.x + 7, cabana.z + 1.45, Math.PI / 2); // along the cabana's east post, heading west
      v.speed = speed;
      if (tank) {
        v.model = VehicleModel.Tank;
        v.turret = 0;
        v.gun = 0;
      }
      sim.setVehicle(v);
      const car = sim.vehicles.get(1)!;
      for (let i = 0; i < 120; i++) sim.driveAI(car, { throttle: tank ? 1 : speed > 5 ? 0.3 : 0, steer: 0 }, TICK_DT);
      expect(sim.props.isStanding(cabana.id), `${tank ? 'tank' : 'car'} at ${speed}`).toBe(!down);
    }
  });

  it('a knocked cabana tumbles from the deck and settles on it', () => {
    const cabana = knockableProps(CITY).find((p) => p.kind === PropKind.Cabana)!;
    const frames = simulateKnock(cabana, { at: 4, vx: -6, vz: 0 }, ground);
    const rest = tumblePose(frames, 99, pose());
    expect(rest.x).toBeLessThan(cabana.x - 1);
    expect(rest.y).toBeGreaterThan(CLUB_DECK.y - 0.5);
    expect(rest.y).toBeLessThan(CLUB_DECK.y + 2);
  });
});

describe('street furniture', () => {
  const items = streetFurniture(CITY);

  it('lines the sidewalks: bins, meters, hydrants, benches and café tables with two chairs, off the roads and clear of buildings', () => {
    const count = (k: PropKind) => items.filter((f) => f.kind === k).length;
    for (const k of [PropKind.Bin, PropKind.Meter, PropKind.Hydrant, PropKind.Bench, PropKind.CafeTable]) expect(count(k)).toBeGreaterThan(3);
    expect(count(PropKind.CafeChair)).toBe(2 * count(PropKind.CafeTable));
    expect(items.length).toBeGreaterThan(60);
    for (const f of items) {
      for (const r of CITY.roads) {
        const [across, along] = r.axis === 'ns' ? [f.x - r.at, f.z] : [f.z - r.at, f.x];
        if (along >= r.from && along <= r.to) expect(Math.abs(across), `${f.kind} at ${f.x},${f.z}`).toBeGreaterThan(r.width / 2 + 0.25);
      }
      for (const b of CITY.buildings) expect(Math.abs(f.x - b.x) < b.w / 2 + 0.3 && Math.abs(f.z - b.z) < b.d / 2 + 0.3).toBe(false);
      // Not on top of a lamp post, nor of each other.
      for (const l of CITY.lamps) expect(Math.hypot(f.x - l.x, f.z - l.z)).toBeGreaterThan(2);
    }
    for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) expect(Math.hypot(items[i]!.x - items[j]!.x, items[i]!.z - items[j]!.z)).toBeGreaterThan(0.5);
    // The same street every time.
    expect(streetFurniture(CITY)).toEqual(items);
  });

  it('turns every bench to face the street, its back to the shopfronts (the model faces +z at yaw 0)', () => {
    for (const f of items.filter((k) => k.kind === PropKind.Bench)) {
      // The nearest road edge, and the way the bench looks.
      let best = Infinity;
      let toRoad: [number, number] = [0, 0];
      for (const r of CITY.roads) {
        const [across, along] = r.axis === 'ns' ? [f.x - r.at, f.z] : [f.z - r.at, f.x];
        if (along < r.from || along > r.to) continue;
        const d = Math.abs(across) - r.width / 2;
        if (d < best) {
          best = d;
          toRoad = r.axis === 'ns' ? [-Math.sign(across), 0] : [0, -Math.sign(across)];
        }
      }
      expect(Math.sin(f.yaw) * toRoad[0] + Math.cos(f.yaw) * toRoad[1], `bench at ${f.x},${f.z}`).toBeGreaterThan(0.9);
    }
  });

  /** A car on the road driving straight at a curbside item (across the curb) at `speed`. */
  function carAtCurb(sim: Simulation, prop: KnockableProp, speed: number) {
    // The item's frame: (sin, cos) of its yaw points away from the road, except a bench's, turned to face the street.
    const back = prop.kind === PropKind.Bench ? prop.yaw + Math.PI : prop.yaw;
    const [ax, az] = [-Math.sin(back), -Math.cos(back)]; // towards the road
    const v = createVehicle(1, prop.x + ax * 5, prop.z + az * 5, back + Math.PI);
    v.speed = speed;
    sim.setVehicle(v);
    return sim.vehicles.get(1)!;
  }
  const drive = (sim: Simulation, v: ReturnType<typeof carAtCurb>, ticks: number) => {
    for (let i = 0; i < ticks; i++) sim.driveAI(v, { throttle: 0, steer: 0 }, TICK_DT);
  };

  it('a bin goes flying from a car at any speed; a hydrant takes a real hit, and stops a slow car', () => {
    const sim = new Simulation(CITY);
    const bin = sim.props.props.find((p) => p.kind === PropKind.Bin)!;
    drive(sim, carAtCurb(sim, bin, 6), 30);
    expect(sim.props.isStanding(bin.id)).toBe(false);

    const slow = new Simulation(CITY);
    const hydrant = slow.props.props.find((p) => p.kind === PropKind.Hydrant)!;
    const v = carAtCurb(slow, hydrant, 3);
    drive(slow, v, 45);
    expect(slow.props.isStanding(hydrant.id)).toBe(true);
    expect(Math.abs(v.speed)).toBeLessThan(0.5);

    const fast = new Simulation(CITY);
    const h2 = fast.props.props.find((p) => p.kind === PropKind.Hydrant)!;
    drive(fast, carAtCurb(fast, h2, 14), 30);
    expect(fast.props.isStanding(h2.id)).toBe(false);
    expect(knockDamage(PropKind.Hydrant, 14)).toBeGreaterThan(4);
  });

  it('a parking meter bends over at its foot, and snaps off when hit hard', () => {
    const meter = knockableProps(CITY).find((p) => p.kind === PropKind.Meter)!;
    const bent = tumblePose(simulateKnock(meter, { at: 2, vx: 4, vz: 0 }, ground), 99, pose());
    expect(Math.hypot(bent.x - meter.x, bent.z - meter.z)).toBeLessThan(1e-4);
    expect(upY(bent)).toBeLessThan(0.8);
    expect(upY(bent)).toBeGreaterThan(0.1);
    const snapped = tumblePose(simulateKnock(meter, { at: 2, vx: 9, vz: 0 }, ground), 99, pose());
    expect(snapped.x).toBeGreaterThan(meter.x + 1);
  });
});

describe('trees and signal poles', () => {
  /** A curb palm on a north-south road, and a car on that road `back` metres off heading straight at it at `speed`. */
  function atCurbPalm(sim: Simulation, back: number, speed: number) {
    for (const p of sim.props.props) {
      if (p.kind !== PropKind.Palm) continue;
      const road = CITY.roads.find((r) => r.axis === 'ns' && Math.abs(Math.abs(p.x - r.at) - (r.width / 2 + 1.6)) < 0.01 && p.z > r.from + 30 && p.z < r.to - 30);
      if (!road) continue;
      const side = Math.sign(p.x - road.at);
      // Clear of everything else on the way in (the lamps and street furniture stand along the same curb).
      if (sim.props.props.some((q) => q.id !== p.id && Math.abs(q.z - p.z) < 3 && Math.abs(q.x - p.x) < back + 1)) continue;
      const v = createVehicle(1, p.x - side * back, p.z, side > 0 ? -Math.PI / 2 : Math.PI / 2);
      v.speed = speed;
      sim.setVehicle(v);
      return { palm: p, v: sim.vehicles.get(1)! };
    }
    throw new Error('no clear curb palm');
  }
  const drive = (sim: Simulation, v: ReturnType<typeof createVehicle>, ticks: number) => {
    for (let i = 0; i < ticks; i++) sim.driveAI(v, { throttle: 0, steer: 0 }, TICK_DT);
  };

  it('stand where the client draws them: every signal and every palm is a prop, in order', () => {
    const props = knockableProps(CITY);
    const signals = props.filter((p) => p.kind === PropKind.Signal);
    const palms = props.filter((p) => p.kind === PropKind.Palm);
    expect(signals.map((p) => [p.x, p.z, p.yaw])).toEqual(signalPoses(CITY).map((s) => [s.x, s.z, s.yaw]));
    expect(palms.map((p) => [p.x, p.z, p.yaw])).toEqual(palmTrees(CITY).map((s) => [s.x, s.z, s.yaw]));
    expect(palms.length).toBeGreaterThan(100);
    // Appended after everything else, so the older props keep their wire ids.
    expect(signals[0]!.id).toBe(props.findIndex((p) => p.kind === PropKind.Signal));
    expect(palms[0]!.id).toBe(signals.at(-1)!.id + 1);
    expect(palms.at(-1)!.id + looseSeats(CITY).length + promenadeBenchPoses(CITY).length).toBe(props.length - 1);
  });

  it('a car at speed stops dead at a palm, takes it harder than a wall, and the palm stands', () => {
    const sim = new Simulation(CITY);
    const crashes: number[] = [];
    sim.onCrash = (_v, incoming) => crashes.push(incoming);
    const { palm, v } = atCurbPalm(sim, 6, 25);
    const from = Math.sign(v.x - palm.x);
    let closest = Infinity;
    let fastest = 0;
    for (let i = 0; i < 30; i++) {
      sim.driveAI(v, { throttle: 0, steer: 0 }, TICK_DT);
      closest = Math.min(closest, Math.hypot(v.x - palm.x, v.z - palm.z));
      if (i > 8) fastest = Math.max(fastest, Math.abs(v.speed));
      // Never past the trunk.
      expect(Math.sign(v.x - palm.x)).toBe(from);
    }
    expect(sim.props.isStanding(palm.id)).toBe(true);
    // Nose to the trunk, then only the rebound.
    expect(closest).toBeLessThan(2.8);
    expect(fastest).toBeLessThan(4);
    // The trunk takes the whole hit on a hand's width of bumper: harder than the 25 m/s into a flat wall.
    expect(Math.max(...crashes)).toBeGreaterThan(25 * 1.3);
  });

  it('the tank (a vehicle that snaps trees) pushes a palm flat and drives on over it', () => {
    const sim = new Simulation(CITY);
    sim.snapsTrees = (car) => car.id === 1;
    const knocked: number[] = [];
    sim.onKnock = (id) => knocked.push(id);
    const { palm, v } = atCurbPalm(sim, 5, 4);
    const from = Math.sign(v.x - palm.x);
    for (let i = 0; i < 60; i++) sim.driveAI(v, { throttle: 0.3, steer: 0 }, TICK_DT);
    // Its nose is on past where the trunk stood (up to the building line behind the sidewalk).
    expect((v.x - palm.x) * from).toBeLessThan(CHEETAH.halfLength - 1);
    expect(knocked).toContain(palm.id);
    expect(sim.props.isStanding(palm.id)).toBe(false);
    // It lies along the ground, not leaning.
    const lying = tumblePose(simulateKnock(palm, sim.props.knocked.get(palm.id)!, ground), 99, pose());
    expect(upY(lying)).toBeLessThan(0.15);
  });

  it('the real tank snaps trees by its own spec, with no override', () => {
    const sim = new Simulation(CITY);
    const { palm, v } = atCurbPalm(sim, 6, 3);
    v.model = VehicleModel.Tank;
    v.turret = 0;
    v.gun = 0;
    sim.setVehicle(v);
    const tank = sim.vehicles.get(1)!;
    const from = Math.sign(tank.x - palm.x);
    for (let i = 0; i < 90; i++) sim.driveAI(tank, { throttle: 1, steer: 0 }, TICK_DT);
    expect(sim.props.isStanding(palm.id)).toBe(false);
    // Its nose rolls on past where the trunk stood (up to the building line behind the sidewalk).
    expect((tank.x - palm.x) * from).toBeLessThan(TANK.halfLength - 1);
  });

  it('only a vehicle that snaps trees can: the Cheetah flat out still stops at one', () => {
    const sim = new Simulation(CITY);
    const { palm, v } = atCurbPalm(sim, 6, 55);
    drive(sim, v, 30);
    expect(sim.props.isStanding(palm.id)).toBe(true);
    expect(PROP_KINDS[PropKind.Palm].minSpeed).toBe(Infinity);
  });

  it('a signal pole stops a car under 13 m/s; faster, it folds over and wrecks the front far worse than a lamp', () => {
    const lampAt = (kind: PropKind, speed: number) => {
      const sim = new Simulation(CITY);
      const pole = sim.props.props.find((p) => p.kind === kind)!;
      // Signals reach over the road along local +x; come at the pole from the road, against the arm.
      const [ax, az] = kind === PropKind.Signal ? [Math.cos(pole.yaw), -Math.sin(pole.yaw)] : [-Math.sin(pole.yaw), -Math.cos(pole.yaw)];
      const v = createVehicle(1, pole.x + ax * 4.5, pole.z + az * 4.5, Math.atan2(ax, az));
      v.speed = speed;
      sim.setVehicle(v);
      const knocks: number[] = [];
      sim.onKnock = (_id, _k, _v, incoming) => knocks.push(incoming);
      drive(sim, sim.vehicles.get(1)!, 30);
      return { standing: sim.props.isStanding(pole.id), knocks, v: sim.vehicles.get(1)! };
    };
    const slow = lampAt(PropKind.Signal, 10);
    expect(slow.standing).toBe(true);
    expect(Math.abs(slow.v.speed)).toBeLessThan(1);
    // A lamp post goes over at that speed.
    expect(lampAt(PropKind.LampPost, 10).standing).toBe(false);
    const fast = lampAt(PropKind.Signal, 20);
    expect(fast.standing).toBe(false);
    expect(fast.knocks).toHaveLength(1);
    // Costs most of the car's speed and over three times a lamp's damage at the same speed.
    expect(Math.abs(fast.v.speed)).toBeLessThan(20 * 0.5);
    expect(knockDamage(PropKind.Signal, 20)).toBeGreaterThan(3 * knockDamage(PropKind.LampPost, 20));
    expect(knockDamage(PropKind.Signal, 25)).toBeGreaterThan(60);
  });

  it('a felled signal lies on the road with its arm flat, not reaching up into the air', () => {
    const signal = knockableProps(CITY).find((p) => p.kind === PropKind.Signal)!;
    for (const [vx, vz] of [[5, 0], [0, -5], [-3, 4], [4, 4]] as const) {
      const lying = tumblePose(simulateKnock(signal, { at: 2, vx, vz }, ground), 99, pose());
      expect(upY(lying)).toBeLessThan(0.45);
      // The arm (local +x) in the world: its height barely changes along it.
      const armUp = 2 * (lying.qx * lying.qy + lying.qw * lying.qz);
      expect(Math.abs(armUp), `${vx},${vz}`).toBeLessThan(0.1);
    }
  });
});

describe('tumbles', () => {
  const props = knockableProps(CITY);
  const lounger = props.find((p) => p.kind === PropKind.Lounger)!;
  const umbrella = props.find((p) => p.kind === PropKind.Umbrella)!;

  it('are deterministic for the same prop and knock', () => {
    const a = simulateTumble(lounger, { at: 500, vx: 9, vz: 2 }, ground);
    const b = simulateTumble(lounger, { at: 500, vx: 9, vz: 2 }, ground);
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it.each([2, 8, 16])('a lounger hit at %d m/s flies along the push and comes to rest on the sand', (speed) => {
    const frames = simulateTumble(lounger, { at: 100, vx: speed, vz: 0 }, ground);
    expect(tumbleLength(frames)).toBeLessThan(7);
    const rest = tumblePose(frames, 100, pose());
    expect(rest.x).toBeGreaterThan(lounger.x + speed * 0.1);
    expect(Math.abs(rest.z - lounger.z)).toBeLessThan(2 + speed * 0.6);
    // Resting on the ground, not sunk into it or floating: its lowest point touches the sand.
    const g = ground(rest.x, rest.z);
    expect(rest.y).toBeGreaterThan(g - 1.5);
    expect(rest.y).toBeLessThan(g + 1.5);
    // Never through the floor on the way.
    for (let t = 0; t < tumbleLength(frames); t += 1 / 30) {
      const p = tumblePose(frames, t, pose());
      expect(p.y).toBeGreaterThan(ground(p.x, p.z) - 1.2);
    }
  });

  it('an umbrella falls over', () => {
    const frames = simulateTumble(umbrella, { at: 7, vx: 0, vz: -10 }, ground);
    const rest = tumblePose(frames, 99, pose());
    expect(upY(rest)).toBeLessThan(0.7);
    expect(rest.z).toBeLessThan(umbrella.z);
  });

  it('even a nudge tips a lounger off its feet', () => {
    const frames = simulateTumble(lounger, { at: 3, vx: 1, vz: 0 }, ground);
    const rest = tumblePose(frames, 99, pose());
    expect(upY(rest)).toBeLessThan(0.9);
  });
});

describe('the client takes the server state', () => {
  it('knocks what the server knocked, stands what it stood, and keeps its own fresh knock', () => {
    const f = new PropField(CITY);
    f.knock(4, { at: 98, vx: 3, vz: 0 }); // predicted just now
    f.knock(5, { at: 10, vx: 3, vz: 0 }); // predicted long ago; the server never agreed
    const changed = f.applyServer([{ id: 7, at: 90, vx: 1, vz: 1 }], 100, 15);
    expect(changed.down).toEqual([7]);
    expect(changed.up).toEqual([5]);
    expect(f.isStanding(4)).toBe(false);
    expect(f.isStanding(5)).toBe(true);
    expect(f.knocked.get(7)).toEqual({ at: 90, vx: 1, vz: 1 });
  });
});

describe('loose chairs and stools', () => {
  const seats = () => knockableProps(CITY).filter((p) => isSeatKind(p.kind));
  /** A walker in the Palazzo Mare dining room, south of the table's south row, facing north at the chair (42.8, -461.85). */
  const diner = (buttons: number) => {
    const sim = new Simulation(CITY);
    const chair = sim.props.props.find((p) => isSeatKind(p.kind) && p.x === 42.8 && p.z === -461.85)!;
    sim.setPlayer(1, { x: 42.8, y: 0, z: -460.4, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    let seq = 0;
    const walk = (ticks: number, moveZ = -1) => {
      for (let i = 0; i < ticks; i++) sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ, yaw: 0, buttons }, TICK_DT);
      return sim.players.get(1)!;
    };
    return { sim, chair, walk };
  };

  it('are props, in the houses and the bank, and no longer part of their fixed furniture', () => {
    const palazzo = HOUSES.find((h) => h.id === 'palazzo')!;
    // Ten round the dining table, two at the kitchen's breakfast table.
    expect(palazzo.loose.filter((f) => f.kind === 'dining-chair-tufted')).toHaveLength(12);
    expect(palazzo.loose.filter((f) => f.kind === 'counter-stool')).toHaveLength(3);
    expect(palazzo.furniture.some((f) => f.kind === 'dining-chair-tufted' || f.kind === 'bar-stool-leather' || f.kind === 'counter-stool')).toBe(false);
    expect(BANK_LAYOUT.loose.length).toBeGreaterThan(0);
    const chairs = seats();
    expect(chairs).toHaveLength(looseSeats(CITY).length);
    expect(chairs.length).toBeGreaterThanOrEqual(25);
    // Appended after everything else, and not among the colliders the house keeps (they're the props').
    expect(chairs[0]!.id).toBe(knockableProps(CITY).findIndex((p) => isSeatKind(p.kind)));
    const room = (x: number, z: number) => (b: { x: number; z: number; hx: number; hz: number; y: number; hy: number }) => Math.abs(b.x - x) < b.hx && Math.abs(b.z - z) < b.hz && b.y - b.hy < 0.5;
    expect(houseStatics(palazzo).some(room(38.0, -463.95))).toBe(false);
    expect(bankStatics().some(room(-17.7, -184.2))).toBe(false);
  });

  it('knock over when someone walks into them, and the walker carries on through where they stood', () => {
    const { sim, chair, walk } = diner(Buttons.Walk);
    expect(sim.props.isStanding(chair.id)).toBe(true);
    // Still, right beside it: nothing happens.
    walk(30, 0);
    expect(sim.props.isStanding(chair.id)).toBe(true);
    const p = walk(120);
    expect(sim.props.isStanding(chair.id)).toBe(false);
    // Pushed off the way they were walking (north), and gone from the collision world: they walk on until the table stops them.
    expect(sim.props.knocked.get(chair.id)!.vz).toBeLessThan(-1);
    expect(p.z).toBeLessThan(-461.9);
  });

  it('a sprint knocks one flying faster than a walk, and the same knock tumbles the same way', () => {
    const walked = diner(Buttons.Walk);
    walked.walk(120);
    const sprinted = diner(Buttons.Sprint);
    sprinted.walk(120);
    const a = walked.sim.props.knocked.get(walked.chair.id)!;
    const b = sprinted.sim.props.knocked.get(sprinted.chair.id)!;
    expect(Math.abs(b.vz)).toBeGreaterThan(Math.abs(a.vz) * 2);
    const ground = (x: number, z: number) => propGround(CITY.lands, x, z);
    const frames = simulateKnock(walked.chair, a, ground);
    expect([...simulateKnock(walked.chair, a, ground)]).toEqual([...frames]);
  });

  it('are told to stand again by the server like any prop, and a knocked one is no wall', () => {
    const { sim, chair, walk } = diner(Buttons.Walk);
    const knocks: number[] = [];
    sim.onKnock = (id, _k, v) => knocks.push(v === null ? id : -1);
    walk(120);
    expect(knocks).toEqual([chair.id]);
    expect(sim.restoreProp(chair.id)).toBe(true);
    expect(sim.props.isStanding(chair.id)).toBe(true);
  });
  it('are in the casino (Supper Club chairs, Fan Hall and terrace bar stools) and Club Lucero (stools and empty tub chairs)', () => {
    const all = looseSeats(CITY);
    const near = (x: number, z: number, r: number) => all.filter((q) => Math.hypot(q.x - x, q.z - z) < r);
    expect(all.filter((q) => q.model === 'props/casino/supper-tub-chair' && q.z > 160 && q.z < 168 && q.x < -70)).toHaveLength(12);
    expect(all.filter((q) => q.model === 'props/casino/bar-stool-leather' && q.h === 1.0 && q.x < -70)).toHaveLength(8);
    expect(all.filter((q) => q.model === 'props/casino/bar-stool-leather' && q.h === 0.95)).toHaveLength(14);
    // Lucero: its bar stools, and only the tub chairs nobody sits in (a patron's chair stays under them).
    expect(all.filter((q) => q.h === 0.82)).toHaveLength(5);
    expect(LUCERO_LOOSE.filter((p) => p.kind === 'tub-chair')).toHaveLength(LUCERO_INTERIOR.seats.filter((q) => q.seat === 'tub' && q.tier === null).length);
    expect(near(-86, 163.5, 3).length).toBeGreaterThan(0);
    // The Supper Club's tables are fixed; their chairs are no longer part of the block.
    expect(CASINO_STATICS.some((b) => Math.abs(b.x + 86) < 0.01 && Math.abs(b.z - 163.5) < 0.01 && b.hx > 0.7 && b.hx < 1)).toBe(true);
    expect(CASINO_STATICS.some((b) => Math.abs(b.x + 86) < 0.01 && Math.abs(b.z - 163.5) < 0.01 && b.hx > 1.4)).toBe(false);
  });

  it('stand on land, but for the casino wings\' seats, which are marked as the pocket room\'s (it stands over the bay)', () => {
    // The wings' chairs and stools used to draw out on the water south of the casino with no room round them.
    const props = knockableProps(CITY_WITH_BASE).filter((p) => isSeatKind(p.kind));
    const pocket = props.filter((p) => p.seat?.pocket);
    expect(pocket).toHaveLength(12 + 8);
    for (const p of pocket) {
      expect(onLand(CITY_WITH_BASE, p.x, p.z)).toBe(false);
      expect(p.x > CASINO_BOUNDS.west && p.x < CASINO_BOUNDS.east && p.z > CASINO_BOUNDS.north && p.z < CASINO_BOUNDS.south).toBe(true);
    }
    expect(props.filter((p) => !p.seat?.pocket && !onLand(CITY_WITH_BASE, p.x, p.z))).toEqual([]);
  });

  it('a person walking into a Supper Club chair knocks it over', () => {
    const sim = new Simulation(CITY);
    const chair = sim.props.props.find((p) => isSeatKind(p.kind) && p.seat?.model === 'props/casino/supper-tub-chair')!;
    sim.setPlayer(1, { x: chair.x - 1.6, y: 0, z: chair.z, vx: 0, vz: 0, yaw: -Math.PI / 2, vehicle: 0 });
    let seq = 0;
    for (let i = 0; i < 120 && sim.props.isStanding(chair.id); i++) sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw: -Math.PI / 2, buttons: Buttons.Walk }, TICK_DT);
    expect(sim.props.isStanding(chair.id)).toBe(false);
  });

  it('a knocked seat indoors stays on its room\'s floor: the casino wings\' chairs never drop into the bay below', () => {
    const seats = knockableProps(CITY_WITH_BASE).filter((p) => isSeatKind(p.kind) && p.seat?.room);
    expect(seats.filter((p) => p.seat!.pocket)).toHaveLength(12 + 8);
    for (const seat of seats) {
      for (const [vx, vz] of [[6, 0], [-6, 0], [0, 6], [0, -6], [2, 1]] as const) {
        const frames = simulateKnock(seat, { at: 3, vx, vz }, ground);
        let low = Infinity;
        for (let i = 0; i < frames.length; i += 7) low = Math.min(low, frames[i + 1]!);
        expect(frames[1], `seat ${seat.id} starts on the floor`).toBeCloseTo(0, 3);
        expect(low, `seat ${seat.id} knocked (${vx}, ${vz})`).toBeGreaterThan(-0.05);
      }
    }
  });

  it('a seat sent flying stops at its room\'s wall', () => {
    const found = knockableProps(CITY).find((p) => isSeatKind(p.kind) && p.seat?.model === 'props/casino/bar-stool-leather' && p.seat.h === 1.0)!;
    // The tumble's spin and hop are seeded by the prop's id, which moves whenever dressing elsewhere in the city is added
    // or taken away (the airport's kerb road and lamps did): pinned, so the knock below is the same knock every time.
    const chair = { ...found, id: 1603 };
    const room = chair.seat!.room!;
    // Knocked hard to the north, through the Fan Hall's north wall.
    const frames = simulateKnock(chair, { at: 1, vx: 0, vz: -11 }, ground);
    let north = Infinity;
    for (let i = 0; i < frames.length; i += 7) north = Math.min(north, frames[i + 2]!);
    expect(north).toBeGreaterThan(room.north);
    // The same knock with no room flies through it.
    const open = simulateKnock({ ...chair, seat: { model: chair.seat!.model, h: chair.seat!.h } }, { at: 1, vx: 0, vz: -11 }, ground);
    let far = Infinity;
    for (let i = 0; i < open.length; i += 7) far = Math.min(far, open[i + 2]!);
    expect(far).toBeLessThan(room.north);
  });

  it('no seat in a room ends a knock with its foot through a wall, whichever way it goes over', () => {
    const seats = knockableProps(CITY).filter((p) => isSeatKind(p.kind) && p.seat?.room);
    expect(seats.length).toBeGreaterThan(10);
    for (const chair of seats) {
      const room = chair.seat!.room!;
      for (const [vx, vz] of [[11, 0], [-11, 0], [0, 11], [0, -11]] as const) {
        const frames = simulateKnock(chair, { at: 1, vx, vz }, ground);
        for (let i = 0; i < frames.length; i += 7) {
          expect(frames[i]!, `seat ${chair.id}`).toBeGreaterThan(room.west);
          expect(frames[i]!, `seat ${chair.id}`).toBeLessThan(room.east);
          expect(frames[i + 2]!, `seat ${chair.id}`).toBeGreaterThan(room.north);
          expect(frames[i + 2]!, `seat ${chair.id}`).toBeLessThan(room.south);
        }
      }
    }
  });

  it('the sidewalk café chairs and tables go over when someone runs into them', () => {
    const sim = new Simulation(MAINLAND);
    for (const kind of [PropKind.CafeChair, PropKind.CafeTable]) {
      const prop = sim.props.props.find((p) => p.kind === kind)!;
      expect(PROP_KINDS[kind].foot).toBeDefined();
      sim.setPlayer(1, { x: prop.x - 3, y: 0, z: prop.z, vx: 0, vz: 0, yaw: -Math.PI / 2, vehicle: 0 });
      let seq = 0;
      for (let i = 0; i < 150 && sim.props.isStanding(prop.id); i++) sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw: -Math.PI / 2, buttons: Buttons.Sprint }, TICK_DT);
      expect(sim.props.isStanding(prop.id), `kind ${kind}`).toBe(false);
    }
  });
});

describe('promenade benches', () => {
  it('stand along the seawalls just in from the parapet, facing the water, clear of the palms and the other street furniture', () => {
    const benches = promenadeBenchPoses(CITY);
    expect(benches.length).toBeGreaterThan(5);
    const edges = shoreEdges(CITY.lands);
    const props = knockableProps(CITY);
    for (const b of benches) {
      // On a seawall edge, PROMENADE_BENCH_INSET in, looking out across it.
      const e = edges.find((k) => (k.axis === 'x' ? Math.abs(b.z - (k.at - k.out * PROMENADE_BENCH_INSET)) < 1e-6 && b.x >= k.from && b.x <= k.to : Math.abs(b.x - (k.at - k.out * PROMENADE_BENCH_INSET)) < 1e-6 && b.z >= k.from && b.z <= k.to));
      expect(e).toBeDefined();
      const [nx, nz] = e!.axis === 'x' ? [0, e!.out] : [e!.out, 0];
      expect(Math.sin(b.yaw)).toBeCloseTo(nx, 6);
      expect(Math.cos(b.yaw)).toBeCloseTo(nz, 6);
      for (const p of groundPalmPoses(CITY)) expect(Math.hypot(p.x - b.x, p.z - b.z)).toBeGreaterThan(1.5);
      for (const p of props) if (!(p.kind === PropKind.Bench && p.x === b.x && p.z === b.z)) expect(Math.hypot(p.x - b.x, p.z - b.z)).toBeGreaterThan(1.2);
    }
    // They come last, so adding them moved no other prop's id.
    expect(props.slice(-benches.length).every((p) => p.kind === PropKind.Bench)).toBe(true);
  });
});
