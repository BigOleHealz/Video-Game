import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation, type SimPlayer } from './sim';
import { TICK_DT } from './constants';
import { Buttons } from './movement';
import type { InputCommand } from './input';
import { CITY } from './world/city';
import { decode, encode, MessageType, type PlayerSnapshot } from './net/codec';
import { rackedRides, RIDE_SPECS, Trick, type RideEvent } from './ride';
import { CLUB_DECK } from './leisure/beach-club';
import { PARK_RAILS, RideKind, skateParkFloor } from './leisure/skate-park';

beforeAll(() => initPhysics());

// yaw 0: moveZ -1 pushes north (-z).
const push = (buttons = 0): Omit<InputCommand, 'seq'> => ({ moveX: 0, moveZ: -1, yaw: 0, buttons });
const coast = (buttons = 0): Omit<InputCommand, 'seq'> => ({ moveX: 0, moveZ: 0, yaw: 0, buttons });

/** A player beside a ride of `kind`, moved to (x, z) and put on it, heading north. */
function rider(x: number, z: number, kind: number = RideKind.Board) {
  const sim = new Simulation(CITY);
  for (const r of rackedRides()) sim.rides.set(r.id, r);
  const ride = [...sim.rides.values()].find((r) => r.kind === kind)!;
  Object.assign(ride, { x, z, y: skateParkFloor(x, z) ?? 0 });
  sim.setPlayer(1, { x: x + 0.4, y: ride.y, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  const events: RideEvent[] = [];
  sim.onRide = (_id, e) => events.push(e);
  let seq = 0;
  const run = (input: Omit<InputCommand, 'seq'>, ticks = 1): SimPlayer => {
    for (let i = 0; i < ticks; i++) sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
    return sim.players.get(1)!;
  };
  run(coast(Buttons.Use));
  return { sim, run, events, ride, me: () => sim.players.get(1)! };
}

describe('skateboards and bicycles', () => {
  it('gets on at the rack, pushes up to speed, and steps off leaving the board where they stopped', () => {
    const { run, me, ride } = rider(49, -158);
    expect(me().ride).toBe(ride.id);
    expect(ride.rider).toBe(1);
    run(push(), 75);
    expect(me().speed).toBeCloseTo(RIDE_SPECS[RideKind.Board]!.top, 1);
    expect(me().z).toBeLessThan(-163);
    expect(me().y).toBe(0);
    // Brake to a stop, then off.
    run({ moveX: 0, moveZ: 1, yaw: 0, buttons: 0 }, 30);
    expect(me().speed).toBe(0);
    run(coast(Buttons.Use));
    expect(me().ride).toBeUndefined();
    expect(ride.rider).toBe(0);
    expect([ride.x, ride.z]).toEqual([me().x, me().z]);
  });

  it('pops an ollie: up, over and down, scored as an ollie', () => {
    const { run, me, events } = rider(49, -158);
    run(push(), 20);
    run(push(Buttons.Rise));
    expect(me().airborne).toBe(true);
    let peak = 0;
    for (let i = 0; i < 30 && me().airborne; i++) peak = Math.max(peak, run(coast()).y);
    expect(peak).toBeGreaterThan(0.6);
    expect(me().airborne).toBeUndefined();
    const land = events.find((e) => e.kind === 'land');
    expect(land).toMatchObject({ kind: 'land', trick: Trick.Ollie });
    expect((land as { ticks: number }).ticks).toBeGreaterThanOrEqual(15);
  });

  it('flips a kickflip in the air (Fire), and a shove-it (C)', () => {
    for (const [button, trick] of [[Buttons.Fire, Trick.Kickflip], [Buttons.Dive, Trick.Shove]] as const) {
      const { run, me, events } = rider(49, -158);
      run(push(), 20);
      run(push(Buttons.Rise));
      run(coast(button));
      expect(me().trick).toBe(trick);
      for (let i = 0; i < 30 && me().airborne; i++) run(coast());
      expect(events.find((e) => e.kind === 'land')).toMatchObject({ trick });
    }
  });

  it('turns up to a half-turn in an ollie, and a board landed crooked at speed bails', () => {
    const { run, me, events } = rider(49, -158);
    run(push(), 30);
    run(push(Buttons.Rise));
    // Hard right for a few ticks: about a quarter turn, then land across the line of travel.
    for (let i = 0; i < 6; i++) run({ moveX: 1, moveZ: 0, yaw: 0, buttons: 0 });
    for (let i = 0; i < 30 && me().ride; i++) run(coast());
    expect(events.at(-1)?.kind).toBe('bail');
    expect(me().ride).toBeUndefined();
  });

  it('rolls over the little fun box onto the flat bar and grinds it to the end', () => {
    const rail = PARK_RAILS[0]!;
    const { run, me, events } = rider(rail.x, -158);
    let grinding = false;
    for (let i = 0; i < 300 && !events.some((e) => e.kind === 'grindEnd'); i++) {
      run(grinding ? coast() : push());
      if (me().grind) {
        grinding = true;
        expect(me().y).toBeCloseTo(rail.y, 5);
        expect(me().x).toBeCloseTo(rail.x, 5);
      }
    }
    expect(grinding).toBe(true);
    expect(events.find((e) => e.kind === 'grind')).toEqual({ kind: 'grind', rail: 0 });
    expect(events.some((e) => e.kind === 'grindEnd')).toBe(true);
    expect(me().z).toBeLessThanOrEqual(rail.north + 0.01);
    // Off the end and back down onto the pad.
    for (let i = 0; i < 30 && me().airborne; i++) run(coast());
    expect(me().y).toBe(0);
    expect(me().ride).toBeDefined();
  });

  it('rides into the Beach Club deck at speed and bails', () => {
    const { run, me, events } = rider(49, -175);
    for (let i = 0; i < 200 && me().ride; i++) run(push());
    expect(events.at(-1)).toMatchObject({ kind: 'bail' });
    expect(me().ride).toBeUndefined();
    expect(me().z).toBeGreaterThan(CLUB_DECK.z + CLUB_DECK.d / 2 - 0.5);
  });

  it('a bicycle is quicker, and hops', () => {
    const { run, me } = rider(49, -158, RideKind.Bike);
    run(push(), 120);
    expect(me().speed).toBeGreaterThan(RIDE_SPECS[RideKind.Board]!.top);
    run(push(Buttons.Rise));
    expect(me().airborne).toBe(true);
    for (let i = 0; i < 30 && me().airborne; i++) run(push());
    expect(me().y).toBe(0);
  });

  it('walkers stand on the fun boxes', () => {
    const sim = new Simulation(CITY);
    sim.setPlayer(1, { x: 43.98, y: 0, z: -168.5, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    for (let i = 0; i < 60; i++) sim.applyInput(1, { seq: i + 1, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }, TICK_DT);
    const p = sim.players.get(1)!;
    expect(p.z).toBeLessThan(-172.5);
    expect(p.y).toBeCloseTo(0.72, 5);
  });

  it('replays exactly from a snapshot taken mid-run (prediction matches the server)', () => {
    const inputs: Omit<InputCommand, 'seq'>[] = [
      ...Array.from({ length: 25 }, () => push()),
      push(Buttons.Rise),
      coast(Buttons.Fire),
      ...Array.from({ length: 12 }, (_, i) => ({ moveX: i % 2 ? 0.5 : -0.3, moveZ: 0, yaw: 0, buttons: 0 })),
      ...Array.from({ length: 30 }, () => push()),
    ];
    const a = rider(PARK_RAILS[0]!.x, -158);
    const b = rider(PARK_RAILS[0]!.x, -158);
    inputs.slice(0, 30).forEach((i) => a.run(i));
    // Through the wire, into the second sim.
    const snap = encode({ type: MessageType.Snapshot, tick: 1, ack: 0, players: [{ ...a.me(), id: 1, health: 100, weapon: 0, ammo: 0, reloading: false, down: false } as PlayerSnapshot], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] });
    const decoded = decode(snap);
    if (decoded.type !== MessageType.Snapshot) throw new Error('not a snapshot');
    const state: Record<string, unknown> = { ...decoded.players[0]! };
    for (const k of ['id', 'health', 'weapon', 'ammo', 'reloading', 'down', 'wanted', 'cash', 'owned']) delete state[k];
    b.sim.setPlayer(1, { ...(state as unknown as SimPlayer), vehicle: 0 });
    for (const [id, r] of a.sim.rides) Object.assign(b.sim.rides.get(id)!, r);
    for (const i of inputs.slice(30)) {
      a.run(i);
      b.run(i);
    }
    expect(b.me()).toEqual(a.me());
  });
});
