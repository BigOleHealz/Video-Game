import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons, MoveMode } from './movement';
import type { InputCommand } from './input';
import { BOARD_TIP, climbHeight, climbZ, DIVE_CLIMB_TICKS, LADDER_TOP_Z, DIVE_HEIGHT, DIVE_OUT_TICKS, DIVE_TOWER, DivePhase, LADDER_FOOT, PLUNGE_DEPTH } from './dive';
import { SWIM_REST_Y, UNDERWATER } from './swim';
import { onLandOrWall, WATER_LEVEL } from './water';
import { CITY } from './world/city';
import { Predictor } from './prediction';
import { decode, encode, MessageType } from './net/codec';

beforeAll(() => initPhysics());

const still = (buttons = 0): Omit<InputCommand, 'seq'> => ({ moveX: 0, moveZ: 0, yaw: 0, buttons });

/** A player standing at the foot of the high-dive's ladder. */
function atLadder() {
  const sim = new Simulation(CITY);
  sim.setPlayer(1, { x: LADDER_FOOT.x, y: 0, z: LADDER_FOOT.z + 0.4, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  let seq = 0;
  const inputs: InputCommand[] = [];
  const run = (input: Omit<InputCommand, 'seq'>, ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      const cmd = { seq: ++seq, ...input };
      inputs.push(cmd);
      sim.applyInput(1, cmd, TICK_DT);
    }
    return sim.players.get(1)!;
  };
  return { sim, run, inputs };
}

describe('the East Quay high-dive', () => {
  it('stands on the marina spine, its board reaching out over open water', () => {
    expect(onLandOrWall(CITY.lands, DIVE_TOWER.x, DIVE_TOWER.z, 0)).toBe(true);
    expect(onLandOrWall(CITY.lands, LADDER_FOOT.x, LADDER_FOOT.z, 0)).toBe(true);
    expect(onLandOrWall(CITY.lands, BOARD_TIP.x, BOARD_TIP.z)).toBe(false);
    // The tower is solid to walkers (off to the side of the ladder, so they don't climb it).
    const { sim, run } = atLadder();
    sim.setPlayer(1, { x: LADDER_FOOT.x + 0.6, y: 0, z: LADDER_FOOT.z + 0.4, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    for (let i = 0; i < 60; i++) run({ moveX: 0, moveZ: -1, yaw: 0, buttons: 0 });
    expect(sim.players.get(1)!.mode ?? 0).toBe(0);
    expect(sim.players.get(1)!.z).toBeGreaterThan(DIVE_TOWER.z + DIVE_TOWER.hz);
    sim.dispose();
  });

  it('climbs on Use, walks out and waits at the end of the board', () => {
    const { sim, run } = atLadder();
    let p = run(still(Buttons.Use));
    expect(p.mode).toBe(MoveMode.Dive);
    expect(p.side).toBe(DivePhase.Climb);
    p = run(still(), DIVE_CLIMB_TICKS / 2 - 1);
    expect(p.y).toBeCloseTo(DIVE_HEIGHT / 2, 1);
    p = run(still(), DIVE_CLIMB_TICKS / 2 + 1 + DIVE_OUT_TICKS);
    expect(p.side).toBe(DivePhase.Ready);
    p = run(still(), 90);
    expect(p).toMatchObject({ mode: MoveMode.Dive, side: DivePhase.Ready, y: DIVE_HEIGHT });
    expect(p.z).toBeCloseTo(BOARD_TIP.z, 4);
    sim.dispose();
  });

  it('climbs when walked or run into, square on, with no button', () => {
    for (const sprint of [0, Buttons.Sprint]) {
      const { sim, run } = atLadder();
      sim.setPlayer(1, { x: LADDER_FOOT.x + 0.2, y: 0, z: LADDER_FOOT.z + 3, vx: 0, vz: 0, yaw: 0.4, vehicle: 0 });
      let p = sim.players.get(1)!;
      for (let i = 0; i < 60 && p.mode !== MoveMode.Dive; i++) p = run({ moveX: 0, moveZ: -1, yaw: 0, buttons: sprint });
      expect(p.mode).toBe(MoveMode.Dive);
      expect(p.side).toBe(DivePhase.Climb);
      // Eased onto the ladder's line and turned to face it within half a second, with no step bigger than a stride.
      let prev = { x: p.x, z: p.z };
      for (let i = 0; i < 15; i++) {
        p = run(still());
        expect(Math.hypot(p.x - prev.x, p.z - prev.z)).toBeLessThan(0.12);
        prev = { x: p.x, z: p.z };
      }
      expect(p.x).toBeCloseTo(LADDER_FOOT.x, 2);
      expect(p.z).toBeCloseTo(LADDER_FOOT.z, 2);
      expect(p.yaw).toBeCloseTo(0, 2);
      sim.dispose();
    }
  });

  it("doesn't grab the ladder when brushing past it at an angle or walking along the face", () => {
    for (const [moveX, moveZ] of [[1, -0.6], [-1, -0.4], [1, 0], [0, 1]] as const) {
      const { sim, run } = atLadder();
      sim.setPlayer(1, { x: LADDER_FOOT.x - moveX * 0.6, y: 0, z: LADDER_FOOT.z + 0.1, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
      let climbed = false;
      for (let i = 0; i < 30; i++) climbed ||= run({ moveX, moveZ, yaw: 0, buttons: 0 }).mode === MoveMode.Dive;
      expect(climbed, `stick ${moveX},${moveZ}`).toBe(false);
      sim.dispose();
    }
  });

  it('eases off the ground and onto the deck, and comes in through the rail at the top', () => {
    let prev = climbHeight(0);
    let fastest = 0;
    for (let t = 1; t <= DIVE_CLIMB_TICKS; t++) {
      const y = climbHeight(t);
      expect(y).toBeGreaterThanOrEqual(prev);
      fastest = Math.max(fastest, y - prev);
      if (t <= 2 || t >= DIVE_CLIMB_TICKS - 1) expect(y - prev).toBeLessThan(0.02);
      prev = y;
    }
    expect(prev).toBe(DIVE_HEIGHT);
    expect(fastest / TICK_DT).toBeLessThan(1.5);
    expect(climbZ(0)).toBe(LADDER_FOOT.z);
    expect(climbZ(DIVE_HEIGHT)).toBeCloseTo(LADDER_TOP_Z, 5);
    // The top of the climb is on the deck, inside the rail; the walk out starts from there without a jump.
    const { sim, run } = atLadder();
    run(still(Buttons.Use));
    let p = run(still(), DIVE_CLIMB_TICKS - 1);
    expect(p.side).toBe(DivePhase.Out);
    expect(p.z).toBeLessThan(DIVE_TOWER.z + DIVE_TOWER.hz);
    const z = p.z;
    p = run(still());
    expect(Math.abs(p.z - z)).toBeLessThan(0.1);
    sim.dispose();
  });

  it('jumps on a push forward, drops into the water, plunges under and floats back up', () => {
    const { sim, run } = atLadder();
    run(still(Buttons.Use));
    run(still(), DIVE_CLIMB_TICKS + DIVE_OUT_TICKS + 5);
    // Facing north on the camera: forward on the stick is north.
    let p = run({ moveX: 0, moveZ: -1, yaw: 0, buttons: 0 });
    expect(p.side).toBe(DivePhase.Jump);
    let lowest = Infinity;
    let peak = -Infinity;
    let prevY = p.y;
    let biggestStep = 0;
    for (let i = 0; i < 120 && p.mode === MoveMode.Dive; i++) {
      p = run(still());
      lowest = Math.min(lowest, p.y);
      peak = Math.max(peak, p.y);
      biggestStep = Math.max(biggestStep, Math.abs(p.y - prevY));
      prevY = p.y;
    }
    expect(p.mode).toBe(MoveMode.Swim);
    expect(peak).toBeGreaterThan(DIVE_HEIGHT + 0.2);
    // Feet about PLUNGE_DEPTH under, out from the spine, never a jump in height bigger than the fall speed allows.
    expect(lowest).toBeCloseTo(WATER_LEVEL - PLUNGE_DEPTH, 0);
    expect(biggestStep).toBeLessThan(16 * TICK_DT);
    expect(onLandOrWall(CITY.lands, p.x, p.z)).toBe(false);
    expect(p.surfacing).toBe(true);
    // Back up to the surface (head out: within UNDERWATER of treading height) on its own.
    for (let i = 0; i < 90; i++) p = run(still());
    expect(SWIM_REST_Y - p.y).toBeLessThan(UNDERWATER);
    expect(p.air).toBeUndefined();
    sim.dispose();
  });

  it('predicts the whole dive with no correction', () => {
    const server = atLadder();
    const client = new Simulation(CITY);
    client.setPlayer(1, { ...server.sim.players.get(1)! });
    const predictor = new Predictor(client, 1);
    const inputs: InputCommand[] = [];
    let seq = 0;
    const script = [still(Buttons.Use), ...Array.from({ length: DIVE_CLIMB_TICKS + DIVE_OUT_TICKS + 10 }, () => still()), still(Buttons.Rise), ...Array.from({ length: 80 }, () => still())];
    for (const input of script) {
      const cmd = { seq: ++seq, ...input };
      inputs.push(cmd);
      predictor.apply(cmd);
    }
    // Reconcile at points through each phase: the server's state replayed with the rest of the inputs lands exactly where we are.
    for (const acked of [40, DIVE_CLIMB_TICKS + 20, DIVE_CLIMB_TICKS + DIVE_OUT_TICKS + 5, DIVE_CLIMB_TICKS + DIVE_OUT_TICKS + 40]) {
      const fresh = atLadder();
      for (const input of inputs.slice(0, acked)) fresh.sim.applyInput(1, input, TICK_DT);
      const before = { ...client.players.get(1)! };
      predictor.reconcile({ ...fresh.sim.players.get(1)! }, [], inputs[acked - 1]!.seq);
      expect(client.players.get(1)).toEqual(before);
      fresh.sim.dispose();
    }
    server.sim.dispose();
    client.dispose();
  });

  it('carries the dive mode and its phase over the wire', () => {
    const diver = { id: 7, x: 72, y: 7.5, z: -469.6, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100, weapon: 0, ammo: 30, reloading: false, down: false, mode: MoveMode.Dive, side: DivePhase.Jump, move: 40 };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [diver], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.players[0]).toMatchObject({ mode: MoveMode.Dive, side: DivePhase.Jump, move: 40 });
    expect(decoded.players[0]?.surfacing).toBeUndefined();
  });
});
