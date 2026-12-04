import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons, MoveMode } from './movement';
import type { InputCommand } from './input';
import { BREATH, TANK_AIR, TANK_DEEP, TANK_DEEP_RATE, TANK_REFILL, FIN_BOOST, CLIMB_TICKS, PUSH_TICKS, SWIM_DRAFT, SWIM_REST_Y, SWIM_SPEED, VAULT_TICKS, startSwimming, swimDepth } from './swim';
import { SEAWALL_THICKNESS, seabedY, WATER_LEVEL } from './water';
import { CITY } from './world/city';
import { CITY_WITH_BASE, MILITARY_ISLAND } from './world/military';
import { MAINLAND_LAND } from './world/mainland';
import { Predictor } from './prediction';
import { decode, encode, MessageType } from './net/codec';

beforeAll(() => initPhysics());

const EAST = MAINLAND_LAND.east;
// yaw 0: moveX +1 is east, moveZ -1 is north.
const east = (buttons = 0): Omit<InputCommand, 'seq'> => ({ moveX: 1, moveZ: 0, yaw: 0, buttons });
const west = (buttons = 0): Omit<InputCommand, 'seq'> => ({ moveX: -1, moveZ: 0, yaw: 0, buttons });
const still = (buttons = 0): Omit<InputCommand, 'seq'> => ({ moveX: 0, moveZ: 0, yaw: 0, buttons });

function world(x = EAST - 3, z = 20) {
  const sim = new Simulation(CITY);
  sim.setPlayer(1, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  let seq = 0;
  const run = (input: Omit<InputCommand, 'seq'>, ticks: number) => {
    for (let i = 0; i < ticks; i++) sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
    return sim.players.get(1)!;
  };
  return { sim, run };
}

/** Walks east off the mainland's promenade and into the water. */
function intoWater() {
  const w = world();
  w.run(east(), 30 + PUSH_TICKS + VAULT_TICKS + 2);
  return w;
}

describe('getting into the water', () => {
  it('stops a walker at the seawall, then vaults it after a short push', () => {
    const { sim, run } = world();
    // Up to the wall: stopped, still on foot.
    let p = run(east(), 25);
    expect(p.mode ?? 0).toBe(MoveMode.Walk);
    expect(p.x).toBeLessThan(EAST);
    p = run(east(), PUSH_TICKS + 6);
    expect(p.mode).toBe(MoveMode.Vault);
    // Up over the parapet on the way.
    let highest = p.y;
    for (let i = 0; i < VAULT_TICKS; i++) highest = Math.max(highest, run(east(), 1).y);
    p = sim.players.get(1)!;
    expect(highest).toBeGreaterThan(0.6);
    expect(p.mode).toBe(MoveMode.Swim);
    expect(p.y).toBeCloseTo(SWIM_REST_Y, 5);
    expect(p.x).toBeGreaterThan(EAST + SEAWALL_THICKNESS + 0.3);
    sim.dispose();
  });

  it('never vaults someone walking along the promenade', () => {
    const { sim, run } = world(EAST - 0.4, 20);
    // North along the wall, hugging it, for 4 s.
    const p = run({ moveX: 0.3, moveZ: -1, yaw: 0, buttons: 0 }, 120);
    expect(p.mode ?? 0).toBe(MoveMode.Walk);
    expect(p.x).toBeLessThan(EAST);
    sim.dispose();
  });

  it('vaults straight away on Space', () => {
    const { sim, run } = world();
    run(east(), 25);
    const p = run(east(Buttons.Rise), 1);
    expect(p.mode).toBe(MoveMode.Vault);
    sim.dispose();
  });
});

describe('swimming', () => {
  it('swims at swimming pace, not walking pace', () => {
    const { sim, run } = intoWater();
    const x0 = sim.players.get(1)!.x;
    const p = run(east(), 90);
    expect((p.x - x0) / 3).toBeGreaterThan(SWIM_SPEED * 0.75);
    expect((p.x - x0) / 3).toBeLessThan(SWIM_SPEED * 1.05);
    expect(p.y).toBeCloseTo(SWIM_REST_Y, 5);
    sim.dispose();
  });

  it('swims faster in fins, which come with the scuba set', () => {
    const a = intoWater();
    const a0 = a.sim.players.get(1)!.x;
    const bare = a.run(east(), 90).x - a0;
    const b = intoWater();
    b.sim.players.get(1)!.scuba = true;
    const x0 = b.sim.players.get(1)!.x;
    const finned = b.run(east(), 90).x - x0;
    expect(finned / bare).toBeGreaterThan(FIN_BOOST * 0.95);
    expect(finned / bare).toBeLessThan(FIN_BOOST * 1.05);
    a.sim.dispose();
    b.sim.dispose();
  });

  it('Shift (Sprint with Dive) descends instead of sprint-swimming, and Sprint alone still sprints', () => {
    const a = intoWater();
    const x0 = a.sim.players.get(1)!.x;
    const sprint = a.run(east(Buttons.Sprint), 60);
    const sprinted = sprint.x - x0;
    expect(sprinted / 2).toBeGreaterThan(SWIM_SPEED * 1.1);
    a.sim.dispose();
    const b = intoWater();
    const y0 = b.sim.players.get(1)!.x;
    const dived = b.run(east(Buttons.Sprint | Buttons.Dive), 60);
    expect(swimDepth(dived)).toBeGreaterThan(1.5);
    expect((dived.x - y0) / 2).toBeLessThan(SWIM_SPEED * 1.1);
    b.sim.dispose();
  });

  it('dives on C, holds the depth it is left at, and rises on Space', () => {
    const { sim, run } = intoWater();
    run(east(), 60);
    let p = run(still(Buttons.Dive), 30);
    const depth = swimDepth(p);
    expect(depth).toBeGreaterThan(1.5);
    p = run(still(), 30);
    expect(swimDepth(p)).toBeCloseTo(depth, 5);
    expect(p.air).toBeLessThan(BREATH);
    p = run(still(Buttons.Rise), 60);
    expect(swimDepth(p)).toBe(0);
    sim.dispose();
  });

  it('swims along the view pitch under water: forward while looking down dives, looking up rises', () => {
    const { sim, run } = intoWater();
    run(east(), 240);
    run(still(Buttons.Dive), 10);
    const forward = (pitch: number): Omit<InputCommand, 'seq'> => ({ moveX: 0, moveZ: -1, yaw: 0, pitch, buttons: 0 });
    const level = swimDepth(run(still(), 1));
    // Straight ahead and level: depth holds.
    expect(swimDepth(run(forward(0), 30))).toBeCloseTo(level, 5);
    // Looking down 45 degrees: sinks about as fast as it travels north, and faster than C alone ever dived it before (1.8 m/s).
    const z0 = sim.players.get(1)!.z;
    const down = run(forward(-Math.PI / 4), 30);
    expect(swimDepth(down) - level).toBeGreaterThan(1.8 * 0.7);
    expect(z0 - down.z).toBeGreaterThan(1);
    // Looking up: rises, and stops at the surface.
    const up = run(forward(1), 150);
    expect(swimDepth(up)).toBe(0);
    sim.dispose();
  });

  it('keeps the stroke flat at the surface whatever the pitch', () => {
    const { sim, run } = intoWater();
    const p = run({ moveX: 0, moveZ: -1, yaw: 0, pitch: -1, buttons: 0 }, 60);
    expect(swimDepth(p)).toBe(0);
    sim.dispose();
  });

  it('stops above the seabed', () => {
    const { sim, run } = intoWater();
    const p = run(still(Buttons.Dive), 300);
    const floor = seabedY(CITY.lands, p.x, p.z);
    expect(p.y + SWIM_DRAFT).toBeGreaterThan(floor);
    expect(p.y + SWIM_DRAFT).toBeLessThan(floor + 0.5);
    // The shelf by the seawall is shallow: a couple of metres down.
    expect(floor).toBeGreaterThan(WATER_LEVEL - 3.5);
    sim.dispose();
  });

  it('on scuba breathes from the tank: far longer than a breath, and the tank runs down a second a second', () => {
    const { sim, run } = intoWater();
    run(east(), 150);
    sim.players.get(1)!.scuba = true;
    const ticks = Math.round(BREATH * 3 * 30);
    const p = run(still(Buttons.Dive), ticks);
    expect(p.surfacing).toBeUndefined();
    expect(p.air).toBeUndefined();
    expect(swimDepth(p)).toBeGreaterThan(1);
    // The first tick or so is the duck under; from there every tick is a thirtieth of a second of air.
    expect(p.tankAir).toBeGreaterThan(TANK_AIR - ticks / 30 - 0.01);
    expect(p.tankAir).toBeLessThan(TANK_AIR - ticks / 30 + 0.5);
    sim.dispose();
  });

  it('an empty tank puts the diver back on their own breath, then carries them up; nobody drowns', () => {
    const { sim, run } = intoWater();
    run(east(), 150);
    const me = sim.players.get(1)!;
    me.scuba = true;
    run(still(Buttons.Dive), 60);
    me.tankAir = 1;
    let p = run(still(Buttons.Dive), 45);
    expect(p.tankAir).toBe(0);
    expect(p.air).toBeLessThan(BREATH);
    expect(p.surfacing).toBeUndefined();
    p = run(still(Buttons.Dive), Math.round((BREATH + 1) * 30));
    expect(p.surfacing).toBe(true);
    p = run(still(), 300);
    expect(swimDepth(p)).toBe(0);
    expect(p.surfacing).toBeUndefined();
    sim.dispose();
  });

  it('fills the tank at the surface, on land and aboard, ten times as fast as it empties', () => {
    const { sim, run } = intoWater();
    run(east(), 150);
    const me = sim.players.get(1)!;
    me.scuba = true;
    me.tankAir = 100;
    let p = run(still(), 30);
    expect(swimDepth(p)).toBe(0);
    expect(p.tankAir).toBeCloseTo(100 + TANK_REFILL, 5);
    p = run(still(), Math.round(((TANK_AIR - 100) / TANK_REFILL) * 30));
    expect(p.tankAir).toBeUndefined();
    sim.dispose();

    const land = world(0, 0);
    land.sim.players.get(1)!.tankAir = 100;
    expect(land.run(still(), 30).tankAir).toBeCloseTo(100 + TANK_REFILL, 5);
    land.sim.dispose();
  });

  it('keeps the tank on its grid: a tick of drain or refill is a whole number of sixtieths', () => {
    for (const rate of [1, TANK_DEEP_RATE, TANK_REFILL]) expect(Number.isInteger(Math.round(rate * TICK_DT * 60 * 1e6) / 1e6)).toBe(true);
    expect(TANK_AIR * 60).toBeLessThan(0xffff);
    expect(TANK_DEEP).toBeGreaterThan(0);
  });

  it('drops the tank level when a state without it overwrites the player (a snapshot of a full tank)', () => {
    const sim = new Simulation(CITY);
    sim.setPlayer(1, { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0, tankAir: 12 });
    expect(sim.players.get(1)!.tankAir).toBe(12);
    sim.setPlayer(1, { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    expect(sim.players.get(1)!.tankAir).toBeUndefined();
    sim.dispose();
  });

  it('runs out of breath under water and is carried up, and can dive again once it is back', () => {
    const { sim, run } = intoWater();
    run(east(), 150); // well out, over deep water
    let p = run(still(Buttons.Dive), Math.round((BREATH + 1) * 30));
    expect(p.surfacing).toBe(true);
    // Still holding C: up anyway, until there's a breath to dive on.
    let shallowest = Infinity;
    for (let i = 0; i < 100; i++) shallowest = Math.min(shallowest, swimDepth(run(still(Buttons.Dive), 1)));
    expect(shallowest).toBe(0);
    p = run(still(Buttons.Rise), 150);
    expect(swimDepth(p)).toBe(0);
    // Breath comes back five times as fast at the surface; then C dives again.
    p = run(still(), 30);
    expect(p.surfacing).toBeUndefined();
    p = run(still(Buttons.Dive), 15);
    expect(swimDepth(p)).toBeGreaterThan(0.5);
    sim.dispose();
  });

  it('can\'t swim through a seawall, even under water', () => {
    const { sim, run } = intoWater();
    run(still(Buttons.Dive), 40);
    const p = run(west(Buttons.Dive), 120);
    expect(p.x).toBeGreaterThan(EAST + SEAWALL_THICKNESS);
    expect(p.mode).toBe(MoveMode.Swim);
    sim.dispose();
  });

  it('climbs out onto the promenade after a short push at the surface', () => {
    const { sim, run } = intoWater();
    run(east(), 30);
    let p = run(west(), 60 + PUSH_TICKS);
    expect(p.mode).toBe(MoveMode.Climb);
    p = run(west(), CLIMB_TICKS);
    expect(p.mode).toBeUndefined();
    expect(p.y).toBe(0);
    expect(p.x).toBeLessThan(EAST - 0.3);
    // And walks on from there.
    const x = p.x;
    p = run(west(), 30);
    expect(p.x).toBeLessThan(x - 2);
    sim.dispose();
  });

  it('swims up the wall from under water, then climbs out', () => {
    const { sim, run } = intoWater();
    run(still(Buttons.Dive), 30);
    expect(swimDepth(sim.players.get(1)!)).toBeGreaterThan(1);
    let p = run(west(), 60);
    expect(swimDepth(p)).toBeLessThan(0.5);
    p = run(west(), PUSH_TICKS + CLIMB_TICKS + 10);
    expect(p.mode).toBeUndefined();
    expect(p.x).toBeLessThan(EAST - 0.3);
    sim.dispose();
  });

  it('climbs out of the bay beside the military base from under water and on a slant', () => {
    const sim = new Simulation(CITY_WITH_BASE);
    const x = MILITARY_ISLAND.east + 3;
    sim.setPlayer(1, { x, y: 0, z: -250, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    const p = sim.players.get(1)!;
    startSwimming(p, x, -250);
    let seq = 0;
    const go = (input: Omit<InputCommand, 'seq'>, ticks: number) => {
      for (let i = 0; i < ticks; i++) sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
    };
    go(still(Buttons.Dive), 40);
    // Pressing in at about 55 degrees off square, from the depths.
    go({ moveX: -0.57, moveZ: 0.82, yaw: 0, buttons: 0 }, 200);
    expect(p.mode ?? 0).not.toBe(MoveMode.Swim);
    expect(p.x).toBeLessThan(MILITARY_ISLAND.east);
    sim.dispose();
  });

  it('is reproduced exactly by a second simulation (the client\'s prediction)', () => {
    const a = world();
    const b = world();
    const script: [Omit<InputCommand, 'seq'>, number][] = [[east(), 60], [east(Buttons.Sprint), 40], [still(Buttons.Dive), 25], [{ moveX: 0.5, moveZ: -1, yaw: 0.4, buttons: 0 }, 50], [west(Buttons.Rise), 200]];
    for (const [input, ticks] of script) {
      a.run(input, ticks);
      b.run(input, ticks);
      expect(b.sim.players.get(1)).toEqual(a.sim.players.get(1));
    }
    a.sim.dispose();
    b.sim.dispose();
  });

  it('reconciles a swimmer from a snapshot with no correction', () => {
    const server = intoWater();
    const client = new Simulation(CITY);
    client.setPlayer(1, { ...server.sim.players.get(1)! });
    const predictor = new Predictor(client, 1);
    let seq = 1000;
    const inputs: InputCommand[] = [];
    for (let i = 0; i < 40; i++) {
      const input = { seq: ++seq, ...(i < 20 ? still(Buttons.Dive) : east()) };
      inputs.push(input);
      predictor.apply(input);
    }
    // The server has applied the first 25.
    for (const input of inputs.slice(0, 25)) server.sim.applyInput(1, input, TICK_DT);
    const before = { ...client.players.get(1)! };
    predictor.reconcile({ ...server.sim.players.get(1)! }, [], inputs[24]!.seq);
    expect(client.players.get(1)).toEqual(before);
    server.sim.dispose();
    client.dispose();
  });

  it('predicts the tank through a snapshot as it crosses the wire: the gauge never snaps, even as it runs dry', () => {
    const server = intoWater();
    server.run(east(), 150);
    Object.assign(server.sim.players.get(1)!, { scuba: true, tankAir: 0.5 });
    const client = new Simulation(CITY);
    client.setPlayer(1, { ...server.sim.players.get(1)! });
    const predictor = new Predictor(client, 1);
    let seq = 1000;
    const inputs: InputCommand[] = [];
    for (let i = 0; i < 60; i++) {
      const input = { seq: ++seq, ...still(Buttons.Dive) };
      inputs.push(input);
      predictor.apply(input);
    }
    for (const input of inputs.slice(0, 35)) server.sim.applyInput(1, input, TICK_DT);
    const before = { ...client.players.get(1)! };
    expect(before.tankAir).toBe(0);
    expect(before.air).toBeLessThan(BREATH);
    // What the client gets is the server's state after the codec.
    const sent = server.sim.players.get(1)!;
    const wire = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [{ id: 1, x: sent.x, y: sent.y, z: sent.z, vx: sent.vx, vz: sent.vz, yaw: sent.yaw, vehicle: 0, health: 100, weapon: 0, ammo: 0, reloading: false, down: false, mode: sent.mode!, scuba: true, ...(sent.air !== undefined ? { air: sent.air } : {}), ...(sent.tankAir !== undefined ? { tankAir: sent.tankAir } : {}) }], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    if (wire.type !== MessageType.Snapshot) throw new Error('wrong type');
    const got = wire.players[0]!;
    expect(got.tankAir).toBe(sent.tankAir);
    predictor.reconcile({ ...sent }, [], inputs[34]!.seq);
    expect(client.players.get(1)).toEqual(before);
    server.sim.dispose();
    client.dispose();
  });

  it('drops the scuba flag when a state without it overwrites the player (a snapshot of someone out of the water)', () => {
    const { sim } = world();
    sim.setPlayer(1, { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0, scuba: true });
    expect(sim.players.get(1)!.scuba).toBe(true);
    sim.setPlayer(1, { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    expect(sim.players.get(1)!.scuba).toBeUndefined();
    sim.dispose();
  });
});
