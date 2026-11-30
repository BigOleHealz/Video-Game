import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons, MoveMode, RUN_SPEED } from './movement';
import type { InputCommand } from './input';
import { CITY } from './world/city';
import { Predictor } from './prediction';
import { aimHeight, AIM_HEIGHTS, CROUCH_SPEED, PRONE_DOWN_TICKS, PRONE_SPEED, PRONE_UP_TICKS, Stance, stanceBusy } from './stance';
import { aimRay, CROUCH_HEAD_Y, HEAD_Y, PRONE_HEAD, PRONE_HEAD_Y, traceTargets, type Ray } from './combat';
import { decode, encode, MessageType, type PlayerSnapshot } from './net/codec';

beforeAll(() => initPhysics());

const EAST = -Math.PI / 2;
const ahead = (buttons = 0): Omit<InputCommand, 'seq'> => ({ moveX: 0, moveZ: -1, yaw: EAST, buttons });
const still = (buttons = 0): Omit<InputCommand, 'seq'> => ({ moveX: 0, moveZ: 0, yaw: EAST, buttons });

/** A player on the cross street south of the spawn tower (clear from x 4 to the seawall at x 43), facing east. */
function standing(x = 8, z = 32) {
  const sim = new Simulation(CITY);
  sim.setPlayer(1, { x, y: 0, z, vx: 0, vz: 0, yaw: EAST, vehicle: 0 });
  let seq = 0;
  const run = (input: Omit<InputCommand, 'seq'>, ticks = 1) => {
    for (let i = 0; i < ticks; i++) sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
    return sim.players.get(1)!;
  };
  return { sim, run };
}

describe('crouch and prone', () => {
  it('C crouches and stands again; a crouch walks slower than a run and the aim drops', () => {
    const { run } = standing();
    const p = run(still(Buttons.Crouch));
    expect(p.stance).toBe(Stance.Crouch);
    expect(stanceBusy(p)).toBe(false);
    expect(aimHeight(p)).toBe(AIM_HEIGHTS[1]);
    run(ahead(), 30);
    expect(Math.hypot(p.vx, p.vz)).toBeCloseTo(CROUCH_SPEED, 1);
    run(still(Buttons.Crouch));
    expect(p.stance).toBeUndefined();
    run(ahead(), 30);
    expect(Math.hypot(p.vx, p.vz)).toBeCloseTo(RUN_SPEED, 1);
  });

  it('Z goes prone over a moment in which they can\'t move, then crawls; Z again gets up over a moment', () => {
    const { run } = standing();
    const p = run(still(Buttons.Prone));
    expect(p.stance).toBe(Stance.Prone);
    expect(stanceBusy(p)).toBe(true);
    const x = p.x;
    run(ahead(), PRONE_DOWN_TICKS - 2);
    expect(p.x).toBeCloseTo(x, 3);
    run(ahead(), 40);
    expect(stanceBusy(p)).toBe(false);
    expect(Math.hypot(p.vx, p.vz)).toBeCloseTo(PRONE_SPEED, 1);
    expect(aimHeight(p)).toBe(AIM_HEIGHTS[2]);
    run(still(Buttons.Prone));
    expect(p.stance).toBeUndefined();
    expect(stanceBusy(p)).toBe(true);
    run(ahead(), PRONE_UP_TICKS - 1);
    expect(Math.hypot(p.vx, p.vz)).toBeLessThan(0.1);
    run(ahead(), 30);
    expect(Math.hypot(p.vx, p.vz)).toBeCloseTo(RUN_SPEED, 1);
  });

  it('a jump from a crouch stands up instead of jumping, and so does sprinting off; from prone a jump comes up to a crouch', () => {
    const { run } = standing();
    const p = run(still(Buttons.Crouch));
    run(still(Buttons.Jump));
    expect(p.stance).toBeUndefined();
    expect(p.mode ?? MoveMode.Walk).toBe(MoveMode.Walk);
    run(still(Buttons.Crouch));
    run(ahead(Buttons.Sprint));
    expect(p.stance).toBeUndefined();
    run(still(Buttons.Prone));
    run(still(), PRONE_DOWN_TICKS);
    run(still(Buttons.Jump));
    expect(p.stance).toBe(Stance.Crouch);
    expect(stanceBusy(p)).toBe(true);
  });

  it('getting into a car or knocked down stands them up', () => {
    const { sim, run } = standing();
    const p = run(still(Buttons.Crouch));
    p.down = true;
    run(still());
    expect(p.stance).toBeUndefined();
    p.down = false;
    run(still(Buttons.Prone));
    p.vehicle = 99;
    run(still());
    expect(p.stance).toBeUndefined();
    expect(p.stanceTicks).toBeUndefined();
    p.vehicle = 0;
    // A snapshot that leaves the stance out (standing) clears a stale one.
    run(still(Buttons.Crouch));
    sim.setPlayer(1, { x: p.x, y: p.y, z: p.z, vx: 0, vz: 0, yaw: EAST, vehicle: 0 });
    expect(sim.players.get(1)!.stance).toBeUndefined();
  });

  it('prediction replays a crouch and a prone crawl, across a snapshot taken mid-way down, as the server runs them', () => {
    const server = standing();
    const sim = new Simulation(CITY);
    const predictor = new Predictor(sim, 1);
    predictor.reconcile({ ...server.sim.players.get(1)! }, [], 0);
    const inputs: Omit<InputCommand, 'seq'>[] = [still(Buttons.Crouch), ...Array<Omit<InputCommand, 'seq'>>(20).fill(ahead()), still(Buttons.Prone), ...Array<Omit<InputCommand, 'seq'>>(40).fill(ahead())];
    let seq = 0;
    let mid: { state: ReturnType<typeof server.sim.players.get>; seq: number } | null = null;
    for (const input of inputs) {
      const cmd = { seq: ++seq, ...input };
      predictor.apply(cmd);
      server.sim.applyInput(1, cmd, TICK_DT);
      // A snapshot while getting down onto the belly (as the wire carries it: the stance and its ticks).
      if (seq === 26) mid = { state: { ...server.sim.players.get(1)! }, seq };
    }
    expect(mid!.state!.stanceTicks).toBeGreaterThan(0);
    predictor.reconcile(mid!.state!, [], mid!.seq);
    const s = server.sim.players.get(1)!;
    const c = predictor.state!;
    expect(c.stance).toBe(s.stance);
    expect(c.x).toBeCloseTo(s.x, 4);
    expect(c.z).toBeCloseTo(s.z, 4);
  });
});

describe('low hit shapes', () => {
  const ray = (oy: number): Ray => ({ ox: 0, oy, oz: 10, dx: 0, dy: 0, dz: -1 });

  it('a crouched body is shorter: a shot at a standing head goes over, one at the crouched head is a headshot', () => {
    const target = [{ id: 3, x: 0, y: 0, z: 0, stance: Stance.Crouch }];
    expect(traceTargets(ray(HEAD_Y), target, 100)).toBeNull();
    expect(traceTargets(ray(1.2), target, 100)).toBeNull();
    expect(traceTargets(ray(CROUCH_HEAD_Y), target, 100)).toMatchObject({ id: 3, head: true });
    expect(traceTargets(ray(0.5), target, 100)).toMatchObject({ id: 3, head: false });
  });

  it('a prone body lies along its facing at ground level', () => {
    // Facing east (yaw -pi/2): lying along x, from the feet behind (west) to the head in front (east).
    const target = [{ id: 4, x: 0, y: 0, z: 0, stance: Stance.Prone, yaw: EAST }];
    expect(traceTargets(ray(0.7), target, 100)).toBeNull();
    expect(traceTargets(ray(0.2), target, 100)).toMatchObject({ id: 4, head: false });
    const side = (x: number, oy: number): Ray => ({ ox: x, oy, oz: 10, dx: 0, dy: 0, dz: -1 });
    expect(traceTargets(side(-0.7, 0.2), target, 100)).toMatchObject({ id: 4 });
    expect(traceTargets(side(PRONE_HEAD, PRONE_HEAD_Y), target, 100)).toMatchObject({ id: 4, head: true });
    // Nothing a metre and a half off to either end.
    expect(traceTargets(side(1.5, 0.2), target, 100)).toBeNull();
    expect(traceTargets(side(-1.5, 0.2), target, 100)).toBeNull();
  });

  it('shots leave from the stance\'s aim height', () => {
    expect(aimRay(0, 0, 0, 0, 0, aimHeight({ stance: Stance.Prone })).oy).toBe(AIM_HEIGHTS[2]);
    expect(aimRay(0, 0, 0, 0, 0).oy).toBe(AIM_HEIGHTS[0]);
  });
});

describe('stance on the wire', () => {
  it('round-trips a crouch, a prone body getting down, and leaves standing off', () => {
    const base: PlayerSnapshot = { id: 1, x: 1, y: 0, z: 2, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100, weapon: 0, ammo: 30, reloading: false, down: false };
    const players: PlayerSnapshot[] = [{ ...base }, { ...base, id: 2, stance: Stance.Crouch }, { ...base, id: 3, stance: Stance.Prone, stanceTicks: PRONE_DOWN_TICKS }];
    const out = decode(encode({ type: MessageType.Snapshot, tick: 5, ack: 0, players, vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    if (out.type !== MessageType.Snapshot) throw new Error('not a snapshot');
    expect(out.players[0]!.stance).toBeUndefined();
    expect(out.players[0]!.stanceTicks).toBeUndefined();
    expect(out.players[1]!.stance).toBe(Stance.Crouch);
    expect(out.players[2]).toMatchObject({ stance: Stance.Prone, stanceTicks: PRONE_DOWN_TICKS });
  });
});
