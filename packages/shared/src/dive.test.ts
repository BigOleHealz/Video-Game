import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons, MoveMode } from './movement';
import type { InputCommand } from './input';
import { BOARD_TIP, DIVE_CLIMB_TICKS, DIVE_HEIGHT, DIVE_OUT_TICKS, DIVE_TOWER, DivePhase, LADDER_FOOT, PLUNGE_DEPTH } from './dive';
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
    // The tower is solid to walkers.
    const { sim, run } = atLadder();
    for (let i = 0; i < 60; i++) run({ moveX: 0, moveZ: -1, yaw: 0, buttons: 0 });
    expect(sim.players.get(1)!.z).toBeGreaterThan(DIVE_TOWER.z + DIVE_TOWER.hz);
    sim.dispose();
  });

  it('climbs on Use, walks out and waits at the end of the board', () => {
    const { sim, run } = atLadder();
    let p = run(still(Buttons.Use));
    expect(p.mode).toBe(MoveMode.Dive);
    expect(p.side).toBe(DivePhase.Climb);
    p = run(still(), DIVE_CLIMB_TICKS / 2);
    expect(p.y).toBeCloseTo(DIVE_HEIGHT / 2, 1);
    p = run(still(), DIVE_CLIMB_TICKS / 2 + DIVE_OUT_TICKS);
    expect(p.side).toBe(DivePhase.Ready);
    p = run(still(), 90);
    expect(p).toMatchObject({ mode: MoveMode.Dive, side: DivePhase.Ready, y: DIVE_HEIGHT });
    expect(p.z).toBeCloseTo(BOARD_TIP.z, 4);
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
