import { beforeAll, describe, expect, it } from 'vitest';
import { bentPositions, BRIDGE_PARAPET, BRIDGE_RISE, DECK_DEPTH, LEAF_LENGTH, LEAF_OPEN, LeafPhase, leafAngle, MIN_CLOSED_TICKS, PHASE_TICKS, bridgeSurface, bridgesOf, clearanceAt, deckAt, overBridge, rampGrade, stepBridge, tallBoatAt, barred, gateLines } from './bridge';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons } from './movement';
import { Predictor } from './prediction';
import { carSpec, createVehicle, CRASH_DAMAGE_SPEED, type VehicleState } from './vehicle';
import { offWheels } from './tumble';
import { createBoat, JET_SKI, PALOMA, RIB, SPEEDBOAT, VehicleModel } from './boat';
import { startSwimming } from './swim';
import { WATER_LEVEL } from './water';
import { MoveMode } from './movement';
import type { SimPlayer } from './sim';
import { CITY } from './world/city';

const bridges = bridgesOf(CITY.lands);
const causeway = bridges.find((b) => b.name === 'Causeway')!;

describe('bridges', () => {
  it('finds the causeway, the Lantern Bridge and the airport drawbridge', () => {
    expect(bridges.map((b) => b.name).sort()).toEqual(['Airport bridge', 'Causeway', 'Lantern Bridge']);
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

describe('the drawbridge', () => {
  beforeAll(() => initPhysics());
  const mid = (causeway.openSouth + causeway.openNorth) / 2;
  const T = 30;

  it('runs its cycle on the schedule, opens early for a tall boat, and holds open while she is in the opening', () => {
    const s = { phase: LeafPhase.Closed as LeafPhase, since: 0 };
    const seen: [LeafPhase, number][] = [];
    for (let tick = 1; tick < PHASE_TICKS[LeafPhase.Closed] + 60 * T; tick++) {
      const was = s.phase;
      stepBridge(s, tick, false);
      if (s.phase !== was) seen.push([s.phase, tick]);
      if (s.phase === LeafPhase.Raising || s.phase === LeafPhase.Lowering) expect(leafAngle(s, tick)).toBeLessThanOrEqual(LEAF_OPEN);
      if (s.phase === LeafPhase.Open) expect(leafAngle(s, tick)).toBe(LEAF_OPEN);
      if (s.phase === LeafPhase.Closed || s.phase === LeafPhase.Warning || s.phase === LeafPhase.Clearing) expect(leafAngle(s, tick)).toBe(0);
    }
    expect(seen.map(([p]) => p)).toEqual([LeafPhase.Warning, LeafPhase.Raising, LeafPhase.Open, LeafPhase.Lowering, LeafPhase.Clearing, LeafPhase.Closed]);
    expect(seen[0]![1]).toBe(PHASE_TICKS[LeafPhase.Closed]);
    // A tall boat waiting: up early, but not straight after the last time.
    const t = { phase: LeafPhase.Closed as LeafPhase, since: 0 };
    stepBridge(t, 10, true);
    expect(t.phase).toBe(LeafPhase.Closed);
    stepBridge(t, MIN_CLOSED_TICKS, true);
    expect(t.phase).toBe(LeafPhase.Warning);
    // Open, held while she's still under it.
    const u = { phase: LeafPhase.Open as LeafPhase, since: 0 };
    stepBridge(u, PHASE_TICKS[LeafPhase.Open] + 100, true);
    expect(u.phase).toBe(LeafPhase.Open);
    stepBridge(u, PHASE_TICKS[LeafPhase.Open] + 101, false);
    expect(u.phase).toBe(LeafPhase.Lowering);
    // People: not onto the gated span while the gates are down, and not off a raised leaf; free otherwise.
    const g = gateLines(causeway);
    const down = [{ phase: LeafPhase.Open as LeafPhase, since: 0 }];
    const up = [{ phase: LeafPhase.Closed as LeafPhase, since: 0 }];
    expect(barred(bridges.slice(0, 1), down, [LEAF_OPEN], 3, g.south + 0.3, 3, g.south - 0.3)).toBe(true);
    expect(barred(bridges.slice(0, 1), up, [0], 3, g.south + 0.3, 3, g.south - 0.3)).toBe(false);
    const tip = causeway.openSouth - LEAF_LENGTH * Math.cos(LEAF_OPEN);
    expect(barred(bridges.slice(0, 1), down, [LEAF_OPEN], 3, tip + 0.3, 3, tip - 0.3)).toBe(true);
    expect(barred(bridges.slice(0, 1), down, [LEAF_OPEN], 3, tip + 0.3, 3, tip + 0.9)).toBe(false);
    // Only the cruiser calls it, and only at the opening.
    expect(tallBoatAt(causeway, causeway.x + 40, mid, PALOMA.airDraft)).toBe(true);
    expect(tallBoatAt(causeway, causeway.x + 40, mid, SPEEDBOAT.airDraft)).toBe(false);
    expect(tallBoatAt(causeway, causeway.x + 40, causeway.south - 5, PALOMA.airDraft)).toBe(false);
  });

  /** A server and a predicting client with the causeway open (the client told by "snapshots" every second). */
  function openRun(start: { z: number; speed: number }, ticks: number, each?: (server: Simulation, tick: number) => void) {
    const server = new Simulation(CITY);
    server.bridgeStates[0] = { phase: LeafPhase.Open, since: 0 };
    server.setBridgeTick(1000);
    server.setVehicle({ ...createVehicle(900, 3, start.z, 0), speed: start.speed, driver: 1 });
    server.setPlayer(1, { x: 3, y: 0, z: start.z, vx: 0, vz: 0, yaw: 0, vehicle: 900 });
    const client = new Simulation(CITY);
    client.setBridges(server.bridgeStates, 1000);
    client.setVehicle({ ...server.vehicles.get(900)! });
    client.setPlayer(1, { ...server.players.get(1)! });
    const predictor = new Predictor(client, 1);
    let airborne = 0;
    let crashed = 0;
    server.onCrash = (_v, speed) => { crashed = Math.max(crashed, speed); };
    for (let i = 0; i < ticks; i++) {
      const tick = 1001 + i;
      const input = { seq: i + 1, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 };
      predictor.apply(input);
      server.setBridgeTick(tick);
      server.applyInput(1, input, TICK_DT);
      const v = server.vehicles.get(900)!;
      if (v.vy !== undefined) airborne++;
      each?.(server, tick);
      if (i % 30 === 29) {
        const before = { ...client.vehicles.get(900)! };
        const wire = { ...v };
        predictor.reconcile({ ...server.players.get(1)! }, [wire], input.seq, { states: server.bridgeStates, tick });
        expect(client.vehicles.get(900)).toEqual(before);
      }
    }
    return { server, client, airborne, crashed };
  }

  it('a car flat out over the closed bridges follows the deck over the crests both ways, never flying off them', () => {
    for (const b of bridges) {
      for (const dir of [1, -1]) {
        const s = new Simulation(CITY);
        const yaw = dir > 0 ? 0 : Math.PI;
        const z0 = dir > 0 ? b.south + 20 : b.north - 20;
        s.setVehicle({ ...createVehicle(900, b.x + dir * 3, z0, yaw), speed: 58, driver: 1 });
        s.setPlayer(1, { x: b.x + dir * 3, y: 0, z: z0, vx: 0, vz: 0, yaw, vehicle: 900 });
        let crossed = false;
        for (let i = 0; i < 30 * 4 && !crossed; i++) {
          s.applyInput(1, { seq: i + 1, moveX: 0, moveZ: -1, yaw, buttons: 0 }, TICK_DT);
          const v = s.vehicles.get(900)!;
          expect(v.vy).toBeUndefined();
          const deck = deckAt(b, v.z);
          if (overBridge(b, v.x, v.z) && deck) expect(v.y).toBeCloseTo(deck.h, 1);
          crossed = dir > 0 ? v.z < b.north - 5 : v.z > b.south + 5;
        }
        expect(crossed).toBe(true);
        s.dispose();
      }
    }
  });

  it('launches a fast car off the south leaf, over the gap, onto the north leaf, and the client predicts the flight exactly', () => {
    let top = 0;
    const { server, client, airborne, crashed } = openRun({ z: causeway.openSouth + 30, speed: 22 }, 30 * 5, (s) => {
      const v = s.vehicles.get(900)!;
      top = Math.max(top, v.y);
      // Never through the road: over the bridge it's on the deck or above it (less the springs' squat on landing).
      const deck = deckAt(causeway, v.z, LEAF_OPEN);
      if (deck) expect(v.y).toBeGreaterThan(deck.h - 0.2);
    });
    const v = server.vehicles.get(900)!;
    // Off the 20 degree leaf it flies: a little over the tip, clear of the gap, and down hard past the far leaf.
    expect(airborne).toBeGreaterThan(10);
    expect(top).toBeGreaterThan(BRIDGE_RISE + LEAF_LENGTH * Math.sin(LEAF_OPEN));
    expect(v.z).toBeLessThan(causeway.openNorth - 10);
    expect(v.vy).toBeUndefined();
    // A clean landing at city speed: the springs take it, no crash.
    expect(crashed).toBeLessThan(CRASH_DAMAGE_SPEED);
    expect(server.players.get(1)!.vehicle).toBe(900);
    server.dispose();
    client.dispose();
  });

  it('jumps the gap a plausible distance at any speed: onto the bridge at city speeds, never far past its end flat out', () => {
    const tip = causeway.openSouth - LEAF_LENGTH * Math.cos(LEAF_OPEN);
    // Where each launch speed (m/s) lands, measured from the south leaf's tip.
    const landing = (speed: number) => {
      const s = new Simulation(CITY);
      s.bridgeStates[0] = { phase: LeafPhase.Open, since: 0 };
      s.setBridgeTick(1000);
      const z0 = causeway.openSouth + 4;
      s.setVehicle({ ...createVehicle(900, 3, z0, 0), y: BRIDGE_RISE, speed, driver: 1 });
      s.setPlayer(1, { x: 3, y: 0, z: z0, vx: 0, vz: 0, yaw: 0, vehicle: 900 });
      let top = 0;
      let fall: number | undefined;
      for (let i = 0; i < 30 * 6; i++) {
        s.setBridgeTick(1001 + i);
        s.applyInput(1, { seq: i + 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }, TICK_DT);
        const v = s.vehicles.get(900)!;
        // Touchdown: the first tick something holds it up (it stops gaining speed downward as it falls).
        if (v.vy === undefined ? fall !== undefined : fall !== undefined && v.vy > fall - TICK_DT * 9.81) {
          s.dispose();
          return { past: tip - v.z, top };
        }
        if (v.vy !== undefined) {
          fall = v.vy;
          top = Math.max(top, v.y);
        }
      }
      s.dispose();
      throw new Error(`no landing at ${speed} m/s`);
    };
    const tipHeight = BRIDGE_RISE + LEAF_LENGTH * Math.sin(LEAF_OPEN);
    // Slow, it still clears the metre-wide gap; at 80 km/h it lands on the far side's crest or ramp.
    expect(landing(10).past).toBeGreaterThan(tip - (causeway.openNorth + LEAF_LENGTH * Math.cos(LEAF_OPEN)));
    expect(landing(22).past).toBeLessThan(25);
    // Flat out (the Cheetah's 55 m/s and a little over), it lands within a car park's length of the bridge's end, not
    // the ~190 m a full-strength ballistic launch threw it, and never more than a couple of metres over the leaf's tip.
    for (const speed of [40, 55, 60]) {
      const { past, top } = landing(speed);
      expect(past).toBeLessThan(tip - causeway.north + 30);
      expect(top).toBeLessThan(tipHeight + 2.5);
    }
  });

  it('rolls a car that creeps off a raised leaf over the metre-wide slot between the tips and down the far leaf, never through the deck', () => {
    const tip = causeway.openSouth - LEAF_LENGTH * Math.cos(LEAF_OPEN);
    const farTip = causeway.openNorth + LEAF_LENGTH * Math.cos(LEAF_OPEN);
    const server = new Simulation(CITY);
    server.bridgeStates[0] = { phase: LeafPhase.Open, since: 0 };
    server.setBridgeTick(1000);
    server.setVehicle({ ...createVehicle(900, 3, tip + 1, 0), y: BRIDGE_RISE + LEAF_LENGTH * Math.sin(LEAF_OPEN) - 0.35, speed: 6 });
    for (let i = 0; i < 30 * 6; i++) {
      server.stepUnoccupied(TICK_DT);
      const v = server.vehicles.get(900)!;
      const deck = deckAt(causeway, v.z, LEAF_OPEN);
      if (deck) expect(v.y).toBeGreaterThan(deck.h - 0.5);
      // Bumped about, never over.
      expect(Math.cos(v.pitch) * Math.cos(v.roll)).toBeGreaterThan(0.8);
    }
    const v = server.vehicles.get(900)!;
    // Over the far tip and down its leaf (a car is four times the slot's width: it bumps across on its tyres).
    expect(v.z).toBeLessThan(farTip - 3);
    expect(v.vy).toBeUndefined();
    expect(v.y).toBeGreaterThan(WATER_LEVEL);
    server.dispose();
  });

  /** One run at the open causeway from just short of the south leaf's hinge, coasting: each tick's car, and what it hit. */
  function jumpRun(id: number, speed: number, ticks = 30 * 4, setup?: (s: Simulation) => void) {
    const s = new Simulation(CITY);
    s.bridgeStates[0] = { phase: LeafPhase.Open, since: 0 };
    s.setBridgeTick(1000);
    const z0 = causeway.openSouth + 4;
    s.setVehicle({ ...createVehicle(id, 3, z0, 0), y: BRIDGE_RISE, speed, driver: 1 });
    s.setPlayer(1, { x: 3, y: 0, z: z0, vx: 0, vz: 0, yaw: 0, vehicle: id });
    setup?.(s);
    const frames: VehicleState[] = [];
    const slams: number[] = [];
    const crashes: number[] = [];
    const bumps: number[] = [];
    s.onSlam = (_v, sp) => slams.push(sp);
    s.onCrash = (_v, sp) => crashes.push(sp);
    s.onBump = (_v, other) => bumps.push(other.id);
    for (let i = 0; i < ticks; i++) {
      s.setBridgeTick(1001 + i);
      s.applyInput(1, { seq: i + 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }, TICK_DT);
      frames.push({ ...s.vehicles.get(id)! });
    }
    return { s, frames, slams, crashes, bumps };
  }
  /** Index of the first airborne frame, and of the first one something held up (touchdown). */
  const flight = (frames: VehicleState[]) => {
    const off = frames.findIndex((f) => f.vy !== undefined);
    let down = off + 1;
    while (down < frames.length && frames[down]!.vy !== undefined && frames[down]!.vy! <= frames[down - 1]!.vy! - TICK_DT * 9.81) down++;
    return { off, down };
  };

  it('leaves the leaf nose up, pitches forward gently in flight, lands on its springs and drives on at city speed', () => {
    const { s, frames, slams, crashes } = jumpRun(900, 22);
    const { off, down } = flight(frames);
    expect(off).toBeGreaterThan(0);
    const launch = frames[off]!;
    // Nose up, along the way it leaves (pitch is positive nose down).
    expect(launch.pitch).toBeLessThan(-0.12);
    // In the air it turns nose down, steadily, and not so far it lands on its nose.
    for (let i = off + 1; i < down; i++) expect(frames[i]!.pitch).toBeGreaterThanOrEqual(frames[i - 1]!.pitch - 1e-6);
    expect(frames[down - 1]!.pitch).toBeGreaterThan(launch.pitch + 0.1);
    expect(frames[down - 1]!.pitch).toBeLessThan(0.5);
    // A firm landing but no crash: the springs take it, and within half a second it's back on its tyres, driving on.
    expect(Math.max(0, ...slams, ...crashes)).toBeLessThan(CRASH_DAMAGE_SPEED);
    const back = frames.findIndex((f, i) => i > down && f.vy === undefined);
    expect(back - down).toBeLessThan(15);
    expect(frames[back]!.speed).toBeGreaterThan(18);
    for (const f of frames.slice(back)) expect(offWheels(f)).toBe(false);
    s.dispose();
  });

  it('jumps a heavy car lower and shorter than a light one at the same speed', () => {
    const idOf = (name: string) => {
      for (let id = 10; ; id++) if (carSpec({ id }).id === name) return id;
    };
    const run = (name: string) => {
      const { s, frames } = jumpRun(idOf(name), 22);
      const { off, down } = flight(frames);
      s.dispose();
      return { lift: frames[off]!.vy!, at: frames[down]!.z };
    };
    const light = run('compact');
    const heavy = run('pickup');
    expect(heavy.lift).toBeLessThan(light.lift - 0.4);
    // Further north is further on.
    expect(heavy.at).toBeGreaterThan(light.at + 0.5);
  });

  it('slams down hard enough to dent and spark flat out, and stays on its wheels', () => {
    const { s, frames, slams } = jumpRun(1, 55);
    expect(Math.max(0, ...slams)).toBeGreaterThan(4);
    for (const f of frames) expect(Math.abs(f.roll)).toBeLessThan(0.3);
    expect(offWheels(frames.at(-1)!)).toBe(false);
    expect(frames.at(-1)!.vy).toBeUndefined();
    s.dispose();
  });

  it("flies over a car parked on the far side: the flying car's box is at its height, not left on the road", () => {
    const parkedZ = causeway.openNorth - 8;
    const { s, frames, bumps } = jumpRun(900, 30, 30 * 3, (sim) => sim.setVehicle(createVehicle(901, 3, parkedZ, 0)));
    const parked = s.vehicles.get(901)!;
    // It passed over the parked car without touching it.
    expect(frames.some((f) => Math.abs(f.z - parkedZ) < 1 && f.y > deckAt(causeway, f.z)!.h + 1.3)).toBe(true);
    expect(bumps).not.toContain(901);
    expect(parked.z).toBe(parkedZ);
    expect(parked.speed).toBe(0);
    s.dispose();
  });

  it('lifts a parked car with its leaf and sets it down again', () => {
    const sim = new Simulation(CITY);
    const z = causeway.openSouth - 6;
    sim.setVehicle(createVehicle(900, 3, z, Math.PI / 2));
    sim.bridgeStates[0] = { phase: LeafPhase.Raising, since: 0 };
    for (let tick = 0; tick <= PHASE_TICKS[LeafPhase.Raising]; tick++) {
      sim.setBridgeTick(tick);
      sim.stepUnoccupied(TICK_DT);
    }
    expect(sim.vehicles.get(900)!.y).toBeCloseTo(deckAt(causeway, z, LEAF_OPEN)!.h, 2);
    sim.bridgeStates[0] = { phase: LeafPhase.Lowering, since: 0 };
    for (let tick = 0; tick <= PHASE_TICKS[LeafPhase.Lowering]; tick++) {
      sim.setBridgeTick(tick);
      sim.stepUnoccupied(TICK_DT);
    }
    expect(sim.vehicles.get(900)!.y).toBeCloseTo(BRIDGE_RISE, 3);
    sim.dispose();
  });

  it('walks people up a raised leaf but not off its end, puts anyone caught at mid-span onto a tip, and moves the road shots meet', () => {
    const sim = new Simulation(CITY);
    sim.bridgeStates[0] = { phase: LeafPhase.Open, since: 0 };
    sim.setBridgeTick(1000);
    sim.setPlayer(1, { x: 3, y: BRIDGE_RISE, z: causeway.openSouth + 1, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    for (let i = 1; i < 30 * 8; i++) sim.applyInput(1, { seq: i, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }, TICK_DT);
    const p = sim.players.get(1)!;
    const tip = causeway.openSouth - LEAF_LENGTH * Math.cos(LEAF_OPEN);
    expect(p.z).toBeGreaterThan(tip);
    expect(p.z).toBeLessThan(tip + 0.6);
    expect(p.y).toBeCloseTo(deckAt(causeway, p.z, LEAF_OPEN)!.h, 3);
    // Caught standing at mid-span as the leaves lifted: on the nearer tip at the next step.
    sim.setPlayer(2, { x: 3, y: BRIDGE_RISE, z: mid + 0.2, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    sim.applyInput(2, { seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }, TICK_DT);
    const q = sim.players.get(2)!;
    expect(q.z).toBeGreaterThan(tip - 0.1);
    expect(q.y).toBeGreaterThan(BRIDGE_RISE + 2.5);
    // A shot straight down near the south leaf's tip meets the raised road, not the closed deck's height.
    const down = sim.physics.raycast(3, 15, tip + 0.5, 0, -1, 0, 30)!;
    expect(15 - down.t).toBeCloseTo(deckAt(causeway, tip + 0.5, LEAF_OPEN)!.h, 0);
    sim.dispose();
  });

  it('lets a walker jump from one raised leaf\'s tip over the gap onto the other, and down it, without a knockdown', () => {
    const sim = new Simulation(CITY);
    sim.bridgeStates[0] = { phase: LeafPhase.Open, since: 0 };
    sim.setBridgeTick(1000);
    sim.setPlayer(1, { x: 3, y: BRIDGE_RISE, z: causeway.openSouth + 1, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    // Up to the tip: held there (no stepping into the gap), standing still against it.
    for (let i = 1; i < 30 * 10; i++) sim.applyInput(1, { seq: i, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }, TICK_DT);
    const tip = causeway.openSouth - LEAF_LENGTH * Math.cos(LEAF_OPEN);
    const farTip = causeway.openNorth + LEAF_LENGTH * Math.cos(LEAF_OPEN);
    expect(sim.players.get(1)!.z).toBeGreaterThan(tip);
    // Jump (the stick still pushed at the gap): over it, onto the north leaf, then on down the road.
    let across = false;
    for (let i = 0; i < 30 * 8; i++) {
      sim.applyInput(1, { seq: 1000 + i, moveX: 0, moveZ: -1, yaw: 0, buttons: i === 0 ? Buttons.Jump : 0 }, TICK_DT);
      const p = sim.players.get(1)!;
      expect(p.down).toBeFalsy();
      if (p.z < farTip && !p.mode) across = true;
      // Never left standing in the gap, and never below the road once down.
      if (!p.mode) expect(overBridge(causeway, p.x, p.z) ? p.y : 99).toBeGreaterThanOrEqual((deckAt(causeway, p.z, LEAF_OPEN)?.h ?? 0) - 0.01);
    }
    expect(across).toBe(true);
    expect(sim.players.get(1)!.z).toBeLessThan(causeway.openNorth - 2);
    // A hop with no push at the gap stays on its own leaf.
    sim.setPlayer(2, { x: -3, y: BRIDGE_RISE, z: causeway.openSouth + 1, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    for (let i = 1; i < 30 * 10; i++) sim.applyInput(2, { seq: i, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }, TICK_DT);
    for (let i = 0; i < 60; i++) sim.applyInput(2, { seq: 1000 + i, moveX: 0, moveZ: 0, yaw: 0, buttons: i === 0 ? Buttons.Jump : 0 }, TICK_DT);
    expect(sim.players.get(2)!.z).toBeGreaterThan(tip - 0.1);
    sim.dispose();
  });

  it('lets the cruiser through the middle of the opening when the leaves are up', () => {
    const sim = new Simulation(CITY);
    sim.bridgeStates[0] = { phase: LeafPhase.Open, since: 0 };
    sim.setBridgeTick(1000);
    sim.setVehicle({ ...createBoat(900, 40, mid, Math.PI / 2, VehicleModel.Paloma), driver: 1 });
    sim.setPlayer(1, { x: 40, y: WATER_LEVEL, z: mid, vx: 0, vz: 0, yaw: Math.PI / 2, vehicle: 900 });
    for (let i = 1; i < 30 * 15; i++) sim.applyInput(1, { seq: i, moveX: 0, moveZ: -0.5, yaw: 0, buttons: 0 }, TICK_DT);
    expect(sim.vehicles.get(900)!.x).toBeLessThan(-20);
    sim.dispose();
  });
});
