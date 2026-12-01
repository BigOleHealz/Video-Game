import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons, MoveMode } from './movement';
import type { InputCommand } from './input';
import { CITY } from './world/city';
import { canDeploy, CHUTE_MIN_TICKS, CHUTE_OPEN, FLARE_TICKS, GLIDE_SPEED, isChute, SINK_TICKS, sinkSpeed } from './chute';
import { FALL_HARM } from './fall';
import { decode, encode, MessageType } from './net/codec';

beforeAll(() => initPhysics());

const street = { x: CITY.spawn.x, z: CITY.spawn.z };
const idle = { moveX: 0, moveZ: 0, yaw: 0, buttons: 0 };

/** Someone falling from rest `height` m up over the street. */
function faller(height: number) {
  const sim = new Simulation(CITY);
  sim.setPlayer(1, { x: street.x, y: height, z: street.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, mode: MoveMode.Fall, move: 0, side: 0 });
  let seq = 0;
  const hard: number[] = [];
  sim.onHardLanding = (_id, d) => hard.push(d);
  const run = (input: Omit<InputCommand, 'seq'> = idle, ticks = 1) => {
    for (let i = 0; i < ticks; i++) sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
    return sim.players.get(1)!;
  };
  return { sim, run, hard, me: () => sim.players.get(1)! };
}

describe('parachute', () => {
  it('opens on Jump in a fall that has been going a moment, not on the first step', () => {
    const { sim, run } = faller(80);
    let me = run(idle);
    expect(canDeploy(me, { buttons: Buttons.Jump })).toBe(false);
    me = run({ ...idle, buttons: Buttons.Jump });
    expect(isChute(me)).toBe(false);
    run(idle, CHUTE_MIN_TICKS);
    me = run({ ...idle, buttons: Buttons.Jump });
    expect(isChute(me)).toBe(true);
    expect(me.side).toBe(CHUTE_OPEN);
    sim.dispose();
  });

  it('slows to the sink rate and lands a drop that would have killed them without a scratch', () => {
    const { sim, run, hard, me } = faller(60);
    run(idle, 40);
    expect(me().move).toBeGreaterThan(SINK_TICKS * 2);
    run({ ...idle, buttons: Buttons.Jump });
    run(idle, 30);
    expect(me().move).toBe(SINK_TICKS);
    expect(sinkSpeed(SINK_TICKS)).toBeLessThan(5.5);
    for (let i = 0; i < 600 && me().mode === MoveMode.Fall; i++) run(idle);
    expect(me().mode).toBeUndefined();
    expect(me().side).toBeUndefined();
    expect(me().y).toBeCloseTo(0, 2);
    expect(me().down).toBeFalsy();
    expect(hard).toEqual([]);
    sim.dispose();
  });

  it('the same drop without a canopy is lethal-sized (control)', () => {
    const { sim, run, hard, me } = faller(60);
    for (let i = 0; i < 600 && me().mode === MoveMode.Fall; i++) run(idle);
    expect(hard[0]).toBeGreaterThan(FALL_HARM * 10);
    sim.dispose();
  });

  it('steers with the stick and slows when flared', () => {
    const { sim, run, me } = faller(120);
    run(idle, 20);
    run({ ...idle, buttons: Buttons.Jump });
    // Forward at yaw 0 is -Z.
    run({ moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }, 90);
    expect(me().vz).toBeLessThan(-GLIDE_SPEED * 0.8);
    expect(me().z).toBeLessThan(street.z - 15);
    expect(me().yaw).toBeCloseTo(0, 1);
    // Space held (Rise) flares: slower sink, slower glide.
    run({ moveX: 0, moveZ: -1, yaw: 0, buttons: Buttons.Rise }, 60);
    expect(me().move).toBe(FLARE_TICKS);
    expect(Math.abs(me().vz)).toBeLessThan(GLIDE_SPEED * 0.5);
    sim.dispose();
  });

  it('survives the wire: the canopy is the fall with side set, and prediction matches the server', () => {
    const server = faller(100);
    const client = new Simulation(CITY);
    client.setPlayer(1, { ...server.me() });
    const inputs: Omit<InputCommand, 'seq'>[] = [...Array(25).fill(idle), { ...idle, buttons: Buttons.Jump }, ...Array(60).fill({ moveX: 0.5, moveZ: -1, yaw: 0.7, buttons: 0 })];
    inputs.forEach((input, i) => {
      server.run(input);
      client.applyInput(1, { seq: i + 1, ...input }, TICK_DT);
    });
    expect(client.players.get(1)).toEqual(server.me());
    const me = server.me();
    expect(isChute(me)).toBe(true);
    const wire = { id: 7, x: me.x, y: me.y, z: me.z, vx: me.vx, vz: me.vz, yaw: me.yaw, vehicle: 0, health: 100, weapon: 0, ammo: 30, reloading: false, down: false, mode: me.mode!, move: me.move!, side: me.side! };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [wire], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.players[0]).toMatchObject({ mode: MoveMode.Fall, side: CHUTE_OPEN, move: me.move });
    server.sim.dispose();
    client.dispose();
  });
});
