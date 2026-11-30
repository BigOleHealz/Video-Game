import { describe, expect, it } from 'vitest';
import { nextStation, RADIO_OFF, RADIO_STATIONS, radioLabel } from './game-audio';

describe('car radio stations', () => {
  it('cycles through every station, then off, then back to the first', () => {
    let s = 0;
    const seen: number[] = [s];
    for (let i = 0; i < RADIO_STATIONS.length + 1; i++) seen.push((s = nextStation(s)));
    expect(seen.slice(0, RADIO_STATIONS.length)).toEqual(RADIO_STATIONS.map((_, i) => i));
    expect(seen[RADIO_STATIONS.length]).toBe(RADIO_OFF);
    expect(seen[RADIO_STATIONS.length + 1]).toBe(0);
    expect(nextStation(1, 3)).toBe(2);
    expect(nextStation(2, 3)).toBe(RADIO_OFF);
    expect(nextStation(RADIO_OFF, 0)).toBe(RADIO_OFF);
  });

  it('labels the station or off, with the key on desktop only', () => {
    expect(radioLabel(0, false)).toBe(`RADIO: ${RADIO_STATIONS[0]} · O`);
    expect(radioLabel(RADIO_OFF, true)).toBe('RADIO OFF');
  });
});
