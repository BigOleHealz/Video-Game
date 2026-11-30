import { describe, expect, it } from 'vitest';
import {
  canServe,
  clearNet,
  gameOver,
  gamePoint,
  hitsNet,
  landsIn,
  netTop,
  netTick,
  rallyContact,
  sampleFlight,
  serviceSpot,
  strikeKind,
  VOLLEY_COURT as C,
  type VolleyFlight,
} from './volleyball';

const flight = (from: [number, number, number], to: [number, number, number], lift: number, duration = 51): VolleyFlight => ({ tick: 100, duration, from, to, lift, slot: 0, kind: 'return' });

describe('volleyball flights', () => {
  it('start and end where they say, arcing lift metres above the line at the middle', () => {
    const f = flight([C.x, 2, C.z - 6], [C.x + 1, 0.125, C.z + 5], 2.24);
    expect(sampleFlight(f, 100)).toMatchObject({ x: C.x, y: 2, z: C.z - 6, descending: false });
    expect(sampleFlight(f, 151)).toMatchObject({ x: C.x + 1, y: 0.125, z: C.z + 5, descending: true });
    expect(sampleFlight(f, 125.5).y).toBeCloseTo((2 + 0.125) / 2 + 2.24, 6);
    // Before and after, the ball stays at the ends.
    expect(sampleFlight(f, 0).z).toBe(C.z - 6);
    expect(sampleFlight(f, 999).z).toBe(C.z + 5);
  });

  it('cross the net once, and a low one hits it', () => {
    const high = flight([C.x, 2, C.z - 6], [C.x, 0.125, C.z + 6], 2.24);
    expect(netTick(high)).toBeCloseTo(125.5, 6);
    expect(hitsNet(high)).toBeNull();
    const low = flight([C.x, 2, C.z - 6], [C.x, 0.125, C.z + 6], 0.25);
    expect(hitsNet(low)).not.toBeNull();
    // Wide of the posts it passes.
    expect(hitsNet(flight([C.x + 6, 2, C.z - 6], [C.x + 6, 0.125, C.z + 6], 0.25))).toBeNull();
    expect(netTick(flight([C.x, 2, C.z - 6], [C.x, 0.125, C.z - 1], 2))).toBeNull();
  });

  it('clearNet lifts a flat spike just over the tape', () => {
    const from: [number, number, number] = [C.x, 2.6, C.z - 2];
    const to: [number, number, number] = [C.x, 0.125, C.z + 6];
    const lift = clearNet(from, to, 0.28);
    expect(lift).toBeGreaterThan(0.28);
    const f = flight(from, to, lift, 32);
    expect(hitsNet(f)).toBeNull();
    const at = sampleFlight(f, netTick(f)!);
    expect(at.y).toBeLessThan(netTop(C.x) + 0.3);
  });

  it('lands in inside the lines only', () => {
    expect(landsIn(flight([C.x, 2, C.z - 6], [C.x + 3.9, 0.125, C.z + 7.9], 2))).toBe(true);
    expect(landsIn(flight([C.x, 2, C.z - 6], [C.x, 0.125, C.z + 8.5], 2))).toBe(false);
    expect(landsIn(flight([C.x, 2, C.z - 6], [C.x + 4.2, 0.125, C.z + 3], 2))).toBe(false);
  });
});

describe('volleyball contact', () => {
  const ball = (x: number, y: number, z: number, descending = true) => ({ x, y, z, descending });

  it('a high ball by the net is a spike, head height a return, low a dig; rising or out of reach is nothing', () => {
    expect(strikeKind(1, C.x, 0, C.z + 1, ball(C.x, 3, C.z + 1.2))).toBe('spike');
    expect(strikeKind(1, C.x, 0, C.z + 5, ball(C.x, 2, C.z + 5.5))).toBe('return');
    expect(strikeKind(1, C.x, 0, C.z + 5, ball(C.x, 0.5, C.z + 5.5))).toBe('dig');
    expect(strikeKind(1, C.x, 0, C.z + 5, ball(C.x, 2, C.z + 5.5, false))).toBeNull();
    expect(strikeKind(1, C.x, 0, C.z + 5, ball(C.x + 3, 2, C.z + 5))).toBeNull();
    // Not on the other side of the net.
    expect(strikeKind(0, C.x, 0, C.z + 5, ball(C.x, 2, C.z + 5.5))).toBeNull();
  });

  it('rallyContact finds the dig coming up in the next few ticks', () => {
    const f = flight([C.x, 2.5, C.z - 5], [C.x, 0.125, C.z + 5], 2.24);
    let found: string | null = null;
    for (let t = 100; t <= 151 && !found; t++) found = rallyContact(1, C.x, 0, C.z + 5, f, t)?.kind ?? null;
    expect(found).toBe('return');
    expect(rallyContact(1, C.x, 0, C.z + 5, f, 120)).toBeNull();
  });

  it('a player serves from behind their own baseline only', () => {
    const s = serviceSpot(2);
    expect(canServe(2, s.x, 0, s.z)).toBe(true);
    expect(canServe(0, s.x, 0, s.z)).toBe(false);
    expect(canServe(2, s.x, 0, C.z + 6)).toBe(false);
  });
});

describe('volleyball scoring', () => {
  it('first to 11, win by 2, capped at 15', () => {
    expect(gameOver([11, 9])).toBe(true);
    expect(gameOver([11, 10])).toBe(false);
    expect(gameOver([14, 13])).toBe(false);
    expect(gameOver([13, 15])).toBe(true);
    expect(gamePoint([10, 3])).toBe(0);
    expect(gamePoint([10, 10])).toBe(-1);
    expect(gamePoint([13, 14])).toBe(1);
  });
});
