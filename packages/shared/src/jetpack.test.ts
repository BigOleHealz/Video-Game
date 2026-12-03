import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation, type SimPlayer } from './sim';
import { TICK_DT } from './constants';
import { Buttons, MoveMode } from './movement';
import type { InputCommand } from './input';
import { CITY } from './world/city';
import { isChute } from './chute';
import { Weapon } from './combat';
import { PELICAN_PUMPS } from './fuel';
import { decode, encode, MessageType, type PlayerSnapshot } from './net/codec';
import { Predictor } from './prediction';
import {
  hitsTanks,
  isJetting,
  jetBlocksWeapon,
  JET_BURN_THRUST,
  JET_CEILING,
  JET_FUEL_FULL,
  JET_GROUND_REFILL,
  JET_LIFT,
  JET_PUMP_REFILL,
  JET_SIDE,
  JET_SPEED,
  JET_BOOST_SPEED,
  JET_TARGET,
  jetFuelOf,
  jetTargets,
  JetThrust,
} from './jetpack';

beforeAll(() => initPhysics());

const street = { x: CITY.spawn.x, z: CITY.spawn.z };
const idle = { moveX: 0, moveZ: 0, yaw: 0, buttons: 0 };
const SPACE = Buttons.Rise;
const LIFT = { ...idle, buttons: Buttons.Jump | SPACE };

function wearer(at: { [K in keyof SimPlayer]?: SimPlayer[K] | undefined } = {}) {
  const sim = new Simulation(CITY);
  sim.setPlayer(1, { x: street.x, y: 0, z: street.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, jetpack: true, ...at } as SimPlayer);
  let seq = 0;
  const hard: number[] = [];
  sim.onHardLanding = (_id, d) => hard.push(d);
  const run = (input: Omit<InputCommand, 'seq'> = idle, ticks = 1) => {
    for (let i = 0; i < ticks; i++) sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
    return sim.players.get(1)!;
  };
  return { sim, run, hard, me: () => sim.players.get(1)! };
}

describe('jetpack', () => {
  it('lifts off on Jump when worn, and only jumps without it', () => {
    const a = wearer();
    const me = a.run(LIFT);
    expect(isJetting(me)).toBe(true);
    expect(me.mode).toBe(MoveMode.Fall);
    expect(me.side).toBe(JET_SIDE);
    expect(me.y).toBeGreaterThan(0);
    a.sim.dispose();
    const b = wearer({ jetpack: undefined });
    expect(isJetting(b.run(LIFT))).toBe(false);
    b.sim.dispose();
  });

  it('climbs at the lift speed with Space held, hovers when let go, and lets down on C', () => {
    const { sim, run, me } = wearer();
    run(LIFT);
    run({ ...idle, buttons: SPACE }, 45);
    expect(me().vy).toBeCloseTo(JET_LIFT, 1);
    const high = me().y;
    expect(high).toBeGreaterThan(10);
    run(idle, 30);
    expect(me().vy).toBe(0);
    expect(me().jetThrust).toBe(JetThrust.Hover);
    const hover = me().y;
    run(idle, 15);
    expect(me().y).toBeCloseTo(hover, 3);
    run({ ...idle, buttons: Buttons.Dive }, 20);
    expect(me().vy!).toBeLessThan(-4);
    expect(me().y).toBeLessThan(hover);
    sim.dispose();
  });

  it('steers camera-relative, faster on boost', () => {
    const { sim, run, me } = wearer();
    run(LIFT);
    run({ moveX: 0, moveZ: -1, yaw: 0, buttons: SPACE }, 60);
    expect(-me().vz).toBeCloseTo(JET_SPEED, 0);
    run({ moveX: 0, moveZ: -1, yaw: 0, buttons: Buttons.Sprint }, 60);
    expect(-me().vz).toBeCloseTo(JET_BOOST_SPEED, 0);
    expect(me().jetThrust).toBe(JetThrust.Boost);
    sim.dispose();
  });

  it('stops climbing at the ceiling', () => {
    const { sim, run, me } = wearer({ jetFuel: undefined });
    run(LIFT);
    // Fuel is no object for this one: keep topping it up.
    for (let i = 0; i < 400; i++) {
      me().jetFuel = JET_FUEL_FULL;
      run({ ...idle, buttons: SPACE });
    }
    expect(me().y).toBeLessThan(JET_CEILING + 2);
    expect(me().y).toBeGreaterThan(JET_CEILING - 2);
    sim.dispose();
  });

  it('burns about 12 s of ordinary flight, then drops into a fall the parachute opens from', () => {
    const { sim, run, me } = wearer();
    run(LIFT);
    let ticks = 1;
    while (isJetting(me()) && ticks < 1000) {
      run({ moveX: 0, moveZ: -1, yaw: 0, buttons: SPACE });
      ticks++;
    }
    expect(ticks / 30).toBeGreaterThan(11);
    expect(ticks / 30).toBeLessThan(13);
    expect(JET_FUEL_FULL / JET_BURN_THRUST / 30).toBeCloseTo(12, 5);
    expect(me().mode).toBe(MoveMode.Fall);
    expect(me().side).toBe(0);
    expect(jetFuelOf(me())).toBe(0);
    // Space again: no fuel, so it's the canopy (once the fall is a moment old).
    run(idle, 12);
    run({ ...idle, buttons: Buttons.Jump });
    expect(isChute(me())).toBe(true);
    sim.dispose();
  });

  it('lands softly under thrust and refills on the ground, fast at a fuel station', () => {
    const { sim, run, me, hard } = wearer();
    run(LIFT);
    run({ ...idle, buttons: SPACE }, 30);
    for (let i = 0; i < 400 && isJetting(me()); i++) run({ ...idle, buttons: Buttons.Dive });
    expect(isJetting(me())).toBe(false);
    expect(me().mode).toBeUndefined();
    expect(hard).toEqual([]);
    const before = jetFuelOf(me());
    expect(before).toBeLessThan(JET_FUEL_FULL);
    run(idle, 10);
    expect(jetFuelOf(me())).toBe(Math.min(JET_FUEL_FULL, before + 10 * JET_GROUND_REFILL));
    sim.dispose();
    const pump = wearer({ x: PELICAN_PUMPS.x, z: PELICAN_PUMPS.z + 3, jetFuel: 100 });
    pump.run(idle, 10);
    expect(jetFuelOf(pump.me())).toBe(100 + 10 * JET_PUMP_REFILL);
    pump.sim.dispose();
  });

  it('a flinch cuts the thrust for a moment', () => {
    const { sim, run, me } = wearer();
    run(LIFT);
    run({ ...idle, buttons: SPACE }, 30);
    run(idle, 30);
    me().jetCut = 15;
    const y = me().y;
    run(idle, 15);
    expect(me().y).toBeLessThan(y - 1);
    expect(me().jetCut).toBeUndefined();
    run(idle, 30);
    expect(me().vy).toBe(0);
    sim.dispose();
  });

  it('a knockdown in flight drops them into a fall', () => {
    const { sim, run, me } = wearer();
    run(LIFT);
    run({ ...idle, buttons: SPACE }, 20);
    me().down = true;
    run(idle);
    expect(isJetting(me())).toBe(false);
    expect(me().mode).toBe(MoveMode.Fall);
    sim.dispose();
  });

  it('keeps heavy weapons down in flight', () => {
    const flying = { mode: MoveMode.Fall, side: JET_SIDE };
    for (const w of [Weapon.Launcher, Weapon.Rifle, Weapon.Mortar, Weapon.Stinger]) expect(jetBlocksWeapon(flying, w)).toBe(true);
    expect(jetBlocksWeapon(flying, Weapon.Sidearm)).toBe(false);
    expect(jetBlocksWeapon({}, Weapon.Launcher)).toBe(false);
  });

  it('knows a round in the back from one in the front, and offers flyers to seekers', () => {
    // Facing north (-z): a round going north came from behind.
    expect(hitsTanks(0, 0, -1)).toBe(true);
    expect(hitsTanks(0, 0, 1)).toBe(false);
    const targets = jetTargets(new Map([[3, { x: 1, y: 20, z: 2, vx: 0, vz: 0, mode: MoveMode.Fall, side: JET_SIDE }], [4, { x: 0, y: 0, z: 0, vx: 0, vz: 0 }]]));
    expect(targets.map((t) => t.id)).toEqual([JET_TARGET + 3]);
  });

  it('crosses the wire and predicts exactly', () => {
    const { sim, run, me } = wearer();
    run(LIFT);
    run({ moveX: 0.4, moveZ: -1, yaw: 0.3, buttons: SPACE }, 20);
    me().jetCut = 3;
    const s = me();
    const snap = { id: 1, x: s.x, y: s.y, z: s.z, vx: s.vx, vz: s.vz, yaw: s.yaw, vehicle: 0, health: 100, weapon: 0, ammo: 0, reloading: false, down: false, mode: s.mode, side: s.side, vy: s.vy, jetpack: true, jetFuel: s.jetFuel, jetCut: s.jetCut, jetThrust: s.jetThrust } as PlayerSnapshot;
    const back = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 0, players: [snap, { ...snap, id: 2, jetpack: undefined, jetFuel: undefined, jetCut: undefined, jetThrust: undefined, mode: undefined, side: undefined, vy: undefined }], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] } as never));
    if (back.type !== MessageType.Snapshot) throw new Error('not a snapshot');
    const p = back.players[0]!;
    expect(p.jetpack).toBe(true);
    expect(p.jetFuel).toBe(s.jetFuel);
    expect(p.jetCut).toBe(3);
    expect(p.jetThrust).toBe(s.jetThrust);
    expect(p.vy).toBe(s.vy);
    expect(p.side).toBe(JET_SIDE);
    const q = back.players[1]!;
    expect(q.jetpack).toBeUndefined();
    expect(q.vy).toBeUndefined();
    // The client, from that snapshot, steps the same as the server.
    const pred = new Predictor(new Simulation(CITY), 1);
    pred.reconcile({ ...p } as SimPlayer, [], 0);
    const input = { seq: 1, moveX: 1, moveZ: 0, yaw: 0.3, buttons: Buttons.Sprint };
    sim.applyInput(1, input, TICK_DT);
    pred.apply(input);
    expect(pred.state!.y).toBe(me().y);
    expect(pred.state!.vy).toBe(me().vy);
    expect(pred.state!.jetFuel).toBe(me().jetFuel);
    sim.dispose();
  });
});
