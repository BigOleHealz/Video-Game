import { describe, expect, it } from 'vitest';
import { himarsLine } from './hud';

describe('HIMARS readout', () => {
  it('says what the pod is doing, and the salvo’s range and flight once laid', () => {
    expect(himarsLine({ state: 'stowed', load: 1 })).toBe('SALVO READY · RIGHT-CLICK: RAISE THE POD');
    expect(himarsLine({ state: 'laying', range: 212.4, flight: 9.86, load: 1 })).toBe('LAYING POD · RANGE 212 m · 9.9 s');
    expect(himarsLine({ state: 'ready', range: 212.4, flight: 9.86, load: 1 })).toBe('RANGE 212 m · 9.9 s · SALVO READY');
    expect(himarsLine({ state: 'blocked', range: 80, flight: 6, load: 1 })).toBe('NO CLEAR SHOT · MOVE INTO THE OPEN');
  });

  it('shows the reload over everything but a stowed pod’s hint while it runs', () => {
    expect(himarsLine({ state: 'ready', range: 200, flight: 9, load: 0.4 })).toBe('RELOADING POD');
    expect(himarsLine({ state: 'stowed', load: 0.4 })).toBe('RELOADING POD');
  });
});
