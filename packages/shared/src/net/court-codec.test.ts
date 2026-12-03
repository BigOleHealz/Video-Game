import { describe, expect, it } from 'vitest';
import { decode, encode } from './codec';
import { COURT_STATE_TYPE, CourtEvent, CourtPhase, HoopShot, type CourtStateMessage } from './court-codec';

describe('court codec', () => {
  it('round-trips a full court state: six slots, a dunk, a pass, a result with an assist, a block and a final', () => {
    const m: CourtStateMessage = {
      type: COURT_STATE_TYPE,
      tick: 123456,
      phase: CourtPhase.Pass,
      turn: 1,
      scores: [17, 20],
      players: [4, 0, 0, 9, 0, 12],
      regulars: [0, 1007, 1008, 0, 1010, 0],
      holder: 0,
      charge: 0,
      contest: 128 / 255,
      clock: 7.3,
      cleared: true,
      shot: { serial: 41, side: 1, by: 9, tick: 123400, x: 48.5, y: 3.229, z: -263.7, vx: 0, vy: -3.9, vz: 0, points: 2, timing: 'Late', kind: HoopShot.Dunk },
      pass: { serial: 7, from: 9, to: 1010, tick: 123450, ticks: 14 },
      result: { serial: 41, points: 3, flags: 1, assist: 1010 },
      event: { serial: 2, kind: CourtEvent.Block, side: 0, by: 1007 },
      final: { serial: 1, winner: 1, scores: [18, 21], prize: 60, paid: 0b101000 },
    };
    const back = decode(encode(m)) as CourtStateMessage;
    expect(back).toEqual({ ...m, shot: { ...m.shot!, y: Math.fround(3.229), z: Math.fround(-263.7), vy: Math.fround(-3.9) } });
  });

  it('round-trips a bare state, and a loose ball', () => {
    const m: CourtStateMessage = {
      type: COURT_STATE_TYPE, tick: 1, phase: CourtPhase.Held, turn: 0, scores: [0, 0], players: [0, 0, 0, 0, 0, 0],
      regulars: [1006, 1007, 1008, 1009, 1010, 1011], holder: 1006, charge: 0, contest: 0, clock: 14, cleared: false, shot: null, pass: null, result: null, event: null, final: null,
    };
    expect(decode(encode(m))).toEqual(m);
    const loose: CourtStateMessage = { ...m, phase: CourtPhase.Flight, holder: 0, shot: { serial: 3, side: 0, by: 1009, tick: 1, x: 48, y: 2.5, z: -262, vx: 3.5, vy: -0.5, vz: 1.5, points: 0, timing: 'Perfect', kind: HoopShot.Loose } };
    expect((decode(encode(loose)) as CourtStateMessage).shot?.kind).toBe(HoopShot.Loose);
  });
});
