import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { createVehicle } from './vehicle';
import { CITY } from './world/city';
import { MAINLAND } from './world/mainland';
import { BEACH_SETS } from './leisure/beach';
import { knockableProps, knockPush, PROP_KINDS, PROP_MAX_LAUNCH, PropField, PropKind, propGround, simulateTumble, tumbleLength, tumblePose, type KnockableProp, type PropPose } from './props';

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

describe('knockable props', () => {
  it('are the beach sunbeds: two loungers and an umbrella a set, ids in order, none off the beach map', () => {
    const props = knockableProps(CITY);
    expect(props).toHaveLength(BEACH_SETS.length * 3);
    props.forEach((p, i) => expect(p.id).toBe(i));
    expect(props.filter((p) => p.kind === PropKind.Umbrella)).toHaveLength(BEACH_SETS.length);
    expect(knockableProps(MAINLAND)).toHaveLength(0);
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
    const k = PROP_KINDS[PropKind.Lounger];
    const hit = sim.physics.raycast(lounger.x - 3, k.cy, lounger.z - 0.85 * 0 + 0, 1, 0, 0, 6);
    // Nothing at the lounger now (the ray may still reach the umbrella pole or the other lounger beyond it).
    expect(!hit || hit.t > 3 + k.hx).toBe(true);
    expect(sim.restoreProp(0)).toBe(true);
    const back = sim.physics.raycast(lounger.x - 3, k.cy, lounger.z, 1, 0, 0, 6);
    expect(back!.t).toBeLessThan(3);
  });

  it('pushes round to the wire grid and cap their speed', () => {
    const p = knockPush(PropKind.Umbrella, 30, 0, -1, 0, 30);
    expect(Math.hypot(p.vx, p.vz)).toBeLessThanOrEqual(PROP_MAX_LAUNCH + 0.01);
    expect(p.vx * 100).toBeCloseTo(Math.round(p.vx * 100), 6);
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
