import { describe, expect, it } from 'vitest';
import { serviceSpot, VOLLEY_COURT as C, VOLLEY_STATE_TYPE, VolleyPhase, type VolleyShot, type VolleyStateMessage } from '@game/shared';
import { netHeading, servingBall, volleyNews, volleyPrompt, volleyStatus } from './volley';

const base = (over: Partial<VolleyStateMessage> = {}): VolleyStateMessage => ({
  type: VOLLEY_STATE_TYPE,
  tick: 100,
  phase: VolleyPhase.Serve,
  scores: [0, 0],
  players: [0, 0, 0, 0],
  athletes: [1000, 1001, 1002, 1003],
  server: 0,
  until: 160,
  hits: 0,
  flight: null,
  windup: null,
  point: null,
  final: null,
  ...over,
});

const shot = (over: Partial<VolleyShot> = {}): VolleyShot => ({ serial: 1, tick: 100, duration: 51, from: [C.x, 2, C.z - 5], to: [C.x + 2, 0.125, C.z + 5], lift: 2.24, slot: 0, kind: 'return', ...over });

describe('volleyball overlay', () => {
  it('offers a game on the sand with a free slot, and says how to play once in', () => {
    expect(volleyPrompt(base(), 7, C.x, 0, C.z + 3, true, false)).toBe('Press E to play beach volleyball');
    expect(volleyPrompt(base(), 7, C.x, 0, C.z + 3, true, true)).toBe('Tap PLAY to play beach volleyball');
    expect(volleyPrompt(base(), 7, C.x + 10, 0, C.z, true, false)).toBeNull();
    expect(volleyPrompt(base(), 7, C.x, 0, C.z, false, false)).toBeNull();
    expect(volleyPrompt(base({ players: [1, 2, 3, 4] }), 7, C.x, 0, C.z, true, false)).toBeNull();
    expect(volleyPrompt(base({ players: [0, 7, 0, 0] }), 7, C.x, 0, C.z, true, true)).toContain('HIT');
  });

  it('tells a server where to stand and how long they have', () => {
    const s = base({ players: [7, 0, 0, 0], server: 0, until: 100 + 30 * 12 });
    expect(volleyStatus(s, 7, C.x, 0, C.z - 3, 100)).toBe('Step behind your back line to serve · 12s');
    const spot = serviceSpot(0);
    expect(volleyStatus(s, 7, spot.x, 0, spot.z, 100)).toBe('Your serve · 12s');
    expect(volleyStatus({ ...s, server: 1 }, 7, spot.x, 0, spot.z, 100)).toBe('Teammate serving');
    expect(volleyStatus({ ...s, server: 2 }, 7, spot.x, 0, spot.z, 100)).toBe('Other team serving');
    expect(volleyStatus({ ...s, server: 2, scores: [10, 4] }, 7, spot.x, 0, spot.z, 100)).toBe('Game point Surf · Other team serving');
  });

  it('in a rally, says when to hit the ball coming down to you', () => {
    const f = shot();
    const s = base({ phase: VolleyPhase.Rally, players: [0, 0, 0, 7], flight: f, hits: 4 });
    expect(volleyStatus(s, 7, f.to[0], 0, f.to[2], 110)).toBe('Watch the landing marker · 4 touches');
    let now: string | null = null;
    for (let t = 110; t <= 151 && !now?.includes('now'); t++) now = volleyStatus(s, 7, f.to[0], 0, f.to[2], t);
    expect(now).toMatch(/^(Return|Dig) now/);
    expect(volleyStatus(s, 7, f.to[0], 0, C.z - 3, 110)).toContain('Back to your half');
    expect(volleyStatus({ ...s, players: [7, 0, 0, 0] }, 7, C.x, 0, C.z - 3, 110)).toContain('Ball across the net');
  });

  it('calls each point and the final score for a player in the game', () => {
    const prev = base({ players: [7, 0, 0, 0] });
    const point = { serial: 1, winner: 0, reason: 'Ball down' as const, callout: 'Ace' as const, touches: 1, x: C.x, y: 0.125, z: C.z + 4 };
    expect(volleyNews(prev, base({ players: [7, 0, 0, 0], phase: VolleyPhase.Point, point }), 7)).toEqual(['Ace!']);
    expect(volleyNews(prev, base({ players: [7, 0, 0, 0], phase: VolleyPhase.Point, point: { ...point, winner: 1, callout: 'Kill' } }), 7)).toEqual(['Coral kill']);
    expect(volleyNews(prev, base({ players: [7, 0, 0, 0], phase: VolleyPhase.Point, point: { ...point, callout: 'Long rally', touches: 9 } }), 7)).toEqual(['Long rally · 9 touches']);
    expect(volleyNews(prev, base({ players: [7, 0, 0, 0], phase: VolleyPhase.Point, point: { ...point, callout: '', reason: 'Out', winner: 1 } }), 7)).toEqual(['Out · point Coral']);
    const final = { serial: 1, winner: 0, scores: [11, 7] as [number, number], prize: 30 };
    expect(volleyNews(prev, base({ players: [7, 0, 0, 0], phase: VolleyPhase.Game, point, final }), 7)).toEqual(['You win 11–7 · +$30']);
    // Watchers get no toasts.
    expect(volleyNews(base(), base({ phase: VolleyPhase.Point, point }), 7)).toEqual([]);
  });

  it('a server holds the ball in front, and faces the net from their half', () => {
    const b = servingBall({ x: 0, y: 0, z: 0, yaw: netHeading(0) });
    expect(b.z).toBeGreaterThan(0);
    expect(b.y).toBeCloseTo(1.15);
    expect(servingBall({ x: 0, y: 0, z: 0, yaw: netHeading(1) }).z).toBeLessThan(0);
  });
});
