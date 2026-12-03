import { describe, expect, it } from 'vitest';
import { PARK_BANKS, rackedRides, RideKind, SKATE_RUN_TYPE, SkateCall, Trick, type Ride, type SkateRunMessage } from '@game/shared';
import { ridePrompt, skateCall, skateStatus } from './skate';
import { rideAttitude } from './ride-view';

const rides = (): Map<number, Ride> => new Map(rackedRides().map((r) => [r.id, r]));
const run = (over: Partial<SkateRunMessage> = {}): SkateRunMessage => ({ type: SKATE_RUN_TYPE, left: 312, score: 145, best: 145, pending: 0, last: SkateCall.Kickflip, award: 110, serial: 3, prize: 0, ...over });

describe('skate park client', () => {
  it('offers the nearest ride on foot, and says what the buttons do on one', () => {
    const r = rides();
    const board = r.get(1)!;
    const bike = [...r.values()].find((x) => x.kind === RideKind.Bike)!;
    expect(ridePrompt(r, 1, { x: board.x, y: 0, z: board.z + 0.5 }, true, false)).toBe('Press E to ride the skateboard');
    expect(ridePrompt(r, 1, { x: bike.x, y: 0, z: bike.z + 0.5 }, true, true)).toBe('Tap RIDE to ride the bicycle');
    expect(ridePrompt(r, 1, { x: board.x, y: 0, z: board.z + 0.5 }, false, false)).toBeNull();
    expect(ridePrompt(r, 1, { x: 0, y: 0, z: 0 }, true, false)).toBeNull();
    // Taken by someone else: not offered.
    board.rider = 2;
    expect(ridePrompt(r, 1, { x: board.x - 0.7, y: 0, z: board.z }, true, false)).toBeNull();
    expect(ridePrompt(r, 2, { x: board.x, y: 0, z: board.z, ride: 1 }, true, true)).toContain('OLLIE');
    expect(ridePrompt(r, 2, { x: bike.x, y: 0, z: bike.z, ride: bike.id }, true, false)).toContain('bunny hop');
  });

  it('shows the run clock and score, the calls, and the result when time is called', () => {
    expect(skateStatus(run())).toBe('Skate jam 0:32 · 145');
    expect(skateStatus(run({ best: 900 }))).toBe('Skate jam 0:32 · 145 · best 900');
    expect(skateStatus(run({ left: 0, last: SkateCall.Time, score: 1450, prize: 40 }))).toBe('Time · 1,450 points · $40');
    expect(skateStatus(run({ left: 0, last: SkateCall.Ended }))).toBeNull();
    expect(skateStatus(null)).toBeNull();
    expect(skateCall(run())).toBe('+110 Kickflip');
    expect(skateCall(run({ last: SkateCall.Grinding, award: 0 }))).toBe('Grinding');
    expect(skateCall(run({ last: SkateCall.RailGrind, award: 118 }))).toBe('+118 Rail grind');
    expect(skateCall(run({ last: SkateCall.Bail, award: 0 }))).toBe('Bail');
    expect(skateCall(run({ last: SkateCall.Time, award: 0, prize: 12 }))).toBe('Time · +$12');
  });

  it('sits a ride on the fun box ramp nose-up, levels it on the flat, and turns a kickflip about the deck', () => {
    const bank = PARK_BANKS[0]!;
    const z0 = bank.profile[0]![0];
    const z1 = bank.profile[1]![0];
    // Its north ramp rises southward: heading south (yaw π) is uphill.
    const up = rideAttitude({ kind: RideKind.Board, x: bank.x, y: 0, z: (z0 + z1) / 2, yaw: Math.PI });
    expect(up.pitch).toBeGreaterThan(0.2);
    expect(up.y).toBeGreaterThan(0.2);
    const flat = rideAttitude({ kind: RideKind.Board, x: 49, y: 0, z: -158, yaw: 0 });
    expect(flat).toEqual({ y: 0, pitch: 0, flip: 0, spin: 0 });
    const half = rideAttitude({ kind: RideKind.Board, x: 49, y: 0.6, z: -158, yaw: 0, airborne: true, vy: 0, trick: Trick.Kickflip, trickTicks: 7 });
    expect(half.flip).toBeCloseTo(Math.PI, 5);
    expect(half.spin).toBe(0);
    expect(rideAttitude({ kind: RideKind.Board, x: 49, y: 0.6, z: -158, yaw: 0, airborne: true, trick: Trick.Shove, trickTicks: 99 }).spin).toBeCloseTo(Math.PI * 2, 5);
  });
});
