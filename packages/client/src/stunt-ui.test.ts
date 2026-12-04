import { describe, expect, it } from 'vitest';
import { MessageType, STUNT_ALL_BONUS, STUNT_RAMPS, StuntResult, type StuntEventMessage } from '@game/shared';
import { stuntBanner } from './stunt-ui';

const event = (over: Partial<StuntEventMessage> = {}): StuntEventMessage => ({ type: MessageType.StuntEvent, ramp: 0, result: StuntResult.Clean, distance: 27.3, air: 0.9, cash: 225, bullseye: false, first: true, tally: 1, total: STUNT_RAMPS.length, ...over });

describe('stunt banner', () => {
  it('says what a clean jump paid, how far, and the tally', () => {
    const b = stuntBanner(event());
    expect(b.tone).toBe('good');
    expect(b.title).toBe('STUNT JUMP +$225');
    expect(b.lines.join(' ')).toContain('27.3 m');
    expect(b.lines).toContain(`Stunts 1 of ${STUNT_RAMPS.length}`);
  });

  it('mentions the bullseye, a repeat and the full set', () => {
    expect(stuntBanner(event({ bullseye: true })).lines).toContain('Bullseye: +25%');
    expect(stuntBanner(event({ first: false, cash: 50 })).lines.join(' ')).toContain('quarter');
    const all = stuntBanner(event({ tally: STUNT_RAMPS.length, cash: 180 + STUNT_ALL_BONUS }));
    expect(all.lines.join(' ')).toContain('Every stunt done');
    expect(all.title).toContain('$2,180');
  });

  it('tells a short jump how far it needed and a crash to land it clean', () => {
    const short = stuntBanner(event({ result: StuntResult.Short, distance: 9.2, cash: 0 }));
    expect(short.tone).toBe('bad');
    expect(short.lines.join(' ')).toContain(`${STUNT_RAMPS[0]!.minDistance} m`);
    expect(stuntBanner(event({ result: StuntResult.Crashed, cash: 0 })).title).toBe('STUNT FAILED');
  });
});
