import { beforeAll, describe, expect, it } from 'vitest';
import { BOAT_SHOAL, initPhysics, PhysicsWorld } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons, MoveMode } from './movement';
import type { InputCommand } from './input';
import { SWIM_REST_Y } from './swim';
import { BEACH_SLOPE, BEACH_WATERLINE, beachGround, beachProfile, beachSlabs, nearestShore, seabedY, WATER_LEVEL } from './water';
import { CITY, HARBOR_BEACH, HARBOR_KEY } from './world/city';
import { Predictor } from './prediction';

beforeAll(() => initPhysics());

const EDGE = HARBOR_BEACH.east;
// Clear of the sunbeds (their east row's loungers end by x 74) and the club.
const START = { x: EDGE - 1.2, z: -215 };
const east = (buttons = 0): Omit<InputCommand, 'seq'> => ({ moveX: 1, moveZ: 0, yaw: 0, buttons });
const west = (buttons = 0): Omit<InputCommand, 'seq'> => ({ moveX: -1, moveZ: 0, yaw: 0, buttons });

function world(x = START.x, z = START.z) {
  const sim = new Simulation(CITY);
  sim.setPlayer(1, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  let seq = 0;
  const run = (input: Omit<InputCommand, 'seq'>, ticks: number) => {
    for (let i = 0; i < ticks; i++) sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
    return sim.players.get(1)!;
  };
  return { sim, run };
}

describe('the beach slope', () => {
  it('runs from the sand down into the water at a gentle grade, and on down to the shelf without a step', () => {
    expect(beachProfile(0)).toBe(0);
    expect(beachProfile(BEACH_WATERLINE)).toBeCloseTo(WATER_LEVEL, 6);
    expect(beachProfile(4) - beachProfile(5)).toBeCloseTo(BEACH_SLOPE, 6);
    // Never rising, never dropping more than the drop-off's 1:2 in a 10 cm step, out to the bay floor.
    for (let o = 0; o < 60; o += 0.1) {
      const drop = beachProfile(o) - beachProfile(o + 0.1);
      expect(drop).toBeGreaterThanOrEqual(0);
      expect(drop).toBeLessThan(0.051);
    }
  });

  it('is the seabed off the beach, and only there', () => {
    expect(seabedY(CITY.lands, EDGE + 10, -215)).toBeCloseTo(beachProfile(10), 6);
    expect(beachGround(CITY.lands, EDGE + 10, -215)).toBeCloseTo(beachProfile(10), 6);
    // On the sand, and off a seawalled shore, there is no beach to stand on.
    expect(beachGround(CITY.lands, EDGE - 5, -215)).toBeUndefined();
    expect(beachGround(CITY.lands, HARBOR_KEY.west - 10, -215)).toBeUndefined();
  });

  it('has no seawall to vault: the beach is left out of the shores', () => {
    expect(nearestShore(CITY.lands, EDGE - 0.3, -215, 2)).toBeNull();
    // Harbor Key's own seawall still counts.
    expect(nearestShore(CITY.lands, HARBOR_KEY.west + 0.3, -215, 2)).not.toBeNull();
  });
});

describe('wading in from the beach', () => {
  it('walks down the sand into the water, slowing, and swims once it is deep enough, from the same height', () => {
    const { sim, run } = world();
    let p = run(east(), 1);
    let last = { ...p };
    let swamAt: number | null = null;
    let deepStep = Infinity;
    for (let i = 0; i < 600 && swamAt === null; i++) {
      p = run(east(), 1);
      // Smooth all the way: no step in height bigger than the slope over a tick's walk.
      expect(Math.abs(p.y - last.y)).toBeLessThan(0.08);
      if (p.mode === MoveMode.Swim) swamAt = p.x;
      else {
        expect(p.mode ?? 0).toBe(MoveMode.Walk);
        if (WATER_LEVEL - p.y > 1) deepStep = Math.min(deepStep, p.x - last.x);
      }
      last = { ...p };
    }
    expect(swamAt).not.toBeNull();
    // Deep enough to float: the feet where a swimmer's hang.
    expect(seabedY(CITY.lands, p.x, p.z)).toBeLessThan(SWIM_REST_Y);
    expect(swamAt!).toBeGreaterThan(EDGE + BEACH_WATERLINE + 8);
    expect(p.y).toBeCloseTo(SWIM_REST_Y, 5);
    // Wading waist-deep is a good deal slower than running on the sand (4.5 m/s).
    expect(deepStep / TICK_DT).toBeLessThan(3);
    expect(deepStep / TICK_DT).toBeGreaterThan(1.2);
    sim.dispose();
  });

  it('stands up swimming in, and walks back up onto the sand', () => {
    const { sim, run } = world();
    run(east(), 300);
    expect(sim.players.get(1)!.mode).toBe(MoveMode.Swim);
    let p = run(west(), 1);
    let stood = false;
    for (let i = 0; i < 900 && !(p.x < EDGE - 1); i++) {
      p = run(west(), 1);
      if (!p.mode) stood = true;
      // No flicker back into the water once standing.
      if (stood) expect(p.mode ?? 0).toBe(MoveMode.Walk);
    }
    expect(stood).toBe(true);
    expect(p.x).toBeLessThan(EDGE - 1);
    expect(p.y).toBe(0);
    sim.dispose();
  });

  it('jumps on the beach like anywhere else, with no vault', () => {
    const { sim, run } = world(EDGE - 0.6);
    const p = run(east(Buttons.Jump), 1);
    expect(p.mode).toBe(MoveMode.Jump);
    sim.dispose();
  });

  it('is reproduced exactly by the client\'s prediction, across the switch to swimming and back', () => {
    const server = world();
    const client = new Simulation(CITY);
    client.setPlayer(1, { ...server.sim.players.get(1)! });
    const predictor = new Predictor(client, 1);
    let seq = 0;
    const inputs: InputCommand[] = [];
    for (let i = 0; i < 420; i++) {
      const input = { seq: ++seq, ...(i < 260 ? east(i % 50 < 25 ? Buttons.Sprint : 0) : west()) };
      inputs.push(input);
      predictor.apply(input);
      server.sim.applyInput(1, input, TICK_DT);
      if (i % 30 === 29) {
        const before = { ...client.players.get(1)! };
        predictor.reconcile({ ...server.sim.players.get(1)! }, [], input.seq);
        expect(client.players.get(1)).toEqual(before);
      }
    }
    server.sim.dispose();
    client.dispose();
  });
});

describe('vehicles at the beach', () => {
  it('stops a car at the top of the slope and a boat in the shallows, and neither stops a swimmer or a shot', () => {
    const physics = new PhysicsWorld(CITY);
    const car = { halfWidth: 0.9, halfHeight: 0.7, halfLength: 2.2 };
    physics.addBox(1, car, EDGE - 4, -215, Math.PI / 2);
    // yaw π/2 faces -x; drive it east, backwards, to keep the shape simple: the sweep is a translation.
    const hit = physics.sweepBox(1, EDGE - 4, -215, Math.PI / 2, 10, 0);
    expect(hit).not.toBeNull();
    expect(EDGE - 4 + 10 * hit!.fraction).toBeLessThan(EDGE);
    physics.removeBox(1);

    const boat = { halfWidth: 1.4, halfHeight: 0.8, halfLength: 4 };
    physics.addBox(2, boat, EDGE + 60, -215, Math.PI / 2, WATER_LEVEL);
    const run = physics.sweepBox(2, EDGE + 60, -215, Math.PI / 2, -60, 0);
    expect(run).not.toBeNull();
    const stop = EDGE + 60 - 60 * run!.fraction - boat.halfWidth;
    expect(stop).toBeGreaterThan(EDGE + BOAT_SHOAL - 1);
    expect(WATER_LEVEL - seabedY(CITY.lands, stop, -215)).toBeGreaterThan(1.3);
    physics.removeBox(2);

    // A shot along the shallows line and across the top of the slope passes.
    expect(physics.raycast(EDGE + 40, 0.5, -215, -1, 0, 0, 39.9)).toBeNull();
    physics.dispose();
  });
});

describe('beach slabs (the ragdolls\' ground on the slope)', () => {
  it('lie with their tops on the slope', () => {
    const slabs = beachSlabs(CITY.lands);
    expect(slabs).toHaveLength(3);
    for (const s of slabs) {
      // The slab's local +y (its top face's normal) and a point on the top face, rotated into the world.
      const { x: qx, y: qy, z: qz, w: qw } = s.q;
      const rotate = (v: [number, number, number]): [number, number, number] => {
        const [vx, vy, vz] = v;
        const [ix, iy, iz, iw] = [qw * vx + qy * vz - qz * vy, qw * vy + qz * vx - qx * vz, qw * vz + qx * vy - qy * vx, -qx * vx - qy * vy - qz * vz];
        return [ix * qw + iw * -qx + iy * -qz - iz * -qy, iy * qw + iw * -qy + iz * -qx - ix * -qz, iz * qw + iw * -qz + ix * -qy - iy * -qx];
      };
      for (const t of [-0.8, -0.3, 0, 0.4, 0.8]) {
        const local: [number, number, number] = s.hx > s.hz ? [0, s.hy, t * s.hz] : [t * s.hx, s.hy, 0];
        const [dx, dy, dz] = rotate(local);
        const [x, y, z] = [s.x + dx, s.y + dy, s.z + dz];
        expect(y).toBeCloseTo(beachGround(CITY.lands, x, z)!, 2);
      }
    }
  });
});
