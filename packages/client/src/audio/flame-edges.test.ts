import { describe, expect, it, vi } from 'vitest';
import type { Bus } from './chain';
import { PROFILES } from './spatial';
import { RocketSounds, type RocketSound } from './rockets';
import type { SoundBank } from './sound-bank';

const node = (): Record<string, unknown> => {
  const n: Record<string, unknown> = {
    gain: { value: 0, setTargetAtTime: vi.fn(), setValueAtTime: vi.fn() },
    frequency: { setTargetAtTime: vi.fn(), setValueAtTime: vi.fn() },
    pan: { setTargetAtTime: vi.fn(), setValueAtTime: vi.fn() },
    playbackRate: { setTargetAtTime: vi.fn() },
    start: vi.fn(),
    stop: vi.fn(),
    disconnect: vi.fn(),
  };
  n.connect = (to: unknown) => to ?? n;
  return n;
};
const bus = { ctx: { currentTime: 0, createGain: node, createBiquadFilter: node, createStereoPanner: node, createBufferSource: node }, dry: node(), reverb: null } as unknown as Bus;
const bank = { loop: () => ({ duration: 6 }), gain: () => 1, load: () => Promise.resolve() } as unknown as SoundBank;
const listener = { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vy: 0, vz: 0 } as never;
const flame = (id: number): RocketSound => ({ id, x: 2, y: 1, z: 2, dx: 0, dy: 0, dz: 0 });

describe('a loop bracketed by one-shots (the flamethrower)', () => {
  it('starts once when the flame appears and stops once, at its last place, when it goes out', () => {
    const starts: number[] = [];
    const stops: RocketSound[] = [];
    vi.useFakeTimers();
    const sounds = new RocketSounds(bus, bank, { name: 'flamethrower', max: 2, range: 90, profile: PROFILES.flame, speed: 0, onStart: (r) => starts.push(r.id), onStop: (r) => stops.push(r) });
    sounds.update([flame(7)], listener);
    sounds.update([{ ...flame(7), x: 3 }], listener);
    expect(starts).toEqual([7]);
    expect(stops).toEqual([]);
    sounds.update([], listener);
    expect(stops).toEqual([{ ...flame(7), x: 3 }]);
    sounds.update([], listener);
    expect(stops).toHaveLength(1);
    vi.useRealTimers();
  });
});

describe('a loop kept out of the first download', () => {
  it('fetches its recordings once, when the first source appears, and not before', () => {
    const load = vi.fn(() => Promise.resolve());
    const lazy = { loop: () => null, gain: () => 1, load } as unknown as SoundBank;
    const sounds = new RocketSounds(bus, lazy, { name: 'flamethrower', max: 2, range: 90, profile: PROFILES.flame, speed: 0, lazy: ['flamethrower', 'flame-ignite'] });
    sounds.update([], listener);
    expect(load).not.toHaveBeenCalled();
    sounds.update([flame(1)], listener);
    sounds.update([flame(1), flame(2)], listener);
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith(['flamethrower', 'flame-ignite']);
  });
});
