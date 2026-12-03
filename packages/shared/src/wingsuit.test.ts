import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons, MoveMode, type PlayerState } from './movement';
import type { InputCommand } from './input';
import { CITY } from './world/city';
import { isChute } from './chute';
import { decode, encode, MessageType, type PlayerSnapshot, type SnapshotMessage } from './net/codec';
import { angleOfAttack, flyWing, groundImpact, isWing, STALL_ALPHA, STALL_PULL, wingCoefficients, WING, WING_GORE_SPEED, WING_MIN_TICKS, WING_OPEN_TICKS, wingCrashDamage } from './wingsuit';

beforeAll(() => initPhysics());

const street = { x: CITY.spawn.x, z: CITY.spawn.z };
const idle = { moveX: 0, moveZ: 0, yaw: 0, buttons: 0 };
const sprint = { ...idle, buttons: Buttons.Sprint };

function flyer(start: Partial<PlayerState> & { y: number }) {
  const sim = new Simulation(CITY);
  sim.setPlayer(1, { x: street.x, z: street.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, mode: MoveMode.Fall, move: 0, side: 0, ...start });
  let seq = 0;
  const crashes: number[] = [];
  const hard: number[] = [];
  sim.onWingCrash = (_id, speed) => crashes.push(speed);
  sim.onHardLanding = (_id, d) => hard.push(d);
  const run = (input: Omit<InputCommand, 'seq'> = idle, ticks = 1) => {
    for (let i = 0; i < ticks; i++) sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
    return sim.players.get(1)!;
  };
  return { sim, run, crashes, hard, me: () => sim.players.get(1)! };
}

/** Free flight with no world in the way: the aerodynamics alone, settled at a pull. */
function settle(pull: number, roll = 0, seconds = 90) {
  const p: PlayerState = { x: 0, y: 0, z: 0, vx: 0, vz: -40, vy: -15, yaw: 0, mode: MoveMode.Fall, side: WING, move: WING_OPEN_TICKS, wingPitch: pull, wingBank: roll };
  for (let i = 0; i < seconds * 30; i++) flyWing(p, { moveX: roll, moveZ: pull }, TICK_DT);
  const across = Math.hypot(p.vx, p.vz);
  return { across, sink: -(p.vy ?? 0), ratio: across / -(p.vy ?? 1), speed: Math.hypot(p.vx, p.vy ?? 0, p.vz) };
}

describe('wingsuit flight', () => {
  it('glides at real wingsuit numbers: about 42 m/s across, 16 m/s down, 2.5 to 3 to 1', () => {
    const neutral = settle(0);
    expect(neutral.across).toBeGreaterThan(38);
    expect(neutral.across).toBeLessThan(48);
    expect(neutral.sink).toBeGreaterThan(13);
    expect(neutral.sink).toBeLessThan(19);
    expect(neutral.ratio).toBeGreaterThan(2.5);
    expect(neutral.ratio).toBeLessThan(3);
  });

  it('pulls back for a flatter, slower glide and dives faster and steeper', () => {
    const neutral = settle(0);
    const best = settle(0.16);
    const dive = settle(-1);
    expect(best.ratio).toBeGreaterThan(neutral.ratio);
    expect(best.across).toBeLessThan(neutral.across);
    expect(dive.speed).toBeGreaterThan(55);
    expect(dive.ratio).toBeLessThan(neutral.ratio);
  });

  it('stalls when pitched up too far: lift collapses and it drops', () => {
    expect(wingCoefficients(STALL_ALPHA).stalled).toBe(false);
    expect(wingCoefficients(angleOfAttack({ wingPitch: 1 })).stalled).toBe(true);
    expect(STALL_PULL).toBeGreaterThan(0.3);
    expect(STALL_PULL).toBeLessThan(0.6);
    const stalled = settle(1);
    expect(stalled.ratio).toBeLessThan(1.3);
    expect(stalled.sink).toBeGreaterThan(settle(0.16).sink * 1.4);
  });

  it('trades speed for height in a flare from a fast glide', () => {
    const p: PlayerState = { x: 0, y: 100, z: 0, vx: 0, vz: -50, vy: -15, yaw: 0, mode: MoveMode.Fall, side: WING, move: WING_OPEN_TICKS, wingPitch: 0 };
    let top = -Infinity;
    for (let i = 0; i < 90; i++) {
      flyWing(p, { moveX: 0, moveZ: STALL_PULL }, TICK_DT);
      top = Math.max(top, p.vy ?? 0);
    }
    expect(top).toBeGreaterThan(0);
    expect(Math.hypot(p.vx, p.vz)).toBeLessThan(40);
  });

  it('banks into a turn toward the stick, losing height in it', () => {
    const p: PlayerState = { x: 0, y: 0, z: 0, vx: 0, vz: -42, vy: -15, yaw: 0, mode: MoveMode.Fall, side: WING, move: WING_OPEN_TICKS, wingPitch: 0, wingBank: 0 };
    let sank = 0;
    for (let i = 0; i < 90; i++) {
      flyWing(p, { moveX: 1, moveZ: 0 }, TICK_DT);
      sank -= (p.vy ?? 0) * TICK_DT;
    }
    // Right is clockwise from above: the yaw falls (0 faces -Z, -π/2 faces +X).
    expect(p.yaw).toBeLessThan(-Math.PI / 4);
    expect(p.wingBank).toBe(1);
    expect(p.vx).toBeGreaterThan(0);
    expect(sank).toBeGreaterThan(15 * 3);
  });

  it('keeps its velocity on the wire grid, so prediction replays it exactly', () => {
    const p: PlayerState = { x: 0, y: 0, z: 0, vx: 1.23, vz: -30.01, vy: -12.34, yaw: 0, mode: MoveMode.Fall, side: WING, move: 4 };
    flyWing(p, { moveX: 0.3, moveZ: -0.2 }, TICK_DT);
    expect(Math.round((p.vy ?? 0) * 100) / 100).toBe(p.vy);
    expect(Math.round((p.wingBank ?? 0) * 127) / 127).toBe(p.wingBank);
    expect(Math.round((p.wingPitch ?? 0) * 127) / 127).toBe(p.wingPitch);
    expect(p.move).toBe(5);
  });
});

describe('wingsuit in the world', () => {
  it('spreads on Sprint in a free fall with room below, not off a low wall', () => {
    const high = flyer({ y: 120 });
    high.run(sprint, WING_MIN_TICKS - 1);
    expect(isWing(high.me())).toBe(false);
    high.run(idle, 2);
    expect(isWing(high.me())).toBe(false);
    const me = high.run(sprint);
    expect(isWing(me)).toBe(true);
    expect(me.side).toBe(WING);
    // The fall's speed carries into the glide.
    expect(me.vy).toBeLessThan(-3);
    high.sim.dispose();
    const low = flyer({ y: 8 });
    low.run(sprint, 20);
    expect(isWing(low.me())).toBe(false);
    low.sim.dispose();
  });

  it('turns a still exit into a glide over several seconds, as a real one does', () => {
    const { sim, run, me } = flyer({ y: 440 });
    run(sprint, WING_MIN_TICKS + 1);
    expect(isWing(me())).toBe(true);
    run(idle, 60);
    const early = Math.hypot(me().vx, me().vz);
    run(idle, 180);
    const later = Math.hypot(me().vx, me().vz);
    expect(early).toBeLessThan(15);
    expect(later).toBeGreaterThan(35);
    expect(me().y).toBeGreaterThan(100);
    sim.dispose();
  });

  it('opens the parachute out of the glide on Space and lands it soft', () => {
    const { sim, run, me, crashes, hard } = flyer({ y: 160, side: WING, move: WING_OPEN_TICKS, vy: -15, vz: -10 });
    run(idle, 10);
    expect(isWing(me())).toBe(true);
    const p = run({ ...idle, buttons: Buttons.Jump });
    expect(isChute(p)).toBe(true);
    expect(p.vy).toBeUndefined();
    for (let i = 0; i < 1200 && me().mode === MoveMode.Fall; i++) run(idle);
    expect(me().mode).toBeUndefined();
    expect(me().down).toBeFalsy();
    expect(crashes).toEqual([]);
    expect(hard).toEqual([]);
    sim.dispose();
  });

  it('flying into the ground fast is a crash hard enough to tear the body apart', () => {
    const { sim, run, me, crashes } = flyer({ y: 30, side: WING, move: WING_OPEN_TICKS, vy: -30, vz: -8 });
    for (let i = 0; i < 90 && me().mode === MoveMode.Fall; i++) run({ ...idle, moveZ: -1 });
    expect(me().mode).toBeUndefined();
    expect(me().down).toBe(true);
    expect(crashes).toHaveLength(1);
    expect(crashes[0]).toBeGreaterThan(WING_GORE_SPEED);
    expect(wingCrashDamage(crashes[0]!)).toBeGreaterThanOrEqual(100);
    sim.dispose();
  });

  it('flying into a building is a crash, and they drop down its face', () => {
    // Tower C1 (10 m wide, 30 m tall) stands at (-13, 9): glide at its east face from 18 m out.
    const { sim, run, me, crashes } = flyer({ x: 10, z: 9, y: 16, yaw: Math.PI / 2, side: WING, move: WING_OPEN_TICKS, vx: -42, vy: -1, vz: 0 });
    for (let i = 0; i < 60 && crashes.length === 0; i++) run(idle);
    expect(crashes).toHaveLength(1);
    expect(crashes[0]).toBeGreaterThan(20);
    expect(me().x).toBeGreaterThan(-9);
    expect(me().x).toBeLessThan(-6);
    expect(isWing(me())).toBe(false);
    expect(me().mode).toBe(MoveMode.Fall);
    expect(me().down).toBe(true);
    sim.dispose();
  });

  it('a slow touchdown is soft; a wingsuit at flying speed is not', () => {
    expect(groundImpact(-2, 6)).toBeLessThan(3);
    expect(groundImpact(-14, 42)).toBeGreaterThan(WING_GORE_SPEED);
  });

  it('crosses the wire with its sink rate', () => {
    const player: PlayerSnapshot = { id: 3, x: 1, y: 200, z: 2, vx: 40.5, vz: -3.25, yaw: 0.5, vehicle: 0, health: 100, weapon: 0, ammo: 0, reloading: false, down: false, mode: MoveMode.Fall, side: WING, move: 33, vy: -14.37, wingPitch: 25 / 127, wingBank: -1 };
    const snap = { type: MessageType.Snapshot, tick: 9, ack: 0, players: [player, { ...player, id: 4, side: 0, vy: undefined }], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] } as unknown as SnapshotMessage;
    const back = decode(encode(snap)) as SnapshotMessage;
    expect(back.players[0]!.side).toBe(WING);
    expect(back.players[0]!.vy).toBeCloseTo(-14.37, 5);
    expect(back.players[0]!.move).toBe(33);
    expect(back.players[0]!.wingPitch).toBeCloseTo(25 / 127, 6);
    expect(back.players[0]!.wingBank).toBe(-1);
    expect(back.players[1]!.vy).toBeUndefined();
  });
});
