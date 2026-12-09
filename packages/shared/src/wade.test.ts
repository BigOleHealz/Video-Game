import { beforeAll, describe, expect, it } from 'vitest';
import { BOAT_SHOAL, initPhysics, PhysicsWorld } from './physics';
import { boatActive, createBoat, hullGrounding, PALOMA, stepBoat, VehicleModel } from './boat';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons, MoveMode } from './movement';
import type { InputCommand } from './input';
import { SWIM_REST_Y } from './swim';
import { BEACH_SLOPE, BEACH_WATERLINE, beachGround, beachProfile, beachSlabs, nearestShore, seabedY, WATER_LEVEL, type ShoreSide } from './water';
import type { Land } from './world/block';
import { CITY, HARBOR_BEACH, HARBOR_KEY } from './world/city';
import { Predictor } from './prediction';
import { carSubmerged, createVehicle, FLOOD_DEPTH, type VehicleState } from './vehicle';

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

function drive(x: number, z: number, yaw: number) {
  const sim = new Simulation(CITY);
  sim.setVehicle({ ...createVehicle(900, x, z, yaw), driver: 1 });
  sim.setPlayer(1, { x, y: 0, z, vx: 0, vz: 0, yaw, vehicle: 900 });
  let seq = 0;
  const car = () => sim.vehicles.get(900)!;
  const run = (throttle: number, ticks: number, each?: (v: VehicleState) => void) => {
    for (let i = 0; i < ticks; i++) {
      sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -throttle, yaw, buttons: 0 }, TICK_DT);
      each?.(car());
    }
    return car();
  };
  return { sim, run, car };
}

/** Facing east (+x): forward is (-sin, -cos). */
const EAST = -Math.PI / 2;

describe('cars at the beach', () => {
  it('drive off the sand down the slope and on into the sea, flood, sink to the seabed, and the driver swims', () => {
    const { sim, run } = drive(EDGE - 3, -215, EAST);
    let furthest = 0;
    let flooded = false;
    let last = 0;
    for (let i = 0; i < 20 * 30 && sim.players.get(1)!.vehicle; i++) {
      const v = run(1, 1);
      furthest = Math.max(furthest, v.x);
      const ground = sim.physics.carGround(v.x, v.z).y;
      // Never in the air: on the slope or the seabed, or afloat over it and sinking.
      expect(v.y).toBeGreaterThanOrEqual(ground - 1e-4);
      expect(v.y).toBeLessThanOrEqual(Math.max(ground, last) + 1e-4);
      if (v.y > ground + 1e-3) expect(v.sinking).toBe(true);
      if (WATER_LEVEL - v.y > FLOOD_DEPTH) flooded = true;
      last = v.y;
    }
    expect(flooded).toBe(true);
    // On past the line where boats run aground.
    expect(furthest).toBeGreaterThan(EDGE + BOAT_SHOAL);
    // Gone under: the driver is out and swimming.
    const p = sim.players.get(1)!;
    expect(p.vehicle).toBe(0);
    expect(p.mode).toBe(MoveMode.Swim);
    const v = sim.vehicles.get(900)!;
    expect(v.driver).toBe(0);
    expect(carSubmerged(v)).toBe(true);
    // Left to itself it settles on the seabed.
    for (let i = 0; i < 10 * 30; i++) sim.stepUnoccupied(TICK_DT);
    expect(v.sinking).toBe(false);
    expect(v.y).toBeCloseTo(sim.physics.carGround(v.x, v.z).y, 4);
    expect(v.y).toBeLessThan(WATER_LEVEL - 2);
    sim.dispose();
  });

  it('back out of the shallows before the water floods the engine', () => {
    const { sim, run } = drive(EDGE - 3, -215, EAST);
    // Easing in at a crawl, then backing out with the wheels in the water.
    let v = run(0.2, 1);
    while (v.y > WATER_LEVEL - 0.3) v = run(0.2, 1);
    v = run(-1, 8 * 30);
    expect(v.x).toBeLessThan(EDGE);
    expect(v.y).toBe(0);
    sim.dispose();
  });

  it('roll on down the slope in neutral, and hold on the brakes', () => {
    const { sim, run } = drive(EDGE - 3, -215, EAST);
    let v = run(1, 1);
    while (v.x < EDGE + 3) v = run(1, 1);
    // Off the pedal: the slope keeps it rolling, into the water.
    const x = v.x;
    v = run(0, 3 * 30);
    expect(v.x).toBeGreaterThan(x + 1);
    sim.dispose();
  });

  it('pull away slower on sand than on the street', () => {
    const sand = drive(EDGE - 6, -215, EAST);
    const street = drive(0, -40, 0);
    expect(sand.run(1, 30).speed).toBeLessThan(street.run(1, 30).speed * 0.75);
    sand.sim.dispose();
    street.sim.dispose();
  });

  it('are reproduced exactly by the client\'s prediction, down into the water and back', () => {
    const server = drive(EDGE - 3, -215, EAST);
    const client = new Simulation(CITY);
    client.setVehicle({ ...server.car() });
    client.setPlayer(1, { ...server.sim.players.get(1)! });
    const predictor = new Predictor(client, 1);
    for (let i = 0; i < 300; i++) {
      const input = { seq: i + 1, moveX: i % 40 < 20 ? 0.3 : 0, moveZ: i < 120 ? -0.6 : 0.8, yaw: EAST, buttons: 0 };
      predictor.apply(input);
      server.sim.applyInput(1, input, TICK_DT);
      if (i % 30 === 29) {
        const before = { ...client.vehicles.get(900)! };
        predictor.reconcile({ ...server.sim.players.get(1)! }, [{ ...server.car() }], input.seq);
        expect(client.vehicles.get(900)).toEqual(before);
      }
    }
    server.sim.dispose();
    client.dispose();
  });
});

describe('boats at the beach', () => {
  const run = (model: number, x: number, ticks: number, throttle: number, physics: PhysicsWorld, boat = createBoat(2, x, -215, Math.PI / 2, model)) => {
    // Heading west (yaw pi/2 faces -X), at the beach on Harbor Key's east side.
    for (let i = 0; i < ticks; i++) stepBoat(boat, { throttle, steer: 0 }, TICK_DT, physics);
    return boat;
  };

  it('drive up onto the sand flat out, and stay there aground', () => {
    const physics = new PhysicsWorld(CITY);
    const ski = run(VehicleModel.JetSki, EDGE + 80, 30 * 8, 1, physics);
    // Past where the old invisible shallows line stood, out of the water and up the slope.
    expect(ski.x).toBeLessThan(EDGE + BEACH_WATERLINE);
    expect(ski.y).toBeGreaterThan(WATER_LEVEL + 0.3);
    expect(ski.speed).toBe(0);
    // Not flung far inland: the sand stops her within a few hull lengths of the waterline.
    expect(ski.x).toBeGreaterThan(EDGE - 40);
    // High and dry: the drive has no bite, so full astern doesn't move her.
    const x = ski.x;
    run(VehicleModel.JetSki, 0, 30 * 3, -1, physics, ski);
    expect(Math.abs(ski.x - x)).toBeLessThan(0.05);
    physics.dispose();
  });

  it('nosed gently into the shallows, can back off again', () => {
    const physics = new PhysicsWorld(CITY);
    const boat = run(VehicleModel.Paloma, EDGE + 40, 30 * 30, 0.25, physics);
    expect(boat.y).toBeGreaterThan(WATER_LEVEL);
    expect(boat.speed).toBe(0);
    run(VehicleModel.Paloma, 0, 30 * 10, -1, physics, boat);
    expect(boat.y).toBe(WATER_LEVEL);
    expect(boat.x).toBeGreaterThan(EDGE + 30);
    physics.dispose();
  });

  it('rest once aground: an empty beached hull needs no more stepping', () => {
    const physics = new PhysicsWorld(CITY);
    const ski = run(VehicleModel.JetSki, EDGE + 80, 30 * 8, 1, physics);
    run(VehicleModel.JetSki, 0, 30, 0, physics, ski);
    expect(boatActive(ski)).toBe(false);
    physics.dispose();
  });

  it('stays afloat in open water', () => {
    const physics = new PhysicsWorld(CITY);
    const g = hullGrounding(CITY.lands, PALOMA, EDGE + 80, -215, Math.PI / 2);
    expect(g).toEqual({ y: WATER_LEVEL, pitch: 0, aground: 0 });
    physics.dispose();
  });
});

describe('beach slabs (the ragdolls\' ground on the slope)', () => {
  it('lie with their tops on the slope', () => {
    const slabs = beachSlabs(CITY.lands);
    // Harbor Key beach's three open sides. (The Strip's beach lies on North Point's isle, whose own heightfield is the
    // slope down to the sea there: no slab.)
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

describe('nearestShore', () => {
  /** The scan over every land that nearestShore narrows to its grid cell's short list. */
  function everyLand(lands: readonly Land[], x: number, z: number, reach: number): ShoreSide | null {
    let best: ShoreSide | null = null;
    for (const land of lands) {
      if (land.kind === 'sand' || land.kind === 'isle') continue;
      if (x < land.west - reach || x > land.east + reach || z < land.north - reach || z > land.south + reach) continue;
      const distances = [land.north - z, z - land.south, land.west - x, x - land.east];
      for (let side = 0; side < 4; side++) {
        const distance = distances[side]!;
        if (Math.abs(distance) > reach) continue;
        if (!(side < 2 ? x >= land.west && x <= land.east : z >= land.north && z <= land.south)) continue;
        const ex = side === 2 ? land.west - 0.01 : side === 3 ? land.east + 0.01 : x;
        const ez = side === 0 ? land.north - 0.01 : side === 1 ? land.south + 0.01 : z;
        if (lands.some((o) => o !== land && ex >= o.west && ex <= o.east && ez >= o.north && ez <= o.south)) continue;
        const n = [{ nx: 0, nz: -1 }, { nx: 0, nz: 1 }, { nx: -1, nz: 0 }, { nx: 1, nz: 0 }][side]!;
        if (!best || Math.abs(distance) < Math.abs(best.distance)) best = { land, side, ...n, distance };
      }
    }
    return best;
  }

  it('finds the same shore as a scan over every land, all along every seawall', () => {
    let found = 0;
    for (const land of CITY.lands) {
      for (let i = 0; i <= 40; i++) {
        const f = i / 40;
        const along = [
          [land.west + (land.east - land.west) * f, land.north],
          [land.west + (land.east - land.west) * f, land.south],
          [land.west, land.north + (land.south - land.north) * f],
          [land.east, land.north + (land.south - land.north) * f],
        ];
        for (const [x, z] of along) {
          for (const off of [-2.9, -0.4, 0, 0.7, 2.9]) {
            for (const reach of [1.2, 3]) {
              const got = nearestShore(CITY.lands, x! + off, z! - off, reach);
              const want = everyLand(CITY.lands, x! + off, z! - off, reach);
              expect(got && { land: got.land.name, side: got.side, distance: got.distance }).toEqual(want && { land: want.land.name, side: want.side, distance: want.distance });
              if (got) found++;
            }
          }
        }
      }
    }
    expect(found).toBeGreaterThan(1000);
  });
});
