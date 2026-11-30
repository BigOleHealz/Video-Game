import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { createVehicle } from './vehicle';
import { CITY } from './world/city';
import { MAINLAND } from './world/mainland';
import { BEACH_SETS } from './leisure/beach';
import { CLUB_DECK, CLUB_LOOSE } from './leisure/beach-club';
import { bridgeSurface, bridgesOf } from './bridge';
import { knockableProps, knockDamage, streetLamps, knockPush, propColliders, STREET_MODEL, streetFurniture, PROP_KINDS, PROP_MAX_LAUNCH, PropField, PropKind, propGround, simulateKnock, simulateTumble, tumbleLength, tumblePose, type KnockableProp, type PropPose } from './props';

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
    expect(props).toHaveLength(BEACH_SETS.length * 3 + 2 + CLUB_LOOSE.length + streetLamps(CITY).length + streetFurniture(CITY).length);
    expect(CLUB_LOOSE.length).toBe(4 + 3 + 4 + 1); // stools, daybeds, sofas, the bar-side table
    props.forEach((p, i) => expect(p.id).toBe(i));
    expect(props.filter((p) => p.kind === PropKind.Umbrella)).toHaveLength(BEACH_SETS.length);
    expect(props.filter((p) => p.kind === PropKind.Hoop)).toHaveLength(1);
    expect(props.filter((p) => p.kind === PropKind.VolleyNet)).toHaveLength(1);
    // The mainland has lamps and street furniture but no beach.
    expect(knockableProps(MAINLAND).every((p) => p.kind === PropKind.LampPost || STREET_MODEL[p.kind])).toBe(true);
    expect(knockableProps(MAINLAND)).toHaveLength(streetLamps(MAINLAND).length + streetFurniture(MAINLAND).length);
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

  /** A car on the road driving straight at a curbside item (across the curb) at `speed`. */
  function carAtCurb(sim: Simulation, prop: KnockableProp, speed: number) {
    const [ax, az] = [-Math.sin(prop.yaw), -Math.cos(prop.yaw)]; // towards the road
    const v = createVehicle(1, prop.x + ax * 5, prop.z + az * 5, prop.yaw + Math.PI);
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
