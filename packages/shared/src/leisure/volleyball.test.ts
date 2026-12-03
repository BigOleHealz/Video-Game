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
  aimAcross,
  contactFor,
  halfOf,
  passTarget,
  Quality,
  sampleFlight,
  serveShot,
  serviceSpot,
  swappedAt,
  tickAtHeight,
  VOLLEY_COURT as C,
  type VolleyFlight,
} from './volleyball';

const flight = (from: [number, number, number], to: [number, number, number], lift: number, duration = 51): VolleyFlight => ({ tick: 100, duration, from, to, lift, slot: 0, kind: 'shot', quality: Quality.Good, dive: false });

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

describe('volleyball touches', () => {
  const ball = (x: number, y: number, z: number, descending = true) => ({ x, y, z, descending });
  // A hitter on the south half (1), 5 m back.
  const at = (intent: 'play' | 'over', touches: number, b: ReturnType<typeof ball>, x = C.x, z = C.z + 5) => contactFor(intent, touches, 1, x, 0, z, b, 'shot');

  it('Fire plays the next touch: the pass, then the set, then the attack', () => {
    expect(at('play', 0, ball(C.x, 0.8, C.z + 5.3))).toEqual({ kind: 'pass', quality: Quality.Perfect, dive: false });
    expect(at('play', 1, ball(C.x, 2.05, C.z + 5.3))).toEqual({ kind: 'set', quality: Quality.Perfect, dive: false });
    expect(at('play', 2, ball(C.x, 2.2, C.z + 5.3))).toMatchObject({ kind: 'shot', quality: Quality.Perfect });
    // A first touch off a spike is a dig.
    expect(contactFor('play', 0, 1, C.x, 0, C.z + 5, ball(C.x, 0.8, C.z + 5.3), 'spike')?.kind).toBe('dig');
  });

  it('timing: met near the ideal height is perfect, further off good, then poor', () => {
    expect(at('play', 0, ball(C.x, 0.8 + 0.25, C.z + 5.3))?.quality).toBe(Quality.Perfect);
    expect(at('play', 0, ball(C.x, 0.8 + 0.6, C.z + 5.3))?.quality).toBe(Quality.Good);
    expect(at('play', 0, ball(C.x, 2.4, C.z + 5.3))?.quality).toBe(Quality.Poor);
  });

  it('a high ball by the net is spiked on the attack; a low one is bumped over', () => {
    expect(at('play', 2, ball(C.x, 3.0, C.z + 1.2), C.x, C.z + 1)).toEqual({ kind: 'spike', quality: Quality.Perfect, dive: false });
    expect(at('over', 0, ball(C.x, 3.0, C.z + 1.2), C.x, C.z + 1)?.kind).toBe('spike');
    expect(at('play', 2, ball(C.x, 0.7, C.z + 5.3))?.kind).toBe('free');
    // Far from the net it's a shot, not a spike.
    expect(at('play', 2, ball(C.x, 2.6, C.z + 5.3))?.kind).toBe('shot');
  });

  it('a low ball just out of reach is a dive, never better than good; rising, too far or over the net is nothing', () => {
    expect(at('play', 0, ball(C.x + 2.6, 0.8, C.z + 5))).toEqual({ kind: 'pass', quality: Quality.Good, dive: true });
    expect(at('play', 0, ball(C.x + 2.6, 2.0, C.z + 5))).toBeNull();
    expect(at('play', 0, ball(C.x + 3.8, 0.8, C.z + 5))).toBeNull();
    expect(at('play', 0, ball(C.x, 0.8, C.z + 5.3, false))).toBeNull();
    expect(contactFor('play', 0, 0, C.x, 0, C.z - 0.5, ball(C.x, 0.8, C.z + 0.3), 'shot')).toBeNull();
  });

  it('a flight comes down to a height at a whole tick', () => {
    const f = flight([C.x, 2.5, C.z - 5], [C.x, 0.125, C.z + 5], 2.24);
    const t = tickAtHeight(f, 0.8)!;
    expect(sampleFlight(f, t).y).toBeLessThanOrEqual(0.8);
    expect(sampleFlight(f, t - 1).y).toBeGreaterThan(0.8);
    expect(tickAtHeight(f, 0.05)).toBeNull();
  });

  it('a player serves from behind their own baseline only, and the ends change every 7 points', () => {
    const s = serviceSpot(2);
    expect(canServe(2, s.x, 0, s.z)).toBe(true);
    expect(canServe(0, s.x, 0, s.z)).toBe(false);
    expect(canServe(2, s.x, 0, C.z + 6)).toBe(false);
    const swapped = serviceSpot(2, true);
    expect(swapped.z).toBeLessThan(C.z);
    expect(canServe(2, swapped.x, 0, swapped.z, true)).toBe(true);
    expect([0, 6, 7, 13, 14, 20].map(swappedAt)).toEqual([false, false, true, true, false, false]);
    expect(halfOf(0, true)).toBe(1);
  });
});

describe('volleyball aim', () => {
  it('aims along the facing into the other half; turned away, straight across', () => {
    // From the south half facing north (yaw 0), straight across.
    expect(aimAcross(C.x, C.z + 6, 0, 1, 5)).toEqual({ x: C.x, z: C.z - 5 });
    // Turned a little west (positive yaw faces -x), it lands west.
    expect(aimAcross(C.x, C.z + 6, 0.3, 1, 5).x).toBeLessThan(C.x - 2);
    expect(aimAcross(C.x, C.z + 6, Math.PI, 1, 5)).toEqual({ x: C.x, z: C.z - 5 });
  });

  it('serve power: the sweet spot is a fast deep serve that clears the net; held too long it lands long', () => {
    const r = () => 0.5;
    const s = serviceSpot(2);
    const perfect = serveShot(s.x, 0, s.z, 0, 1, 0.82, r);
    expect(perfect.quality).toBe(Quality.Perfect);
    expect(perfect.duration).toBeLessThan(serveShot(s.x, 0, s.z, 0, 1, 0.6, r).duration);
    expect(hitsNet({ ...perfect, tick: 0 })).toBeNull();
    expect(landsIn(perfect)).toBe(true);
    expect(landsIn(serveShot(s.x, 0, s.z, 0, 1, 1.15, r))).toBe(false);
  });

  it('a pass goes to the net in front of the partner', () => {
    const t = passTarget(2, 1);
    expect(t.z).toBeGreaterThan(C.z);
    expect(t.z - C.z).toBeLessThan(2);
    expect(t.x).toBeGreaterThan(C.x);
  });
});

describe('volleyball scoring', () => {
  it('rally scoring to 21, win by 2', () => {
    expect(gameOver([21, 19])).toBe(true);
    expect(gameOver([21, 20])).toBe(false);
    expect(gameOver([25, 24])).toBe(false);
    expect(gameOver([24, 26])).toBe(true);
    expect(gamePoint([20, 3])).toBe(0);
    expect(gamePoint([20, 20])).toBe(-1);
    expect(gamePoint([23, 24])).toBe(1);
  });
});
