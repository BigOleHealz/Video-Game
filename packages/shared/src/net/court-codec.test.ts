import { describe, expect, it } from 'vitest';
import { decode, encode } from './codec';
import { COURT_STATE_TYPE, CourtPhase, type CourtStateMessage } from './court-codec';

describe('court codec', () => {
  it('round-trips a full court state: four slots, a dunk, a pass, a result with an assist, a steal and a final', () => {
    const m: CourtStateMessage = {
      type: COURT_STATE_TYPE,
      tick: 123456,
      phase: CourtPhase.Pass,
      turn: 1,
      scores: [7, 10],
      streaks: [0, 3],
      players: [4, 0, 9, 0],
      regulars: [0, 1007, 0, 1009],
      holder: 0,
      charge: 0,
      shot: { serial: 41, side: 1, by: 9, tick: 123400, x: 48.5, y: 3.229, z: -263.7, vx: 0, vy: -3.9, vz: 0, points: 2, timing: 'Late', dunk: true },
      pass: { serial: 7, from: 9, to: 1009, tick: 123450, ticks: 14 },
      result: { serial: 41, points: 3, flags: 3, assist: 1009 },
      steal: { serial: 2, side: 0, by: 1007 },
      final: { serial: 1, winner: 1, scores: [8, 11], prize: 60, paid: 0b0100 },
    };
    const back = decode(encode(m)) as CourtStateMessage;
    expect(back).toEqual({ ...m, shot: { ...m.shot!, y: Math.fround(3.229), z: Math.fround(-263.7), vy: Math.fround(-3.9) } });
  });

  it('round-trips a bare state', () => {
    const m: CourtStateMessage = {
      type: COURT_STATE_TYPE, tick: 1, phase: CourtPhase.Held, turn: 0, scores: [0, 0], streaks: [0, 0], players: [0, 0, 0, 0],
      regulars: [1006, 1007, 1008, 1009], holder: 1006, charge: 0, shot: null, pass: null, result: null, steal: null, final: null,
    };
    expect(decode(encode(m))).toEqual(m);
  });
});
