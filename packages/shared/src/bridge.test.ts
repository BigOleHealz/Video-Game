import { beforeAll, describe, expect, it } from 'vitest';
import { bentPositions, BRIDGE_PARAPET, BRIDGE_RISE, DECK_DEPTH, LEAF_LENGTH, LEAF_OPEN, bridgeSurface, bridgesOf, clearanceAt, deckAt, overBridge, rampGrade } from './bridge';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons } from './movement';
import { Predictor } from './prediction';
import { createVehicle } from './vehicle';
import { createBoat, JET_SKI, PALOMA, RIB, SPEEDBOAT, VehicleModel } from './boat';
import { startSwimming } from './swim';
import { WATER_LEVEL } from './water';
import { MoveMode } from './movement';
import type { SimPlayer } from './sim';
import { CITY } from './world/city';

const bridges = bridgesOf(CITY.lands);
const causeway = bridges.find((b) => b.name === 'Causeway')!;

describe('bridges', () => {
  it('finds the causeway and the Lantern Bridge', () => {
    expect(bridges.map((b) => b.name).sort()).toEqual(['Causeway', 'Lantern Bridge']);
  });

  it('climbs smoothly from street level to the crest and down again, no steeper than about 8.5%', () => {
    for (const b of bridges) {
      expect(rampGrade(b)).toBeLessThan(0.086);
      let last = deckAt(b, b.south)!;
      expect(last.h).toBe(0);
      expect(deckAt(b, b.north)!.h).toBe(0);
      for (let z = b.south - 0.25; z >= b.north; z -= 0.25) {
        const d = deckAt(b, z)!;
        // Continuous height and grade: no step and no kink anywhere along the closed deck.
        expect(Math.abs(d.h - last.h)).toBeLessThan(0.25 * rampGrade(b) + 1e-9);
        expect(Math.abs(d.grade - last.grade)).toBeLessThan(0.02);
        // The grade is the height's slope going north (-z).
        expect(d.grade).toBeCloseTo((d.h - last.h) / 0.25, 1);
        last = d;
      }
      expect(deckAt(b, (b.south + b.north) / 2)!.h).toBe(BRIDGE_RISE);
    }
  });

  it('lets the small boats under the closed deck mid-channel, but not the cruiser', () => {
    const mid = (causeway.south + causeway.north) / 2;
    const air = clearanceAt(bridges, causeway.x, mid);
    expect(air).toBeCloseTo(BRIDGE_RISE - DECK_DEPTH + 0.9, 5);
    for (const s of [JET_SKI, SPEEDBOAT, RIB]) expect(s.airDraft).toBeLessThan(air);
    expect(PALOMA.airDraft).toBeGreaterThan(air);
    // Off the bridge there's nothing overhead.
    expect(clearanceAt(bridges, causeway.x + 30, mid)).toBe(Infinity);
  });

  it('raises the leaves into two ramps that part at mid-span, clearing the cruiser in the middle of the channel', () => {
    const b = causeway;
    const mid = (b.south + b.north) / 2;
    const tip = BRIDGE_RISE + LEAF_LENGTH * Math.sin(LEAF_OPEN);
    // Just short of the gap on the south leaf: nearly the tip's height, climbing north.
    const south = deckAt(b, b.openSouth - LEAF_LENGTH * Math.cos(LEAF_OPEN) + 0.01, LEAF_OPEN)!;
    expect(south.h).toBeCloseTo(tip, 1);
    expect(south.grade).toBeCloseTo(Math.tan(LEAF_OPEN), 5);
    // The gap: nothing under a car, and nothing over a boat.
    expect(deckAt(b, mid, LEAF_OPEN)).toBeNull();
    expect(bridgeSurface(bridges, b.x, mid, bridges.map((x) => (x === b ? LEAF_OPEN : 0)))).toBeNull();
    // The gap is about a metre: a car at speed clears it.
    const gap = 2 * LEAF_LENGTH * (1 - Math.cos(LEAF_OPEN));
    expect(gap).toBeGreaterThan(0.9);
    expect(gap).toBeLessThan(1.3);
    // The cruiser fits under the raised leaves across its beam either side of the middle.
    const angles = bridges.map((x) => (x === b ? LEAF_OPEN : 0));
    for (const off of [-PALOMA.halfWidth, PALOMA.halfWidth]) expect(clearanceAt(bridges, b.x, mid + off, angles)).toBeGreaterThan(PALOMA.airDraft);
  });
});

describe('walking, driving and shooting on the raised decks', () => {
  beforeAll(() => initPhysics());
  const crest = (causeway.openSouth + causeway.openNorth) / 2;

  it('carries a walker up the ramp and over the crest on the deck', () => {
    const sim = new Simulation(CITY);
    sim.setPlayer(1, { x: 3, y: 0, z: -50, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    let top = 0;
    for (let i = 1; i < 30 * 20; i++) {
      sim.applyInput(1, { seq: i, moveX: 0, moveZ: -1, yaw: 0, buttons: Buttons.Sprint }, TICK_DT);
      const p = sim.players.get(1)!;
      if (overBridge(causeway, p.x, p.z)) expect(p.y).toBeCloseTo(deckAt(causeway, p.z)!.h, 4);
      top = Math.max(top, p.y);
    }
    expect(top).toBeCloseTo(BRIDGE_RISE, 4);
    expect(sim.players.get(1)!.z).toBeLessThan(causeway.north);
    sim.dispose();
  });

  it('drives a car over it on the deck, and the client predicts it exactly', () => {
    const server = new Simulation(CITY);
    server.setVehicle({ ...createVehicle(900, 3, -45, 0), driver: 1 });
    server.setPlayer(1, { x: 3, y: 0, z: -45, vx: 0, vz: 0, yaw: 0, vehicle: 900 });
    const client = new Simulation(CITY);
    client.setVehicle({ ...server.vehicles.get(900)! });
    client.setPlayer(1, { ...server.players.get(1)! });
    const predictor = new Predictor(client, 1);
    let top = 0;
    for (let i = 0; i < 30 * 8; i++) {
      const input = { seq: i + 1, moveX: 0, moveZ: -0.7, yaw: 0, buttons: 0 };
      predictor.apply(input);
      server.applyInput(1, input, TICK_DT);
      const v = server.vehicles.get(900)!;
      if (overBridge(causeway, v.x, v.z)) expect(v.y).toBeCloseTo(deckAt(causeway, v.z)!.h, 4);
      top = Math.max(top, v.y);
      if (i % 30 === 29) {
        const before = { ...client.vehicles.get(900)! };
        predictor.reconcile({ ...server.players.get(1)! }, [{ ...v }], input.seq);
        expect(client.vehicles.get(900)).toEqual(before);
      }
    }
    expect(top).toBeCloseTo(BRIDGE_RISE, 4);
    server.dispose();
    client.dispose();
  });

  it('stops a walker at a car parked on the crest, and shots at the deck and the parapets', () => {
    const sim = new Simulation(CITY);
    sim.setVehicle(createVehicle(900, 3, crest - 6, Math.PI / 2));
    expect(sim.vehicles.get(900)!.y).toBeCloseTo(BRIDGE_RISE, 4);
    sim.setPlayer(1, { x: 3, y: BRIDGE_RISE, z: crest, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    for (let i = 1; i < 60; i++) sim.applyInput(1, { seq: i, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }, TICK_DT);
    expect(sim.players.get(1)!.z).toBeGreaterThan(crest - 6 + 0.9);
    // Straight down onto the crest from above: the road, not the water.
    const down = sim.physics.raycast(3, 10, crest + 0.3, 0, -1, 0, 20)!;
    expect(10 - down.t).toBeCloseTo(BRIDGE_RISE, 1);
    // Level across the deck at chest height: the parapet stops it.
    const across = sim.physics.raycast(0, BRIDGE_RISE + 0.8, crest + 0.3, 1, 0, 0, 30)!;
    expect(across.t).toBeCloseTo(causeway.width / 2 - BRIDGE_PARAPET, 1);
    sim.dispose();
  });
});

describe('the bay under the raised decks', () => {
  beforeAll(() => initPhysics());
  const mid = (causeway.openSouth + causeway.openNorth) / 2;

  it('lets a swimmer swim under the causeway between its bents, and holds them at its columns', () => {
    const sim = new Simulation(CITY);
    const p: SimPlayer = { x: 20, y: 0, z: -78, vx: 0, vz: 0, yaw: Math.PI / 2, vehicle: 0 };
    startSwimming(p, 20, -78);
    sim.setPlayer(1, p);
    for (let i = 1; i < 30 * 25; i++) sim.applyInput(1, { seq: i, moveX: -1, moveZ: 0, yaw: 0, buttons: 0 }, TICK_DT);
    const q = sim.players.get(1)!;
    expect(q.mode).toBe(MoveMode.Swim);
    expect(q.x).toBeLessThan(-12);
    // Along a bent's line, its columns stand in the way.
    const bent = bentPositions(causeway)[0]!;
    const r: SimPlayer = { x: 20, y: 0, z: bent, vx: 0, vz: 0, yaw: Math.PI / 2, vehicle: 0 };
    startSwimming(r, 20, bent);
    sim.setPlayer(2, r);
    for (let i = 1; i < 30 * 15; i++) sim.applyInput(2, { seq: i, moveX: -1, moveZ: 0, yaw: 0, buttons: 0 }, TICK_DT);
    expect(sim.players.get(2)!.x).toBeGreaterThan(causeway.x + causeway.columnOffset);
    sim.dispose();
  });

  it('takes the small boats under the crest, and stops the cruiser short of it', () => {
    const run = (model: number) => {
      const sim = new Simulation(CITY);
      sim.setVehicle({ ...createBoat(900, 40, mid, Math.PI / 2, model), driver: 1 });
      sim.setPlayer(1, { x: 40, y: WATER_LEVEL, z: mid, vx: 0, vz: 0, yaw: Math.PI / 2, vehicle: 900 });
      let crashed = 0;
      sim.onCrash = (_v, speed) => { crashed = Math.max(crashed, speed); };
      for (let i = 1; i < 30 * 12; i++) sim.applyInput(1, { seq: i, moveX: 0, moveZ: -0.5, yaw: 0, buttons: 0 }, TICK_DT);
      const v = sim.vehicles.get(900)!;
      sim.dispose();
      return { x: v.x, crashed };
    };
    for (const model of [VehicleModel.JetSki, VehicleModel.Speedboat, VehicleModel.Rib]) expect(run(model).x).toBeLessThan(-20);
    const cruiser = run(VehicleModel.Paloma);
    expect(cruiser.x).toBeGreaterThan(causeway.x + causeway.width / 2);
    expect(cruiser.crashed).toBeGreaterThan(0);
  });
});
