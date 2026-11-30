import { describe, expect, it } from 'vitest';
import { COURT, COURT_STATE_TYPE, CourtPhase, ResultFlag, type CourtStateMessage } from '@game/shared';
import { courtNews, courtPrompt, heldBall, liftFor } from './hoops';

const base = (over: Partial<CourtStateMessage> = {}): CourtStateMessage => ({
  type: COURT_STATE_TYPE,
  tick: 100,
  phase: CourtPhase.Held,
  turn: 0,
  scores: [0, 0],
  streaks: [0, 0],
  players: [0, 0],
  regulars: [1000, 1001],
  holder: 1000,
  charge: 0,
  shot: null,
  result: null,
  steal: null,
  final: null,
  ...over,
});

describe('basketball overlay', () => {
  it('offers a game on the court with a free side, and says how to shoot once playing', () => {
    expect(courtPrompt(base(), 7, COURT.x, COURT.z, true, false)).toBe('Press E to play pickup basketball');
    expect(courtPrompt(base(), 7, COURT.x, COURT.z, true, true)).toBe('Tap PLAY for pickup basketball');
    expect(courtPrompt(base(), 7, COURT.x + 20, COURT.z, true, false)).toBeNull();
    expect(courtPrompt(base(), 7, COURT.x, COURT.z, false, false)).toBeNull();
    expect(courtPrompt(base({ players: [3, 4] }), 7, COURT.x, COURT.z, true, false)).toBeNull();
    expect(courtPrompt(base({ players: [7, 0] }), 7, COURT.x, COURT.z, true, true)).toContain('SHOOT');
  });

  it('tells a player how their shot went, about steals, and who won', () => {
    const shot = { serial: 5, side: 0, tick: 90, x: 0, y: 2, z: 0, vx: 0, vy: 0, vz: 0, points: 2, timing: 'Perfect' as const };
    const flying = base({ players: [7, 0], phase: CourtPhase.Flight, shot });
    expect(courtNews(flying, base({ players: [7, 0], phase: CourtPhase.Flight, shot, result: { serial: 5, points: 2, flags: ResultFlag.Made } }), 7)).toEqual(['Perfect · +2']);
    const early = { ...shot, timing: 'Early' as const };
    expect(courtNews({ ...flying, shot: early }, base({ players: [7, 0], phase: CourtPhase.Flight, shot: early, result: { serial: 5, points: 0, flags: 0 } }), 7)).toEqual(['Early · no good']);
    expect(courtNews(base({ players: [7, 0] }), base({ players: [7, 0], turn: 1, steal: { serial: 1, side: 1 } }), 7)).toEqual(['Nico stole it']);
    expect(courtNews(base({ players: [7, 0] }), base({ players: [7, 0], phase: CourtPhase.Final, final: { serial: 1, winner: 0, scores: [11, 4], prize: 40 } }), 7)).toEqual(['You win 11–4 · +$40']);
    // Nothing for someone watching from the side, or for news that was already there.
    expect(courtNews(flying, base({ phase: CourtPhase.Flight, shot, result: { serial: 5, points: 2, flags: ResultFlag.Made } }), 7)).toEqual([]);
    const done = base({ players: [7, 0], steal: { serial: 1, side: 1 } });
    expect(courtNews(done, done, 7)).toEqual([]);
  });

  it('lifts the ball from the chest to over the head as the shot charges', () => {
    const p = { x: 0, y: 0, z: 0, yaw: 0 };
    const chest = heldBall(p, liftFor(0));
    const set = heldBall(p, liftFor(1));
    expect(chest.y).toBeCloseTo(1.34);
    expect(set.y).toBeGreaterThan(1.9);
    // In front of the body (yaw 0 faces -Z).
    expect(chest.z).toBeLessThan(0);
    expect(set.z).toBeLessThan(0);
  });
});
