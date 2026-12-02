import { describe, expect, it } from 'vitest';
import { Chain, type Bus } from './chain';

function mockBus(): { bus: Bus; connected: [unknown, unknown][] } {
  const connected: [unknown, unknown][] = [];
  const node = (): Record<string, unknown> => {
    const n: Record<string, unknown> = { gain: { value: 0, setValueAtTime() {} }, frequency: { setValueAtTime() {} }, pan: { setValueAtTime() {} }, disconnect() {} };
    n.connect = (to: unknown) => {
      connected.push([n, to]);
      return to;
    };
    return n;
  };
  const ctx = { currentTime: 0, createGain: node, createBiquadFilter: node, createStereoPanner: node };
  return { bus: { ctx, dry: node(), reverb: null, room: node() } as unknown as Bus, connected };
}

describe('Chain room send', () => {
  it('feeds the room reverb only when asked', () => {
    const a = mockBus();
    new Chain(a.bus, 0, 0);
    expect(a.connected.some(([, to]) => to === a.bus.room)).toBe(false);
    const b = mockBus();
    new Chain(b.bus, 0, 0.5);
    expect(b.connected.some(([, to]) => to === b.bus.room)).toBe(true);
  });
});
